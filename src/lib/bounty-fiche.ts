/**
 * Fiche publique d'un **avis de recherche** — module **PUR** (aucun import serveur/prisma/auth).
 *
 * Un avis n'est ni un donjon ni un titan : pas de salle, pas de carte Dofensive, mais une
 * **zone de traque**, une **prime** (récompenses curées dans l'onglet God) et des **critères de
 * quête** (siphonnés — texte réel de Dofensive). Ce module construit l'entrée consommée par la
 * fiche publique (`/boss/<id>`), à partir de la ligne `Bounty` (siphon) + de la fiche
 * `MonsterStat` (stats/sorts/butin) : aucune donnée n'est inventée ici, tout vient de la base.
 */
import {
    BOUNTY_MAP_EMPTY_LABEL,
    bountyDofensiveUrl,
    bountyDofusDbUrl,
    bountyRaceName,
} from "@/lib/bounty";
import { normalizeDofusAssetStoredUrl } from "@/lib/dofus-image-url";

/** Ligne `Bounty` minimale utilisée par la fiche (sous-ensemble du modèle Prisma). */
export interface BountyRowInput {
    id: string;
    name: string;
    level: number;
    zoneName?: string | null;
    imageUrl?: string | null;
    position?: string | null;
    milice?: string | null;
    doplons?: number | null;
    rewardType?: string | null;
    rewards?: unknown;
    mechanics?: string | null;
    dpnlUrl?: string | null;
    mapUrl?: string | null;
    reward?: string | null;
    dofusdbId?: number | null;
    slug?: string | null;
    raceId?: number | null;
    raceName?: string | null;
    battleMapId?: number | null;
    battleMapSource?: string | null;
    isBountyMonster?: boolean | null;
    /** Sous-zones de traque (id worldmap.json) — support de l'encart « Localisation ». */
    subareaIds?: unknown;
    dofusdbSyncedAt?: Date | string | null;
}

/**
 * Fusionne la **curation historique** (`Bounty` de seed, `isBountyMonster=false`)
 * dans la ligne siphonnée quand celle-ci n'a pas encore ses champs curés.
 *
 * Mesure : 83 lignes historiques portent `rewards` / `doplons` / `rewardType` /
 * `milice` / `mechanics` / `position`, alors que les 91 lignes siphonnées
 * (`isBountyMonster=true`) sont majoritairement vides — l'adoption du siphon ne
 * les avait pas rattachées en base. La lecture complète donc la ligne siphonnée
 * sans jamais écraser une curation déjà présente sur celle-ci.
 */
export function mergeBountyCuratedFields<T extends BountyRowInput>(
    row: T,
    legacy: Partial<BountyRowInput> | null | undefined
): T {
    if (!legacy) return row;
    const rowRewards = Array.isArray(row.rewards) ? row.rewards : [];
    const legacyRewards = Array.isArray(legacy.rewards) ? legacy.rewards : [];
    const rowDoplons = Math.floor(Number(row.doplons) || 0);
    const legacyDoplons = Math.floor(Number(legacy.doplons) || 0);
    const rowHasCurated =
        rowRewards.length > 0 ||
        rowDoplons > 0 ||
        Boolean(String(row.mechanics ?? "").trim()) ||
        Boolean(String(row.milice ?? "").trim()) ||
        (String(row.rewardType ?? "").trim() !== "" &&
            String(row.rewardType ?? "").trim().toLowerCase() !== "doplon");
    if (rowHasCurated) return row;

    return {
        ...row,
        rewards: legacyRewards.length > 0 ? legacyRewards : rowRewards,
        doplons: legacyDoplons > 0 ? legacyDoplons : row.doplons,
        rewardType:
            String(legacy.rewardType ?? "").trim() || row.rewardType,
        milice: String(legacy.milice ?? "").trim() || row.milice,
        mechanics:
            String(legacy.mechanics ?? "").trim() || row.mechanics,
        position:
            String(legacy.position ?? "").trim() || row.position,
        dpnlUrl: String(legacy.dpnlUrl ?? "").trim() || row.dpnlUrl,
        mapUrl: String(legacy.mapUrl ?? "").trim() || row.mapUrl,
        reward: String(legacy.reward ?? "").trim() || row.reward,
    };
}

/** Une ligne de prime (« Aliton », « Kama de glace »… + montant), telle que saisie dans God. */
export interface BountyRewardLine {
    type: string;
    amount: number;
}

/**
 * Icône **locale** d'une récompense d'avis — **source unique** (encart « Prime » de la fiche
 * interne, de la fiche publique et de la fiche de zone worldmap : jamais trois tables recopiées).
 *
 * Types mesurés en base : « Aviton », « Aliton », « Kama de glace », « Doplon ».
 * `null` = **pas d'icône** (Doplon & libellés inconnus : texte seul — on n'invente jamais un asset
 * « Aviton » pour un type qu'on ne sait pas reconnaître).
 */
export function bountyRewardIcon(type: string | null | undefined): string | null {
    const value = String(type ?? "").trim();
    if (!value) return null;
    if (/aliton/i.test(value)) return "/assets/avis/aliton.png";
    if (/aviton/i.test(value)) return "/assets/avis/avitons.png";
    if (/kama/i.test(value) && /glace/i.test(value)) return "/assets/avis/kamas_de_glace.png";
    // « Dofus des glaces » n'est pas une monnaie d'avis mais un **item** du jeu (11756) : son icône
    // passe par le **proxy d'assets interne** (jamais le CDN DofusDB depuis le navigateur, comme
    // partout ailleurs dans le dépôt).
    if (/dofus/i.test(value) && /glace/i.test(value)) return "/api/assets-dofus/items/11756";
    return null;
}

/** Métadonnées d'affichage spécifiques à un avis (entête + encarts de la fiche). */
export interface BountyPublicMeta {
    raceName: string;
    raceId: number | null;
    zone: string | null;
    position: string | null;
    /** Commande de trajet in-game, `null` si la position n'est pas renseignée. */
    travelCommand: string | null;
    milice: string | null;
    rewards: BountyRewardLine[];
    doplons: number;
    rewardType: string;
    /** Critères de quête RÉELS (siphonnés) — jamais reformulés. */
    criteria: string[];
    /** Sous-zones de traque (id worldmap.json) — l'encart « Localisation » encadre leur union. */
    subareaIds: number[];
    /** Carte de simulation : `null` quand une grille réelle est disponible, sinon « Map vide ». */
    battleMapLabel: string | null;
    battleMapId: number | null;
    dofusdbId: number | null;
    dofusdbUrl: string | null;
    dofensiveUrl: string | null;
    dpnlUrl: string | null;
    slug: string | null;
    /** Stratégie de capture (saisie dans God / onglet mechanics). */
    mechanics: string | null;
    /** Date de la dernière synchronisation de la fiche (ISO), `null` si jamais synchronisée. */
    syncedAt: string | null;
}

/** Entrée `dungeon` (forme attendue par `PublicBossDetailClient`) d'un avis de recherche. */
export interface BountyPublicDungeon {
    id: string;
    /** Slug d'URL publique (`/boss/<slug>`) — repli sur `id` s'il est absent. */
    slug: string | null;
    name: string;
    bossName: string;
    level: number;
    imageUrl: string | null;
    dofensiveUrl: string | null;
    dofuspourlesnoobsUrl: string | null;
    dofensiveMonsterName: string | null;
    dofensiveDungeonName: string | null;
    kind: "bounty";
}

/** Normalise `Bounty.rewards` (Json libre saisi dans God) en lignes exploitables. */
export function bountyRewardLines(rewards: unknown): BountyRewardLine[] {
    const out: BountyRewardLine[] = [];
    for (const item of Array.isArray(rewards) ? rewards : []) {
        const type = String((item as any)?.type ?? "").trim();
        const amount = Math.floor(Number((item as any)?.amount) || 0);
        if (!type && amount <= 0) continue;
        out.push({ type: type || "Prime", amount });
    }
    return out;
}

/** Critères de quête siphonnés (dans la fiche `MonsterStat.stats.bounty.criteria`). */
export function bountyCriteriaFromStat(stats: unknown): string[] {
    const raw = (stats as any)?.bounty?.criteria;
    return (Array.isArray(raw) ? raw : []).map((c: unknown) => String(c ?? "").trim()).filter(Boolean);
}

/**
 * Carte de simulation d'un avis : `null` si une grille **réelle** est disponible (source
 * `dofensive`), sinon le libellé « Map vide » (aucun avis n'a de carte exposée par la source).
 */
export function bountyBattleMapLabel(bounty: BountyRowInput): string | null {
    return String(bounty.battleMapSource ?? "") === "dofensive" ? null : BOUNTY_MAP_EMPTY_LABEL;
}
/** Date de synchronisation exploitable (ISO) — jamais de date inventée. */
function syncedAtIso(value: Date | string | null | undefined): string | null {
    if (!value) return null;
    const date = value instanceof Date ? value : new Date(value);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/**
 * Construit les métadonnées publiques d'un avis. `stats` (fiche `MonsterStat`) sert uniquement
 * aux **critères de quête** siphonnés ; tout le reste vient de la ligne `Bounty`.
 */
export function buildBountyPublicMeta(bounty: BountyRowInput, stats?: unknown): BountyPublicMeta {
    const rewards = bountyRewardLines(bounty.rewards);
    const doplons = Math.floor(Number(bounty.doplons) || 0);
    const rewardType = String(bounty.rewardType ?? "Doplon");
    // Prime de repli : la ligne « curée » d'origine (montant + type) quand `rewards` est vide.
    if (rewards.length === 0 && (doplons > 0 || rewardType)) {
        rewards.push({ type: rewardType, amount: doplons });
    }
    const position = String(bounty.position ?? "").trim() || null;
    const subareaIds = (Array.isArray(bounty.subareaIds) ? bounty.subareaIds : [])
        .map((value) => Math.floor(Number(value)))
        .filter((value) => Number.isInteger(value) && value > 0);
    return {
        raceName: bountyRaceName(bounty.raceId, bounty.raceName),
        raceId: Number.isFinite(Number(bounty.raceId)) ? Math.floor(Number(bounty.raceId)) : null,
        zone: String(bounty.zoneName ?? "").trim() || null,
        position,
        travelCommand: position ? `/travel ${position}` : null,
        milice: String(bounty.milice ?? "").trim() || null,
        rewards,
        doplons,
        rewardType,
        criteria: bountyCriteriaFromStat(stats),
        subareaIds,
        battleMapLabel: bountyBattleMapLabel(bounty),
        battleMapId: Number(bounty.battleMapId) > 0 ? Math.floor(Number(bounty.battleMapId)) : null,
        dofusdbId: Number.isFinite(Number(bounty.dofusdbId)) ? Math.floor(Number(bounty.dofusdbId)) : null,
        dofusdbUrl: bountyDofusDbUrl(bounty.dofusdbId),
        dofensiveUrl: bountyDofensiveUrl(bounty.dofusdbId),
        dpnlUrl: String(bounty.dpnlUrl ?? "").trim() || null,
        slug: String(bounty.slug ?? "").trim() || null,
        mechanics: String(bounty.mechanics ?? "").trim() || null,
        syncedAt: syncedAtIso(bounty.dofusdbSyncedAt),
    };
}

/**
 * Entrée de **catalogue** (Bestiaire / `/boss`) d'un avis — même forme que les entrées boss /
 * titans / monstres, avec `type: "bounty"`. `name` = zone de traque (repli : nom de l'avis).
 */
export function buildBountyBestiaireEntry(bounty: BountyRowInput) {
    const zone = String(bounty.zoneName ?? "").trim();
    return {
        id: bounty.id,
        // Slug d'URL publique de l'avis (`/boss/<slug>`) — repli sur l'id côté liens.
        slug: String(bounty.slug ?? "").trim() || null,
        name: zone || bounty.name,
        bossName: bounty.name,
        level: Math.floor(Number(bounty.level) || 0),
        // 🖼️ Le chemin STOCKÉ (`/uploads/assets-dofus/monsters/N.webp`) n'est pas servi tant que
        // le WebP n'a pas été siphonné (mesuré : 404 avant, 200 après un passage par le proxy) ⇒
        // on publie la forme canonique du proxy, comme les autres assets Dofus.
        imageUrl: normalizeDofusAssetStoredUrl("monsters", bounty.imageUrl, bounty.dofusdbId),
        dofensiveUrl: bountyDofensiveUrl(bounty.dofusdbId),
        dpnlUrl: String(bounty.dpnlUrl ?? "").trim() || null,
        dofusdbId: Number.isFinite(Number(bounty.dofusdbId)) ? Math.floor(Number(bounty.dofusdbId)) : null,
        dofensiveMonsterName: bounty.name,
        dofensiveDungeonName: null,
        isOcreQuest: false,
        type: "bounty" as const,
    };
}

/**
 * Entrée `dungeon` de la fiche d'un avis : `name` = **zone de traque** (comme un donjon sert
 * d'emplacement) et `bossName` = le nom de l'avis (l'entité recherchée).
 */
export function buildBountyPublicDungeon(bounty: BountyRowInput): BountyPublicDungeon {
    const zone = String(bounty.zoneName ?? "").trim();
    return {
        id: bounty.id,
        slug: String(bounty.slug ?? "").trim() || null,
        name: zone || bounty.name,
        bossName: bounty.name,
        level: Math.floor(Number(bounty.level) || 0),
        // 🖼️ Idem catalogue : jamais le chemin stocké brut (404 tant que le WebP n'est pas siphonné).
        imageUrl: normalizeDofusAssetStoredUrl("monsters", bounty.imageUrl, bounty.dofusdbId),
        dofensiveUrl: bountyDofensiveUrl(bounty.dofusdbId),
        dofuspourlesnoobsUrl: String(bounty.dpnlUrl ?? "").trim() || null,
        dofensiveMonsterName: bounty.name,
        dofensiveDungeonName: null,
        kind: "bounty",
    };
}
