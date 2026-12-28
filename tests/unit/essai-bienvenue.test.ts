/**
 * Période d'essai (checklist) & modèle de bienvenue Discord.
 *
 * Gardes : règles pures (progression, snapshot, placeholders, whitelist), migration
 * additive + modèles Prisma, actions gardées staff avant DB, UI (onglets admin/membres,
 * fiche membre, profil, réglages Bienvenue).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync } from "node:fs";

const { mockDb, mockGetUserContext, mockRateLimit, mockDiscord, mockSetMemberTrialState } = vi.hoisted(() => ({
    mockRateLimit: vi.fn(),
    mockDiscord: {
        sendChannelMessage: vi.fn(),
        createForumPost: vi.fn(),
        fetchGuildRoles: vi.fn(),
        validateChannelBelongsToGuild: vi.fn(),
    },
    mockSetMemberTrialState: vi.fn(),
    mockDb: {
        guildConfig: { findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
        trialChecklistTemplate: { findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
        trialChecklistTemplateItem: { deleteMany: vi.fn(), createMany: vi.fn() },
        memberTrialChecklist: { findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
        memberTrialChecklistItem: { findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn() },
        dungeon: { findMany: vi.fn() },
        titan: { findMany: vi.fn() },
        userProfile: { findFirst: vi.fn(), updateMany: vi.fn() },
        memberRegistryEntry: { findFirst: vi.fn(), upsert: vi.fn() },
        account: { findFirst: vi.fn() },
        $transaction: vi.fn(),
    },
    mockGetUserContext: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ db: mockDb }));
vi.mock("@/lib/ratelimit", () => ({ rateLimit: mockRateLimit }));
vi.mock("@/server/actions/user-actions", () => ({
    getUserContext: mockGetUserContext,
    invalidateGuildCache: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/server/discord", () => mockDiscord);
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/auth", () => ({ auth: vi.fn().mockResolvedValue({ user: { id: "user-staff" } }) }));
vi.mock("@/server/actions/member-lifecycle-actions", () => ({ setMemberTrialState: mockSetMemberTrialState }));

import {
    buildTrialSnapshot,
    buildWelcomeMentionLine,
    clearTrialTargetFields,
    fillWelcomeTemplate,
    filterAllowedPingRoleIds,
    formatTrialCheckedCount,
    insertWelcomeTemplateField,
    isTrialCriterionKind,
    reorderTrialItems,
    splitWelcomePreviewParts,
    summarizeTrialProgress,
    TRIAL_CRITERION_KINDS,
    TRIAL_TEMPLATE_PRESETS,
    WELCOME_TEMPLATE_FIELDS,
} from "@/lib/trial-checklist";
import {
    countMembersToWelcome,
    DEFAULT_ROSTER_FILTERS,
    matchesRosterFilters,
    type RosterRow,
} from "@/lib/member-roster";
import {
    getTrialTemplates,
    getTrialChecklistForProfile,
    toggleMemberTrialItem,
} from "@/server/actions/trial-checklist-actions";
import {
    saveWelcomeTemplate,
    sendWelcomeEmbed,
    updateWelcomeSettingsAdmin,
} from "@/server/actions/welcome-actions";

const read = (path: string) => readFileSync(path, "utf8");
const codeOnly = (path: string) =>
    read(path)
        .replace(/(^|[^:])\/\/[^\n]*/g, "$1")
        .replace(/\/\*[\s\S]*?\*\//g, "");

const STAFF = {
    isAuthenticated: true,
    isMember: true,
    isAdmin: true,
    isSuperAdmin: false,
    canManageMembers: true,
    id: "user-staff",
    name: "Staff",
    profileId: "profile-staff",
};
const MEMBER = {
    ...STAFF,
    isAdmin: false,
    canManageMembers: false,
    id: "user-member",
    profileId: "profile-member",
};

beforeEach(() => {
    vi.clearAllMocks();
    mockGetUserContext.mockResolvedValue(STAFF);
    mockRateLimit.mockResolvedValue({ success: true });
    mockDiscord.fetchGuildRoles.mockResolvedValue([{ id: "123456789", name: "Staff" }]);
    mockDiscord.sendChannelMessage.mockResolvedValue("msg-1");
    mockDiscord.createForumPost.mockResolvedValue({ id: "thread-1" });
    mockDiscord.validateChannelBelongsToGuild.mockResolvedValue(true);
    mockSetMemberTrialState.mockResolvedValue({ success: true });
});

describe("essai — règles pures", () => {
    it("expose tous les types de critères demandés (donjon, boss, succès, activité, stuff, libre, règlement)", () => {
        const ids = TRIAL_CRITERION_KINDS.map((k) => k.id);
        for (const expected of ["DUNGEON", "BOSS", "SUCCESS", "QUEST", "PROFILE", "AVAILABILITY", "EVENT", "VOICE", "LEVEL", "CUSTOM", "RULES"]) {
            expect(ids).toContain(expected);
        }
        expect(isTrialCriterionKind("DUNGEON")).toBe(true);
        expect(isTrialCriterionKind("HACK")).toBe(false);
    });

    it("calcule la progression : seuls les obligatoires bloquent la validation", () => {
        expect(summarizeTrialProgress([])).toMatchObject({ total: 0, required: 0, allRequiredChecked: false, percent: 0 });
        const progress = summarizeTrialProgress([
            { required: true, checked: true },
            { required: true, checked: false },
            { required: false, checked: false },
        ]);
        expect(progress).toMatchObject({ total: 3, required: 2, checked: 1, requiredChecked: 1, allRequiredChecked: false, percent: 33 });
        expect(
            summarizeTrialProgress([
                { required: true, checked: true },
                { required: false, checked: false },
            ]).allRequiredChecked,
        ).toBe(true);
    });

    it("copie un modèle en snapshot borné et normalisé", () => {
        const snap = buildTrialSnapshot([
            { kind: "DUNGEON", label: "  Donjon X  ", description: "  desc ", required: true, targetId: "d1", targetName: "Donjon X", targetImageUrl: "/x.webp", targetMeta: null },
            { kind: "INCONNU" as never, label: "Libre", description: null, required: false, targetId: null, targetName: null, targetImageUrl: null, targetMeta: null },
        ]);
        expect(snap).toHaveLength(2);
        expect(snap[0]).toMatchObject({ order: 0, kind: "DUNGEON", label: "Donjon X", description: "desc", required: true, targetId: "d1" });
        expect(snap[1]).toMatchObject({ order: 1, kind: "CUSTOM", required: false });
    });

    it("propose des presets multi-guildes (chill, pvm, pvp, rp) avec durée par défaut", () => {
        expect(TRIAL_TEMPLATE_PRESETS.map((p) => p.id)).toEqual(["chill", "pvm", "pvp", "rp"]);
        for (const preset of TRIAL_TEMPLATE_PRESETS) {
            expect(preset.durationDays).toBeGreaterThanOrEqual(7);
            expect(preset.items.length).toBeGreaterThanOrEqual(2);
        }
    });

    it("réordonne les critères sans muter la liste d'origine et respecte les bornes", () => {
        const list = ["a", "b", "c"];
        expect(reorderTrialItems(list, 0, "up")).toEqual(["a", "b", "c"]);
        expect(reorderTrialItems(list, 2, "down")).toEqual(["a", "b", "c"]);
        expect(reorderTrialItems(list, 1, "up")).toEqual(["b", "a", "c"]);
        expect(reorderTrialItems(list, 1, "down")).toEqual(["a", "c", "b"]);
        expect(list).toEqual(["a", "b", "c"]);
    });

    it("accorde correctement le compteur de critères cochés", () => {
        expect(formatTrialCheckedCount(0, 2)).toBe("0/2 critère coché");
        expect(formatTrialCheckedCount(1, 2)).toBe("1/2 critère coché");
        expect(formatTrialCheckedCount(2, 2)).toBe("2/2 critères cochés");
    });
});

describe("bienvenue — placeholders et whitelist", () => {
    it("remplit les placeholders et borne la sortie", () => {
        const out = fillWelcomeTemplate(
            "Bienvenue {member} ({pseudo}) chez {guild} ! Classe {classe}, niv. {niveau}, {succes} succès sur {serveur}.",
            { memberMention: "<@123>", memberName: "Wylan", guild: "STELLIUM", classe: "Iop", niveau: "200", succes: "8 000", serveur: "Dracorinos" },
        );
        expect(out).toContain("<@123>");
        expect(out).toContain("Wylan");
        expect(out).toContain("STELLIUM");
        expect(out).toContain("Iop");
        expect(out).toContain("Dracorinos");
        expect(fillWelcomeTemplate("x".repeat(5000), {
            memberMention: "", memberName: "", guild: "", classe: "", niveau: "", succes: "", serveur: "",
        }).length).toBe(3000);
    });

    it("filtre les pings sur la whitelist et construit la ligne de mention", () => {
        expect(filterAllowedPingRoleIds(["r1", "r2", "r3", "r1"], ["r1", "r3"])).toEqual(["r1", "r3"]);
        expect(filterAllowedPingRoleIds(["r2"], [])).toEqual([]);
        expect(buildWelcomeMentionLine(["123456789", "pas-un-id", "987654321"])).toBe("<@&123456789> <@&987654321>");
    });

    it("insère un champ en choix direct au curseur (ou en remplaçant la sélection) et reste borné", () => {
        expect(WELCOME_TEMPLATE_FIELDS.map((field) => field.token)).toEqual(
            expect.arrayContaining(["{member}", "{pseudo}", "{guild}", "{classe}", "{niveau}", "{succes}", "{serveur}"]),
        );
        expect(insertWelcomeTemplateField("Bonjour  !", "{pseudo}", 8, 8)).toEqual({
            value: "Bonjour {pseudo} !",
            cursor: 16,
        });
        expect(insertWelcomeTemplateField("Salut X !", "{member}", 6, 7).value).toBe("Salut {member} !");
        const full = "x".repeat(115);
        const bounded = insertWelcomeTemplateField(full, "{serveur}", 115, 115, 120);
        // Refus propre : le texte et le jeton ne sont jamais tronqués au milieu.
        expect(bounded.value).toBe(full);
        expect(bounded.cursor).toBe(115);
        expect(insertWelcomeTemplateField("abc", "{member}", 3, 3, 11).value).toBe("abc{member}");
    });

    it("efface une cible de modèle d'essai sans laisser de libellé auto périmé", () => {
        expect(clearTrialTargetFields()).toEqual({
            targetId: null,
            targetName: null,
            targetImageUrl: null,
            label: "",
            description: "",
        });
        const manager = codeOnly("src/components/admin/members/trial-template-manager.tsx");
        expect(manager.match(/clearTrialTargetFields\(\)/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
    });

    it("n'interprète ni les motifs $ ni les placeholders contenus dans un pseudo", () => {
        const out = fillWelcomeTemplate("{pseudo} chez {guild}", {
            memberMention: "<@123456789012345678>",
            memberName: "{guild} $& $$",
            guild: "STELLIUM",
            classe: "Iop",
            niveau: "200",
            succes: "10",
            serveur: "Dracorinos",
        });
        expect(out).toBe("{guild} $& $$ chez STELLIUM");
    });
});

describe("essai — actions gardées et persistance", () => {
    it("refuse un membre non staff avant toute lecture DB", async () => {
        mockGetUserContext.mockResolvedValue(MEMBER);
        const res = await getTrialTemplates("123456789012345678");
        expect(res.success).toBe(false);
        expect(mockDb.guildConfig.findUnique).not.toHaveBeenCalled();
        expect(mockDb.trialChecklistTemplate.findMany).not.toHaveBeenCalled();
    });

    it("la vue fiche membre exige l'appartenance et ne fuite jamais les notes staff pour un membre", async () => {
        mockGetUserContext.mockResolvedValue({ ...MEMBER, canViewRoster: true });
        mockDb.guildConfig.findUnique.mockResolvedValue({ id: "guild-cuid" });
        mockDb.memberTrialChecklist.findFirst.mockResolvedValue({
            id: "chk1",
            templateName: "Modèle",
            autoValidate: false,
            assignedAt: new Date("2026-12-20T00:00:00Z"),
            completedAt: null,
            validatedAt: null,
            items: [
                {
                    id: "it1",
                    order: 0,
                    kind: "RULES",
                    label: "Lire le règlement",
                    description: null,
                    required: true,
                    targetId: null,
                    targetName: null,
                    targetImageUrl: null,
                    checked: true,
                    checkedAt: new Date("2026-12-21T00:00:00Z"),
                    checkedByName: "Staff",
                    note: "Note privée staff",
                },
            ],
        });
        const res = await getTrialChecklistForProfile("123456789012345678", "profile-x");
        expect(res.success).toBe(true);
        expect(res.data?.items[0]).toMatchObject({ label: "Lire le règlement", checked: true });
        expect(res.data?.items[0].note).toBeNull();
    });
});

describe("bienvenue — actions gardées, whitelist et fail-closed", () => {
    const GUILD_ID = "123456789012345678";
    const WELCOME_CONFIG = {
        id: "guild-cuid",
        name: "STELLIUM",
        welcomeNotifyChannelId: "111111111111111111",
        welcomeChannelType: "text",
        welcomePingRoleIds: ["123456789"],
        presentationBannerUrl: null,
        dofusServerName: "Dracorinos",
        presentationServer: null,
    };
    const MEMBER_PROFILE = {
        pseudoDofus: "Wylan",
        discordNickname: "Wylan",
        classe: "iop",
        dofusLevel: 200,
        successPoints: 5000,
        achievementPoints: 0,
        user: {
            name: "Wylan",
            image: "https://cdn/x.png",
            accounts: [{ providerAccountId: "123456789012345678" }],
        },
    };

    beforeEach(() => {
        mockDb.guildConfig.findUnique.mockResolvedValue(WELCOME_CONFIG);
        mockDb.userProfile.findFirst.mockResolvedValue(MEMBER_PROFILE);
        mockDb.userProfile.updateMany.mockResolvedValue({ count: 1 });
        mockDb.memberRegistryEntry.upsert.mockResolvedValue({});
        mockDb.guildConfig.updateMany.mockResolvedValue({ count: 1 });
        mockDb.guildConfig.update.mockResolvedValue({});
    });

    it("refuse l'envoi à un non-staff avant toute lecture DB", async () => {
        mockGetUserContext.mockResolvedValue(MEMBER);
        const res = await sendWelcomeEmbed(GUILD_ID, {});
        expect(res.success).toBe(false);
        expect(mockDb.guildConfig.findUnique).not.toHaveBeenCalled();
        expect(mockDiscord.sendChannelMessage).not.toHaveBeenCalled();
    });

    it("n'envoie que les rôles whitelistés et remplit les placeholders", async () => {
        const res = await sendWelcomeEmbed(GUILD_ID, {
            member: { profileId: "profile-x" },
            title: "Bienvenue {pseudo}",
            description: "Salut {member} ({classe} niv. {niveau}, {succes} succès) chez {guild}",
            roleIds: ["123456789", "999999999"],
        });
        expect(res.success).toBe(true);
        expect(mockDiscord.sendChannelMessage).toHaveBeenCalledTimes(1);
        const [channelId, , options] = mockDiscord.sendChannelMessage.mock.calls[0] as [
            string,
            string,
            { mentionContent: string; embedTitle: string; embedDescription: string },
        ];
        expect(channelId).toBe("111111111111111111");
        expect(options.mentionContent).toBe("<@&123456789> <@123456789012345678>");
        expect(options.mentionContent).not.toContain("999999999");
        expect(options.embedTitle).toBe("Bienvenue Wylan");
        expect(options.embedDescription).toBe("Salut <@123456789012345678> (Iop niv. 200, 5\u202f000 succès) chez STELLIUM");
        const embedOptions = mockDiscord.sendChannelMessage.mock.calls[0][2] as {
            embedAuthor?: { name: string; iconUrl?: string };
            embedThumbnail?: string;
        };
        expect(embedOptions.embedAuthor).toMatchObject({ name: "Wylan", iconUrl: "https://cdn/x.png" });
        expect(embedOptions.embedThumbnail).toContain("/assets/dofus/classes/8.png");
    });

    it("publie dans un forum quand le salon est configuré en forum", async () => {
        mockDb.guildConfig.findUnique.mockResolvedValue({ ...WELCOME_CONFIG, welcomeChannelType: "forum" });
        const res = await sendWelcomeEmbed(GUILD_ID, {
            member: { profileId: "profile-x" },
            title: "Bienvenue {pseudo}",
            description: "Salut {member}",
        });
        expect(res.success).toBe(true);
        expect(mockDiscord.createForumPost).toHaveBeenCalledTimes(1);
        expect(mockDiscord.sendChannelMessage).not.toHaveBeenCalled();
    });

    it("refuse d'effacer la whitelist si Discord ne fournit pas les rôles (fail-closed)", async () => {
        mockDiscord.fetchGuildRoles.mockRejectedValue(new Error("Discord down"));
        const res = await updateWelcomeSettingsAdmin(GUILD_ID, {
            enabled: true,
            dashboardEnabled: true,
            discordEnabled: true,
            channelId: "111111111111111111",
            channelType: "text",
            pingRoleIds: ["123456789"],
        });
        expect(res.success).toBe(false);
        expect(mockDb.guildConfig.update).not.toHaveBeenCalled();
    });

    it("filtre les rôles sur ceux réellement présents côté Discord", async () => {
        const res = await updateWelcomeSettingsAdmin(GUILD_ID, {
            enabled: true,
            dashboardEnabled: true,
            discordEnabled: true,
            channelId: "111111111111111111",
            channelType: "text",
            pingRoleIds: ["123456789", "999999999"],
        });
        expect(res.success).toBe(true);
        expect(mockDb.guildConfig.update).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({ welcomePingRoleIds: ["123456789"] }),
            }),
        );
    });

    it("enregistre le modèle manuel dans son champ dédié sans écraser l'accueil automatique", async () => {
        const res = await saveWelcomeTemplate(GUILD_ID, { title: "Titre {pseudo}", description: "Description test" });
        expect(res.success).toBe(true);
        const call = mockDb.guildConfig.updateMany.mock.calls[0][0] as { data: Record<string, unknown> };
        expect(call.data.welcomeEmbedDescription).toBe("Description test");
        expect(call.data.welcomeEmbedTitle).toBe("Titre {pseudo}");
        expect(call.data).not.toHaveProperty("welcomeDiscordMessageTemplate");
    });

    it("formate un niveau Oméga (>200) avec Ω dans l'embed et persiste la traçabilité d'envoi", async () => {
        mockDb.userProfile.findFirst.mockResolvedValue({ ...MEMBER_PROFILE, dofusLevel: 223 });
        const res = await sendWelcomeEmbed(GUILD_ID, {
            member: { profileId: "profile-x" },
            title: "Bienvenue {pseudo}",
            description: "Salut {member} ({niveau})",
            personalNote: "Ravi de t'avoir parmi nous !",
            roleIds: ["123456789"],
        });
        expect(res.success).toBe(true);
        const options = mockDiscord.sendChannelMessage.mock.calls[0][2] as { embedDescription: string };
        expect(options.embedDescription).toContain("Ω 23");
        expect(options.embedDescription).not.toContain("223");
        expect(options.embedDescription).toContain("Ravi de t'avoir parmi nous !");
        expect(mockDb.userProfile.updateMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { id: "profile-x", guildId: "guild-cuid" },
                data: expect.objectContaining({
                    welcomeSentAt: expect.any(Date),
                    welcomeSentByName: "Staff",
                }),
            }),
        );
    });

    it("n'enregistre pas welcomeSentAt si Discord refuse l'envoi", async () => {
        mockDiscord.sendChannelMessage.mockResolvedValue(null);
        const res = await sendWelcomeEmbed(GUILD_ID, {
            member: { profileId: "profile-x" },
            title: "Bienvenue {pseudo}",
            description: "Salut {member}",
        });
        expect(res.success).toBe(false);
        expect(mockDb.userProfile.updateMany).not.toHaveBeenCalled();
    });

    it("rend les mentions <@id> en puces lisibles dans la prévisualisation (jamais de snowflake brut)", () => {
        const parts = splitWelcomePreviewParts("Salut <@123456789012345678> (Wylan) !", "Wylan");
        expect(parts).toEqual([
            { kind: "text", text: "Salut " },
            { kind: "mention", text: "@Wylan" },
            { kind: "text", text: " (Wylan) !" },
        ]);
    });

    it("filtre la liste des membres sur « À accueillir » (actifs ou hors dashboard sans welcomeSentAt)", () => {
        const base: RosterRow = {
            key: "profile:p1",
            profileId: "p1",
            discordId: "123456789012345678",
            userId: "u1",
            displayName: "Wylan",
            username: null,
            avatar: null,
            status: "ACTIVE",
            dashboard: true,
            roles: [],
            joinedAt: null,
            seniorityDays: 2,
            pseudoDofus: "Wylan",
            discordNickname: null,
            ankamaId: null,
            trial: null,
            recruiter: null,
            mules: [],
            comments: [],
            vacationStart: null,
            vacationEnd: null,
            welcomeSentAt: null,
            welcomeSentByName: null,
        };
        const welcomed: RosterRow = { ...base, key: "profile:p2", profileId: "p2", welcomeSentAt: "2026-12-27T10:00:00.000Z" };
        const banned: RosterRow = { ...base, key: "profile:p3", profileId: "p3", status: "BANNED" };
        const discordOnly: RosterRow = { ...base, key: "discord:d1", profileId: null, userId: null, dashboard: false, status: null };
        expect(countMembersToWelcome([base, welcomed, banned, discordOnly])).toBe(2);
        expect(matchesRosterFilters(base, { ...DEFAULT_ROSTER_FILTERS, welcome: "TO_WELCOME" })).toBe(true);
        expect(matchesRosterFilters(welcomed, { ...DEFAULT_ROSTER_FILTERS, welcome: "TO_WELCOME" })).toBe(false);
        expect(matchesRosterFilters(banned, { ...DEFAULT_ROSTER_FILTERS, welcome: "TO_WELCOME" })).toBe(false);
        expect(matchesRosterFilters(discordOnly, { ...DEFAULT_ROSTER_FILTERS, welcome: "TO_WELCOME" })).toBe(true);
    });

    it("sépare réglage (onglet Bienvenue) et envoi réel (bouton Accueillir sur Discord dans la fiche membre)", () => {
        const composer = codeOnly("src/components/admin/members/welcome-embed-composer.tsx");
        expect(composer).not.toContain("sendWelcomeEmbed");
        expect(composer).not.toContain("Envoyer l'embed");
        const dialog = codeOnly("src/components/admin/members/member-detail-dialog.tsx");
        expect(dialog).toContain("MemberWelcomeDialog");
        expect(dialog).toContain("Accueillir sur Discord");
        const welcomeModal = codeOnly("src/components/admin/members/member-welcome-dialog.tsx");
        expect(welcomeModal).toContain("sendWelcomeEmbed");
        expect(welcomeModal).toContain("splitWelcomePreviewParts");
        expect(welcomeModal).toContain("personalNote");
        const roster = codeOnly("src/components/admin/members/member-roster-list.tsx");
        expect(roster).toContain("À accueillir");
    });
});

describe("essai — coche, note et validation automatique", () => {
    const GUILD_ID = "123456789012345678";

    beforeEach(() => {
        mockDb.guildConfig.findUnique.mockResolvedValue({ id: "guild-cuid", discordGuildId: GUILD_ID });
        mockDb.memberTrialChecklist.update.mockResolvedValue({});
        mockDb.memberTrialChecklist.updateMany.mockResolvedValue({ count: 1 });
        mockDb.memberTrialChecklistItem.findMany.mockResolvedValue([{ required: true, checked: true }]);
    });

    it("une note seule ne réécrit pas la preuve de coche et ne relance pas la validation", async () => {
        const checkedAt = new Date("2026-12-20T10:00:00.000Z");
        mockDb.memberTrialChecklistItem.findFirst.mockResolvedValue({
            id: "it1",
            checklistId: "chk1",
            checked: true,
            checklist: {
                id: "chk1",
                profileId: "profile-x",
                discordId: null,
                autoValidate: true,
                validatedAt: null,
                completedAt: checkedAt,
            },
        });
        const res = await toggleMemberTrialItem(GUILD_ID, { itemId: "it1", checked: true, note: "Rien à redire" });
        expect(res.success).toBe(true);
        expect(res.data?.autoValidated).toBe(false);
        const update = mockDb.memberTrialChecklistItem.update.mock.calls[0][0] as { data: Record<string, unknown> };
        expect(update.data).toEqual({ note: "Rien à redire" });
        expect(update.data).not.toHaveProperty("checkedAt");
        expect(update.data).not.toHaveProperty("checkedByName");
        expect(mockDb.memberTrialChecklist.updateMany).not.toHaveBeenCalled();
        expect(mockSetMemberTrialState).not.toHaveBeenCalled();
    });

    it("valide automatiquement une seule fois quand le dernier critère obligatoire est coché", async () => {
        mockDb.memberTrialChecklistItem.findFirst.mockResolvedValue({
            id: "it1",
            checklistId: "chk1",
            checked: false,
            checklist: {
                id: "chk1",
                profileId: "profile-x",
                discordId: null,
                autoValidate: true,
                validatedAt: null,
                completedAt: null,
            },
        });
        const res = await toggleMemberTrialItem(GUILD_ID, { itemId: "it1", checked: true });
        expect(res.success).toBe(true);
        expect(res.data?.autoValidated).toBe(true);
        expect(mockDb.memberTrialChecklist.updateMany).toHaveBeenCalledWith({
            where: { id: "chk1", validatedAt: null, autoValidate: true },
            data: expect.objectContaining({ validatedAt: expect.any(Date) }),
        });
        expect(mockSetMemberTrialState).toHaveBeenCalledWith(
            GUILD_ID,
            { profileId: "profile-x" },
            { validated: true, rolesConfirmed: false },
        );
    });

    it("si une autre coche a déjà réservé la validation, ne rappelle pas la validation du membre", async () => {
        mockDb.memberTrialChecklistItem.findFirst.mockResolvedValue({
            id: "it1",
            checklistId: "chk1",
            checked: false,
            checklist: {
                id: "chk1",
                profileId: "profile-x",
                discordId: null,
                autoValidate: true,
                validatedAt: null,
                completedAt: null,
            },
        });
        mockDb.memberTrialChecklist.updateMany.mockResolvedValue({ count: 0 });
        const res = await toggleMemberTrialItem(GUILD_ID, { itemId: "it1", checked: true });
        expect(res.success).toBe(true);
        expect(res.data?.autoValidated).toBe(false);
        expect(res.data?.autoValidateBlocked).toBe("Essai déjà validé");
        expect(mockSetMemberTrialState).not.toHaveBeenCalled();
    });
});

describe("essai & bienvenue — schéma, migration et UI", () => {
    it("le schéma Prisma et la migration additive existent", () => {
        const schema = read("prisma/schema.prisma");
        expect(schema).toContain("model TrialChecklistTemplate");
        expect(schema).toContain("model TrialChecklistTemplateItem");
        expect(schema).toContain("model MemberTrialChecklist");
        expect(schema).toContain("model MemberTrialChecklistItem");
        expect(schema).toContain("welcomePingRoleIds");
        expect(schema).toContain("welcomeChannelType");
        expect(schema).toContain("welcomeEmbedDescription");
        const migration = "prisma/migrations/20271227000000_add_trial_checklist_welcome_embed/migration.sql";
        expect(existsSync(migration)).toBe(true);
        const sql = read(migration);
        expect(sql).toContain('CREATE TABLE "TrialChecklistTemplate"');
        expect(sql).toContain('ADD COLUMN     "welcomePingRoleIds"');
        expect(sql).not.toMatch(/\bDROP TABLE\b|\bDROP COLUMN\b/i);
    });

    it("l'action d'enregistrement des modèles valide les entrées (Zod borné) et isole la guilde", () => {
        const source = codeOnly("src/server/actions/trial-checklist-actions.ts");
        expect(source).toContain("getUserContext(guildId)");
        expect(source).toContain("canManageMembers");
        expect(source).toMatch(/z\.string\(\)\.trim\(\)\.min\(2\)\.max\(80\)/);
        expect(source).toContain("guildId: guild.id");
        expect(source).toContain("rateLimit(");
    });

    it("l'admin membres ajoute les onglets Essai et Bienvenue, la modale membre un onglet Essai", () => {
        const management = codeOnly("src/components/admin/members/member-management.tsx");
        expect(management).toContain("TrialTemplateManager");
        expect(management).toContain("WelcomeEmbedComposer");
        expect(management).toContain('id: "essai"');
        expect(management).toContain('id: "bienvenue"');
        const dialog = codeOnly("src/components/admin/members/member-detail-dialog.tsx");
        expect(dialog).toContain("MemberTrialChecklistPanel");
        expect(dialog).toContain('"essai"');
        const profile = codeOnly("src/app/dashboard/[guildId]/profile/page.tsx");
        expect(profile).toContain("trialChecklist");
        const memberPage = codeOnly("src/app/dashboard/[guildId]/members/[slug]/page.tsx");
        expect(memberPage).toContain("trialChecklist");
        const settings = codeOnly("src/app/dashboard/[guildId]/admin/settings/page.tsx");
        expect(settings).toContain('id: "bienvenue"');
        expect(settings).toContain("WelcomeSettingsClient");
    });

    it("le composeur de bienvenue propose un choix direct (plus de <select> ni de bloc de balises) et des icônes", () => {
        const composer = codeOnly("src/components/admin/members/welcome-embed-composer.tsx");
        expect(composer).not.toContain("<select");
        expect(composer).not.toContain("Placeholders disponibles");
        expect(composer).toContain("MemberCombobox");
        expect(composer).toContain("WELCOME_TEMPLATE_FIELDS");
        expect(composer).toContain("insertWelcomeTemplateField");
        expect(composer).toContain("classIconUrl");
        expect(composer).toContain("GameIcon");
        expect(composer).toContain("trophy-1.png");
        const actions = codeOnly("src/server/actions/welcome-actions.ts");
        expect(actions).toContain("classIconUrl");
        expect(actions).toContain("embedAuthor");
        expect(actions).toContain("embedThumbnail: classIconAbsolute");
    });

    it("les modèles d'essai remplacent les <select> natifs par un sélecteur de donjon/titan filtré (recherche + niveau + icônes)", () => {
        const manager = codeOnly("src/components/admin/members/trial-template-manager.tsx");
        expect(manager).not.toContain("<select");
        expect(manager).toContain("FilterDropdown");
        expect(manager).toContain("TrialTargetPicker");
        const picker = codeOnly("src/components/admin/members/trial-target-picker.tsx");
        expect(picker).not.toContain("<select");
        expect(picker).not.toContain("console.");
        expect(picker).toContain("Rechercher un donjon ou un boss");
        expect(picker).toContain("LEVEL_FILTERS");
        expect(picker).toContain("Niv. 1 – 50");
        expect(picker).toContain("aria-pressed={levelFilter === entry.value}");
        expect(picker).toContain("imageUrl");
        expect(picker).toContain("DofusUiIcon");
        // Bouton de retrait distinct du déclencheur (pas de contrôle interactif imbriqué).
        expect(picker).not.toContain('role="button"');
        expect(picker).toContain("onSelect(null)");
    });

    it("PR 3 — durée sur modèle, presets sans écrasement, réordonnancement et Zone sensible réservée à Fiche", () => {
        const schema = read("prisma/schema.prisma");
        expect(schema).toContain("durationDays Int?");
        const manager = codeOnly("src/components/admin/members/trial-template-manager.tsx");
        expect(manager).toContain("TRIAL_TEMPLATE_PRESETS");
        expect(manager).toContain("durationDays");
        expect(manager).toContain("reorderTrialItems");
        expect(manager).toContain('setSelectedId("new")');
        const panel = codeOnly("src/components/admin/members/member-trial-checklist-panel.tsx");
        expect(panel).toContain("selectedTemplateId");
        expect(panel).toContain("formatTrialCheckedCount");
        expect(panel).toContain("onValidateTrial");
        expect(panel).toContain("onExtendTrial");
        const dialog = codeOnly("src/components/admin/members/member-detail-dialog.tsx");
        expect(dialog).toMatch(/detailTab === "fiche" && \(\s*<>\s*\{isDashboard && \(\s*<DialogFooter/);
    });
});
