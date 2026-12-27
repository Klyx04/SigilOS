/**
 * Hydratation — dashboard et fiche membre : zéro dépendance à l'horloge / au fuseau
 * du navigateur pendant le rendu SSR.
 *
 * Mesure Sentry du 27/12/2026 : `JAVASCRIPT-NEXTJS-3C` (/dashboard/:guildId, 88 événements)
 * et `JAVASCRIPT-NEXTJS-3D` (/dashboard/:guildId/members/:slug, 34 événements) —
 * « server rendered text didn't match the client ».
 *
 * Causes mesurées :
 *  - `UpcomingEventsWidget` formatait `HH:mm` en heure locale serveur (UTC) côté SSR
 *    puis Europe/Paris côté navigateur, et calculait « Aujourd'hui » / la semaine
 *    avec `new Date()` au rendu ;
 *  - `SuccessSync` rendait `successPoints.toLocaleString()` (séparateur de milliers
 *    dépendant de l'ICU) et une date sans fuseau explicite ;
 *  - `HeroHeader` formatait les dates de profil sans fuseau (`toLocaleDateString`).
 *
 * Ce verrou est statique (même doctrine que `hydration-pip-capability`) : le premier
 * rendu client doit rester strictement identique au HTML serveur.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const read = (rel: string) => readFileSync(rel, "utf8");

const WIDGET = "src/app/dashboard/[guildId]/_components/upcoming-events-widget.tsx";
const SUCCESS = "src/components/profile/success-sync.tsx";
const HERO = "src/components/profile/hero-header.tsx";

describe("hydratation — dashboard et fiche membre déterministes", () => {
    it("l'agenda du dashboard ne rend les heures et jours relatifs qu'après montage", () => {
        const src = read(WIDGET);
        expect(src).toContain("const [mounted, setMounted] = useState(false)");
        expect(src).toMatch(/useEffect\(\(\) => \{\s*setMounted\(true\);\s*\}, \[\]\);/);
        const guard = src.indexOf("if (!mounted)");
        expect(guard).toBeGreaterThan(-1);
        // Le formatage horaire (fuseau navigateur) vit APRÈS la garde de montage.
        expect(src.slice(guard)).toContain('format(new Date(event.startDate), "HH:mm")');
    });

    it("les points de succès et la date de dernière synchro sont formatés de façon déterministe", () => {
        const src = read(SUCCESS);
        expect(src).toContain("formatGroupedInteger(successPoints)");
        expect(src).toContain("formatGroupedInteger(previewData.points)");
        expect(src).not.toContain("successPoints.toLocaleString()");
        expect(src).not.toContain("previewData.points.toLocaleString()");
        expect(src).toContain('timeZone: "Europe/Paris"');
    });

    it("l'en-tête de profil formate ses dates dans le fuseau de la guilde", () => {
        const src = read(HERO);
        expect(src).toContain('timeZone: "Europe/Paris"');
        expect(src).toMatch(/toLocaleDateString\("fr-FR", \{ month: 'long', year: 'numeric', timeZone: "Europe\/Paris" \}\)/);
    });
});
