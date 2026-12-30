/**
 * Audit perf P1 — gardes de non-régression des pages dashboard lentes.
 * On verrouille la structure (pas de rendu, pas de base) : pas de lecture en double,
 * pas de round-trip JSON inutile, lectures indépendantes parallélisées, cache court
 * du nom de salon Discord et squelettes `loading.tsx` présents.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { serializeDates } from "@/lib/serialize-dates";

const read = (path: string) => readFileSync(path, "utf8");
const codeOf = (path: string) =>
    read(path)
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/(^|[^:])\/\/[^\n]*/g, "$1");

function functionBody(source: string, name: string): string {
    const start = source.indexOf(`export async function ${name}`);
    expect(start, `fonction absente : ${name}`).toBeGreaterThan(-1);
    const end = source.indexOf("\nexport ", start + 1);
    return source.slice(start, end === -1 ? undefined : end);
}

describe("Audit perf P1 — pages dashboard", () => {
    it("Quêtes Dofus : plus de seconde lecture du guide Rush en cas normal, repli si le détail échoue", () => {
        const page = codeOf("src/app/dashboard/[guildId]/quetes-dofus/page.tsx");
        expect(page).toContain('getOptimizedGuideDetail("rush-sylvestre"');
        expect(page).toContain("rushDetail?.success && rushDetail.guide");
        const fetchStart = page.indexOf("await Promise.all([");
        const fetchEnd = page.indexOf("]);", fetchStart);
        const fetchBlock = page.slice(fetchStart, fetchEnd);
        expect(fetchBlock).not.toContain("optimizedGuide.findUnique");
        expect(page).toContain("rushGuide = await loadRushGuideFallbackFlags();");
        expect(page.match(/db\.optimizedGuide\.findUnique/g) ?? []).toHaveLength(1);
        expect(page.indexOf("db.optimizedGuide.findUnique")).toBeGreaterThan(
            page.indexOf("async function loadRushGuideFallbackFlags"),
        );
    });

    it("Quêtes Dofus : lectures indépendantes parallélisées dans les actions", () => {
        const actions = codeOf("src/server/actions/dofus-quest-actions.ts");
        const listBody = functionBody(actions, "getDofusListWithProgress");
        expect(listBody).toContain("Promise.all");
        expect(listBody).toContain("const [items, questProgress, profile] = await Promise.all([");

        const statsBody = functionBody(actions, "getGuildDofusStats");
        expect(statsBody).toContain("Promise.all");
        expect(statsBody).toContain("const [memberProfiles, dofusItems, allProgress, activeQuests] = await Promise.all([");
    });

    it("Guide optimisé : la lecture des donjons chevauche l'enrichissement PNJ", () => {
        const actions = codeOf("src/server/actions/optimized-guide-actions.ts");
        const detailBody = functionBody(actions, "getOptimizedGuideDetail");
        expect(detailBody).toContain("dungeonsPromise");
        expect(detailBody.indexOf("dungeonsPromise =")).toBeLessThan(
            detailBody.indexOf("await enrichRushSequencesNpc("),
        );
        expect((actions.match(/await enrichRushSequencesNpc\(/g) ?? [])).toHaveLength(2);
    });

    it("Profil : activité bornée à 12 semaines et répartition par catégorie sur tout l'historique", () => {
        const actions = codeOf("src/server/actions/profile-actions.ts");
        const statsBody = functionBody(actions, "getProfileStats");
        expect(statsBody).toContain(
            "const [weeklySubmissions, totalMissionsCount, recentSubmissions, memberSubmissions, totalGuildMissions] = await Promise.all([",
        );
        // Requête bornée 12 semaines : select minimal status + createdAt seulement.
        expect(statsBody).toMatch(
            /createdAt: \{ gte: twelveWeeksAgo \},\s*\},\s*select: \{\s*status: true,\s*createdAt: true,\s*\},/,
        );
        // Répartition par catégorie : requête all-time séparée, select minimal sans include.
        expect(statsBody).toMatch(
            /where: \{ profileId: profile\.id \},\s*select: \{\s*status: true,\s*mission: \{ select: \{ category: true \} \},\s*\},/,
        );
        expect(statsBody).not.toContain("include: { mission: { select: { category: true } } }");
        expect(statsBody).toContain("recentSubmissions.forEach(s => {");
        expect(statsBody).toContain("memberSubmissions.forEach(s => {");

        const profileBody = functionBody(actions, "getUserProfile");
        expect(profileBody).toContain("const [activeServices, pendingSubmission] = await Promise.all([");
    });

    it("Services et Marché : plus de round-trip JSON inutile, dates sérialisées en ISO", () => {
        for (const file of [
            "src/app/dashboard/[guildId]/services/page.tsx",
            "src/app/dashboard/[guildId]/marche/page.tsx",
            "src/app/dashboard/[guildId]/marche/[listingId]/page.tsx",
            "src/app/dashboard/[guildId]/marche/moderation/page.tsx",
        ]) {
            const source = codeOf(file);
            expect(source, file).not.toContain("JSON.parse(JSON.stringify");
            expect(source, file).toContain("serializeDates(");
        }
    });

    it("serializeDates convertit récursivement toutes les dates en ISO sans muter les autres valeurs", () => {
        const input = {
            createdAt: new Date("2026-01-02T03:04:05.000Z"),
            updatedAt: new Date("2026-02-03T04:05:06.000Z"),
            deletedAt: null,
            nested: {
                stats: [{ dueDate: new Date("2026-03-04T05:06:07.000Z"), label: "ok" }],
            },
        };
        const out = serializeDates(input) as unknown as {
            createdAt: string;
            updatedAt: string;
            deletedAt: null;
            nested: { stats: { dueDate: string; label: string }[] };
        };
        expect(out).toEqual({
            createdAt: "2026-01-02T03:04:05.000Z",
            updatedAt: "2026-02-03T04:05:06.000Z",
            deletedAt: null,
            nested: { stats: [{ dueDate: "2026-03-04T05:06:07.000Z", label: "ok" }] },
        });
        expect(typeof out.createdAt).toBe("string");
        expect(typeof out.nested.stats[0].dueDate).toBe("string");
    });

    it("Services : le nom du salon Discord est mis en cache avec un TTL court", () => {
        const page = codeOf("src/app/dashboard/[guildId]/services/page.tsx");
        expect(page).toContain("LOANS_CHANNEL_NAME_TTL_MS");
        expect(page).toContain("loansChannelNameCache");
        expect(page).toContain("getLoansChannelNameCached");
        expect(page).toContain("loansChannelNamePromise");
    });

    it("des squelettes loading.tsx couvrent les segments lents", () => {
        for (const file of [
            "src/app/dashboard/[guildId]/quetes-dofus/loading.tsx",
            "src/app/dashboard/[guildId]/profile/loading.tsx",
            "src/app/dashboard/[guildId]/services/loading.tsx",
            "src/app/dashboard/[guildId]/calendar/loading.tsx",
            "src/app/dashboard/[guildId]/marche/loading.tsx",
            "src/app/dashboard/[guildId]/marche/[listingId]/loading.tsx",
            "src/app/dashboard/[guildId]/marche/moderation/loading.tsx",
        ]) {
            expect(existsSync(file), file).toBe(true);
            const source = codeOf(file);
            expect(source, file).toContain("Skeleton");
            expect(source, file).toContain("aria-busy");
        }
    });
});
