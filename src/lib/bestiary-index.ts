/**
 * Index **documenté** du bestiaire public (`/bestiaire`, section « Toutes les fiches documentées »).
 *
 * Règle pure (aucune IO, aucun accès React) : regroupe les familles par **lettre** pour un
 * sommaire alphabétique court et lisible, tout en conservant **toutes** les fiches indexables.
 * L'image d'une famille est le sprite officiel d'un monstre représentatif de la famille
 * (proxy d'assets du dépôt, jamais une URL inventée).
 */
import { monsterSpriteUrl } from "./monster-fiche";

export interface BestiaryIndexSourceMonster {
    slug: string;
    name: string;
    monsterId?: number | null;
}

export interface BestiaryIndexSourceFamily<M extends BestiaryIndexSourceMonster = BestiaryIndexSourceMonster> {
    raceId: number;
    name: string | null;
    monsters: M[];
}

export interface BestiaryIndexFamily<M extends BestiaryIndexSourceMonster = BestiaryIndexSourceMonster> {
    raceId: number;
    /** Libellé affiché (jamais vide : repli localisé fourni par l'appelant). */
    name: string;
    /** Lettre de regroupement (`A`–`Z`, ou `#` hors alphabet latin). */
    letter: string;
    /** Sprite officiel du monstre représentatif, `null` si aucun identifiant exploitable. */
    spriteUrl: string | null;
    monsters: M[];
}

export interface BestiaryIndexLetterGroup<M extends BestiaryIndexSourceMonster = BestiaryIndexSourceMonster> {
    letter: string;
    /** Ancre HTML stable (`bestiaire-lettre-a`, `bestiaire-lettre-autres`). */
    id: string;
    families: BestiaryIndexFamily<M>[];
    monsterCount: number;
}

export interface BestiaryIndexGroups<M extends BestiaryIndexSourceMonster = BestiaryIndexSourceMonster> {
    groups: BestiaryIndexLetterGroup<M>[];
    familyCount: number;
    monsterCount: number;
}

/** Première lettre exploitable d'un nom de famille (accents retirés, `#` sinon). */
export function bestiaryIndexLetter(name: string): string {
    const normalized = String(name ?? "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/œ/gi, "oe")
        .replace(/æ/gi, "ae")
        .trim()
        .toUpperCase();
    const first = normalized.charAt(0);
    return /^[A-Z]$/.test(first) ? first : "#";
}

/** Ancre HTML d'une lettre (jamais de `#` nu dans un `id`). */
export function bestiaryIndexLetterAnchor(letter: string): string {
    return `bestiaire-lettre-${letter === "#" ? "autres" : letter.toLowerCase()}`;
}

/**
 * Construit les groupes alphabétiques à partir des familles déjà filtrées (monstres indexables).
 * Tri alphabétique français par famille, `#` en dernier ; toutes les familles et tous les monstres
 * reçus sont rendus (aucune pagination, aucun contenu retiré du HTML).
 */
export function buildBestiaryIndexGroups<
    M extends BestiaryIndexSourceMonster,
    F extends BestiaryIndexSourceFamily<M>,
>(families: F[], fallbackFamilyName: string): BestiaryIndexGroups<M> {
    const fallback = String(fallbackFamilyName ?? "").trim() || "Autres créatures";
    const entries: BestiaryIndexFamily<M>[] = (families ?? [])
        .filter((family) => Array.isArray(family.monsters) && family.monsters.length > 0)
        .map((family) => {
            const name = String(family.name ?? "").trim() || fallback;
            const monsters = [...family.monsters].sort((a, b) => a.name.localeCompare(b.name, "fr"));
            const spriteUrl =
                monsters
                    .map((monster) => monsterSpriteUrl(monster.monsterId))
                    .find((url): url is string => Boolean(url)) ?? null;
            return {
                raceId: family.raceId,
                name,
                letter: bestiaryIndexLetter(name),
                spriteUrl,
                monsters,
            };
        })
        .sort((a, b) => a.name.localeCompare(b.name, "fr") || a.raceId - b.raceId);

    const byLetter = new Map<string, BestiaryIndexLetterGroup<M>>();
    for (const family of entries) {
        let group = byLetter.get(family.letter);
        if (!group) {
            group = {
                letter: family.letter,
                id: bestiaryIndexLetterAnchor(family.letter),
                families: [],
                monsterCount: 0,
            };
            byLetter.set(family.letter, group);
        }
        group.families.push(family);
        group.monsterCount += family.monsters.length;
    }

    const groups = [...byLetter.values()].sort((a, b) => {
        if (a.letter === "#") return 1;
        if (b.letter === "#") return -1;
        return a.letter.localeCompare(b.letter, "fr");
    });

    return {
        groups,
        familyCount: entries.length,
        monsterCount: entries.reduce((total, family) => total + family.monsters.length, 0),
    };
}
