/**
 * Règles pures de résolution d'une cible Encyclopédie (deep-link, overlay PiP) :
 * correspondance **exacte d'abord** (id / slug / dofusdbId / nom / bossName), puis
 * repli `includes` borné — jamais un `includes` qui gagnerait avant un exact.
 */
export interface EncyclopedieTargetLike {
    id: string;
    slug?: string | null;
    dofusdbId?: number | null;
    name: string;
    bossName: string;
}

const TARGET_MAX_LENGTH = 128;

export function normalizeEncyclopedieTarget(raw: string | null | undefined): string {
    return String(raw ?? "")
        .trim()
        .slice(0, TARGET_MAX_LENGTH)
        .toLowerCase();
}

export function findEncyclopedieTarget<T extends EncyclopedieTargetLike>(
    entries: readonly T[],
    raw: string | null | undefined,
    initialMonsterName?: string | null
): T | undefined {
    const rawKey = String(raw ?? "").trim().slice(0, TARGET_MAX_LENGTH);
    const key = normalizeEncyclopedieTarget(rawKey);
    const monsterKey = normalizeEncyclopedieTarget(initialMonsterName);
    if (!key && !monsterKey) return undefined;

    const exact = entries.find((entry) => {
        if (key) {
            if (
                entry.id === rawKey ||
                (entry.slug ?? "").toLowerCase() === key ||
                (entry.dofusdbId != null && String(entry.dofusdbId) === rawKey) ||
                entry.name.toLowerCase() === key ||
                entry.bossName.toLowerCase() === key
            ) {
                return true;
            }
        }
        return !!monsterKey && entry.bossName.toLowerCase() === monsterKey;
    });
    if (exact) return exact;

    return entries.find((entry) => {
        const name = entry.name.toLowerCase();
        const boss = entry.bossName.toLowerCase();
        return (
            (key && (name.includes(key) || boss.includes(key))) ||
            (!!monsterKey && (boss.includes(monsterKey) || name.includes(monsterKey)))
        );
    });
}

/** Nom de monstre à présélectionner dans un donjon multi-boss (null = boss principal). */
export function resolveInitialActiveMonster(
    initialMonsterName: string | null | undefined,
    matchedBossName: string | null | undefined
): string | null {
    const wanted = String(initialMonsterName ?? "").trim().slice(0, TARGET_MAX_LENGTH);
    if (!wanted) return null;
    const matched = String(matchedBossName ?? "").trim();
    if (wanted.toLowerCase() === matched.toLowerCase()) return null;
    return wanted;
}
