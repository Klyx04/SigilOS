#!/usr/bin/env node
/**
 * Siphon des **sorts communs** (DofusDB `/spells` + `/spell-levels`)
 * → `src/data/common-spells.json` (fichier statique versionné, lu sans réseau par l'app).
 *
 * Pourquoi un script : opération d'exploitation ponctuelle (9 sorts officiels, tous grades,
 * jets normaux et critiques), pas un geste d'utilisateur. Toute la normalisation vit dans
 * `src/lib/common-spells-siphon.ts` — aucune règle n'est dupliquée ici.
 *
 * Usage (depuis la racine du dépôt) :
 *   npx tsx scripts/siphon-common-spells.ts           # dry-run : mesure et affiche, n'écrit rien
 *   npx tsx scripts/siphon-common-spells.ts --apply   # écrit src/data/common-spells.json
 *
 * ⚠️ La prod DofusDB (`api.dofusdb.fr`) est la source de vérité ; le script échoue si un sort
 * officiel manque, n'a aucun grade ou n'a pas d'icône `sort_<iconId>` valide.
 */

import fs from "node:fs";
import path from "node:path";
import { dofusdbFetch } from "../src/lib/dofusdb-fetch";
import {
    COMMON_SPELL_SOURCES,
    normalizeCommonSpellsFromDofusDb,
    type CommonSpellsFile,
} from "../src/lib/common-spells-siphon";

const OUTPUT_PATH = path.resolve(process.cwd(), "src/data/common-spells.json");
const apply = process.argv.includes("--apply");

async function fetchSpellsAndLevels(): Promise<{ spells: any[]; levels: any[] }> {
    const ids = COMMON_SPELL_SOURCES.map((source) => source.officialId);
    const spellQuery = ids.map((id) => `id[$in][]=${id}`).join("&");
    const spells = await dofusdbFetch<any[]>(`/spells?${spellQuery}&$limit=50&lang=fr`);
    if (!spells) {
        throw new Error("DofusDB injoignable ou réponse vide sur /spells");
    }

    const levelIds = Array.from(
        new Set(
            spells
                .flatMap((spell) => (Array.isArray(spell?.spellLevels) ? spell.spellLevels : []))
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

    return { spells, levels };
}

async function main(): Promise<void> {
    const { spells, levels } = await fetchSpellsAndLevels();
    const normalized = normalizeCommonSpellsFromDofusDb(spells, levels);

    const payload: CommonSpellsFile = {
        source: "https://api.dofusdb.fr (spells + spell-levels, prod)",
        generatedAt: new Date().toISOString().slice(0, 10),
        spells: normalized,
    };

    const mode = apply ? "APPLY" : "DRY-RUN";
    console.log(`[common-spells] ${mode} — ${normalized.length} sort(s) officiel(s) normalisé(s)`);
    for (const spell of normalized) {
        const damages = spell.damages.map((d) => `${d.element} ${d.min}-${d.max}`).join(", ") || "aucun";
        const crit = (spell.critDamages ?? []).map((d) => `${d.element} ${d.min}-${d.max}`).join(", ") || "aucun";
        console.log(
            `[common-spells] ${spell.id} ← DofusDB ${spell.dofusdbId} · ${spell.name} · ` +
                `${spell.grades?.length ?? 0} grade(s) · défaut g${spell.grade} · jets [${damages}] · crit [${crit}]`,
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
