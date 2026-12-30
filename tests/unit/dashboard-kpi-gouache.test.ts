/**
 * Dashboard — KPI staff, groupes sans nom et visuels réels du calendrier.
 *
 * Garde de comportement :
 *  - règles pures (croissance 6 mois, répartition des classes, remplissage,
 *    activité hebdo, titres de groupes, visuels d'événements) ;
 *  - action KPI : réservée au staff, refusée AVANT toute lecture DB pour un membre ;
 *  - le dashboard vit sous la portée DA Gouache ;
 *  - les composants du calendrier consomment le visuel réel résolu côté serveur.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

const {
    mockDb,
    mockGetUserContext,
} = vi.hoisted(() => ({
    mockDb: {
        guildConfig: { findUnique: vi.fn() },
        userProfile: { findMany: vi.fn(), findFirst: vi.fn() },
        platformConfig: { findUnique: vi.fn().mockResolvedValue(null) },
        playerDofusProgress: { groupBy: vi.fn() },
        achievementSubmission: { count: vi.fn() },
        guildEvent: { findMany: vi.fn() },
        djSearchPost: { findMany: vi.fn() },
        dreamRun: { count: vi.fn() },
        poll: { count: vi.fn() },
        discordMemberActivity: { aggregate: vi.fn(), count: vi.fn(), findMany: vi.fn() },
        guildActivity: { findMany: vi.fn() },
    },
    mockGetUserContext: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ db: mockDb }));
vi.mock("@/server/actions/user-actions", () => ({ getUserContext: mockGetUserContext }));

import {
    buildClassDistribution,
    buildMonthlyGrowth,
    buildWeeklyActivity,
    formatVoiceHours,
    summarizeGroupFill,
} from "@/lib/dashboard-kpi";
import { canRenameDjGroup, resolveGroupTitle } from "@/lib/dashboard-groups";
import { eventThumbnailUrl, resolveEventIllustrationRef } from "@/lib/calendar-event-visual";
import { getDashboardKpis } from "@/server/actions/dashboard-kpi-actions";

const read = (path: string) => readFileSync(path, "utf8");
const STAFF = {
    isAuthenticated: true,
    isMember: true,
    isAdmin: true,
    isSuperAdmin: false,
    canManageMembers: true,
    canViewAuditLogs: true,
    id: "user-staff",
    profileId: "profile-staff",
};
const MEMBER = {
    isAuthenticated: true,
    isMember: true,
    isAdmin: false,
    isSuperAdmin: false,
    canManageMembers: false,
    canViewAuditLogs: false,
    id: "user-member",
    profileId: "profile-member",
};

beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-27T18:00:00.000Z"));
    mockGetUserContext.mockResolvedValue(STAFF);
    mockDb.guildConfig.findUnique.mockResolvedValue({
        id: "guild-cuid",
        discordGuildId: "123456789012345678",
        missionVitrineMode: false,
        modules: { missions: true, quests: true, succes: true, polls: true, calendar: true, disabledByGod: [] },
    });
    mockDb.platformConfig.findUnique.mockResolvedValue(null);
    mockDb.userProfile.findMany.mockImplementation(async (args: { orderBy?: unknown }) => {
        if (args?.orderBy) {
            return [
                { pseudoDofus: "Wylan", discordNickname: null, createdAt: new Date("2026-12-20T10:00:00.000Z"), user: { name: "Wylan", image: null } },
            ];
        }
        return [
            { id: "p1", createdAt: new Date("2026-12-10T10:00:00.000Z"), guildJoinedAt: null, discordJoinedAt: new Date("2026-12-10T10:00:00.000Z"), archivedAt: null, archiveReason: null, status: "ACTIVE", classe: "Iop", trialValidated: false, trialEndsAt: new Date("2026-12-20T00:00:00.000Z"), vacationStart: null, vacationEnd: null },
            // Arrivée Discord ancienne (391 jours) ≠ createdAt (profil créé en juillet) : l'ancienneté doit utiliser discordJoinedAt.
            { id: "p2", createdAt: new Date("2026-07-05T10:00:00.000Z"), guildJoinedAt: null, discordJoinedAt: new Date("2025-12-01T10:00:00.000Z"), archivedAt: null, archiveReason: null, status: "ACTIVE", classe: "Eniripsa", pseudoDofus: "Wylàn", discordNickname: null, user: { name: "Wylàn", image: "https://cdn/x.png" }, trialValidated: true, trialEndsAt: null, vacationStart: new Date("2026-12-01T00:00:00.000Z"), vacationEnd: new Date("2026-12-31T00:00:00.000Z") },
            { id: "p3", createdAt: new Date("2026-06-01T10:00:00.000Z"), guildJoinedAt: null, discordJoinedAt: null, archivedAt: new Date("2026-12-02T10:00:00.000Z"), archiveReason: "LEFT", status: "ARCHIVED", classe: "Iop", trialValidated: true, trialEndsAt: null, vacationStart: null, vacationEnd: null },
        ];
    });
    mockDb.userProfile.findFirst.mockResolvedValue({ pseudoDofus: "Wylan", discordNickname: null, xp: 123456, discordJoinedAt: new Date("2020-01-01T00:00:00.000Z"), user: { name: "Wylan" } });
    mockDb.discordMemberActivity.findMany.mockResolvedValue([]);
    mockDb.playerDofusProgress.groupBy.mockResolvedValue([
        { profileId: "p1", _avg: { completionPercent: 80 } },
        { profileId: "p2", _avg: { completionPercent: 40 } },
        { profileId: "p3", _avg: { completionPercent: 100 } },
    ]);
    mockDb.achievementSubmission.count.mockResolvedValue(7);
    mockDb.guildEvent.findMany.mockResolvedValue([
        { id: "ev1", title: "Raid Gigalodon", type: "RAID_OFFICIAL", startDate: new Date("2026-12-28T20:00:00.000Z"), metadata: { raidType: "gigalodon" }, maxParticipants: 12, _count: { participants: 6 } },
    ]);
    mockDb.djSearchPost.findMany.mockResolvedValue([
        { id: "dj1", maxMembers: 4, participants: [{ id: "a" }, { id: "b" }, { id: "c" }] },
    ]);
    mockDb.dreamRun.count.mockResolvedValue(2);
    mockDb.poll.count.mockResolvedValue(3);
    mockDb.discordMemberActivity.aggregate.mockResolvedValue({ _sum: { messagesTotal: 4200, voiceSecondsTotal: 72000 } });
    mockDb.discordMemberActivity.count.mockResolvedValue(19);
    mockDb.guildActivity.findMany.mockResolvedValue([
        { createdAt: new Date("2026-12-27T10:00:00.000Z") },
        { createdAt: new Date("2026-12-27T12:00:00.000Z") },
    ]);
});

afterEach(() => {
    vi.useRealTimers();
});

describe("dashboard KPI — règles pures", () => {
    it("construit une croissance sur 6 mois, mois courant inclus, avec arrivées et départs", () => {
        const growth = buildMonthlyGrowth(
            [
                { createdAt: new Date("2026-07-05T10:00:00.000Z"), archivedAt: null },
                { createdAt: new Date("2026-12-10T10:00:00.000Z"), archivedAt: null },
                { createdAt: new Date("2026-06-01T10:00:00.000Z"), archivedAt: new Date("2026-12-02T10:00:00.000Z") },
            ],
            new Date("2026-12-27T12:00:00.000Z"),
            6,
        );
        expect(growth).toHaveLength(6);
        expect(growth[0].key).toBe("2026-07");
        expect(growth.at(-1)).toMatchObject({ key: "2026-12", joins: 1, leaves: 1, delta: 0 });
        expect(growth.find((g) => g.key === "2026-07")?.joins).toBe(1);
    });

    it("répartit les classes, regroupe les petites classes dans « Autres » et garde un total", () => {
        const rows = buildClassDistribution(
            ["Iop", "Iop", "Iop", "Eniripsa", "Eniripsa", "Crâ", "Sadida", "Xelor", null],
            { max: 3 },
        );
        expect(rows.total).toBe(9);
        expect(rows.entries.map((e) => e.classe)).toEqual(["Iop", "Eniripsa", "Crâ", "Autres"]);
        expect(rows.entries[0]).toMatchObject({ count: 3, share: 33 });
        expect(rows.entries.at(-1)).toMatchObject({ count: 3 });
    });

    it("calcule le taux de remplissage des groupes sans division par zéro", () => {
        expect(summarizeGroupFill([])).toEqual({ activeGroups: 0, filledSeats: 0, totalSeats: 0, fillRate: 0 });
        expect(summarizeGroupFill([
            { participantsCount: 3, maxMembers: 4 },
            { participantsCount: 0, maxMembers: 0 },
        ])).toEqual({ activeGroups: 2, filledSeats: 3, totalSeats: 4, fillRate: 75 });
    });

    it("agrège l'activité des 7 derniers jours et formate les heures vocales", () => {
        const weekly = buildWeeklyActivity(
            [
                { createdAt: new Date("2026-12-27T10:00:00.000Z") },
                { createdAt: new Date("2026-12-27T12:00:00.000Z") },
                { createdAt: new Date("2026-12-25T09:00:00.000Z") },
            ],
            new Date("2026-12-27T18:00:00.000Z"),
        );
        expect(weekly).toHaveLength(7);
        expect(weekly.at(-1)).toMatchObject({ key: "2026-12-27", count: 2 });
        expect(weekly.find((d) => d.key === "2026-12-25")?.count).toBe(1);
        expect(formatVoiceHours(72000)).toBe("20 h");
        expect(formatVoiceHours(5400)).toBe("1 h 30");
        expect(formatVoiceHours(0)).toBe("0 h");
    });
});

describe("dashboard — groupes sans nom", () => {
    it("donne toujours un titre lisible : quête sans nom, donjon inconnu, multi-donjons, titre personnalisé", () => {
        expect(resolveGroupTitle({ type: "QUEST", questName: null })).toBe("Quête sans titre");
        expect(resolveGroupTitle({ type: "DUNGEON", dungeonName: null })).toBe("Donjon inconnu");
        expect(resolveGroupTitle({ type: "DUNGEON", dungeonName: "Chambre des maléfices" })).toBe("Chambre des maléfices");
        expect(resolveGroupTitle({ type: "DUNGEON", dungeonName: "A", dungeonNames: ["A", "B"] })).toBe("A + B");
        expect(resolveGroupTitle({ type: "QUEST", questName: "Quête X", customTitle: "Soirée guilde" })).toBe("Soirée guilde");
        expect(resolveGroupTitle({ type: "DREAM", title: "Songes: CAUCHEMAR" })).toBe("Songes: CAUCHEMAR");
    });

    it("le renommage propage le titre au sujet forum et à l'embed Discord", () => {
        const groups = read("src/server/actions/unified-groups-actions.ts");
        expect(groups).toContain("updateDjDiscordEmbed(guildId, post.id)");
        const dj = read("src/server/actions/dungeon-finder-actions.ts");
        expect(dj).toContain("post?.questName || post?.dungeon?.name");
        expect(dj).toContain("post?.questName || post?.titanName || post?.titan?.name");
        expect(dj).toContain("value: post.questName");
        expect(dj).toContain("? `**${post.questName}**");
        expect(dj).toContain("...(post.questName ? [`**${post.questName}**`, \"\"] : [])");
    });

    it("les groupes Titan affichent le niveau réel du titan (plus de « Niv. ? »)", () => {
        const groups = read("src/server/actions/unified-groups-actions.ts");
        expect(groups).toContain("titan: { select: { name: true, level: true, imageUrl: true } }");
        expect(groups).toContain('level: p.dungeon?.level ?? p.titan?.level ?? "?"');
        expect(groups).toContain("imageUrl: p.dungeon?.imageUrl || p.titan?.imageUrl || null");
    });

    it("autorise le renommage par le créateur du groupe ou le staff uniquement", () => {
        expect(canRenameDjGroup({ actorProfileId: "p-author", authorProfileId: "p-author", isStaff: false })).toBe(true);
        expect(canRenameDjGroup({ actorProfileId: "p-other", authorProfileId: "p-author", isStaff: false })).toBe(false);
        expect(canRenameDjGroup({ actorProfileId: "p-other", authorProfileId: "p-author", isStaff: true })).toBe(true);
        expect(canRenameDjGroup({ actorProfileId: null, authorProfileId: "p-author", isStaff: false })).toBe(false);
    });

    it("l'action serveur de renommage garde l'auth, la borne de titre et l'isolation de guilde", () => {
        const source = read("src/server/actions/unified-groups-actions.ts");
        const fn = source.slice(source.indexOf("export async function renameDjGroup"));
        expect(source).toContain("z.string().trim().min(2).max(100)");
        expect(fn).toContain("getUserContext(guildId)");
        expect(fn).toContain("guildId: guildConfig.id");
        expect(fn).toContain("canRenameDjGroup");
        expect(fn).toContain("rateLimit(");
    });
});

describe("dashboard — KPI staff", () => {
    it("refuse un membre non staff AVANT toute lecture en base", async () => {
        mockGetUserContext.mockResolvedValue(MEMBER);
        const res = await getDashboardKpis("123456789012345678");
        expect(res.success).toBe(false);
        expect(res.error).toMatch(/staff|autoris/i);
        expect(mockDb.guildConfig.findUnique).not.toHaveBeenCalled();
        expect(mockDb.userProfile.findMany).not.toHaveBeenCalled();
    });

    it("renvoie les KPI agrégés au staff sans exposer le top XP en mode vitrine", async () => {
        mockDb.guildConfig.findUnique.mockResolvedValue({
            id: "guild-cuid",
            discordGuildId: "123456789012345678",
            missionVitrineMode: true,
            modules: { missions: true, quests: true, succes: true, polls: true, calendar: true, disabledByGod: [] },
        });
        const res = await getDashboardKpis("123456789012345678");
        expect(res.success).toBe(true);
        expect(res.data?.members).toMatchObject({ active: 2, joinsMonth: 1, leavesMonth: 1, onVacation: 1, trialsRunning: 1, trialsExpired: 1 });
        expect(res.data?.members.vacations).toHaveLength(1);
        expect(res.data?.members.vacations[0]).toMatchObject({ name: "Wylàn", image: "https://cdn/x.png" });
        expect(res.data?.members.vacations[0].start).toBe("2026-12-01T00:00:00.000Z");
        expect(res.data?.members.vacations[0].end).toBe("2026-12-31T00:00:00.000Z");
        expect(res.data?.members.avgSeniorityDays).toBeGreaterThan(0);
        // p2 est arrivé sur Discord il y a plus d'un an (discordJoinedAt), même si son profil est plus récent.
        expect(res.data?.members.membersOverYearShare).toBe(50);
        expect(res.data?.members.net6m).toBe(res.data!.members.joins6m - res.data!.members.leaves6m);
        // Moyenne des seuls profils ACTIFS (p1 = 80, p2 = 40) : le profil archivé p3 (100) est exclu.
        expect(res.data?.progression.dofusCompletionRate).toBe(60);
        expect(res.data?.progression.successesMonth).toBe(7);
        expect(res.data?.activity).toMatchObject({
            upcomingEvents: 1,
            activeGroups: 3,
            groupFillRate: 75,
            pollsActive: 3,
            discordActive7d: 19,
            discordActiveMessages7d: 19,
            discordActiveVoice7d: 19,
            discordPresenceRate: 100,
            discordMessagesPerActive: 2100,
            discordVoiceSecondsPerActive: 36000,
        });
        expect(res.data?.activity.discordMessagesTotal).toBe(4200);
        expect(res.data?.activity.discordVoiceHours).toBe("20 h");
        expect(res.data?.records.topXp).toBeNull();
        expect(res.data?.records.oldest?.days).toBeGreaterThan(0);
    });

    it("expose le top XP au staff hors mode vitrine", async () => {
        const res = await getDashboardKpis("123456789012345678");
        expect(res.success).toBe(true);
        expect(res.data?.records.topXp).toMatchObject({ name: "Wylan", value: 123456 });
    });

    it("liste les absences du planning (ProfileAbsence) et masque l'XP quand le module Missions est éteint", async () => {
        mockDb.guildConfig.findUnique.mockResolvedValue({
            id: "guild-cuid",
            discordGuildId: "123456789012345678",
            missionVitrineMode: false,
            modules: { missions: false, quests: false, succes: false, polls: false, calendar: false, disabledByGod: [] },
        });
        mockDb.userProfile.findMany.mockImplementation(async (args: { orderBy?: unknown }) => {
            if (args?.orderBy) {
                return [{ pseudoDofus: "Wylan", discordNickname: null, createdAt: new Date("2026-12-20T10:00:00.000Z"), user: { name: "Wylan", image: null } }];
            }
            return [
                {
                    id: "p1",
                    createdAt: new Date("2026-12-10T10:00:00.000Z"),
                    archivedAt: null,
                    status: "ACTIVE",
                    classe: "Pandawa",
                    pseudoDofus: "AbsentStaff",
                    discordNickname: null,
                    trialValidated: true,
                    trialEndsAt: null,
                    vacationStart: null,
                    vacationEnd: null,
                    vacationReason: null,
                    user: { name: "AbsentStaff", image: null },
                    absences: [{
                        id: "abs1",
                        startDate: new Date("2026-12-26T00:00:00.000Z"),
                        endDate: null,
                        reason: "Congés",
                        visibility: "GUILD",
                    }],
                },
                {
                    id: "p2",
                    createdAt: new Date("2026-07-05T10:00:00.000Z"),
                    archivedAt: null,
                    status: "ACTIVE",
                    classe: "Iop",
                    pseudoDofus: "Present",
                    discordNickname: null,
                    trialValidated: true,
                    trialEndsAt: null,
                    vacationStart: null,
                    vacationEnd: null,
                    vacationReason: null,
                    user: { name: "Present", image: null },
                    absences: [],
                },
            ];
        });

        const res = await getDashboardKpis("123456789012345678");
        expect(res.success).toBe(true);
        expect(res.data?.missionsEnabled).toBe(false);
        expect(res.data?.questsEnabled).toBe(false);
        expect(res.data?.successesEnabled).toBe(false);
        expect(res.data?.pollsEnabled).toBe(false);
        expect(res.data?.calendarEnabled).toBe(false);
        expect(res.data?.records.topXp).toBeNull();
        expect(res.data?.members.vacations).toEqual([
            expect.objectContaining({ name: "AbsentStaff", reason: "Congés", end: null }),
        ]);
    });

    it("fail-closed sans ligne GuildModules et respecte un verrou God disabledByGod", async () => {
        mockDb.guildConfig.findUnique.mockResolvedValueOnce({
            id: "guild-cuid",
            discordGuildId: "123456789012345678",
            missionVitrineMode: false,
            modules: null,
        });
        const sansLigne = await getDashboardKpis("123456789012345678");
        expect(sansLigne.success).toBe(true);
        expect(sansLigne.data).toMatchObject({
            missionsEnabled: false,
            questsEnabled: false,
            successesEnabled: false,
            pollsEnabled: false,
            calendarEnabled: false,
        });
        expect(sansLigne.data?.records.topXp).toBeNull();

        mockDb.guildConfig.findUnique.mockResolvedValueOnce({
            id: "guild-cuid",
            discordGuildId: "123456789012345678",
            missionVitrineMode: false,
            modules: { missions: true, quests: true, succes: true, polls: true, calendar: true, disabledByGod: ["missions"] },
        });
        const verrouille = await getDashboardKpis("123456789012345678");
        expect(verrouille.data?.missionsEnabled).toBe(false);
        expect(verrouille.data?.records.topXp).toBeNull();
        expect(verrouille.data?.calendarEnabled).toBe(true);
    });

    it("compte les départs Discord suivis (leftDiscordAt) sans double compter un profil archivé déjà suivi", async () => {
        mockDb.discordMemberActivity.findMany.mockResolvedValueOnce([
            { discordId: "999", leftDiscordAt: new Date("2026-12-15T10:00:00.000Z") },
        ]);
        mockDb.userProfile.findMany.mockImplementationOnce(async () => [
            {
                id: "p1",
                createdAt: new Date("2026-12-10T10:00:00.000Z"),
                guildJoinedAt: null,
                discordJoinedAt: new Date("2026-12-10T10:00:00.000Z"),
                archivedAt: new Date("2026-12-15T10:00:00.000Z"),
                archiveReason: "LEFT",
                status: "ARCHIVED",
                classe: "Iop",
                pseudoDofus: "Parti",
                discordNickname: null,
                trialValidated: true,
                trialEndsAt: null,
                vacationStart: null,
                vacationEnd: null,
                vacationReason: null,
                user: { name: "Parti", image: null, accounts: [{ providerAccountId: "999" }] },
                absences: [],
            },
        ]);
        const res = await getDashboardKpis("123456789012345678");
        expect(res.success).toBe(true);
        expect(res.data?.members.leavesMonth).toBe(1);
        expect(res.data?.members.active).toBe(0);
    });
});

describe("dashboard — DA Gouache et visuels du calendrier", () => {
    it("la page dashboard porte la portée DA Gouache", () => {
        const page = read("src/app/dashboard/[guildId]/page.tsx");
        expect(page).toContain("DA_DASHBOARD_SCOPE");
        expect(page).toContain("da-portal");
        expect(page).toContain("KpiSection");
        expect(page).toContain("canViewStaffKpis");
    });

    it("résout un visuel réel : raid, kralamoure, donjon/titan par metadata ou préfixe de titre", () => {
        expect(resolveEventIllustrationRef({ type: "KRALAMOURE", metadata: null, title: "Kralamoure" })).toEqual({ kind: "kralamoure" });
        expect(resolveEventIllustrationRef({ type: "EVENT_GUILD", metadata: { source: { mode: "TITAN" }, mirror: { names: ["Gargandyas"] } }, title: "x" })).toEqual({ kind: "titan", name: "Gargandyas" });
        expect(resolveEventIllustrationRef({ type: "EVENT_GUILD", metadata: null, title: "[DJ] Donjon des Squelettes" })).toEqual({ kind: "dungeon", name: "Donjon des Squelettes" });
        expect(resolveEventIllustrationRef({ type: "RAID_OFFICIAL", metadata: { raidType: "gigalodon" }, title: "Raid" })).toBeNull();
        expect(eventThumbnailUrl({ type: "RAID_OFFICIAL", metadata: { raidType: "gigalodon" }, illustrationUrl: null })).toBe("/assets/calendar/calendar_raid_gigalodon.jpg");
        expect(eventThumbnailUrl({ type: "SOCIAL", metadata: null, illustrationUrl: "/game-data/dungeons/x.webp" })).toBe("/game-data/dungeons/x.webp");
    });

    it("la grille KPI est complétée par 2 KPI et le badge vacances ouvre la modale nominative", () => {
        const board = read("src/app/dashboard/[guildId]/_components/dashboard-kpi-board.tsx");
        expect(board).toContain("Assiduité Discord");
        expect(board).toContain("Ancienneté &amp; fidélité");
        expect(board).toContain("VacationMembersDialog");
        expect(board).toContain("da-dash-kpi-card-records");
        expect(board).toContain("classIconFor(row.classe)");
        expect(board).toContain("data.missionsEnabled");
        expect(board).toContain("data.questsEnabled");
        expect(board).toContain("data.successesEnabled");
        expect(board).toContain("data.pollsEnabled");
        expect(board).toContain("data.calendarEnabled");
        expect(board).not.toContain("Mode vitrine actif");
        expect(board).not.toContain('href={`/dashboard/${guildId}/admin/absence`}\n                                className="da-dash-alert"');
        const dialog = read("src/app/dashboard/[guildId]/_components/vacation-members-dialog.tsx");
        expect(dialog).toContain("Membres en vacances");
        expect(dialog).toContain("DialogContent");
        expect(dialog).toContain("admin/absence");
        expect(dialog).toContain("DA_DASHBOARD_SCOPE");
        expect(dialog).toContain("da-modal da-portal");
        const css = read("src/app/da-wakfu.css");
        expect(css).toContain(".da-dash-kpi-card-records { grid-column: span 2; }");
    });

    it("les actions calendrier enrichissent les événements et les composants utilisent le visuel réel", () => {
        const actions = read("src/server/actions/calendar-actions.ts");
        expect(actions).toContain("enrichEventsWithIllustrations");
        expect(actions.match(/enrichEventsWithIllustrations\(/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
        for (const file of [
            "src/app/dashboard/[guildId]/_components/upcoming-events-widget.tsx",
            "src/components/calendar/event-card.tsx",
            "src/components/calendar/calendar-grid.tsx",
        ]) {
            expect(read(file), `${file} : visuel réel ignoré`).toMatch(/eventThumbnailUrl|illustrationUrl/);
        }
    });
});
