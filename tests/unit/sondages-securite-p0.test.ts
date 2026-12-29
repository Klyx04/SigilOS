/**
 * Sondages — lot sécurité S-1 (P0/P1), verrouillé par le comportement.
 *
 * 🛡️ Ce que ce test protège :
 * ① l'action web `castVote` n'expose plus aucun paramètre d'identité et le core
 *    de vote fonctionne pour le web (session) comme pour Discord (`userId` prouvé
 *    par la route) ;
 * ② `publishPollEmbed` applique les règles de `createPoll` : salon configuré
 *    imposé aux non-admins, salon validé dans la guilde, `@everyone` admin
 *    seulement, rôles filtrés par la whitelist ;
 * ③ `updatePoll` accepte le payload réellement envoyé par `poll-creator.tsx`
 *    (options + champs Discord) et met à jour les options par position ;
 * ④ `closePoll` ne clôture qu'une fois (garde d'état + notification/résultat
 *    uniques) ;
 * ⑤ le module `polls` désactivé refuse `getPolls` / `getPoll` / `castVote` ;
 * ⑥ `updatePollSettings` valide en Zod borné et rate-limite ;
 * ⑦ micro : acquisition atomique (transaction Serializable), rate-limit
 *    acquire/release, `getMicroStatus` ordonné ;
 * ⑧ `autoCloseExpiredPolls` n'est plus une server action exportée, est borné
 *    (`take(200)`) et vit dans un core interne importé par le cron ;
 * ⑨ la route Discord applique module + permission aux votes `poll:vote` et
 *    `datepoll:vote`.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/logger", () => ({
    logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("@/lib/ratelimit", () => ({ rateLimit: vi.fn() }));
vi.mock("@/server/actions/user-actions", () => ({
    checkGuildPermission: vi.fn(),
    getUserContext: vi.fn(),
}));
vi.mock("@/server/actions/module-actions", () => ({ isModuleEnabled: vi.fn() }));
vi.mock("@/server/actions/audit-actions", () => ({ createAuditLog: vi.fn() }));
vi.mock("@/server/actions/notification-actions", () => ({ createNotification: vi.fn() }));
vi.mock("@/server/guards", () => ({ requireGuildConfigAccess: vi.fn() }));
vi.mock("@/server/guild-id", () => ({ getInternalGuildId: vi.fn() }));
vi.mock("@/server/discord", () => ({
    deleteChannelMessage: vi.fn(),
    validateChannelBelongsToGuild: vi.fn(),
}));
vi.mock("@/server/polls/publish", () => ({
    publishPollToDiscord: vi.fn(),
    publishPollResultToDiscord: vi.fn(),
}));

const { mockDb } = vi.hoisted(() => ({
    mockDb: {
        guildConfig: { findUnique: vi.fn(), findUniqueOrThrow: vi.fn(), update: vi.fn() },
        userProfile: { findUnique: vi.fn(), findFirst: vi.fn() },
        poll: {
            findUnique: vi.fn(),
            findFirst: vi.fn(),
            findMany: vi.fn(),
            update: vi.fn(),
            updateMany: vi.fn(),
            count: vi.fn(),
            delete: vi.fn(),
        },
        pollOption: {
            findUnique: vi.fn(),
            findMany: vi.fn(),
            update: vi.fn(),
            create: vi.fn(),
            deleteMany: vi.fn(),
        },
        pollVote: {
            findUnique: vi.fn(),
            findMany: vi.fn(),
            create: vi.fn(),
            delete: vi.fn(),
            deleteMany: vi.fn(),
        },
        sigilRole: { upsert: vi.fn(), findUnique: vi.fn(), create: vi.fn() },
        sigilRoleGrant: {
            findMany: vi.fn(),
            findFirst: vi.fn(),
            updateMany: vi.fn(),
            upsert: vi.fn(),
        },
        $transaction: vi.fn(),
    },
}));

vi.mock("@/lib/prisma", () => ({ db: mockDb }));

import { auth } from "@/auth";
import { rateLimit } from "@/lib/ratelimit";
import { checkGuildPermission, getUserContext } from "@/server/actions/user-actions";
import { isModuleEnabled } from "@/server/actions/module-actions";
import { createAuditLog } from "@/server/actions/audit-actions";
import { createNotification } from "@/server/actions/notification-actions";
import { requireGuildConfigAccess } from "@/server/guards";
import { getInternalGuildId } from "@/server/guild-id";
import { deleteChannelMessage, validateChannelBelongsToGuild } from "@/server/discord";
import { publishPollResultToDiscord, publishPollToDiscord } from "@/server/polls/publish";
import {
    acquirePollCreatorRole,
    castVote,
    checkUserHasPollRole,
    closePoll,
    getMicroStatus,
    getPoll,
    getPolls,
    publishPollEmbed,
    releasePollCreatorRole,
    updatePoll,
    updatePollSettings,
} from "@/server/actions/poll-actions";
import { processPollVoteCore } from "@/server/polls/poll-vote-core";
import { AUTO_CLOSE_POLLS_BATCH_SIZE, autoCloseExpiredPolls } from "@/server/polls/auto-close-core";
import * as pollActions from "@/server/actions/poll-actions";

const mockedAuth = auth as unknown as ReturnType<typeof vi.fn>;
const mockedRateLimit = rateLimit as unknown as ReturnType<typeof vi.fn>;
const mockedCheckGuildPermission = checkGuildPermission as unknown as ReturnType<typeof vi.fn>;
const mockedCtx = getUserContext as unknown as ReturnType<typeof vi.fn>;
const mockedModuleEnabled = isModuleEnabled as unknown as ReturnType<typeof vi.fn>;
const mockedAudit = createAuditLog as unknown as ReturnType<typeof vi.fn>;
const mockedNotification = createNotification as unknown as ReturnType<typeof vi.fn>;
const mockedConfigAccess = requireGuildConfigAccess as unknown as ReturnType<typeof vi.fn>;
const mockedInternalGuildId = getInternalGuildId as unknown as ReturnType<typeof vi.fn>;
const mockedDeleteChannelMessage = deleteChannelMessage as unknown as ReturnType<typeof vi.fn>;
const mockedValidateChannel = validateChannelBelongsToGuild as unknown as ReturnType<typeof vi.fn>;
const mockedPublish = publishPollToDiscord as unknown as ReturnType<typeof vi.fn>;
const mockedPublishResult = publishPollResultToDiscord as unknown as ReturnType<typeof vi.fn>;

const activePoll = (overrides: Record<string, unknown> = {}) => ({
    id: "poll-1",
    guildId: "guild-internal-1",
    title: "Question",
    creatorId: "profile-web",
    status: "ACTIVE",
    allowMultipleVotes: false,
    expiresAt: null,
    discordMessageId: null,
    discordChannelId: null,
    options: [],
    ...overrides,
});

beforeEach(() => {
    vi.clearAllMocks();
    mockedAuth.mockResolvedValue({ user: { id: "user-web" } });
    mockedRateLimit.mockResolvedValue({ success: true, remaining: 29, reset: Date.now() + 60_000 });
    mockedCheckGuildPermission.mockResolvedValue({ allowed: true });
    mockedCtx.mockResolvedValue({
        isAuthenticated: true,
        isMember: true,
        canViewPolls: true,
        isAdmin: false,
        isSuperAdmin: false,
        profileId: "profile-web",
        name: "Membre",
    });
    mockedModuleEnabled.mockResolvedValue(true);
    mockedAudit.mockResolvedValue(undefined);
    mockedNotification.mockResolvedValue(undefined);
    mockedConfigAccess.mockResolvedValue({ isAuthorized: true });
    mockedInternalGuildId.mockResolvedValue("guild-internal-1");
    mockedValidateChannel.mockResolvedValue(true);
    mockedDeleteChannelMessage.mockResolvedValue(undefined);
    mockedPublish.mockResolvedValue("sent");
    mockedPublishResult.mockResolvedValue(true);

    mockDb.$transaction.mockImplementation(async (arg: any) =>
        typeof arg === "function" ? arg(mockDb) : Promise.all(arg)
    );
    mockDb.guildConfig.findUnique.mockResolvedValue({ id: "guild-internal-1" });
    mockDb.guildConfig.findUniqueOrThrow.mockResolvedValue({ id: "guild-internal-1" });
    mockDb.guildConfig.update.mockResolvedValue({ id: "guild-internal-1" });
    mockDb.poll.findMany.mockResolvedValue([]);
    mockDb.poll.findFirst.mockResolvedValue(null);
    mockDb.poll.updateMany.mockResolvedValue({ count: 1 });
    mockDb.poll.count.mockResolvedValue(0);
    mockDb.pollOption.findMany.mockResolvedValue([]);
    mockDb.pollOption.findUnique.mockResolvedValue(null);
    mockDb.pollVote.findUnique.mockResolvedValue(null);
    mockDb.pollVote.findMany.mockResolvedValue([]);
    mockDb.userProfile.findFirst.mockResolvedValue({ id: "profile-web" });
    mockDb.userProfile.findUnique.mockResolvedValue({ id: "profile-web" });
    mockDb.sigilRoleGrant.findMany.mockResolvedValue([]);
    mockDb.sigilRoleGrant.findFirst.mockResolvedValue(null);
    mockDb.sigilRoleGrant.updateMany.mockResolvedValue({ count: 0 });
    mockDb.sigilRoleGrant.upsert.mockResolvedValue({});
});

describe("S-1 ① — vote web/Discord : identité serveur uniquement", () => {
    it("castVote n'expose plus de paramètre d'identité ni d'action processPollVote", () => {
        const source = readFileSync("src/server/actions/poll-actions.ts", "utf8");
        expect(source).not.toContain("verifiedUserId");
        expect(source).not.toContain("export async function processPollVote");
        expect("processPollVote" in pollActions).toBe(false);
        // Signature web : (guildId, optionId) uniquement.
        expect(source).toMatch(/export async function castVote\(\s*discordGuildId: string,\s*optionId: string\s*\)/);
        // Le core n'est pas une server action.
        expect(readFileSync("src/server/polls/poll-vote-core.ts", "utf8")).not.toContain('"use server"');
    });

    it("castVote vote avec l'identité de session, un seul rate-limit, et crée le vote du bon profil", async () => {
        mockDb.pollOption.findUnique.mockResolvedValue({
            id: "opt-1",
            poll: activePoll(),
        });
        mockDb.pollVote.create.mockResolvedValue({ id: "vote-1" });

        const res = await castVote("discord-guild-1", "opt-1");

        expect(res).toEqual({ success: true, data: { action: "voted" } });
        expect(mockDb.userProfile.findFirst).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { userId: "user-web", guildId: "guild-internal-1", status: "ACTIVE" },
            })
        );
        expect(mockDb.pollVote.create).toHaveBeenCalledWith({
            data: { optionId: "opt-1", voterId: "profile-web" },
        });
        // Un seul rate-limit (core), plus de double comptage web.
        expect(mockedRateLimit).toHaveBeenCalledTimes(1);
        expect(mockedRateLimit).toHaveBeenCalledWith("poll:vote:user-web:discord-guild-1", 30, 60_000);
    });

    it("le core fonctionne pour Discord avec un userId déjà prouvé (sans session web)", async () => {
        mockedAuth.mockResolvedValue(null);
        mockDb.userProfile.findFirst.mockResolvedValue({ id: "profile-discord" });
        mockDb.pollOption.findUnique.mockResolvedValue({
            id: "opt-1",
            poll: activePoll({ guildId: "guild-internal-1" }),
        });
        mockDb.pollVote.create.mockResolvedValue({ id: "vote-discord" });

        const res = await processPollVoteCore({
            discordGuildId: "discord-guild-1",
            userId: "discord-account-user",
            optionId: "opt-1",
        });

        expect(res).toEqual({ success: true, data: { action: "voted" } });
        expect(mockedAuth).not.toHaveBeenCalled();
        expect(mockDb.userProfile.findFirst).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { userId: "discord-account-user", guildId: "guild-internal-1", status: "ACTIVE" },
            })
        );
        expect(mockDb.pollVote.create).toHaveBeenCalledWith({
            data: { optionId: "opt-1", voterId: "profile-discord" },
        });
    });

    it("un profil inactif/absent est refusé sans écrire de vote", async () => {
        mockDb.userProfile.findFirst.mockResolvedValue(null);

        const res = await processPollVoteCore({
            discordGuildId: "discord-guild-1",
            userId: "user-ghost",
            optionId: "opt-1",
        });

        expect(res.success).toBe(false);
        expect(mockDb.pollVote.create).not.toHaveBeenCalled();
    });

    it("un clic sur son propre vote le retire (toggle)", async () => {
        mockDb.pollOption.findUnique.mockResolvedValue({ id: "opt-1", poll: activePoll() });
        mockDb.pollVote.findUnique.mockResolvedValue({ id: "vote-existing" });
        mockDb.pollVote.delete.mockResolvedValue({ id: "vote-existing" });

        const res = await castVote("discord-guild-1", "opt-1");

        expect(res).toEqual({ success: true, data: { action: "removed" } });
        expect(mockDb.pollVote.delete).toHaveBeenCalledWith({ where: { id: "vote-existing" } });
    });
});

describe("S-1 ⑤ — module polls désactivé : lectures et vote refusés", () => {
    it("getPolls refuse quand le module est désactivé (sans lire la liste)", async () => {
        mockedModuleEnabled.mockResolvedValue(false);
        const res = await getPolls("discord-guild-1");
        expect(res.success).toBe(false);
        expect(res.error).toContain("désactivé");
        expect(mockDb.poll.findMany).not.toHaveBeenCalled();
    });

    it("getPolls refuse quand canViewPolls est faux", async () => {
        mockedCtx.mockResolvedValue({
            isAuthenticated: true,
            isMember: true,
            canViewPolls: false,
            isAdmin: false,
            isSuperAdmin: false,
        });
        const res = await getPolls("discord-guild-1");
        expect(res.success).toBe(false);
        expect(mockDb.poll.findMany).not.toHaveBeenCalled();
    });

    it("getPoll refuse quand le module est désactivé", async () => {
        mockedModuleEnabled.mockResolvedValue(false);
        const res = await getPoll("discord-guild-1", "poll-1");
        expect(res.success).toBe(false);
        expect(mockDb.poll.findUnique).not.toHaveBeenCalled();
    });

    it("castVote refuse quand le module est désactivé (aucune écriture)", async () => {
        mockedModuleEnabled.mockResolvedValue(false);
        const res = await castVote("discord-guild-1", "opt-1");
        expect(res.success).toBe(false);
        expect(mockDb.pollOption.findUnique).not.toHaveBeenCalled();
        expect(mockDb.pollVote.create).not.toHaveBeenCalled();
        expect(mockedRateLimit).not.toHaveBeenCalled();
    });
});

describe("S-1 ② — publishPollEmbed : mêmes règles que createPoll", () => {
    const adminCtx = {
        isAuthenticated: true,
        isMember: true,
        canViewPolls: true,
        isAdmin: true,
        isSuperAdmin: false,
        profileId: "profile-admin",
        name: "Admin",
    };
    const creatorCtx = {
        ...adminCtx,
        isAdmin: false,
        profileId: "profile-web",
        name: "Créateur",
    };

    beforeEach(() => {
        mockDb.guildConfig.findUniqueOrThrow.mockResolvedValue({
            id: "guild-internal-1",
            pollsNotifyChannelId: "chan-config",
            pollsPingRoleIds: ["role-1"],
        });
        mockDb.poll.findUnique.mockResolvedValue({
            id: "poll-1",
            guildId: "guild-internal-1",
            creatorId: "profile-web",
        });
    });

    it("refuse mentionEveryone pour un non-admin", async () => {
        mockedCtx.mockResolvedValue(creatorCtx);

        const res = await publishPollEmbed("discord-guild-1", "poll-1", "chan-config", true);

        expect(res.success).toBe(false);
        expect(mockedPublish).not.toHaveBeenCalled();
    });

    it("impose le salon configuré aux non-admins", async () => {
        mockedCtx.mockResolvedValue(creatorCtx);

        const res = await publishPollEmbed("discord-guild-1", "poll-1", "chan-other", false);

        expect(res.success).toBe(false);
        expect(mockedPublish).not.toHaveBeenCalled();
    });

    it("refuse un salon qui n'appartient pas à la guilde (même pour un admin)", async () => {
        mockedCtx.mockResolvedValue(adminCtx);
        mockedValidateChannel.mockResolvedValue(false);

        const res = await publishPollEmbed("discord-guild-1", "poll-1", "chan-etranger", false);

        expect(res.success).toBe(false);
        expect(mockedPublish).not.toHaveBeenCalled();
    });

    it("filtre les rôles sur pollsPingRoleIds (admins compris)", async () => {
        mockedCtx.mockResolvedValue(adminCtx);

        const res = await publishPollEmbed(
            "discord-guild-1",
            "poll-1",
            "chan-config",
            false,
            "role-1,role-hors-whitelist"
        );

        expect(res).toEqual({ success: true });
        expect(mockedPublish).toHaveBeenCalledWith(
            "discord-guild-1",
            "poll-1",
            "chan-config",
            false,
            "role-1"
        );
    });

    it("un créateur non-admin peut publier dans le salon configuré (sans @everyone)", async () => {
        mockedCtx.mockResolvedValue(creatorCtx);

        const res = await publishPollEmbed("discord-guild-1", "poll-1", "chan-config", false, "role-1");

        expect(res).toEqual({ success: true });
        expect(mockedPublish).toHaveBeenCalledWith(
            "discord-guild-1",
            "poll-1",
            "chan-config",
            false,
            "role-1"
        );
    });

    it("rate-limite les publications", async () => {
        mockedCtx.mockResolvedValue(adminCtx);
        mockedRateLimit.mockResolvedValue({ success: false, remaining: 0, reset: Date.now() + 1000 });

        const res = await publishPollEmbed("discord-guild-1", "poll-1", "chan-config", false);

        expect(res.success).toBe(false);
        expect(mockedPublish).not.toHaveBeenCalled();
    });
});

describe("S-1 ③ — updatePoll accepte le payload d'édition du client", () => {
    it("met à jour titre, description, options et champs Discord sans rejet `.strict()`", async () => {
        mockDb.guildConfig.findUniqueOrThrow.mockResolvedValue({
            id: "guild-internal-1",
            pollsNotifyChannelId: "chan-config",
            pollsPingRoleIds: ["role-1"],
        });
        mockDb.poll.findUnique.mockResolvedValue({
            id: "poll-1",
            guildId: "guild-internal-1",
            creatorId: "profile-web",
            title: "Ancien titre",
            status: "ACTIVE",
            expiresAt: null,
            discordMessageId: null,
            discordChannelId: null,
            mentionEveryone: false,
            mentionRoleId: null,
            options: [
                { id: "opt-a", order: 0 },
                { id: "opt-b", order: 1 },
            ],
        });
        mockDb.sigilRoleGrant.findMany.mockResolvedValue([{ id: "grant-1" }]);
        mockDb.pollOption.update.mockResolvedValue({ id: "opt-a" });
        mockDb.pollOption.update.mockImplementation(async ({ where }: any) => ({ id: where.id }));

        const res = await updatePoll({
            pollId: "poll-1",
            guildId: "discord-guild-1",
            title: "Nouveau titre",
            description: "Une description valide",
            category: "SUGGESTION",
            options: [
                { label: "Option A", emoji: "1️⃣" },
                { label: "Option B", emoji: "2️⃣" },
            ],
            allowMultipleVotes: false,
            expiresAt: null,
            publishToDiscord: false,
            discordChannelId: "chan-config",
            mentionEveryone: false,
            mentionRoleIds: ["role-1"],
            externalUrl: "",
        });

        expect(res).toEqual({ success: true });
        expect(mockDb.poll.update).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { id: "poll-1" },
                data: expect.objectContaining({
                    title: "Nouveau titre",
                    isAnonymous: false,
                    mentionRoleId: "role-1",
                }),
            })
        );
        expect(mockDb.pollOption.update).toHaveBeenCalledTimes(2);
        expect(mockedAudit).toHaveBeenCalled();
    });

    it("refuse toujours un champ inconnu (isAnonymous) : `.strict()` conservé", async () => {
        const res = await updatePoll({
            pollId: "poll-1",
            guildId: "discord-guild-1",
            title: "Titre valide",
            isAnonymous: true,
        });
        expect(res.success).toBe(false);
        expect(mockDb.poll.findUnique).not.toHaveBeenCalled();
    });
});

describe("S-1 ④ — closePoll : clôture unique et notification unique", () => {
    it("n'exécute résultat Discord et notification qu'une fois, même en double appel", async () => {
        mockedCtx.mockResolvedValue({
            isAuthenticated: true,
            isMember: true,
            isAdmin: true,
            isSuperAdmin: false,
            profileId: "profile-admin",
            name: "Admin",
        });
        const poll = {
            id: "poll-1",
            guildId: "guild-internal-1",
            title: "Question",
            creatorId: "profile-web",
            status: "ACTIVE",
            discordChannelId: "chan-config",
            discordMessageId: "msg-1",
            guild: { discordGuildId: "discord-guild-1" },
            options: [],
        };
        mockDb.poll.findUnique.mockResolvedValue(poll);
        mockDb.poll.updateMany
            .mockResolvedValueOnce({ count: 1 })
            .mockResolvedValueOnce({ count: 0 });
        mockDb.pollOption.findMany.mockResolvedValue([{ id: "opt-1" }]);
        mockDb.pollVote.findMany.mockResolvedValue([{ voter: { userId: "voter-1" } }]);

        const first = await closePoll("discord-guild-1", "poll-1", "Option A", true);
        expect(first).toEqual({ success: true });
        expect(mockDb.poll.updateMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { id: "poll-1", guildId: "guild-internal-1", status: "ACTIVE" },
            })
        );
        expect(mockedPublishResult).toHaveBeenCalledTimes(1);
        expect(mockedNotification).toHaveBeenCalledTimes(1);
        expect(mockedDeleteChannelMessage).toHaveBeenCalledTimes(1);

        const second = await closePoll("discord-guild-1", "poll-1", "Option A", true);
        expect(second.success).toBe(false);
        expect(mockedPublishResult).toHaveBeenCalledTimes(1);
        expect(mockedNotification).toHaveBeenCalledTimes(1);
        expect(mockedDeleteChannelMessage).toHaveBeenCalledTimes(1);
    });
});

describe("S-1 ⑥ — updatePollSettings : Zod borné + rate-limit", () => {
    it("refuse une entrée hors bornes avant toute écriture", async () => {
        const res = await updatePollSettings("discord-guild-1", {
            pollsNotifyChannelId: "x".repeat(500),
        });
        expect(res.success).toBe(false);
        expect(mockDb.guildConfig.update).not.toHaveBeenCalled();
        expect(mockedRateLimit).not.toHaveBeenCalled();
    });

    it("refuse quand le rate-limit est dépassé", async () => {
        mockedRateLimit.mockResolvedValue({ success: false, remaining: 0, reset: Date.now() + 1000 });
        const res = await updatePollSettings("discord-guild-1", {
            pollsNotifyChannelId: "chan-1",
        });
        expect(res.success).toBe(false);
        expect(mockDb.guildConfig.update).not.toHaveBeenCalled();
    });

    it("enregistre un salon valide avec rate-limit", async () => {
        const res = await updatePollSettings("discord-guild-1", {
            pollsNotifyChannelId: "chan-1",
        });
        expect(res).toEqual({ success: true });
        expect(mockedRateLimit).toHaveBeenCalledTimes(1);
        expect(mockedValidateChannel).toHaveBeenCalledWith("chan-1", "discord-guild-1");
        expect(mockDb.guildConfig.update).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { discordGuildId: "discord-guild-1" },
                data: { pollsNotifyChannelId: "chan-1" },
            })
        );
    });
});

describe("S-1 ⑦ — micro : atomique, rate-limité, ordre déterministe", () => {
    it("acquiert le micro dans une transaction Serializable et trace l'audit", async () => {
        mockedCtx.mockResolvedValue({
            isAuthenticated: true,
            isMember: true,
            isAdmin: false,
            isSuperAdmin: false,
            profileId: "profile-micro",
            name: "Membre",
        });
        mockDb.sigilRole.upsert.mockResolvedValue({ id: "role-1" });
        mockDb.sigilRoleGrant.findFirst.mockResolvedValue(null);
        mockDb.sigilRoleGrant.updateMany.mockResolvedValue({ count: 1 });
        mockDb.sigilRoleGrant.upsert.mockResolvedValue({});

        const res = await acquirePollCreatorRole("discord-guild-1");

        expect(res).toEqual({ success: true });
        expect(mockedRateLimit).toHaveBeenCalledWith("poll:micro:acquire:user-web:discord-guild-1", 10, 60_000);
        expect(mockDb.$transaction).toHaveBeenCalledWith(expect.any(Function), {
            isolationLevel: "Serializable",
        });
        expect(mockDb.sigilRoleGrant.upsert).toHaveBeenCalled();
        expect(mockedAudit).toHaveBeenCalledWith(
            expect.objectContaining({ action: "POLL_CREATOR_ROLE_ACQUIRED" })
        );
    });

    it("refuse une acquisition quand le micro est déjà pris (sans écriture)", async () => {
        mockedCtx.mockResolvedValue({
            isAuthenticated: true,
            isMember: true,
            isAdmin: false,
            isSuperAdmin: false,
            profileId: "profile-micro",
            name: "Membre",
        });
        mockDb.sigilRole.upsert.mockResolvedValue({ id: "role-1" });
        mockDb.sigilRoleGrant.findFirst.mockResolvedValue({
            profileId: "profile-other",
            profile: { pseudoDofus: "Autre", discordNickname: null },
        });

        const res = await acquirePollCreatorRole("discord-guild-1");

        expect(res.success).toBe(false);
        expect(res.error).toContain("Autre");
        expect(mockDb.sigilRoleGrant.updateMany).not.toHaveBeenCalled();
        expect(mockDb.sigilRoleGrant.upsert).not.toHaveBeenCalled();
    });

    it("rate-limite acquire et release", async () => {
        mockedRateLimit.mockResolvedValue({ success: false, remaining: 0, reset: Date.now() + 1000 });
        const acquire = await acquirePollCreatorRole("discord-guild-1");
        expect(acquire.success).toBe(false);
        expect(mockDb.$transaction).not.toHaveBeenCalled();

        const release = await releasePollCreatorRole("discord-guild-1");
        expect(release.success).toBe(false);
        expect(mockDb.sigilRoleGrant.updateMany).not.toHaveBeenCalled();
    });

    it("release révoque le grant actif du profil et trace l'audit", async () => {
        mockedCtx.mockResolvedValue({
            isAuthenticated: true,
            isMember: true,
            isAdmin: false,
            isSuperAdmin: false,
            profileId: "profile-micro",
            name: "Membre",
        });
        mockDb.sigilRoleGrant.updateMany.mockResolvedValue({ count: 1 });

        const res = await releasePollCreatorRole("discord-guild-1");

        expect(res).toEqual({ success: true });
        expect(mockDb.sigilRoleGrant.updateMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({
                    profileId: "profile-micro",
                    revokedAt: null,
                }),
            })
        );
        expect(mockedRateLimit).toHaveBeenCalledWith("poll:micro:release:user-web:discord-guild-1", 10, 60_000);
    });

    it("getMicroStatus lit le grant actif avec un ordre déterministe", async () => {
        mockDb.sigilRoleGrant.findFirst.mockResolvedValue(null);

        const res = await getMicroStatus("discord-guild-1");

        expect(res.success).toBe(true);
        expect(mockDb.sigilRoleGrant.findFirst).toHaveBeenCalledWith(
            expect.objectContaining({
                orderBy: [{ grantedAt: "desc" }, { id: "desc" }],
            })
        );
    });

    it("checkUserHasPollRole utilise l'userId demandé (et refuse une autre session)", async () => {
        const res = await checkUserHasPollRole("discord-guild-1", "user-autre");
        expect(res).toBe(false);
        expect(mockDb.sigilRoleGrant.findMany).not.toHaveBeenCalled();

        mockDb.sigilRoleGrant.findMany.mockResolvedValue([{ id: "grant-1" }]);
        const ok = await checkUserHasPollRole("discord-guild-1", "user-web");
        expect(ok).toBe(true);
        expect(mockDb.sigilRoleGrant.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({
                    profile: expect.objectContaining({ userId: "user-web" }),
                }),
            })
        );
    });

    it("le cooldown de création filtre par guilde et les doublons isAdmin ont disparu", () => {
        const source = readFileSync("src/server/actions/poll-actions.ts", "utf8");
        expect(source).not.toContain("ctx.isAdmin || ctx.isAdmin");
        expect(source).not.toContain("ctx.isAdmin || ctx.isAdmin ||");
        // Le filtre de cooldown porte la guilde (relation) — jamais un créateur tous guildes confondues.
        expect(source).toMatch(/creatorId: profileId,[\s\S]{0,200}guild: \{ discordGuildId: guildId \}/);
    });
});

describe("S-1 ⑧ — autoCloseExpiredPolls : core interne borné, plus une server action", () => {
    it("n'est plus exporté par le fichier `\"use server\"` et vit dans un core interne", () => {
        const actions = readFileSync("src/server/actions/poll-actions.ts", "utf8");
        expect(actions).not.toContain("export async function autoCloseExpiredPolls");
        const core = readFileSync("src/server/polls/auto-close-core.ts", "utf8");
        expect(core).not.toContain('"use server"');
        const cron = readFileSync("src/app/api/cron/close-old-polls/route.ts", "utf8");
        expect(cron).toContain("@/server/polls/auto-close-core");
        expect(cron).not.toContain("@/server/actions/poll-actions");
    });

    it("borne la lecture à 200 et garde la garde d'état ACTIVE", async () => {
        expect(AUTO_CLOSE_POLLS_BATCH_SIZE).toBe(200);
        mockDb.poll.findMany.mockResolvedValue([
            { id: "poll-1", discordChannelId: "chan-1", discordMessageId: "msg-1" },
        ]);
        mockDb.poll.updateMany.mockResolvedValue({ count: 1 });

        const res = await autoCloseExpiredPolls();

        expect(res).toEqual({ closed: 1, deletedEmbeds: 1 });
        expect(mockDb.poll.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({ status: "ACTIVE" }),
                select: { id: true, discordChannelId: true, discordMessageId: true },
                take: 200,
            })
        );
        expect(mockDb.poll.updateMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({ status: "ACTIVE" }),
            })
        );
        expect(mockedDeleteChannelMessage).toHaveBeenCalledWith("chan-1", "msg-1");
    });
});

describe("S-1 ⑨ — route Discord : poll:vote et datepoll:vote vérifient module + permission", () => {
    const route = readFileSync("src/app/api/discord/interactions/route.ts", "utf8");

    it("les deux branches passent par la garde module + permission (resolvePollActor)", () => {
        const datepollStart = route.indexOf('} else if (prefix === "datepoll")');
        const dpollStart = route.indexOf('} else if (prefix === "dpoll")');
        const datepollBranch = route.slice(datepollStart, dpollStart);
        // Wrapper historique conservé pour le test existant, qui délègue à resolvePollActor.
        expect(datepollBranch).toContain("resolveActiveGuildProfile");
        const helperStart = route.indexOf("async function resolveActiveGuildProfile(");
        const helperEnd = route.indexOf("/**", helperStart);
        const helper = route.slice(helperStart, helperEnd);
        expect(helper).toContain("resolvePollActor");

        const pollStart = route.indexOf('} else if (prefix === "poll")');
        const djStart = route.indexOf('} else if (prefix === "dj")', pollStart);
        const pollBranch = route.slice(pollStart, djStart);
        expect(pollBranch).toContain("resolvePollActor");
        expect(pollBranch).toContain("processPollVoteCore");
        expect(pollBranch).toContain("userId: resolved.userId");
        expect(pollBranch).not.toContain("processPollVote(");
    });

    it("resolvePollActor exige le module polls et la permission community:access", () => {
        const fnStart = route.indexOf("async function resolvePollActor(");
        const fnEnd = route.indexOf("/**", fnStart);
        const fn = route.slice(fnStart, fnEnd);
        expect(fn).toContain('isModuleEnabled(discordGuildId, "polls")');
        expect(fn).toContain("internalCheckPermission");
        expect(fn).toContain("PERMISSION_IDS.COMMUNITY_ACCESS");
    });

    it("aucune trace de l'ancien contournement verifiedUserId", () => {
        expect(route).not.toContain("verifiedUserId");
        expect(readFileSync("src/server/actions/poll-actions.ts", "utf8")).not.toContain("verifiedUserId");
    });
});
