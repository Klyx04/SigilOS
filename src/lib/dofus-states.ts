/**
 * Noms des **états de sorts** du client Dofus Unity (`spell-states.json`, exporté par
 * `scripts/siphon-unity-bestiary.py` avec le bestiaire local).
 *
 * Pourquoi ce module : les effets Unity contiennent des lignes `État 7205`, `État 7399`…
 * (ids numériques d'états). Les fiches (boss, monstres, Titans, overlay, Succès) affichaient
 * donc `État 7399` au lieu de `État Protection Ivoire`. La résolution se fait **côté serveur**
 * au moment de construire la fiche, pour que toutes les surfaces reçoivent des libellés
 * lisibles sans embarquer 6 574 noms dans le bundle navigateur.
 *
 * Règle pure de transformation + lecture locale en cache (aucun appel réseau).
 */
import fs from "node:fs";
import path from "node:path";

let statesCache: Map<number, string> | null = null;
const STATE_REFERENCE = /État\s+(\d+)/;
const STATE_REFERENCE_GLOBAL = /État\s+(\d+)/g;

function loadStates(): Map<number, string> {
    if (statesCache) return statesCache;
    const map = new Map<number, string>();
    try {
        const file = path.join(process.cwd(), "public", "game-data", "spell-states.json");
        const raw = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
        for (const [id, name] of Object.entries(raw ?? {})) {
            const numericId = Math.floor(Number(id));
            const label = typeof name === "string" ? name.trim() : "";
            if (numericId > 0 && label) map.set(numericId, label);
        }
    } catch {
        // Fail-soft : sans référentiel on laisse les libellés tels quels.
    }
    statesCache = map;
    return map;
}

/** Remplace chaque `État <id>` connu par `État <nom>` (les ids inconnus restent inchangés). */
export function resolveDofusStateLabels(text: string | null | undefined): string {
    if (!text || !STATE_REFERENCE.test(text)) return text ?? "";
    const states = loadStates();
    if (states.size === 0) return text;
    let changed = false;
    const out = text.replace(STATE_REFERENCE_GLOBAL, (match, rawId) => {
        const name = states.get(Number(rawId));
        if (!name) return match;
        changed = true;
        return `État ${name}`;
    });
    return changed ? out : text;
}

/**
 * Applique `resolveDofusStateLabels` à toutes les chaînes d'un payload de fiche
 * (sorts, effets, passifs, descriptions) sans toucher aux autres valeurs.
 */
export function resolveDofusStateLabelsDeep<T>(value: T): T {
    if (loadStates().size === 0) return value;
    let changed = false;
    const walk = (node: unknown): unknown => {
        if (typeof node === "string") {
            const next = resolveDofusStateLabels(node);
            if (next !== node) changed = true;
            return next;
        }
        if (Array.isArray(node)) return node.map(walk);
        if (node && typeof node === "object") {
            const out: Record<string, unknown> = {};
            for (const [key, child] of Object.entries(node as Record<string, unknown>)) {
                out[key] = walk(child);
            }
            return out;
        }
        return node;
    };
    const out = walk(value);
    return (changed ? out : value) as T;
}
