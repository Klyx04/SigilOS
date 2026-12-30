/**
 * Garde de câblage (lecture source) — **assistant de publication du Marché**.
 *
 * Décision user du 18/09/2026 : le choix des rôles à mentionner (« Qui veux-tu
 * prévenir ? ») et l'aperçu du nombre de membres notifiés avaient leur étape
 * dédiée (5). Simplification du wizard (lot Marché 4d) : les étapes 4 et 5 sont
 * **fusionnées** en une seule étape 4 « Publication » — l'aperçu Discord
 * (`MarketPublishStep`) et la notification (`MarketNotifyStep`) cohabitent,
 * avec un seul bouton Publier, et le wizard de création passe à **4 étapes**.
 *
 * Ce test verrouille le nouveau câblage pour qu'on ne sépare plus la
 * notification de l'étape de publication, sans perdre les gardes du bloc
 * Notification (audience serveur, détail par rôle, aucun pseudo publié).
 *
 * Vitest tourne en environnement `node` : on lit les sources (aucun rendu Next
 * hors requête), même approche que `market-discord-route-wiring.test.ts`.
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const CREATE = "src/app/dashboard/[guildId]/marche/_components/market-create-client.tsx";
const PUBLISH = "src/app/dashboard/[guildId]/marche/_components/market-publish-step.tsx";
const NOTIFY = "src/app/dashboard/[guildId]/marche/_components/market-notify-step.tsx";

function read(path: string): string {
    return readFileSync(path, "utf8");
}

/** Retire les commentaires : on verrouille le **code**, pas la prose. */
function codeOnly(source: string): string {
    return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");
}

const CREATE_CODE = codeOnly(read(CREATE));
const PUBLISH_CODE = codeOnly(read(PUBLISH));
const NOTIFY_CODE = codeOnly(read(NOTIFY));

describe("Assistant Marché — étape 4 « Publication » unique (aperçu + notification)", () => {
    it("rend `MarketNotifyStep` avec `MarketPublishStep` dans la même étape 4", () => {
        expect(CREATE_CODE).toMatch(
            /!isEdit && step === 4 && \(\s*<>[\s\S]*?<MarketPublishStep[\s\S]*?<MarketNotifyStep[\s\S]*?<\/>/
        );
        // Plus aucune étape 5 dans l'assistant.
        expect(CREATE_CODE).not.toMatch(/step === 5/);
    });

    it("affiche 4 étapes en création (… Publication) et 3 en édition", () => {
        expect(CREATE_CODE).toMatch(/stepCount=\{isEdit \? 3 : 4\}/);
        expect(CREATE_CODE).toMatch(/"Prix", "Publication"/);
        expect(CREATE_CODE).not.toMatch(/"Publication", "Notification"/);
        expect(CREATE_CODE).not.toMatch(/stepCount\?: 3 \| 5/);
    });

    it("publie depuis la DERNIÈRE étape (publication + notification réunies)", () => {
        const publishIndex = CREATE_CODE.indexOf("handleSubmit(true)");
        expect(publishIndex, "bouton de publication introuvable").toBeGreaterThan(-1);
        // La branche qui porte le bouton est bien celle de l'étape 4.
        const branch = CREATE_CODE.slice(Math.max(0, publishIndex - 600), publishIndex);
        expect(branch).toMatch(/!isEdit && step === 4/);
    });

    it("l'étape « Publication » (aperçu) ne gère pas elle-même la sélection de rôles", () => {
        expect(PUBLISH_CODE, "la sélection de rôles vit dans MarketNotifyStep").not.toMatch(
            /onTogglePing/
        );
        expect(
            PUBLISH_CODE,
            "l'estimation d'audience appartient au bloc Notification"
        ).not.toMatch(/estimateMarketPingAudience/);
    });

    it("le bloc Notification affiche l'audience serveur ET le détail par rôle", () => {
        expect(NOTIFY_CODE).toMatch(/estimateMarketPingAudience\(guildId, selectedPingIds\)/);
        expect(NOTIFY_CODE, "compteur global").toMatch(/membre\(s\) seront notifiés/);
        expect(NOTIFY_CODE, "détail par rôle").toMatch(/audience\.perRole/);
        expect(NOTIFY_CODE, "aucun pseudo publié (compteur seulement)").not.toMatch(/discordId/);
    });
});
