/**
 * Lot Kralamoure / Metamob — imports automatiques par serveur, compteur unique,
 * sondages interdits, icône officielle du monstre 423 et onglet Ocre sans couronne.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

const { mockDb, mockRedis, mockGetKralamoureEvents } = vi.hoisted(() => ({
    mockDb: {
        guildEvent: {
            findFirst: vi.fn(),
            findMany: vi.fn(),
            create: vi.fn(),
            update: vi.fn(),
        },
        guildConfig: {
            findUnique: vi.fn(),
        },
        postDatePoll: {
            findMany: vi.fn(),
        },
        user: {
            upsert: vi.fn(),
        },
    },
    mockRedis: {
        get: vi.fn(),
        set: vi.fn(),
    },
    mockGetKralamoureEvents: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ db: mockDb }));
vi.mock("@/lib/redis", () => ({ redis: mockRedis }));
vi.mock("@/lib/logger", () => ({
    logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("@/lib/metamob-client", () => ({
    getKralamoureEvents: mockGetKralamoureEvents,
    MetamobApiError: class extends Error {},
}));

import {
    getMetamobServerName,
    resolveMetamobServer,
} from "@/lib/metamob-servers";
import { syncGuildKralamoureEvents } from "@/server/kralamoure-events";
import { getPostDatePollSourceState } from "@/server/polls/post-date-poll-service";
import {
    KRALAMOURE_ICON_PATH,
    KRALAMOURE_IMAGE_PATH,
    resolveEventImagePath,
} from "@/lib/calendar-event-images";
import { kralamoureParticipantsCount } from "@/lib/kralamoure-event";

const read = (rel: string) => readFileSync(rel, "utf8");
const codeOnly = (rel: string) =>
    read(rel)
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/(^|[^:])\/\/[^\n]*/g, "$1");

const NOW = new Date("2026-12-30T17:30:00.000Z");

beforeEach(() => {
    vi.clearAllMocks();
    mockRedis.get.mockResolvedValue(null);
    mockRedis.set.mockResolvedValue("OK");
    mockDb.guildEvent.findMany.mockResolvedValue([]);
    mockDb.postDatePoll.findMany.mockResolvedValue([]);
    mockDb.user.upsert.mockResolvedValue({ id: "system-kralamoure" });
    mockDb.guildEvent.create.mockImplementation(async ({ data }: any) => ({
        id: "event-created",
        ...data,
    }));
    mockDb.guildEvent.update.mockResolvedValue({});
});

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("Metamob — serveur Dofus → serveur Metamob", () => {
    it("mappe les serveurs Unity mesurés (Draconiros 12, Brial 1, Hell Mina 8)", () => {
        expect(resolveMetamobServer({ dofusServerId: "295" })).toEqual({ id: 12, name: "Draconiros" });
        expect(resolveMetamobServer({ dofusServerId: "48" })).toEqual({ id: 12, name: "Draconiros" });
        expect(resolveMetamobServer({ dofusServerId: "351" })).toEqual({ id: 1, name: "Brial" });
        expect(resolveMetamobServer({ dofusServerId: "294" })).toEqual({ id: 8, name: "Hell Mina" });
        expect(resolveMetamobServer({ dofusServerName: "Hell Mina" })).toEqual({ id: 8, name: "Hell Mina" });
        expect(resolveMetamobServer({})).toBeNull();
        expect(getMetamobServerName(12)).toBe("Draconiros");
        expect(getMetamobServerName(999)).toBeNull();
    });

    it("le client Kralove ne relit jamais le cache partagé 24 h (compteur frais)", () => {
        const client = codeOnly("src/lib/metamob-client.ts");
        const start = client.indexOf("export async function getKralamoureEvents");
        const body = client.slice(start, start + 700);
        expect(body).toContain("cacheFirst: false");
        expect(body).toContain("revalidate: 0");
    });

    it("le calendrier synchronise toujours depuis aujourd'hui, jamais depuis la fenêtre affichée", () => {
        const calendar = codeOnly("src/server/actions/calendar-actions.ts");
        expect(calendar).toContain("from: now.toISOString().slice(0, 10)");
        expect(calendar).not.toContain("from: start.toISOString().slice(0, 10)");
    });
});

describe("Import automatique des événements Kralamoure par serveur", () => {
    it("crée l'événement Metamob manquant avec le bon compteur de participants", async () => {
        mockGetKralamoureEvents.mockResolvedValue([
            {
                id: 5128,
                event_datetime: "2026-12-30T17:00:00.000Z",
                description: "Raid Kralamoure",
                creator: "HighVi",
                participants_count: 24,
                character_count: 30,
                messages_count: 84,
                server: { id: 12, name: "Draconiros", community: "France", game_version: { id: 1, name: "Dofus (Unity)" } },
            },
        ]);

        const result = await syncGuildKralamoureEvents({
            guildId: "guild-internal-1",
            serverId: 12,
            serverName: "Draconiros",
            guildApiKey: "api-key",
            from: "2026-12-30",
            now: NOW,
        });

        expect(result.ok).toBe(true);
        expect(result.events).toHaveLength(1);
        expect(mockDb.user.upsert).toHaveBeenCalledOnce();
        expect(mockDb.guildEvent.create).toHaveBeenCalledOnce();
        const data = mockDb.guildEvent.create.mock.calls[0][0].data;
        expect(data.title).toBe("Ouverture Kralamoure (Draconiros)");
        // Créateur technique : aucun membre lecteur ne devient gestionnaire de l'event.
        expect(data.creatorId).toBe("system-kralamoure");
        expect(data.metadata).toMatchObject({
            isKralamoure: true,
            metamobId: 5128,
            metamobServerId: 12,
            serverName: "Draconiros",
            metamobCreator: "HighVi",
            metamobParticipantsCount: 24,
            metamobCharacterCount: 30,
        });
    });

    it("mute le compteur d'un événement déjà importé (13 → 24) sans doublon", async () => {
        mockGetKralamoureEvents.mockResolvedValue([
            {
                id: 5128,
                event_datetime: "2026-12-30T17:00:00.000Z",
                description: "Raid Kralamoure",
                creator: "HighVi",
                participants_count: 24,
                character_count: 30,
                server: { id: 12, name: "Draconiros", community: "France", game_version: { id: 1, name: "Dofus (Unity)" } },
            },
        ]);
        mockDb.guildEvent.findMany.mockResolvedValue([
            {
                id: "event-existing",
                title: "Ouverture Kralamoure (Draconiros)",
                description: "old",
                startDate: new Date("2026-12-30T17:00:00.000Z"),
                endDate: new Date("2026-12-30T18:00:00.000Z"),
                status: "PUBLISHED",
                metadata: {
                    isKralamoure: true,
                    metamobId: 5128,
                    metamobServerId: 12,
                    serverName: "Draconiros",
                    metamobCreator: "HighVi",
                    metamobParticipantsCount: 13,
                    metamobParticipants: [{ username: "HighVi", character_count: 1 }],
                },
            },
        ]);

        const result = await syncGuildKralamoureEvents({
            guildId: "guild-internal-1",
            serverId: 12,
            serverName: "Draconiros",
            guildApiKey: "api-key",
            from: "2026-12-30",
            now: NOW,
        });

        expect(result.ok).toBe(true);
        expect(mockDb.guildEvent.create).not.toHaveBeenCalled();
        expect(mockDb.guildEvent.update).toHaveBeenCalledOnce();
        const payload = mockDb.guildEvent.update.mock.calls[0][0];
        expect(payload.where).toEqual({ id: "event-existing" });
        expect(payload.data.metadata).toMatchObject({
            metamobId: 5128,
            metamobParticipantsCount: 24,
            metamobCharacterCount: 30,
        });
        // Le cache court des participants est conservé : la modale le rafraîchit ensuite.
        expect(payload.data.metadata.metamobParticipants).toHaveLength(1);
    });

    it("annule les imports d'un autre serveur quand la guilde change de serveur", async () => {
        mockGetKralamoureEvents.mockResolvedValue([
            {
                id: 6001,
                event_datetime: "2026-12-31T19:00:00.000Z",
                description: "Nouveau serveur",
                creator: "Organisateur",
                participants_count: 4,
                character_count: 4,
                server: { id: 12, name: "Draconiros", community: "France", game_version: { id: 1, name: "Dofus (Unity)" } },
            },
        ]);
        mockDb.guildEvent.findMany.mockResolvedValue([
            {
                id: "event-old-server",
                title: "Ouverture Kralamoure (Imagiro)",
                description: "old",
                startDate: new Date("2026-12-31T19:00:00.000Z"),
                endDate: new Date("2026-12-31T20:00:00.000Z"),
                status: "PUBLISHED",
                metadata: { isKralamoure: true, metamobId: 6002, metamobServerId: 7, serverName: "Imagiro" },
            },
        ]);

        await syncGuildKralamoureEvents({
            guildId: "guild-internal-1",
            serverId: 12,
            serverName: "Draconiros",
            guildApiKey: "api-key",
            from: "2026-12-30",
            now: NOW,
        });

        expect(mockDb.guildEvent.update).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { id: "event-old-server" },
                data: expect.objectContaining({ status: "CANCELLED" }),
            }),
        );
    });

    it("réactive un import annulé automatiquement (sans recréer de doublon)", async () => {
        mockGetKralamoureEvents.mockResolvedValue([
            {
                id: 5128,
                event_datetime: "2026-12-30T17:00:00.000Z",
                description: "Raid Kralamoure",
                creator: "HighVi",
                participants_count: 24,
                character_count: 30,
                server: { id: 12, name: "Draconiros", community: "France", game_version: { id: 1, name: "Dofus (Unity)" } },
            },
        ]);
        mockDb.guildEvent.findMany.mockResolvedValue([
            {
                id: "event-auto-cancelled",
                title: "Ouverture Kralamoure (Draconiros)",
                description: "old",
                startDate: new Date("2026-12-30T17:00:00.000Z"),
                endDate: new Date("2026-12-30T18:00:00.000Z"),
                status: "CANCELLED",
                metadata: {
                    isKralamoure: true,
                    metamobId: 5128,
                    metamobServerId: 12,
                    serverName: "Draconiros",
                    metamobParticipantsCount: 13,
                    kralamoureAutoCancelled: true,
                },
            },
        ]);

        await syncGuildKralamoureEvents({
            guildId: "guild-internal-1",
            serverId: 12,
            serverName: "Draconiros",
            guildApiKey: "api-key",
            from: "2026-12-30",
            now: NOW,
        });

        expect(mockDb.guildEvent.create).not.toHaveBeenCalled();
        const payload = mockDb.guildEvent.update.mock.calls[0][0];
        expect(payload.where).toEqual({ id: "event-auto-cancelled" });
        expect(payload.data.status).toBe("PUBLISHED");
        expect(payload.data.metadata.kralamoureAutoCancelled).toBeUndefined();
        expect(payload.data.metadata.metamobParticipantsCount).toBe(24);
    });

    it("ne réconcilie rien si la récupération Metamob échoue", async () => {
        mockGetKralamoureEvents.mockRejectedValue(new Error("boom"));
        mockDb.guildEvent.findMany.mockResolvedValue([
            {
                id: "event-existing",
                title: "Ouverture Kralamoure (Draconiros)",
                startDate: new Date("2026-12-31T19:00:00.000Z"),
                endDate: new Date("2026-12-31T20:00:00.000Z"),
                status: "PUBLISHED",
                metadata: { isKralamoure: true, metamobId: 1, serverName: "Draconiros" },
            },
        ]);

        const result = await syncGuildKralamoureEvents({
            guildId: "guild-internal-1",
            serverId: 12,
            serverName: "Draconiros",
            guildApiKey: "api-key",
            from: "2026-12-30",
            now: NOW,
        });

        expect(result.ok).toBe(false);
        expect(mockDb.guildEvent.findMany).not.toHaveBeenCalled();
        expect(mockDb.guildEvent.update).not.toHaveBeenCalled();
    });
});

describe("Sondage de dates interdit sur un événement Kralamoure", () => {
    it("le service refuse la gestion et les cibles pour un event Kralamoure", async () => {
        mockDb.guildEvent.findFirst.mockResolvedValue({
            creatorId: "user-1",
            type: "EVENT_GUILD",
            status: "PUBLISHED",
            metadata: { isKralamoure: true, metamobId: 5128 },
        });

        const state = await getPostDatePollSourceState(
            "CALENDAR_EVENT",
            "event-krala",
            "guild-internal-1",
            "discord-guild-1",
            { userId: "user-1", isAdmin: true, canManageCalendar: true },
        );

        expect(state).toMatchObject({ exists: true, canManage: false, sourceOpen: false, targets: [] });
    });

    it("la modale ne rend pas la section sondage pour un event Kralamoure", () => {
        const modal = codeOnly("src/components/calendar/event-detail-modal.tsx");
        expect(modal).toMatch(/\{!isKrala\s*&&\s*\(\s*<PostDatePollSection/);
        const service = codeOnly("src/server/polls/post-date-poll-service.ts");
        expect(service).toContain("isKralamoureEvent");
    });
});

describe("Icône officielle du Kralamoure (monstre 423) partout", () => {
    it("la source unique pointe vers le proxy d'asset du monstre 423", () => {
        expect(KRALAMOURE_ICON_PATH).toBe("/api/assets-dofus/monsters/423");
        expect(KRALAMOURE_IMAGE_PATH).toBe(KRALAMOURE_ICON_PATH);
        expect(resolveEventImagePath("KRALAMOURE")).toBe(KRALAMOURE_ICON_PATH);
    });

    it("plus aucune surface du code n'utilise l'ancienne icône kralamoure.webp", () => {
        const files = [
            "src/components/calendar/event-detail-modal.tsx",
            "src/components/calendar/event-card.tsx",
            "src/components/calendar/calendar-grid.tsx",
            "src/components/layout/event-ticker.tsx",
            "src/components/landing/wakfu/product-window.tsx",
        ];
        for (const file of files) {
            expect(read(file), file).not.toContain("/assets/calendar/kralamoure.webp");
        }
    });

    it("les compteurs Kralamoure partagent la même source (carte liste + métadonnées détail)", () => {
        expect(kralamoureParticipantsCount({ metamobParticipantsCount: 24, metamobParticipants: [] })).toBe(24);
        expect(kralamoureParticipantsCount({ metamobParticipantsCount: 0, metamobParticipants: [{ username: "A" }] })).toBe(0);
        expect(kralamoureParticipantsCount({ metamobParticipants: [{ username: "A" }, { username: "B" }] })).toBe(2);
        expect(kralamoureParticipantsCount(null)).toBe(0);
        const card = read("src/components/calendar/event-card.tsx");
        expect(card).toMatch(/\{displayAttendeeCount\}\{event\.maxParticipants/);
        expect(card).toContain("kralamoureParticipantsCount(eventMetadata)");
        const actions = read("src/server/actions/calendar-actions.ts");
        expect(actions).toContain("metamobParticipantsCount: details.participants_count");
    });
});

describe("Onglet Quête Ocre — plus d'icône couronne", () => {
    it("le bento et l'onglet Ocre n'importent plus Crown", () => {
        const bento = read("src/components/profile/profile-bento-grid.tsx");
        expect(bento).not.toMatch(/\bCrown\b/);
        expect(bento).toContain('ocre: { iconType: "none" }');
        const tab = read("src/components/profile/profile-ocre-tab.tsx");
        expect(tab).not.toMatch(/\bCrown\b/);
    });
});
