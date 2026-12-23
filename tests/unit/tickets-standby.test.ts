/**
 * ⏸️ Tickets — mise en stand-by (bouton Discord + boîte de réception staff).
 *
 * Deux natures de tests :
 *   · **pur** : état stand-by, nommage emoji, boutons et embeds ;
 *   · **gardes de source** : migration additive, handler gardé, actions dashboard.
 */

import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import {
    buildTicketStandBy,
    isTicketStandByActive,
    readTicketStandBy,
    ticketStandByButtonLabel,
    ticketStandByEmbedLine,
} from "@/lib/tickets/standby";
import {
    formatStandbyTicketChannelName,
    formatTicketChannelName,
} from "@/lib/tickets/channel-name-format";
import {
    readTicketNamingSettings,
    writeTicketPermissionSettings,
    readTicketPermissionSettings,
    ticketButtonLayoutForMotif,
} from "@/lib/tickets/category-permissions";
import {
    resolveTicketButton,
    ticketButtonLayout,
    writeTicketButtonSettings,
    readTicketButtonSettings,
} from "@/lib/tickets/button-config";
import {
    buildActionRows,
    buildTicketWelcomeEmbed,
} from "@/lib/tickets/embeds";
import { parseTicketCustomId, resolveTicketAccessLevel } from "@/lib/tickets/interaction-routing";

const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
const codeOnly = (source: string) =>
    source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");
function functionBody(source: string, name: string): string {
    const start = source.indexOf(`function ${name}`);
    if (start === -1) return "";
    const end = source.indexOf("\n}\n", start);
    return end === -1 ? source.slice(start) : source.slice(start, end + 3);
}
const customIds = (rows: ReturnType<typeof buildActionRows>) =>
    rows.flatMap((row) => row.components.map((component) => String(component.custom_id)));

const ACTIONS = "src/server/actions/ticket-bot-actions.ts";
const ROUTE = "src/app/api/discord/interactions/route.ts";
const INBOX = "src/app/dashboard/[guildId]/tickets/_components/tabs/ticket-inbox-tab.tsx";
const SETTINGS = "src/app/dashboard/[guildId]/tickets/_components/tabs/ticket-settings-tab.tsx";

const VARS = { number: 42, user: "Wylan", journey: "Support" };

describe("état stand-by — pur et fail-closed", () => {
    it("construit et relit un état borné", () => {
        const state = buildTicketStandBy({
            at: "2026-12-20T12:00:00.000Z",
            byDiscordId: "123456789012345678",
            byName: "  Wylan \u0000 ",
        });
        expect(state).toEqual({
            at: "2026-12-20T12:00:00.000Z",
            byDiscordId: "123456789012345678",
            byName: "Wylan",
        });
        expect(readTicketStandBy(state)).toEqual(state);
        expect(buildTicketStandBy({ at: "pas-une-date", byName: "X" })).toBeNull();
    });

    it("toute valeur non nulle compte comme une pause (même illisible)", () => {
        expect(isTicketStandByActive(null)).toBe(false);
        expect(isTicketStandByActive(undefined)).toBe(false);
        expect(isTicketStandByActive({})).toBe(true);
        expect(isTicketStandByActive("corrompu")).toBe(true);
        expect(ticketStandByEmbedLine("corrompu", "fr")).toContain("auteur inconnu");
        expect(ticketStandByEmbedLine(null, "fr")).toBeNull();
    });

    it("affiche l'auteur et la date relative dans l'embed", () => {
        const state = { at: "2026-12-20T12:00:00.000Z", byDiscordId: null, byName: "Wylan" };
        const line = ticketStandByEmbedLine(state, "fr");
        expect(line).toContain("Mis en stand-by par Wylan");
        expect(line).toMatch(/<t:\d+:R>/);
        expect(ticketStandByEmbedLine(state, "en")).toContain("On hold by Wylan");
    });

    it("le libellé du bouton bascule Stand-by / Reprendre (FR/EN)", () => {
        expect(ticketStandByButtonLabel(null, "fr")).toBe("Stand-by");
        expect(ticketStandByButtonLabel({ at: new Date().toISOString(), byName: "X" }, "fr")).toBe("Reprendre");
        expect(ticketStandByButtonLabel(null, "en")).toBe("Standby");
        expect(ticketStandByButtonLabel({ at: new Date().toISOString(), byName: "X" }, "en")).toBe("Resume");
    });
});

describe("nom du salon en stand-by", () => {
    it("défaut : ⏸️-standby-0042 (emoji conservé, numéro sur 4 chiffres)", () => {
        expect(formatStandbyTicketChannelName("", VARS)).toBe("⏸️-standby-0042");
        expect(formatStandbyTicketChannelName(null, VARS)).toBe("⏸️-standby-0042");
    });

    it("respecte un motif personnalisé avec placeholders et emoji de tête", () => {
        expect(formatStandbyTicketChannelName("⏸️-{journey}-{num}", VARS)).toBe("⏸️-support-0042");
        expect(formatStandbyTicketChannelName("📦-pause-{user}", VARS)).toBe("📦-pause-wylan");
        expect(formatStandbyTicketChannelName("standby-{num}", VARS)).toBe("standby-0042");
    });

    it("garde l'assainissement existant (accents, ponctuation seule) et la borne 100", () => {
        expect(formatTicketChannelName("Fermé — {journey}", VARS)).toBe("ferme-support");
        expect(formatTicketChannelName("!!!", VARS)).toBe("ticket-0042");
        const long = formatStandbyTicketChannelName("⏸️-standby-{user}", {
            ...VARS,
            user: "Pseudo " + "x".repeat(200),
        });
        expect(long.length).toBeLessThanOrEqual(100);
        expect(long.startsWith("⏸️-standby-")).toBe(true);
    });

    it("lit et écrit `standbyChannelPattern` dans settingsJson", () => {
        const written = writeTicketPermissionSettings(
            { closedChannelPattern: "clos-{num}" },
            { standbyChannelPattern: "  ⏸️-pause-{num}  " }
        );
        expect(readTicketNamingSettings(written)).toEqual({
            closedChannelPattern: "clos-{num}",
            standbyChannelPattern: "⏸️-pause-{num}",
        });
        expect(readTicketNamingSettings(null)).toEqual({
            closedChannelPattern: "",
            standbyChannelPattern: "",
        });
    });
});

describe("bouton stand-by dans le salon", () => {
    it("la barre d'un ticket vivant est : Prendre en charge · Stand-by · Fermer", () => {
        expect(ticketButtonLayout("OPEN").map((b) => b.key)).toEqual(["claim", "standby", "close"]);
        expect(ticketButtonLayout("CLAIMED").map((b) => b.key)).toEqual(["claim", "standby", "close"]);
    });

    it("devient « Reprendre » (▶️, style vert) quand le ticket est en pause", () => {
        const idle = resolveTicketButton("standby", null, "fr");
        expect(idle).toMatchObject({ label: "Stand-by", emoji: "⏸️", access: "staff" });

        const active = resolveTicketButton("standby", null, "fr", "CLAIMED", true);
        expect(active).toMatchObject({ label: "Reprendre", emoji: "▶️" });

        const state = { at: "2026-12-20T12:00:00.000Z", byDiscordId: "123456789012345678", byName: "Wylan" };
        const rows = buildActionRows({ ticketId: "t1", status: "CLAIMED", standBy: state });
        expect(customIds(rows)).toEqual(["tb:claim:t1", "tb:standby:t1", "tb:close:t1"]);
        const standbyComponent = rows[0].components[1] as unknown as {
            label?: string;
            style?: number;
            emoji?: { name?: string };
        };
        expect(standbyComponent.label).toBe("Reprendre");
        expect(standbyComponent.style).toBe(3);
        expect(standbyComponent.emoji).toEqual({ name: "▶️" });

        const idleRows = buildActionRows({ ticketId: "t1", status: "OPEN" });
        const idleComponent = idleRows[0].components[1] as unknown as { label?: string; style?: number };
        expect(idleComponent.label).toBe("Stand-by");
        expect(idleComponent.style).toBe(2);
    });

    it("respecte le droit configuré (disabled retire le bouton) et la surcharge par motif", () => {
        expect(ticketButtonLayout("OPEN", { standby: { access: "disabled" } }).map((b) => b.key)).toEqual([
            "claim",
            "close",
        ]);
        expect(ticketButtonLayoutForMotif("OPEN", { standby: { disabled: true } }, null).map((b) => b.key)).toEqual([
            "claim",
            "close",
        ]);
        const renamedIdle = ticketButtonLayoutForMotif(
            "OPEN",
            { standby: { label: "Pause" } },
            null,
            "fr",
            { standBy: false }
        ).find((b) => b.key === "standby");
        expect(renamedIdle?.label).toBe("Pause");
        // En pause, le libellé « Reprendre » n'est pas écrasé par le nom de motif.
        const renamedActive = ticketButtonLayoutForMotif(
            "OPEN",
            { standby: { label: "Pause" } },
            null,
            "fr",
            { standBy: true }
        ).find((b) => b.key === "standby");
        expect(renamedActive?.label).toBe("Reprendre");
    });

    it("persiste les réglages du bouton standby comme les autres", () => {
        const written = writeTicketButtonSettings({}, { standby: { label: "Pause", emoji: "⏸️", access: "staff" } });
        expect(readTicketButtonSettings(written).standby).toEqual({
            label: "Pause",
            emoji: "⏸️",
            access: "staff",
        });
    });

    it("l'embed d'accueil affiche l'auteur, la date relative et passe en ambre", () => {
        const state = { at: "2026-12-20T12:00:00.000Z", byDiscordId: "123456789012345678", byName: "Wylan" };
        const embed = buildTicketWelcomeEmbed({
            ticketNumber: 42,
            journeyName: "Support",
            creatorDiscordId: "123456789012345678",
            statusLabel: "Pris en charge",
            standBy: state,
        });
        const fields = embed.fields as Array<{ name: string; value: string }>;
        const standbyField = fields.find((field) => field.name.includes("Stand-by"));
        expect(standbyField?.value).toContain("Mis en stand-by par Wylan");
        expect(standbyField?.value).toMatch(/<t:\d+:R>/);
        expect(embed.color).toBe(0xf59e0b);
    });

    it("le routage reconnaît `tb:standby:<id>` comme action staff", () => {
        const parsed = parseTicketCustomId("tb:standby:ticket1");
        expect(parsed).toMatchObject({ kind: "standby", access: "staff", ticketId: "ticket1" });
        expect(resolveTicketAccessLevel("tb:standby:ticket1")).toBe("staff");
    });
});

describe("stand-by — câblage serveur, migration et dashboard", () => {
    it("colonne `standBy Json?` nullable sans défaut + migration additive", () => {
        const schema = read("prisma/schema.prisma");
        expect(schema).toMatch(/standBy\s+Json\?/);
        const migration = "prisma/migrations/20270210000000_ticket_record_standby/migration.sql";
        expect(existsSync(migration)).toBe(true);
        const sql = read(migration);
        expect(sql).toContain('ADD COLUMN IF NOT EXISTS "standBy" JSONB');
        expect(sql).not.toMatch(/DEFAULT/i);
    });

    it("le handler Discord est gardé par le bouton `standby` et réutilise le cœur partagé", () => {
        const actions = codeOnly(read(ACTIONS));
        const handler = functionBody(actions, "internalHandleTicketStandby");
        expect(handler).toContain("guardTicketAction(");
        expect(handler).toContain('buttonKey: "standby"');
        expect(handler).toContain("applyTicketStandbyState(");
        expect(actions).toContain("STANDBY_ON");
        expect(actions).toContain("STANDBY_OFF");
        expect(actions).toContain("renameTicketChannelOnStandby(");
        expect(actions).toContain("restoreTicketChannelNameOnStandby(");
        expect(actions).toContain("standBy: { equals: Prisma.DbNull }");
        expect(actions).toContain("standBy: { not: Prisma.DbNull }");
        // La fermeture solde la pause.
        expect((actions.match(/standBy: Prisma\.DbNull/g) || []).length).toBeGreaterThanOrEqual(3);
        const route = codeOnly(read(ROUTE));
        expect(route).toContain('action === "standby"');
        expect(route).toContain("internalHandleTicketStandby(");
        // Le stand-by générique (DJ/Songes/Calendrier) ne doit pas avaler `tb:standby:<ticket>`.
        expect(route).toMatch(/action === "standby"\s*&&\s*prefix !== "tb"/);
        const genericIdx = route.indexOf('action === "standby" && prefix !== "tb"');
        const ticketIdx = route.indexOf('prefix === "tb"');
        const ticketHandlerIdx = route.indexOf("internalHandleTicketStandby(");
        expect(genericIdx).toBeGreaterThan(-1);
        expect(ticketIdx).toBeGreaterThan(-1);
        expect(ticketHandlerIdx).toBeGreaterThan(ticketIdx);
    });

    it("l'action dashboard est autorisée, limitée en fréquence et isole la guilde", () => {
        const action = functionBody(codeOnly(read(ACTIONS)), "setTicketStandbyAction");
        expect(action).toContain("getUserContext(guildId)");
        expect(action).toContain("canManageTickets");
        expect(action).toContain("rateLimit(");
        expect(action).toContain("guildId: guildConfig.id");
        expect(action).toContain("revalidatePath(");
    });

    it("le renommage d'état passe par `renameChannel` brut (emoji conservé)", () => {
        const naming = codeOnly(read("src/server/tickets/channel-naming.ts"));
        expect(naming).toContain("renameChannel(");
        expect(naming).not.toContain("renameChannelDiscord(");
        expect(naming).toContain("renameTicketChannelOnStandby");
        expect(naming).toContain("restoreTicketChannelNameOnStandby");
    });

    it("la synchronisation de pseudo garde le motif stand-by", () => {
        const sync = codeOnly(read("src/server/ticket-channel-names.ts"));
        expect(sync).toContain("isTicketStandByActive(ticket.standBy)");
        expect(sync).toContain("ticketStandbyChannelName(");
    });

    it("la boîte de réception expose badge, filtre et bouton ; les réglages le motif", () => {
        const inbox = codeOnly(read(INBOX));
        expect(inbox).toContain("setTicketStandbyAction");
        expect(inbox).toContain("isTicketStandByActive");
        expect(inbox).toContain('value="STANDBY"');
        expect(inbox).toContain("⏸️ Stand-by");
        expect(inbox).toContain("Reprendre");
        const settings = codeOnly(read(SETTINGS));
        expect(settings).toContain("standbyChannelPattern");
        expect(settings).toContain("formatStandbyTicketChannelName");
        expect(settings).toContain("DEFAULT_STANDBY_CHANNEL_PATTERN");
        const actions = codeOnly(read(ACTIONS));
        expect(actions).toContain("standbyChannelPattern: patch.standbyChannelPattern");
    });
});
