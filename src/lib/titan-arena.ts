/**
 * Arènes de Titans — un Titan n'est pas un boss de donjon.
 *
 * Les arènes historiques (Temple de Gargandyas, Pinacle du Temple…) existent encore
 * comme lignes `Dungeon` en base, alors que les Titans sont désormais leur propre
 * catalogue (`Titan`). Sans cette règle, elles fuient dans l'Encyclopédie « Boss »,
 * les sélecteurs de donjons des défis et le module Donjons & Quêtes.
 *
 * Règle pure, sans liste de noms en dur : on rapproche la ligne `Dungeon` des Titans
 * déclarés en base, par `mapName` (ex. « Pinacle du Temple ») ou par le nom propre du
 * Titan (partie avant la virgule : « Zuhul, gardien de la Source » → « Zuhul »).
 */

export interface TitanArenaRef {
    name: string;
    mapName?: string | null;
}

export interface DungeonArenaCandidate {
    name?: string | null;
    bossName?: string | null;
}

function normalize(value: string | null | undefined): string {
    return String(value ?? "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
}

function titanBaseName(name: string): string {
    return normalize(name.split(/[,(]/)[0] ?? "");
}

function containsWholePhrase(haystack: string, needle: string): boolean {
    if (!haystack || !needle) return false;
    if (haystack === needle) return true;
    const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?:^| )${escaped}(?: |$)`).test(haystack);
}

export function isTitanArenaDungeon(
    dungeon: DungeonArenaCandidate,
    titans: readonly TitanArenaRef[],
): boolean {
    const dungeonName = normalize(dungeon.name);
    const bossName = normalize(dungeon.bossName);
    if (!dungeonName && !bossName) return false;

    return titans.some((titan) => {
        const mapName = normalize(titan.mapName);
        if (mapName && dungeonName && containsWholePhrase(dungeonName, mapName)) {
            return true;
        }
        const base = titanBaseName(titan.name);
        if (base && bossName && containsWholePhrase(bossName, base)) {
            return true;
        }
        return false;
    });
}

/** Retire les arènes de Titans d'une liste de `Dungeon` (sans muter l'entrée). */
export function filterOutTitanArenaDungeons<T extends DungeonArenaCandidate>(
    dungeons: readonly T[],
    titans: readonly TitanArenaRef[],
): T[] {
    if (titans.length === 0) return [...dungeons];
    return dungeons.filter((dungeon) => !isTitanArenaDungeon(dungeon, titans));
}
