/**
 * Alertes Sentry & CodeQL — verrous de non-régression (mesures du 26/12/2026).
 *
 * Sentry (beta, 7 j) montrait :
 *  - des mismatches d'hydratation sur le guide Rush public (portail monté uniquement
 *    côté client via `typeof document !== "undefined"`), le guide interne, les missions
 *    (`toLocaleString()` non déterministe), le dashboard (heure relative `formatDistanceToNow`)
 *    et la fiche guilde publique (date fondée formatée en UTC serveur vs Paris client) ;
 *  - un `SyntaxError` `querySelector('#1-crer-une-run')` (ID commençant par un chiffre) ;
 *  - du bruit Sentry attendu : canal Discord non configuré, rejet 4xx Metamob, timeout
 *    Redis de révocation (fail-closed) loggés en `error` ;
 *  - un N+1 `GuildConfig` sur le cron `sync-members`.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { isCalendarChannelMissingError } from "@/lib/calendar-publish-error";
import { MetamobApiError, isMetamobClientRejection } from "@/lib/metamob-client";

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

describe("Sentry — hydratation déterministe", () => {
    it("le portail flottant du guide Rush public n'est monté qu'après hydratation", () => {
        const src = read("src/app/guides/rush-sylvestre/_components/PublicRushGuideClient.tsx");
        expect(src).not.toContain('typeof document !== "undefined" &&');
        expect(src).toMatch(/hydrated &&\s*createPortal\(/);
    });

    it("le portail du guide Rush interne n'est monté qu'après montage", () => {
        const src = read("src/app/dashboard/[guildId]/quetes-dofus/guide/[slug]/RushTimelineClient.tsx");
        expect(src).not.toContain("typeof document !== 'undefined' && createPortal");
        expect(src).toContain("setPortalReady(true)");
        expect(src).toMatch(/portalReady && createPortal\(/);
    });

    it("GuildProgressBar et MissionXpOverrideControl formattent les entiers sans toLocaleString", () => {
        for (const file of [
            "src/components/missions/guild-progress-bar.tsx",
            "src/components/missions/mission-xp-override-control.tsx",
            "src/components/kamas/kama-contribution-widget.tsx",
        ]) {
            const src = read(file);
            expect(src, `${file} : toLocaleString dépend de l'ICU serveur/navigateur`).not.toMatch(
                /\.toLocaleString\(/,
            );
            expect(src, `${file} : formatage déterministe attendu`).toContain("formatGroupedInteger");
        }
    });

    it("GuildActivityFeed n'affiche l'heure relative et le compteur du jour qu'après montage", () => {
        const src = read("src/app/dashboard/[guildId]/_components/guild-activity-feed.tsx");
        expect(src).toContain("const [mounted, setMounted] = useState(false)");
        expect(src).toMatch(/mounted \? formatDistanceToNow\(/);
        expect(src).toMatch(/mounted \? countActiveActorsToday\(/);
    });

    it("la date de fondation est formatée en heure de Paris (serveur UTC = client)", () => {
        for (const file of [
            "src/app/guilds/[guildId]/_components/guild-public-view.tsx",
            "src/app/dashboard/[guildId]/guild-hub/_components/presentation-content.tsx",
            "src/app/dashboard/[guildId]/presentation/page.tsx",
        ]) {
            const src = read(file);
            expect(src, `${file} : timeZone Europe/Paris requis`).toMatch(
                /timeZone:\s*["']Europe\/Paris["']/,
            );
        }
    });
});

describe("Sentry — bugs applicatifs visibles", () => {
    it("le sommaire de la doc cible les ancres par getElementById (IDs numériques valides)", () => {
        const src = read("src/components/doc/doc-drawer.tsx");
        expect(src).not.toContain("querySelector(`#${id}`)");
        expect(src).toContain("document.getElementById(id)");
    });
});

describe("Sentry — bruit attendu hors Issue", () => {
    it("classifie le canal Discord manquant du calendrier en warn", () => {
        expect(
            isCalendarChannelMissingError("Canal Discord raid non configuré. Allez dans Admin > Raids."),
        ).toBe(true);
        expect(
            isCalendarChannelMissingError("Canal Discord non configuré. Allez dans Admin > Calendrier."),
        ).toBe(true);
        expect(isCalendarChannelMissingError("Erreur de publication Discord")).toBe(false);
        expect(isCalendarChannelMissingError(null)).toBe(false);

        const src = read("src/server/actions/calendar-actions.ts");
        expect(src).toContain("isCalendarChannelMissingError");
        expect(src).toContain('logger.warn("[Calendar] Auto-publish skipped');
    });

    it("un 4xx Metamob sur une écriture est un rejet client (warn) et non une panne", () => {
        expect(
            isMetamobClientRejection(
                new MetamobApiError("API_ERROR", "Erreur 400 lors de la mise à jour bulk"),
            ),
        ).toBe(true);
        expect(
            isMetamobClientRejection(
                new MetamobApiError("API_ERROR", "Erreur 500 lors de la mise à jour bulk"),
            ),
        ).toBe(false);
        expect(
            isMetamobClientRejection(new MetamobApiError("RATE_LIMIT", "Trop de requêtes")),
        ).toBe(false);
        expect(isMetamobClientRejection(new Error("boom"))).toBe(false);

        const src = read("src/server/actions/ocre-actions.ts");
        expect(src).toContain("const isMetamobClientRejection = isMetamobClientRejectionError(error)");
        expect(src).toContain('logger.warn("[updateUserMonsterQuantityAction] Metamob rejet client');
    });

    it("une lecture de révocation impossible reste fail-closed mais loggue en warn (hors Issue)", () => {
        const src = read("src/lib/session-revocation.ts");
        expect(src).toContain(
            'logger.warn("[SessionRevocation] lecture impossible — session refusée (fail-closed)"',
        );
        expect(src).not.toContain('logger.error("[SessionRevocation] lecture impossible');
    });
});

describe("Sentry — N+1 GuildConfig du cron sync-members", () => {
    it("précharge les GuildConfig en une requête et les passe aux fonctions par guilde", () => {
        const route = read("src/app/api/cron/sync-members/route.ts");
        expect(route).toContain("db.guildConfig.findMany");
        expect(route).toContain("notifyEndedTrialsForGuild(guildId, guild)");
        expect(route).toContain("notifyUpcomingTrialEndsForGuild(guildId, guild)");
        expect(route).toContain("syncTicketChannelNamesForGuild(guildId, guild)");
        expect(route).toContain("syncTicketChannelOrderForGuild(guildId, guild)");
    });
});
