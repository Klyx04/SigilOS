/**
 * Invitation Discord Skull King — construction pure du message, action de réglage
 * staff (Paramètres > Mini-jeux) et câblage (onglet, proxy, migration additive).
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const m = vi.hoisted(() => ({
    auth: vi.fn(),
    guard: vi.fn(),
    rateLimit: vi.fn(),
    validateChannel: vi.fn(),
    findUnique: vi.fn(),
    updateMany: vi.fn(),
    revalidatePath: vi.fn(),
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

vi.mock("@/auth", () => ({ auth: (...args: unknown[]) => m.auth(...args) }));
vi.mock("@/server/guards", () => ({
    requireGuildConfigAccess: (...args: unknown[]) => m.guard(...args),
}));
vi.mock("@/lib/ratelimit", () => ({ rateLimit: (...args: unknown[]) => m.rateLimit(...args) }));
vi.mock("@/server/discord", () => ({
    validateChannelBelongsToGuild: (...args: unknown[]) => m.validateChannel(...args),
}));
vi.mock("@/lib/prisma", () => ({
    db: {
        guildConfig: {
            findUnique: (...args: unknown[]) => m.findUnique(...args),
            updateMany: (...args: unknown[]) => m.updateMany(...args),
        },
    },
}));
vi.mock("next/cache", () => ({
    revalidatePath: (...args: unknown[]) => m.revalidatePath(...args),
}));
vi.mock("@/lib/logger", () => ({ logger: m.logger }));

import {
    SKULL_KING_INVITE_BUTTON_LABEL,
    SKULL_KING_INVITE_TITLE,
    buildSkullKingInviteMessage,
    buildSkullKingInviteUrl,
    sanitizeInviteGuildName,
} from "@/lib/games/skull-king/invite";
import {
    getMiniGameNotifySettings,
    saveMiniGameNotifySettings,
} from "@/server/actions/minigames-settings-actions";
import { getVisibleSettingsNav, SETTINGS_TAB_MODULES } from "@/lib/settings-nav";

const ROOT = resolve(process.cwd());
const read = (file: string) => readFileSync(resolve(ROOT, file), "utf8");

const GUILD_ID = "1290442961380835451";
const CHANNEL_ID = "200000000000000009";
const BASE_URL = "https://beta.sigilos.fr/";

describe("Invitation Skull King — message pur", () => {
    it("construit l'URL exacte avec ?room= et normalise la base (sans slash final)", () => {
        expect(
            buildSkullKingInviteUrl({
                baseUrl: "https://beta.sigilos.fr///",
                guildId: GUILD_ID,
                roomId: "SK-AB C/D",
            }),
        ).toBe(
            `https://beta.sigilos.fr/dashboard/${GUILD_ID}/mini-jeux/skull-king?room=SK-AB%20C%2FD`,
        );
        expect(() =>
            buildSkullKingInviteUrl({ baseUrl: "   ", guildId: GUILD_ID, roomId: "SK-ABC234" }),
        ).toThrow();
        expect(() =>
            buildSkullKingInviteUrl({ baseUrl: BASE_URL, guildId: GUILD_ID, roomId: "  " }),
        ).toThrow();
    });

    it("produit un embed + bouton lien (style 5), sans mention ni ping", () => {
        const message = buildSkullKingInviteMessage({
            guildId: GUILD_ID,
            roomId: "SK-ABC234",
            baseUrl: BASE_URL,
            guildName: "Les Pirates",
        });
        const url = `https://beta.sigilos.fr/dashboard/${GUILD_ID}/mini-jeux/skull-king?room=SK-ABC234`;

        expect(message.content).toBe("");
        expect(message.allowed_mentions).toEqual({ parse: [] });
        expect(message.embeds).toHaveLength(1);
        expect(message.embeds[0].title).toBe(SKULL_KING_INVITE_TITLE);
        expect(message.embeds[0].description).toContain("**Les Pirates**");
        expect(message.embeds[0].description).toContain("Un salon du Roi des Crânes vient d'être ouvert");
        expect(message.embeds[0].description).toContain("Rejoindre le salon");
        expect(message.components).toEqual([
            {
                type: 1,
                components: [
                    {
                        type: 2,
                        style: 5,
                        label: SKULL_KING_INVITE_BUTTON_LABEL,
                        url,
                    },
                ],
            },
        ]);
        expect(JSON.stringify(message)).not.toMatch(/@everyone|@here/i);
    });

    it("nettoie le nom de guilde (mentions, markdown, longueur) sans jamais injecter @everyone", () => {
        const dirty = "Les *Pirates* @everyone @here [x](y) " + "A".repeat(200);
        const clean = sanitizeInviteGuildName(dirty);
        expect(clean.length).toBeLessThanOrEqual(64);
        expect(clean).not.toMatch(/@everyone|@here|[*[\]()]/i);
        expect(clean.startsWith("Les Pirates x y")).toBe(true);

        const message = buildSkullKingInviteMessage({
            guildId: GUILD_ID,
            roomId: "SK-ABC234",
            baseUrl: BASE_URL,
            guildName: dirty,
        });
        expect(JSON.stringify(message)).not.toMatch(/@everyone|@here/i);
        expect(message.embeds[0].description.length).toBeLessThan(4096);
    });

    it("tolère l'absence de nom de guilde", () => {
        const message = buildSkullKingInviteMessage({
            guildId: GUILD_ID,
            roomId: "SK-ABC234",
            baseUrl: BASE_URL,
            guildName: null,
        });
        expect(message.embeds[0].description.startsWith("Un salon du Roi des Crânes")).toBe(true);
    });
});

describe("Réglage staff — salon de notification Skull King", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        m.auth.mockResolvedValue({ user: { id: "user-1" } });
        m.guard.mockResolvedValue({ isAuthorized: true });
        m.rateLimit.mockResolvedValue({ success: true, remaining: 9, reset: 0 });
        m.validateChannel.mockResolvedValue(true);
        m.findUnique.mockResolvedValue({ skullKingNotifyChannelId: CHANNEL_ID });
        m.updateMany.mockResolvedValue({ count: 1 });
    });

    it("refuse une requête non authentifiée sans appeler la garde", async () => {
        m.auth.mockResolvedValue(null);
        expect((await getMiniGameNotifySettings(GUILD_ID)).success).toBe(false);
        expect((await saveMiniGameNotifySettings(GUILD_ID, CHANNEL_ID)).success).toBe(false);
        expect(m.guard).not.toHaveBeenCalled();
        expect(m.updateMany).not.toHaveBeenCalled();
    });

    it("refuse un rôle sans accès aux paramètres (fail-closed)", async () => {
        m.guard.mockResolvedValue({ isAuthorized: false, error: "Forbidden" });
        expect((await getMiniGameNotifySettings(GUILD_ID)).success).toBe(false);
        const save = await saveMiniGameNotifySettings(GUILD_ID, CHANNEL_ID);
        expect(save.success).toBe(false);
        expect(save.error).toBe("Forbidden");
        expect(m.findUnique).not.toHaveBeenCalled();
        expect(m.updateMany).not.toHaveBeenCalled();
    });

    it("lit le salon configuré (ou null si absent)", async () => {
        const res = await getMiniGameNotifySettings(GUILD_ID);
        expect(res).toEqual({
            success: true,
            data: { skullKingNotifyChannelId: CHANNEL_ID },
        });
        expect(m.findUnique).toHaveBeenCalledWith({
            where: { discordGuildId: GUILD_ID },
            select: { skullKingNotifyChannelId: true },
        });

        m.findUnique.mockResolvedValue(null);
        expect(await getMiniGameNotifySettings(GUILD_ID)).toEqual({
            success: true,
            data: { skullKingNotifyChannelId: null },
        });
    });

    it("valide le snowflake Zod avant toute écriture", async () => {
        for (const invalid of ["#general", "42", "123456789012345678901234", "  abc  "]) {
            const res = await saveMiniGameNotifySettings(GUILD_ID, invalid);
            expect(res.success, invalid).toBe(false);
        }
        expect(m.validateChannel).not.toHaveBeenCalled();
        expect(m.updateMany).not.toHaveBeenCalled();
    });

    it("refuse un salon d'une autre guilde (isolation vérifiée serveur)", async () => {
        m.validateChannel.mockResolvedValue(false);
        const res = await saveMiniGameNotifySettings(GUILD_ID, CHANNEL_ID);
        expect(res.success).toBe(false);
        expect(res.error).toContain("n'appartient pas");
        expect(m.validateChannel).toHaveBeenCalledWith(CHANNEL_ID, GUILD_ID);
        expect(m.updateMany).not.toHaveBeenCalled();
    });

    it("refuse sous rate limit", async () => {
        m.rateLimit.mockResolvedValue({ success: false, remaining: 0, reset: 0 });
        expect((await saveMiniGameNotifySettings(GUILD_ID, CHANNEL_ID)).success).toBe(false);
        expect(m.updateMany).not.toHaveBeenCalled();
    });

    it("enregistre un salon valide puis revalide les paramètres", async () => {
        const res = await saveMiniGameNotifySettings(GUILD_ID, ` ${CHANNEL_ID} `);
        expect(res).toEqual({ success: true });
        expect(m.validateChannel).toHaveBeenCalledWith(CHANNEL_ID, GUILD_ID);
        expect(m.updateMany).toHaveBeenCalledWith({
            where: { discordGuildId: GUILD_ID },
            data: { skullKingNotifyChannelId: CHANNEL_ID },
        });
        expect(m.revalidatePath).toHaveBeenCalledWith(`/dashboard/${GUILD_ID}/admin/settings`);
    });

    it("accepte « désactivé » (null) sans interroger Discord", async () => {
        const res = await saveMiniGameNotifySettings(GUILD_ID, null);
        expect(res).toEqual({ success: true });
        expect(m.validateChannel).not.toHaveBeenCalled();
        expect(m.updateMany).toHaveBeenCalledWith({
            where: { discordGuildId: GUILD_ID },
            data: { skullKingNotifyChannelId: null },
        });
    });

    it("échoue proprement si la guilde est introuvable ou si la base échoue", async () => {
        m.updateMany.mockResolvedValue({ count: 0 });
        const missing = await saveMiniGameNotifySettings(GUILD_ID, CHANNEL_ID);
        expect(missing.success).toBe(false);
        expect(m.revalidatePath).not.toHaveBeenCalled();

        m.updateMany.mockRejectedValue(new Error("db down"));
        const failed = await saveMiniGameNotifySettings(GUILD_ID, CHANNEL_ID);
        expect(failed.success).toBe(false);
        expect(m.logger.error).toHaveBeenCalled();
    });
});

describe("Câblage — onglet Mini-jeux, client, proxy et migration", () => {
    it("l'onglet Mini-jeux est lié au module minigames et masqué quand il est coupé", () => {
        expect(SETTINGS_TAB_MODULES["minijeux"]).toBe("minigames");
        const groups = [
            { title: "Par Module", items: [{ id: "minijeux", module: "minigames" }] },
        ];
        expect(getVisibleSettingsNav(groups, { minigames: false })).toEqual([]);
        expect(getVisibleSettingsNav(groups, { minigames: true })).toHaveLength(1);
        expect(getVisibleSettingsNav(groups, null)).toHaveLength(1);
    });

    it("la page Paramètres déclare et rend le panneau Mini-jeux sous canViewSettings", () => {
        const page = read("src/app/dashboard/[guildId]/admin/settings/page.tsx");
        expect(page).toContain('id: "minijeux"');
        expect(page).toContain('module: "minigames"');
        expect(page).toContain("Gamepad2");
        expect(page).toContain("MiniGamesSettingsClient");
        expect(page).toContain('resolvedTab === "minijeux" && <MiniGamesSettingsClient');
        expect(page).toContain("canViewSettings");
    });

    it("le client expose la description, le sélecteur de salon et l'option désactivée", () => {
        const client = read(
            "src/app/dashboard/[guildId]/admin/_components/minigames-settings-client.tsx",
        );
        expect(client).toContain("Notifications de parties — Skull King");
        expect(client).toContain("Quand un salon du Roi des Crânes est créé");
        expect(client).toContain("Rejoindre le salon");
        expect(client).toContain("DiscordChannelPicker");
        expect(client).toContain("getMiniGameNotifySettings");
        expect(client).toContain("saveMiniGameNotifySettings");
        expect(client).toContain("Désactivé");
    });

    it("le proxy préserve ?room= via /login?callbackUrl= pour un visiteur non connecté", () => {
        const proxy = read("src/proxy.ts");
        expect(proxy).toContain("skull-king");
        expect(proxy).toContain("!hasSession");
        expect(proxy).toContain('new URL("/login", nextUrl)');
        expect(proxy).toContain('loginUrl.searchParams.set("callbackUrl"');
        expect(proxy).toContain("NextResponse.redirect(loginUrl)");
        expect(proxy).toContain("nextUrl.pathname}${nextUrl.search}");
    });

    it("le manager notifie une seule fois à la création, en best-effort", () => {
        const manager = read("src/server/games/SkullKing/SkullKingManager.ts");
        expect(manager).toContain("void this.notifyRoomCreated(identity.guildId, roomId)");
        expect(manager).toContain("skullKingNotifyChannelId");
        expect(manager).toContain("buildSkullKingInviteMessage");
        expect(manager).toContain("sendDiscordRawMessage");
        expect(manager).toContain("process.env.DISCORD_BOT_TOKEN");
        expect(manager).not.toContain("console.log");
    });

    it("la migration est additive et sans destruction", () => {
        const sql = read(
            "prisma/migrations/20271231160000_add_skullking_notify_channel/migration.sql",
        );
        expect(sql).toContain('ADD COLUMN IF NOT EXISTS "skullKingNotifyChannelId" TEXT');
        expect(sql).not.toMatch(/DROP\s/i);
        expect(sql).not.toMatch(/DELETE\s+FROM/i);
        expect(sql).not.toMatch(/UPDATE\s+"/i);
    });
});
