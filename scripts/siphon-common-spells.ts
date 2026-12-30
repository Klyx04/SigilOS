#!/usr/bin/env node
/**
 * Siphon de repli des **sorts communs** (DofusDB `/spell-variants?breedId=19` + `/spell-levels`)
 * → `src/data/common-spells.json` (fichier statique versionné, lu sans réseau par l'app).
 *
 * ⚠️ La source primaire à l'exécution est le **snapshot client** (Passe F → `ClassSpellbook`
 * #0, voir `src/lib/common-spells-snapshot.ts`). Ce script ne sert qu'à régénérer le repli
 * statique embarqué (prod/local hors snapshot) : mesuré le 30/12/2026, breed 19 = **12 paires
 * = 24 sorts** (type 21 « Communs » + type 463 « Variantes Communs »).
 *
 * Usage (depuis la racine du dépôt) :
 *   npx tsx scripts/siphon-common-spells.ts           # dry-run : mesure et affiche, n'écrit rien
 *   npx tsx scripts/siphon-common-spells.ts --apply   # écrit src/data/common-spells.json
 *
 * ⚠️ La prod DofusDB (`api.dofusdb.fr`) est la source de vérité du repli ; le script échoue
 * si aucune paire commune, aucun grade ou aucune icône `sort_<iconId>` valide n'est résolu.
 */

import fs from "node:fs";
import path from "node:path";
import { dofusdbFetch } from "../src/lib/dofusdb-fetch";
import {
    COMMON_SPELL_DOFUSDB_BREED_ID,
    normalizeCommonSpellsFromDofusDbVariants,
    selectCommonSpellVariantPairs,
    type CommonSpellsFile,
} from "../src/lib/common-spells-siphon";

const OUTPUT_PATH = path.resolve(process.cwd(), "src/data/common-spells.json");
const apply = process.argv.includes("--apply");

async function fetchCommonSpellVariantsAndLevels(): Promise<{ variants: any[]; levels: any[] }> {
    const variants = await dofusdbFetch<any[]>(
        `/spell-variants?breedId=${COMMON_SPELL_DOFUSDB_BREED_ID}&$limit=50&lang=fr`,
    );
    if (!variants || variants.length === 0) {
        throw new Error("DofusDB injoignable ou réponse vide sur /spell-variants");
    }
    const pairs = selectCommonSpellVariantPairs(variants);
    if (pairs.length === 0) {
        throw new Error(`Aucune paire de sorts communs dans /spell-variants?breedId=${COMMON_SPELL_DOFUSDB_BREED_ID}`);
    }

    const levelIds = Array.from(
        new Set(
            pairs
                .flatMap((pair) => pair.spells)
                .flatMap((spell) => {
                    const raw = spell?.spellLevels;
                    if (Array.isArray(raw)) return raw;
                    if (typeof raw === "string") return raw.split(/\s+/);
                    return [];
                })
                .map((id: unknown) => Number(id))
                .filter((id: number) => Number.isFinite(id) && id > 0),
        ),
    );

    const levels: any[] = [];
    for (let i = 0; i < levelIds.length; i += 40) {
        const chunk = levelIds.slice(i, i + 40);
        const query = chunk.map((id) => `id[$in][]=${id}`).join("&");
        const rows = await dofusdbFetch<any[]>(`/spell-levels?${query}&$limit=50&lang=fr`);
        if (!rows) {
            throw new Error("DofusDB injoignable ou réponse vide sur /spell-levels");
        }
        levels.push(...rows);
    }

    return { variants, levels };
}

async function main(): Promise<void> {
    const { variants, levels } = await fetchCommonSpellVariantsAndLevels();
    const normalized = normalizeCommonSpellsFromDofusDbVariants(variants, levels);

    const payload: CommonSpellsFile = {
        source: "https://api.dofusdb.fr (spell-variants breed 19 + spell-levels, prod)",
        generatedAt: new Date().toISOString().slice(0, 10),
        spells: normalized,
    };

    const mode = apply ? "APPLY" : "DRY-RUN";
    console.log(`[common-spells] ${mode} — ${normalized.length} sort(s) officiel(s) normalisé(s)`);
    for (const spell of normalized) {
        const damages = spell.damages.map((d) => `${d.element} ${d.min}-${d.max}`).join(", ") || "aucun";
        const crit = (spell.critDamages ?? []).map((d) => `${d.element} ${d.min}-${d.max}`).join(", ") || "aucun";
        console.log(
            `[common-spells] ${spell.id} ← DofusDB ${spell.dofusdbId} · ${spell.name}` +
                `${spell.isVariant ? " (variante)" : ""} · ${spell.grades?.length ?? 0} grade(s) · défaut g${spell.grade} · ` +
                `jets [${damages}] · crit [${crit}]`,
        );
    }

    if (!apply) {
        console.log("[common-spells] dry-run : aucun fichier écrit (relancer avec --apply).");
        return;
    }

    fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
    fs.writeFileSync(OUTPUT_PATH, `${JSON.stringify(payload, null, 4)}\n`, "utf8");
    console.log(`[common-spells] écrit ${path.relative(process.cwd(), OUTPUT_PATH)}`);
}

main().catch((error) => {
    console.error("[common-spells] échec :", error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
});
