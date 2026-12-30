import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

/**
 * Sources du découpage `DofusbookPreview` : l'orchestrateur, le helper pur
 * `dofus-preview-build` et tous les sous-composants de `src/components/dofus/preview/`.
 * Les gardes de source lisent l'union pour suivre un symbole déplacé sans affaiblir
 * l'assertion (même niveau de vérification comportementale / DA).
 */
export const PREVIEW_ORCHESTRATOR = "src/components/dofus/dofusbook-preview.tsx";
export const PREVIEW_DIR = "src/components/dofus/preview";
export const PREVIEW_LIB = "src/lib/dofus-preview-build.ts";

export function previewSourceFiles(root = process.cwd()): string[] {
    const dir = path.join(root, PREVIEW_DIR);
    const components = readdirSync(dir)
        .filter((name) => /\.(ts|tsx)$/.test(name))
        .sort()
        .map((name) => `${PREVIEW_DIR}/${name}`);
    return [PREVIEW_ORCHESTRATOR, PREVIEW_LIB, ...components];
}

export function readPreviewSources(root = process.cwd()): string {
    return previewSourceFiles(root)
        .map((rel) => readFileSync(path.join(root, rel), "utf8"))
        .join("\n");
}
