import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import {
    MEMBER_STATS_PERIODS,
    memberStatsSinceDate,
    summarizeMemberPollVotes,
} from "@/lib/member-stats";

const { mockDb, mockAuth, mockGetUserContext } = vi.hoisted(() => ({
    mockAuth: vi.fn(),
    mockGetUserContext: vi.fn(),
    mockDb: {
        guildConfig: { findUnique: vi.fn() },
        userProfile: { findFirst: vi.fn() },
        discordMemberActivity: { findUnique: vi.fn() },
        djSearchPost: { count: vi.fn() },
        djSearchParticipant: { count: vi.fn() },
        guildEvent: { count: vi.fn() },
        eventParticipant: { count: vi.fn() },
        raidPresence: { groupBy: vi.fn() },
        dreamRunMember: { count: vi.fn() },
        pollVote: { count: vi.fn() },
        postDatePollVote: { count: vi.fn() },
        discordPollVote: { count: vi.fn() },
        guildLoan: { count: vi.fn() },
        kamaDonation: { aggregate: vi.fn() },
        achievementSubmission: { count: vi.fn() },
        serviceRequest: { count: vi.fn() },
        ocreTradeRequest: { count: vi.fn() },
        marketListing: { count: vi.fn() },
    },
}));

vi.mock("@/auth", () => ({ auth: mockAuth }));
vi.mock("@/lib/prisma", () => ({ db: mockDb }));
vi.mock("@/server/actions/user-actions", () => ({ getUserContext: mockGetUserContext }));

import { getMemberActivityReport } from "@/server/actions/member-stats-actions";

const read = (path: string) => readFileSync(path, "utf8");

describe("member-stats — règles pures", () => {
    it("calcule les bornes de période 7j / 30j / 90j / all", () => {
        const now = new Date("2026-12-28T12:00:00.000Z");
        expect(MEMBER_STATS_PERIODS.map((p) => p.id)).toEqual(["7d", "30d", "90d", "all"]);
        expect(memberStatsSinceDate("all", now)).toBeNull();
        expect(memberStatsSinceDate("7d", now)?.toISOString()).toBe("2026-12-21T12:00:00.000Z");
        expect(memberStatsSinceDate("30d", now)?.toISOString()).toBe("2026-11-28T12:00:00.000Z");
        expect(memberStatsSinceDate("90d", now)?.toISOString()).toBe("2026-09-29T12:00:00.000Z");
    });

    it("agrège les 3 sources de sondages sans NaN", () => {
        expect(summarizeMemberPollVotes({ classic: 3, postDates: 2, discordPolls: 5 })).toBe(10);
        expect(summarizeMemberPollVotes({ classic: 0, postDates: 0, discordPolls: 0 })).toBe(0);
    });
});

describe("getMemberActivityReport — sécurité et agrégation", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockAuth.mockResolvedValue({ user: { id: "staff-1" } });
        mockGetUserContext.mockResolvedValue({
            isAuthenticated: true,
            isMember: true,
            isAdmin: false,
            canManageMembers: true,
            canManageRaid: false,
        });
        mockDb.guildConfig.findUnique.mockResolvedValue({
            id: "guild-cuid",
            missionVitrineMode: false,
            modules: {
                missions: true,
                donjons: true,
                calendar: true,
                songes: true,
                polls: true,
                services: true,
                marche: true,
            },
        });
        mockDb.userProfile.findFirst.mockResolvedValue({
            id: "prof-1",
            userId: "user-1",
            xp: 1200,
            contributionPoints: 45,
            guildatons: 10,
            achievementPoints: 8200,
            successPoints: 8249,
            entraidePoints: 7,
            discordVoiceTimeTotal: 195,
            discordMessageCountTotal: 42,
            discordRepliesTotal: 11,
            discordReactionsReceivedTotal: 9,
            discordVoiceStreamTimeTotal: 30,
            lastSeen: new Date("2026-12-27T18:00:00.000Z"),
            lastActivityAt: new Date("2026-12-27T17:00:00.000Z"),
            user: { accounts: [{ providerAccountId: "123456789012345678" }] },
        });
        mockDb.discordMemberActivity.findUnique.mockResolvedValue({
            messagesTotal: 50,
            voiceSecondsTotal: 12_600,
            firstSeenAt: new Date("2026-11-01T10:00:00.000Z"),
            lastSeenAt: new Date("2026-12-27T18:00:00.000Z"),
        });
        mockDb.djSearchPost.count.mockResolvedValue(4);
        mockDb.djSearchParticipant.count.mockResolvedValue(9);
        mockDb.guildEvent.count.mockResolvedValue(1);
        mockDb.eventParticipant.count.mockResolvedValue(6);
        mockDb.raidPresence.groupBy.mockResolvedValue([
            { status: "PRESENT", _count: { _all: 3 } },
            { status: "NO_SHOW", _count: { _all: 1 } },
        ]);
        mockDb.dreamRunMember.count.mockResolvedValue(2);
        mockDb.pollVote.count.mockResolvedValue(3);
        mockDb.postDatePollVote.count.mockResolvedValue(2);
        mockDb.discordPollVote.count.mockResolvedValue(4);
        mockDb.guildLoan.count.mockResolvedValueOnce(2).mockResolvedValueOnce(1);
        mockDb.kamaDonation.aggregate.mockResolvedValue({ _count: { _all: 2 }, _sum: { amount: 500000 } });
        mockDb.achievementSubmission.count.mockResolvedValue(5);
        mockDb.serviceRequest.count.mockResolvedValueOnce(3).mockResolvedValueOnce(1);
        mockDb.ocreTradeRequest.count.mockResolvedValueOnce(2).mockResolvedValueOnce(4);
        mockDb.marketListing.count.mockResolvedValue(2);
    });

    it("refuse un membre non staff avant toute lecture DB", async () => {
        mockGetUserContext.mockResolvedValue({
            isAuthenticated: true,
            isMember: true,
            isAdmin: false,
            canManageMembers: false,
            canManageRaid: false,
        });
        const res = await getMemberActivityReport("123456789012345678", { profileId: "prof-1" }, "30d");
        expect(res.success).toBe(false);
        expect(mockDb.guildConfig.findUnique).not.toHaveBeenCalled();
    });

    it("agrège les données existantes et masque les présences raid si non canManageRaid", async () => {
        const res = await getMemberActivityReport("123456789012345678", { profileId: "prof-1" }, "30d");
        expect(res.success).toBe(true);
        expect(res.data?.dj).toEqual({ created: 4, joined: 9 });
        expect(res.data?.events).toEqual({ created: 1, joined: 6 });
        expect(res.data?.dreamRunsJoined).toBe(2);
        expect(res.data?.polls).toEqual({ classic: 3, postDates: 2, discordPolls: 4, total: 9 });
        expect(res.data?.loans).toEqual({ given: 2, received: 1 });
        expect(res.data?.kamaDonations).toEqual({ count: 2, totalAmount: 500000 });
        expect(res.data?.services).toEqual({ provided: 3, requested: 1 });
        expect(res.data?.ocreTrades).toEqual({ sent: 2, received: 4 });
        expect(res.data?.marketListings).toBe(2);
        expect(res.data?.raidPresence).toBeNull();
        expect(mockDb.raidPresence.groupBy).not.toHaveBeenCalled();
    });

    it("masque les tuiles et saute les requêtes quand les modules sont coupés ou en mode vitrine", async () => {
        mockDb.guildConfig.findUnique.mockResolvedValue({
            id: "guild-cuid",
            missionVitrineMode: true,
            modules: {
                missions: false,
                donjons: false,
                calendar: true,
                songes: false,
                polls: false,
                services: false,
                marche: false,
            },
        });
        // Les échanges Ocre sont personnels : plus gatés par un module de guilde.
        const res = await getMemberActivityReport("123456789012345678", { profileId: "prof-1" }, "30d");
        expect(res.success).toBe(true);
        expect(res.data?.counters?.xp).toBeNull();
        expect(res.data?.counters?.guildatons).toBeNull();
        expect(res.data?.kamaDonations).toBeNull();
        expect(res.data?.achievementSubmissions).toBeNull();
        expect(res.data?.dj).toBeNull();
        expect(res.data?.dreamRunsJoined).toBeNull();
        expect(res.data?.polls).toBeNull();
        expect(res.data?.loans).toBeNull();
        expect(res.data?.services).toBeNull();
        expect(res.data?.ocreTrades).toEqual({ sent: 2, received: 4 });
        expect(mockDb.ocreTradeRequest.count).toHaveBeenCalledTimes(2);
        expect(res.data?.marketListings).toBeNull();
        expect(res.data?.events).toEqual({ created: 1, joined: 6 });
        expect(mockDb.kamaDonation.aggregate).not.toHaveBeenCalled();
        expect(mockDb.achievementSubmission.count).not.toHaveBeenCalled();
        expect(mockDb.djSearchPost.count).not.toHaveBeenCalled();
        expect(mockDb.dreamRunMember.count).not.toHaveBeenCalled();
    });

    it("intègre le bilan consolidé dans l'onglet Activité Discord, renomme Présences raids et clarifie les libellés", () => {
        const dialog = read("src/components/admin/members/member-detail-dialog.tsx");
        expect(dialog).toContain("MemberDiscordActivity");
        expect(dialog).toContain("MemberStatsPanel");
        expect(dialog).not.toContain('"stats"');
        expect(dialog).toContain("Présences raids");
        const panel = read("src/components/admin/members/member-stats-panel.tsx");
        expect(panel).not.toContain("Messages (cumul)");
        expect(panel).not.toContain("Vocal (cumul)");
        expect(panel).toContain("Points succès (jeu)");
        expect(panel).toContain("Preuves validées");
        expect(panel).toContain("déjà mesurée ci-dessus par le bot");
        const bot = read("services/discord-bot/index.ts");
        expect(bot).toContain("trackMemberActivity(user.id, reaction.message.guild.id");
    });
});
