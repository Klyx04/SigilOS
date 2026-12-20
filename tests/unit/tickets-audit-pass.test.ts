/**
 * 🎫 Tickets — passe d'audit (transcripts honnêtes, sécurité, perf, hygiène VPS).
 *
 * Deux natures de tests, comme le veut la maison :
 *   · **pur** : les composants Discord masquent réellement le bouton Transcript ;
 *   · **gardes de source** : les correctifs qui vivent dans des actions `"use server"`
 *     ou des scripts VPS sont verrouillés là où ils vivent.
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { buildActionRows, buildModerationRows } from "@/lib/tickets/embeds";

const ACTIONS = "src/server/actions/ticket-bot-actions.ts";
const ROUTE = "src/app/api/discord/interactions/route.ts";
const INBOX = "src/app/dashboard/[guildId]/tickets/_components/tabs/ticket-inbox-tab.tsx";
const SETTINGS = "src/app/dashboard/[guildId]/tickets/_components/tabs/ticket-settings-tab.tsx";
const TRANSCRIPTS = "src/app/dashboard/[guildId]/tickets/_components/tabs/ticket-transcripts-tab.tsx";
const MANAGER = "src/app/dashboard/[guildId]/tickets/_components/ticket-bot-manager.tsx";
const PAGE = "src/app/dashboard/[guildId]/tickets/page.tsx";
const JANITOR = "scripts/database-janitor.ts";
const MAINTENANCE = "scripts/maintenance.sh";

const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
const codeOnly = (source: string) =>
    source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

/** Corps d'une fonction, du `function <nom>` à l'accolade fermante en début de ligne. */
function functionBody(source: string, name: string): string {
    const start = source.indexOf(`function ${name}`);
    if (start === -1) return "";
    const end = source.indexOf("\n}\n", start);
    return end === -1 ? source.slice(start) : source.slice(start, end + 3);
}

const customIds = (rows: ReturnType<typeof buildActionRows>) =>
    rows.flatMap((row) => row.components.map((component) => String(component.custom_id)));

describe("transcripts — le bouton n'apparaît jamais quand c'est désactivé", () => {
    it("barre d'accueil fermée : Transcript masqué si `enableTranscripts: false`", () => {
        const ids = customIds(buildActionRows({ ticketId: "t1", status: "CLOSED", enableTranscripts: false }));
        expect(ids).toEqual(["tb:reopen:t1", "tb:delete:t1"]);
        expect(ids).not.toContain("tb:transcript:t1");
    });

    it("message de modération : même règle que la barre d'accueil", () => {
        const withArchive = customIds(buildModerationRows("t1", "fr", null, null, true));
        expect(withArchive).toContain("tb:transcript:t1");
        const withoutArchive = customIds(buildModerationRows("t1", "fr", null, null, false));
        expect(withoutArchive).not.toContain("tb:transcript:t1");
        expect(withoutArchive).toEqual(["tb:reopen:t1", "tb:delete:t1"]);
    });

    it("les DEUX chemins de fermeture transmettent l'état effectif des archives", () => {
        const code = codeOnly(read(ACTIONS));
        // Accueil (argument nommé) + modération (5ᵉ argument positionnel) sur les DEUX chemins.
        for (const name of ["closeTicketAction", "internalHandleTicketClose"]) {
            const body = functionBody(code, name);
            expect(body, `${name} : accueil sans enableTranscripts`).toContain(
                "enableTranscripts: archiveConfig.enableTranscripts"
            );
            expect(body, `${name} : message de modération sans enableTranscripts`).toMatch(
                /buildModerationRows\([\s\S]*?archiveConfig\.enableTranscripts/
            );
        }
    });

    it("copie refusée avant capture et avant audit quand les archives sont désactivées", () => {
        const body = functionBody(codeOnly(read(ACTIONS)), "internalHandleTicketTranscript");
        expect(body).toContain("ticketArchiveConfig(");
        expect(body).toContain("if (!archiveConfig.enableTranscripts)");
        // L'audit n'est écrit qu'après un vrai succès (archive non vide).
        const auditIdx = body.indexOf("ticketAuditLog.create");
        const emptyIdx = body.indexOf("archive.kinds.length === 0");
        expect(auditIdx).toBeGreaterThan(-1);
        expect(emptyIdx).toBeGreaterThan(-1);
        expect(emptyIdx).toBeLessThan(auditIdx);
    });

    it("réglages : le verrou plateforme désactive l'interrupteur des archives", () => {
        const code = codeOnly(read(SETTINGS));
        expect(code).toContain("platformTranscriptsLocked");
        expect(code).toContain("disabled={platformTranscriptsLocked}");
        expect(code).toContain("platformLimits?.transcriptsEnabled");
    });

    it("onglet Archives : état désactivé + rétention réelle (plus de « 7 jours » en dur)", () => {
        const code = codeOnly(read(TRANSCRIPTS));
        expect(code).not.toContain("Rétention souveraine de 7 jours");
        expect(code).toContain("transcriptsEnabled");
        expect(code).toContain("retentionArchiveDays");
        expect(code).toContain("Archives désactivées");
        const manager = codeOnly(read(MANAGER));
        expect(manager).toContain("platformLimits?.transcriptsEnabled");
        expect(manager).toContain("retentionArchiveDays");
    });
});

describe("boîte de réception — mensonges d'affichage corrigés", () => {
    it("les cartes affichent le parcours v2 en priorité", () => {
        const code = codeOnly(read(INBOX));
        expect(code).toContain("ticket.journey?.emoji || ticket.category?.emoji");
        expect(code).toContain("ticket.journey?.name || ticket.category?.name");
    });

    it("le lien d'archive lit la collection `transcripts` (jamais l'ancien champ `transcript`)", () => {
        const code = codeOnly(read(INBOX));
        expect(code).not.toContain("selectedTicket.transcript &&");
        expect(code).not.toContain("selectedTicket.transcript.secretToken");
        expect(code).toContain("selectedShareableTranscript");
    });

    it("la modale de fermeture ne promet plus de supprimer le salon", () => {
        const code = codeOnly(read(INBOX));
        expect(code).not.toContain("supprimera le salon Discord associé");
        expect(code).toContain("conservera le salon Discord");
    });
});

describe("sécurité & intégrité des actions de ticket", () => {
    it("note interne : appartenance du ticket à la guilde vérifiée + contenu borné", () => {
        const body = functionBody(codeOnly(read(ACTIONS)), "addTicketNoteAction");
        expect(body).toContain("ticketRecord.findUnique");
        expect(body).toContain("guildId: guildConfig.id");
        expect(body).toContain("TICKET_NOTE_MAX_LENGTH");
    });

    it("prendre en charge / libérer : update conditionnel sur un statut actif", () => {
        const code = codeOnly(read(ACTIONS));
        for (const name of ["claimTicketAction", "unclaimTicketAction"]) {
            const body = functionBody(code, name);
            expect(body, `${name} doit garder l'état dans le WHERE`).toContain("ticketRecord.updateMany(");
            expect(body).toContain('status: { in: ["OPEN", "CLAIMED", "PENDING_USER"] }');
            expect(body).toContain("result.count === 0");
        }
    });

    it("fermeture dashboard : refuse déjà fermé et protège la bascule par un WHERE", () => {
        const body = functionBody(codeOnly(read(ACTIONS)), "closeTicketAction");
        expect(body).toContain('if (ticket.status === "CLOSED")');
        expect(body).toContain("ticketRecord.updateMany(");
        expect(body).toContain('status: { not: "CLOSED" }');
    });

    it("renommage dashboard : résultat Discord réellement vérifié, jamais de faux succès", () => {
        const body = functionBody(codeOnly(read(ACTIONS)), "renameTicketAction");
        expect(body).toContain("const renamed = await renameChannelDiscord(");
        expect(body).toContain("if (!renamed.success)");
        expect(body).toContain("cleanName.length");
    });

    it("les mutations staff sont limitées en fréquence", () => {
        const code = codeOnly(read(ACTIONS));
        for (const name of [
            "claimTicketAction",
            "unclaimTicketAction",
            "addTicketNoteAction",
            "closeTicketAction",
            "renameTicketAction",
            "deleteTicketRecordAction",
        ]) {
            expect(functionBody(code, name), `${name} sans rateLimit`).toContain("rateLimit(");
        }
    });

    it("le schéma public de configuration n'écrase plus `settingsJson` en aveugle", () => {
        const code = codeOnly(read(ACTIONS));
        const start = code.indexOf("const TicketGuildConfigSchema");
        const end = code.indexOf("});", start);
        const schema = code.slice(start, end);
        expect(start).toBeGreaterThan(-1);
        expect(schema).not.toContain("settingsJson");
    });

    it("commandes personnalisées : STAFF_ONLY et CUSTOM_ROLES échouent fermé sans droit explicite", () => {
        const code = codeOnly(read(ROUTE));
        expect(code).not.toContain("allStaffRoleIds.length === 0 ||");
        expect(code).not.toContain("allowed.length === 0 ||");
        expect(code).toContain("allStaffRoleIds.length > 0");
        expect(code).toContain("allowed.length > 0");
    });

    it("legacy SupportTicket : la création n'est plus une server action publique", () => {
        const legacy = codeOnly(read("src/server/actions/ticket-actions.ts"));
        expect(legacy).not.toContain("export async function createSupportTicket");
        const core = codeOnly(read("src/server/support-tickets/create.ts"));
        expect(core).not.toContain('"use server"');
        expect(core).toContain("export async function createSupportTicket");
        const route = codeOnly(read(ROUTE));
        expect(route).toContain("@/server/support-tickets/create");
    });
});

describe("performance & données", () => {
    it("aucun HTML de transcript n'est envoyé au navigateur", () => {
        const code = codeOnly(read(ACTIONS));
        expect(code).not.toContain("transcripts: true");
        expect(code).toContain("TICKET_TRANSCRIPT_META_SELECT");
        expect(code).not.toContain("storageRef: true");
    });

    it("les statistiques utilisent un agrégat au lieu de charger tous les avis", () => {
        const body = functionBody(codeOnly(read(ACTIONS)), "getTicketStatsAction");
        expect(body).toContain("ticketFeedback.aggregate(");
        expect(body).not.toContain("ticketFeedback.findMany(");
    });

    it("le dashboard ne se limite plus silencieusement à la première page de 30 tickets", () => {
        const code = codeOnly(read(PAGE));
        expect(code).toContain("perPage: 100");
        expect(code).toContain("totalPages");
        expect(code).toMatch(/for\s*\(/);
    });
});

describe("hygiène VPS & rétention", () => {
    it("le janitor purge les brouillons de tickets expirés", () => {
        const script = read(JANITOR);
        expect(script).toContain("ticketDraft.deleteMany");
        expect(script).toContain("expiresAt: { lt: ticketNow }");
    });

    it("le vacuum journald n'est plus conditionné à apt-get update", () => {
        const script = read(MAINTENANCE);
        const aptBlock = script.slice(
            script.indexOf("if sudo -n apt-get update"),
            script.indexOf("else", script.indexOf("if sudo -n apt-get update"))
        );
        expect(aptBlock).not.toContain("journalctl --vacuum-time=7d");
        expect(script).toContain("sudo -n journalctl --vacuum-time=7d");
    });

    it("rotation des logs locaux : troncature sur place (pas de mv qui laisse le cron écrire dans .old)", () => {
        const script = read(MAINTENANCE);
        expect(script).toContain("truncate -s 0");
        expect(script).not.toMatch(/find "\$LOG_DIR" -name "\*\.log" -size \+10M -type f -exec mv/);
    });
});
