/**
 * 🚦 Sommaire `/bestiaire` — le coût **par visite** (mesure du 12/10/2026).
 *
 * Constat user : « cette page lag comme pas possible, le scroll infini, les images mettent un temps
 * fou à charger, l'impression que ça fait lagger notre site ».
 *
 * **Mesures bêta** : 6,4 Mo de HTML (**285 Ko** compressés), **4 399 `<img>`**, **8 982 liens**,
 * **1,9 s** de TTFB, et surtout `Cache-Control: private, no-store, max-age=0` **malgré**
 * `export const revalidate = 3600` — parce que la page appelle `auth()`/`headers()` (nonce CSP) et
 * est donc rendue **à chaque visite**, en relisant **5 129** monstres.
 *
 * Ce verrou protège la correction retenue : la **donnée** est mise en cache 1 h (`withCache`, Redis,
 * repli automatique sur la source) et le **navigateur** ignore les familles hors écran. Une page
 * 100 % statique est volontairement exclue : `src/lib/csp.ts` construit un `script-src` **nonce-based
 * sans `'unsafe-inline'`**, donc les JSON-LD (nonce par requête) seraient bloqués.
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const REPO_ROOT = path.resolve(__dirname, "../..");
const read = (rel: string) => fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");

describe("sommaire /bestiaire — donnée mise en cache, hors-écran ignoré", () => {
    const actions = read("src/server/actions/game-data-actions.ts");
    const catalog = read("src/lib/monster-catalog.ts");

    it("`getBestiaryHub` passe par `withCache` avec un TTL d'une heure", () => {
        expect(catalog).toContain('export const BESTIARY_HUB_CACHE_KEY = "bestiary:hub:v4";');
        expect(actions).toContain("const BESTIARY_HUB_TTL_SECONDS = 3600;");
        expect(actions).toContain("withCache(");
        expect(actions).toContain("() => !degraded");
        // La clé inclut l'état base : un apply Passe E la fait changer sans purge Redis manuelle.
        expect(actions).toContain("async function bestiaryHubCacheKey");
        expect(actions).toContain("db.monsterStat.aggregate");
    });

    it("`withCache` accepte un prédicat pour ne jamais persister un résultat dégradé", () => {
        const cache = read("src/lib/cache.ts");
        expect(cache).toContain("shouldCache?: (value: T) => boolean");
        expect(cache).toContain("!shouldCache || shouldCache(data)");
    });

    it("la construction du sommaire est PURE (cachable telle quelle, aucune IO)", () => {
        // Fin de bloc robuste (le dépôt est en CRLF) : on s'arrête à la prochaine déclaration.
        const start = actions.indexOf("function buildBestiaryHubPayload");
        const rest = actions.slice(start);
        const end = rest.search(/\n(?:export )?(?:async )?function\s/);
        const builder = end > 0 ? rest.slice(0, end) : rest;
        expect(builder.length).toBeGreaterThan(500);
        expect(builder).not.toMatch(/\bawait\b/);
        expect(builder).not.toContain("db.");
    });

    it("la pagination serveur remplace le hub client massif et les cartes gardent lazy/dimensions", () => {
        const lib = read("src/lib/bestiary-catalog.ts");
        const page = read("src/app/bestiaire/page.tsx");
        const card = read("src/app/bestiaire/_components/bestiary-monster-card.tsx");
        expect(lib).toContain("BESTIARY_PAGE_SIZE = 60");
        expect(lib).toContain("paginateBestiary");
        expect(page).toContain("paginateBestiary(");
        expect(page).toContain("isFilteredBestiaryCatalogParams");
        // Lot B : le hub complet (4 400+ entrées) n'est plus passé à un composant client.
        expect(page).not.toContain("BestiaryHubClient");
        expect(page).not.toContain("hub={hub}");
        expect(card).toContain("contentVisibility");
        expect(card).toContain("containIntrinsicSize");
        expect(card).toContain('decoding="async"');
        expect(card).toContain("width={64}");
        // Le sr-only de 7 548 liens cachés (aria-hidden) a été retiré le 23/12/2026 : aucun lien
        // caché pour Googlebot, les fiches non documentées ne sont plus des <a href>.
        expect(page).not.toContain("sr-only");
        // La liste reste complète (demande du 11/10) : le budget de liens est inchangé.
        expect(actions).toContain("BESTIARY_HUB_MAX_LINKS = 6000");
    });
});