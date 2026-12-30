/**
 * Sondages — lot S-2 « bugs fonctionnels, performance et accessibilité de base ».
 *
 * 🛡️ Ce que ce test protège :
 * ① `getPolls` calcule `totalVotes` (compteur global + tri « Plus votés ») ;
 * ② la config publique Discord est transmise au créateur côté membre
 *    (plus d'appel `getPollSettings` réservé admin dans le navigateur) ;
 * ③ le bouton « Supprimer » reste réservé à l'admin (aligné sur `deletePoll`) ;
 * ④ `getPollParticipationFilters` indexe les membres Discord par Map (O(N)) ;
 * ⑤ l'éligibilité des sondages de dates est calculée en lot (pas de N+1) ;
 * ⑥ le polling micro est unique, espacé (30 s) et suspendu onglet caché ;
 * ⑦ accessibilité de base : aria-pressed/aria-expanded, progressbars, aria-live,
 *    en-tête de carte qui passe à la ligne à 390 px ;
 * ⑧ bornes de lecture et filtres serveur des archives.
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
    getDiscordRolesAction: vi.fn(),
}));
vi.mock("@/server/actions/module-actions", () => ({ isModuleEnabled: vi.fn() }));
vi.mock("@/server/actions/audit-actions", () => ({ createAuditLog: vi.fn() }));
vi.mock("@/server/actions/notification-actions", () => ({ createNotification: vi.fn() }));
vi.mock("@/server/guards", () => ({ requireGuildConfigAccess: vi.fn() }));
vi.mock("@/server/guild-id", () => ({ getInternalGuildId: vi.fn() }));
vi.mock("@/server/discord", () => ({
    deleteChannelMessage: vi.fn(),
    validateChannelBelongsToGuild: vi.fn(),
    listGuildMembers: vi.fn(),
    fetchGuildRoles: vi.fn(),
    createThreadFromMessage: vi.fn(),
    fetchChannel: vi.fn(),
    sendChannelMessage: vi.fn(),
    updateChannelMessage: vi.fn(),
}));
vi.mock("@/server/polls/publish", () => ({
    publishPollToDiscord: vi.fn(),
    publishPollResultToDiscord: vi.fn(),
    getProgressBar: vi.fn(),
    POLL_NUMBER_EMOJIS: [],
}));
vi.mock("@/server/polls/poll-vote-core", () => ({ processPollVoteCore: vi.fn() }));

const { mockDb } = vi.hoisted(() => ({
    mockDb: {
        guildConfig: { findUnique: vi.fn(), findUniqueOrThrow: vi.fn(), update: vi.fn() },
        userProfile: { findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn() },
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
        account: { findMany: vi.fn() },
        postDatePoll: { findUnique: vi.fn(), findMany: vi.fn(), findFirst: vi.fn() },
        eventParticipant: { findUnique: vi.fn() },
        djSearchParticipant: { findMany: vi.fn() },
        dreamRunMember: { findUnique: vi.fn() },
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
import { checkGuildPermission, getUserContext } from "@/server/actions/user-actions";
import { isModuleEnabled } from "@/server/actions/module-actions";
import { getInternalGuildId } from "@/server/guild-id";
import { listGuildMembers, fetchGuildRoles } from "@/server/discord";
import { getPolls, getPollParticipationFilters } from "@/server/actions/poll-actions";
import { getPostDatePollViewerEligibilities } from "@/server/polls/post-date-poll-service";

const mockedAuth = auth as unknown as ReturnType<typeof vi.fn>;
const mockedCheckGuildPermission = checkGuildPermission as unknown as ReturnType<typeof vi.fn>;
const mockedCtx = getUserContext as unknown as ReturnType<typeof vi.fn>;
const mockedModuleEnabled = isModuleEnabled as unknown as ReturnType<typeof vi.fn>;
const mockedInternalGuildId = getInternalGuildId as unknown as ReturnType<typeof vi.fn>;
const mockedListGuildMembers = listGuildMembers as unknown as ReturnType<typeof vi.fn>;
const mockedFetchGuildRoles = fetchGuildRoles as unknown as ReturnType<typeof vi.fn>;

const codeOnly = (path: string) =>
    readFileSync(path, "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/(^|[^:])\/\/[^\n]*/g, "$1");

const POLL_ACTIONS = "src/server/actions/poll-actions.ts";
const POLL_CREATOR = "src/components/sondages/poll-creator.tsx";
const POLL_LIST = "src/components/sondages/poll-list.tsx";
const POLL_CARD = "src/components/sondages/poll-card.tsx";
const POLL_DETAIL = "src/components/sondages/poll-detail.tsx";
const SONDAGES_PAGE = "src/app/dashboard/[guildId]/sondages/page.tsx";
const SONDAGES_DETAIL_PAGE = "src/app/dashboard/[guildId]/sondages/[pollId]/page.tsx";
const ARCHIVES_PAGE = "src/app/dashboard/[guildId]/sondages/archives/page.tsx";
const POLL_HOOK = "src/hooks/use-micro-status-polling.ts";
const POST_DATE_ACTIONS = "src/server/actions/post-date-poll-actions.ts";

beforeEach(() => {
    vi.clearAllMocks();
    mockedAuth.mockResolvedValue({ user: { id: "user-web" } });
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
    mockedInternalGuildId.mockResolvedValue("guild-internal-1");
    mockDb.$transaction.mockImplementation(async (arg: any) =>
        typeof arg === "function" ? arg(mockDb) : Promise.all(arg)
    );
    mockDb.guildConfig.findUnique.mockResolvedValue({ id: "guild-internal-1", rolesMapping: null });
    mockDb.poll.findMany.mockResolvedValue([]);
    mockDb.poll.updateMany.mockResolvedValue({ count: 0 });
});

describe("S-2 ① — getPolls calcule totalVotes et borne la lecture", () => {
    it("additionne les votes des options et applique les filtres serveur + take", async () => {
        const polls = [
            {
                id: "poll-a",
                options: [
                    { id: "o1", _count: { votes: 4 } },
                    { id: "o2", _count: { votes: 2 } },
                ],
            },
            {
                id: "poll-b",
                options: [{ id: "o3", _count: { votes: 1 } }],
            },
        ];
        // 1er findMany = clôture paresseuse (aucune cible), 2e = liste.
        mockDb.poll.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce(polls);

        const res = await getPolls("discord-guild-1", { statuses: ["CLOSED", "CANCELLED"] });

        expect(res.success).toBe(true);
        const data = res.data as Array<{ id: string; totalVotes: number }>;
        expect(data.map((p) => [p.id, p.totalVotes])).toEqual([
            ["poll-a", 6],
            ["poll-b", 1],
        ]);
        expect(mockDb.poll.findMany).toHaveBeenLastCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({ status: { in: ["CLOSED", "CANCELLED"] } }),
                take: expect.any(Number),
            })
        );
    });

    it("le tri « Plus votés » de la liste consomme totalVotes", () => {
        const list = codeOnly(POLL_LIST);
        expect(list).toContain("case \"most_votes\":");
        expect(list).toContain("(b.totalVotes ?? 0) - (a.totalVotes ?? 0)");
        const actions = codeOnly(POLL_ACTIONS);
        expect(actions).toContain("totalVotes: (poll.options ?? []).reduce(");
    });

    it("les archives demandent le filtre serveur au lieu de tout charger", () => {
        const archives = codeOnly(ARCHIVES_PAGE);
        expect(archives).toMatch(/getPolls\(guildId,\s*\{\s*statuses:\s*\[\s*"CLOSED",\s*"CANCELLED"\s*\]\s*\}\)/);
    });

    it("getPoll borne les votants, les membres actifs et les votes distincts", () => {
        const actions = readFileSync(POLL_ACTIONS, "utf8");
        expect(actions).toContain("take: POLL_OPTION_VOTES_LIMIT");
        expect(actions).toContain("take: POLL_ACTIVE_MEMBERS_LIMIT");
        expect(actions).toContain("take: POLL_VOTERS_LIMIT");
    });
});

describe("S-2 ② — config publique transmise au créateur côté membre", () => {
    it("la page passe initialPollSettings au PollCreator (publique côté membre, complète côté admin)", () => {
        const page = codeOnly(SONDAGES_PAGE);
        expect(page).toContain("getPollPublicConfig");
        expect(page).toContain("initialPollSettings={initialPollSettings}");
        const detailPage = codeOnly(SONDAGES_DETAIL_PAGE);
        expect(detailPage).toContain("getPollPublicConfig");
        expect(detailPage).toMatch(/user\.isAdmin\s*\?\s*await getPollSettings\(guildId\)\s*:\s*await getPollPublicConfig\(guildId\)/);
        expect(detailPage).toContain("initialPollSettings={initialPollSettings}");
    });

    it("PollCreator reçoit la config et ne réserve getPollSettings qu'à l'admin", () => {
        const creator = codeOnly(POLL_CREATOR);
        expect(creator).toContain("initialPollSettings?:");
        expect(creator).toContain("getPollPublicConfig");
        expect(creator).toMatch(/isAdminUser\s*\?\s*await getPollSettings\(guildId\)\s*:\s*await getPollPublicConfig\(guildId\)/);
        // Plus d'appel caché dans refreshMicroStatus ni dans un Promise.all systématique.
        expect(creator).not.toContain('import("@/server/actions/poll-actions").then(m => m.getPollSettings(guildId))');
    });
});

describe("S-2 ③ — bouton Supprimer réservé à l'admin", () => {
    it("n'affiche le bouton et la confirmation que derrière isAdmin", () => {
        const detail = codeOnly(POLL_DETAIL);
        const deleteButtonIndex = detail.indexOf("<Trash2");
        expect(deleteButtonIndex).toBeGreaterThan(-1);
        const beforeButton = detail.slice(0, deleteButtonIndex);
        expect(beforeButton).toMatch(/\{isAdmin && \(\s*<Button[\s\S]{0,400}$/);
        // La confirmation de suppression est elle aussi conditionnée à l'admin.
        const deleteDialogIndex = detail.indexOf("Suppression définitive");
        expect(deleteDialogIndex).toBeGreaterThan(deleteButtonIndex);
        expect(detail.slice(deleteButtonIndex, deleteDialogIndex)).toContain("{isAdmin && (");
        // La garde serveur reste SYSTEM_CONFIG.
        expect(codeOnly(POLL_ACTIONS)).toMatch(/export async function deletePoll[\s\S]{0,500}PERMISSIONS\.SYSTEM_CONFIG/);
    });
});

describe("S-2 ④ — getPollParticipationFilters indexe les membres Discord par Map", () => {
    it("associe les rôles même avec des doublons Discord, sans find linéaire", async () => {
        mockDb.guildConfig.findUnique.mockResolvedValue({ id: "guild-internal-1", rolesMapping: null });
        mockDb.userProfile.findMany.mockResolvedValue([
            { id: "p1", userId: "u1" },
            { id: "p2", userId: "u2" },
        ]);
        mockDb.account.findMany.mockResolvedValue([
            { userId: "u1", providerAccountId: "d1" },
            { userId: "u2", providerAccountId: "d2" },
        ]);
        mockedListGuildMembers.mockResolvedValue([
            { user: { id: "d1" }, roles: ["r1", "discord-guild-1"] },
            { user: { id: "d1" }, roles: ["r1", "discord-guild-1"] },
            { user: { id: "d2" }, roles: ["r2"] },
        ]);
        mockedFetchGuildRoles.mockResolvedValue([
            { id: "r1", name: "Rôle 1", color: 0, position: 2 },
            { id: "r2", name: "Rôle 2", color: 0, position: 1 },
        ]);

        const res = await getPollParticipationFilters("discord-guild-1");

        expect(res.success).toBe(true);
        expect(res.data?.rolesByProfileId).toEqual({ p1: ["r1"], p2: ["r2"] });
        const source = codeOnly(POLL_ACTIONS);
        const fn = source.slice(source.indexOf("export async function getPollParticipationFilters"));
        expect(fn).toContain("new Map<");
        expect(fn).not.toMatch(/discordMembers\.find\(/);
    });
});

describe("S-2 ⑤ — éligibilité des sondages de dates calculée en lot (pas de N+1)", () => {
    const eventPoll = (id: string) => ({
        id,
        guildId: "guild-internal-1",
        eventId: "event-1",
        dungeonIndex: null,
        guild: { discordGuildId: "discord-guild-1" },
        event: {
            id: "event-1",
            title: "Raid",
            type: "RAID_OFFICIAL",
            creatorId: "u-other",
            status: "OPEN",
            startDate: null,
            endDate: null,
            discordChannelId: null,
            discordMessageId: null,
        },
        djPost: null,
        dreamRun: null,
    });

    it("lit le profil et la participation une seule fois pour plusieurs sondages de la même source", async () => {
        mockDb.userProfile.findFirst.mockResolvedValue({ id: "p-1", userId: "u-1" });
        mockDb.eventParticipant.findUnique.mockResolvedValue({ status: "REGISTERED" });

        const result = await getPostDatePollViewerEligibilities(
            [eventPoll("poll-1"), eventPoll("poll-2"), eventPoll("poll-3")],
            "p-1"
        );

        expect(result.size).toBe(3);
        expect([...result.values()].every((entry) => entry.eligible)).toBe(true);
        expect(mockDb.userProfile.findFirst).toHaveBeenCalledTimes(1);
        expect(mockDb.eventParticipant.findUnique).toHaveBeenCalledTimes(1);
        expect(mockDb.postDatePoll.findUnique).not.toHaveBeenCalled();
    });

    it("l'action passe par le calcul groupé, plus par un appel par ligne", () => {
        const actions = codeOnly(POST_DATE_ACTIONS);
        expect(actions).toContain("getPostDatePollViewerEligibilities(rows, ctx.profileId)");
        expect(actions).not.toContain("getPostDatePollViewerEligibility(row.id");
    });
});

describe("S-2 ⑥ — polling micro unique, espacé et suspendu onglet caché", () => {
    it("le hook utilise 30 s et document.visibilityState", () => {
        const hook = codeOnly(POLL_HOOK);
        expect(hook).toContain("MICRO_STATUS_POLL_INTERVAL_MS = 30_000");
        expect(hook).toContain('document.visibilityState !== "visible"');
        expect(hook).toContain('document.addEventListener("visibilitychange"');
        expect(hook).toContain("setInterval(tick, MICRO_STATUS_POLL_INTERVAL_MS)");
    });

    it("PollList est le seul poller ; PollCreator rafraîchit à l'ouverture/après action", () => {
        const list = codeOnly(POLL_LIST);
        expect(list).toContain("useMicroStatusPolling(guildId, refreshMicroStatus)");
        expect(list).not.toContain("setInterval(refreshMicroStatus");
        expect(list).not.toContain("10000");
        const creator = codeOnly(POLL_CREATOR);
        expect(creator).not.toContain("setInterval");
        expect(creator).toContain("if (open)");
        expect(creator).toContain("refreshMicroStatus();");
    });
});

describe("S-2 ⑦ — accessibilité de base et pas de refresh complet après vote", () => {
    it("filtres statut/tri avec aria-pressed et aria-expanded", () => {
        const list = codeOnly(POLL_LIST);
        expect(list).toContain("aria-pressed={statusFilter === \"ACTIVE\"}");
        expect(list).toContain("aria-pressed={statusFilter === f.value}");
        expect(list).toContain("aria-pressed={categoryFilter === f.value}");
        expect(list).toContain("aria-pressed={sortKey === opt.value}");
        expect(list).toContain("aria-expanded={showSort}");
        expect(list).toContain("aria-expanded={showFilters}");
    });

    it("carte : en-tête qui passe à la ligne et barres de progression accessibles", () => {
        const card = codeOnly(POLL_CARD);
        expect(card).toMatch(/flex-wrap items-center justify-between/);
        expect(card).toContain('role="progressbar"');
        expect(card).toContain("aria-valuenow={Math.round(percent)}");
        const detail = codeOnly(POLL_DETAIL);
        expect(detail).toContain('role="progressbar"');
        expect(detail).toContain("aria-valuenow={Math.round(percent)}");
        expect(detail).toContain('aria-live="polite"');
    });

    it("le vote optimiste ne déclenche plus de router.refresh complet", () => {
        const detail = codeOnly(POLL_DETAIL);
        const start = detail.indexOf("const handleVote");
        const end = detail.indexOf("const handleClose");
        expect(start).toBeGreaterThan(-1);
        expect(end).toBeGreaterThan(start);
        expect(detail.slice(start, end)).not.toContain("router.refresh()");
    });
});
