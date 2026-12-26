/**
 * CŒUR — fiche monstre (`MonsterStat` local, DofusDB en source) : identité, stats et
 * résistances par grade, sorts (dont sous-sorts déclenchés), butin, encyclopédie.
 *
 * 🔴 Pourquoi ce module vit dans `src/lib` et plus dans `src/server/actions` (A1, 28/09/2026) :
 * `src/lib/anomaly-boss-siphon.ts` et `src/lib/bounty-siphon.ts` (datasets d'ARRIÈRE-PLAN du worker
 * BullMQ) importaient `@/server/actions/game-data-actions` pour `getMonsterStats`. Une action
 * serveur traîne `@/lib/security` → `isomorphic-dompurify` → **jsdom**, qui lit
 * `browser/default-stylesheet.css` relativement à son `__dirname` **à l'évaluation du module** :
 * dans `dist/worker.js` (déployé en `/app/`), les `..` du `path.resolve` donnaient
 * `/browser/default-stylesheet.css` ⇒ `ENOENT` **une fois par item** (le module qui lève est
 * réévalué au `import()` suivant) alors que la même passe marchait « dans l'onglet ».
 * Ici : ni `@/auth`, ni Next — le worker BullMQ peut appeler ce cœur tel quel ; l'enveloppe
 * (`src/server/actions/game-data-actions.ts`) ne fait plus que déléguer (mêmes nom et signature).
 *
 * 🛰️ Local-first « stale-while-offline » : une ligne locale **périmée** est servie (datée via
 * `stale`/`syncedAt`), elle n'est jamais transformée en absence ; seul « aucune ligne » autorise
 * le repli réseau. Fail-closed : toute erreur rend `{ success: false }` avec la cause écrite.
 *
 * Le refus de quota DofusDB est EXPLICITE (« Quota DofusDB atteint (429) — relancer plus tard »)
 * et jamais un `throw` opaque : le siphon d'avis appelait ce cœur en concurrence 4 et une 429
 * locale (notre limiteur, 30 req/min) faisait perdre 20 fiches en silence (23/09/2026).
 */
import fs from "fs";
import path from "path";
import { logger } from "@/lib/logger";
import { dofusDbFetch, LOCAL_THROTTLE_HEADER, LOCAL_THROTTLE_VALUE } from "@/lib/dofusdb-limiter";
import { getLocalMonsterStatAny, getLocalMonsterStatByIdAny, persistMonsterStat } from "@/lib/dofensive-sync";
import { encycloGrade, encycloIdentity, resolveEncycloNames } from "@/lib/dofus-encyclo";
import { getDofensiveDungeonForBoss } from "@/lib/dofensive-api";
import { getUnityMonster, findUnityMonsterBySlug, type UnityMonsterData } from "@/lib/unity-bestiary";
import { extractDamageFromLabel, formatInvocationLabel, isRenderableDofusEffectLine, type SpellElementKey } from "@/lib/dofus-spells";
import { resolveDofusStateLabels, resolveDofusStateLabelsDeep } from "@/lib/dofus-states";
import { NO_DAMAGE_BONUS, type MonsterDamageStats } from "@/lib/dofus-monster-damage";
import { deriveGradeCombatStats } from "@/lib/dofus-monster-grades";
import { isLegacyWriterDormant } from "@/lib/game-data-source-mode";
import { findClientMonsterCatalogBySlug } from "@/lib/monster-catalog";
import { isMonsterStatDocumented } from "@/lib/monster-stat-choice";

type ActionResponse<T = void> = {
    success: boolean;
    error?: string;
    data?: T;
};

function normSpellName(s: string): string {
    return (s || "")
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]/g, "")
        .trim();
}

/**
 * Rend un libellé d'effet de sort Unity **lisible** (Lot C, 12/10/2026) :
 *  · « Invoque : 4018 » → « Invoque : Champa Sombre » quand l'id est résolu dans le
 *    bestiaire local (un id non résolu reste **tel quel** — jamais de phrase inventée) ;
 *  · nettoie les scories Unity (`{{~ps}}`, `<br>`, « Dommagess ») via `cleanDofusText`
 *    (source unique partagée avec la fiche boss — aucune règle dupliquée).
 *
 * Résolu **côté serveur** : la fiche publique (`/bestiaire/<slug>`) et l'onglet interne
 * reçoivent déjà le texte humain, et le client n'embarque pas les 5 205 noms de monstres.
 */
function resolveUnityEffectLabel(effect: unknown): string {
    return resolveDofusStateLabels(
        formatInvocationLabel(String(effect ?? ""), (id) => getUnityMonster(id)?.name ?? null)
    );
}

function mapUnityEffects(effects: unknown): string[] {
    if (!Array.isArray(effects)) return [];
    // Certains effets Unity ne sont qu'un id nu non résolu (« 32988 ») : jamais publié.
    return effects
        .map((e) => resolveUnityEffectLabel(e))
        .filter((label) => isRenderableDofusEffectLine(label));
}

/**
 * Carac élémentaires du **grade le plus haut** du monstre (« dégâts réels du grade », même règle
 * que Dofensive/`pickMonsterDamageStats`). Neutre ne reçoit aucun bonus.
 */
function unityDamageStats(unity: UnityMonsterData): MonsterDamageStats {
    const grades: any[] = Array.isArray(unity?.grades) ? unity.grades : [];
    if (grades.length === 0) return NO_DAMAGE_BONUS;
    const g = grades[grades.length - 1];
    return {
        earth: Math.max(0, Math.floor(Number(g?.strength) || 0)),
        fire: Math.max(0, Math.floor(Number(g?.intelligence) || 0)),
        water: Math.max(0, Math.floor(Number(g?.chance) || 0)),
        air: Math.max(0, Math.floor(Number(g?.agility) || 0)),
        neutral: 0,
    };
}

const SPELL_ELEMENT_TO_DAMAGE_KEY: Record<SpellElementKey, keyof MonsterDamageStats> = {
    terre: "earth",
    feu: "fire",
    eau: "water",
    air: "air",
    neutre: "neutral",
};

/**
 * `effectDetails` d'un sort du **bestiaire local** (Lot F, 12/10/2026).
 *
 * 🔴 Mesure : la fiche d'un monstre servi par le bestiaire local (sans ligne siphonée) affichait
 * les **jets bruts** (« Prison de Haine » 40-46 pour Maléphisto) alors que DofusDB/Dofensive
 * affichent `floor(jet × (1 + carac/100))` = **296-340** (INT 640 ⇒ ×7,4). On applique donc la
 * carac du grade le plus haut, comme `src/lib/dofus-monster-damage.ts`, et on **réécrit le
 * libellé** pour que l'onglet Sorts et la simulation disent la même chose.
 */
function unityEffectDetails(
    effects: unknown,
    stats: MonsterDamageStats
): { label: string; damage?: { element: SpellElementKey; min: number; max: number } }[] {
    return mapUnityEffects(effects).map((label) => {
        const dmg = extractDamageFromLabel(label);
        if (!dmg) return { label };
        const key = SPELL_ELEMENT_TO_DAMAGE_KEY[dmg.element];
        const stat = key === "neutral" ? 0 : Number((stats as any)[key]) || 0;
        const multiplier = 1 + Math.max(0, stat) / 100;
        const min = Math.floor(dmg.min * multiplier);
        const max = Math.floor(dmg.max * multiplier);
        const scaledLabel =
            min === dmg.min && max === dmg.max
                ? label
                : label.replace(String(dmg.min), String(min)).replace(String(dmg.max), String(max));
        return { label: scaledLabel, damage: { element: dmg.element, min, max } };
    });
}

function enrichWithUnityData(data: any, monsterName: string, monsterId?: number): any {
    if (!data) return data;
    // Passe E — une fiche déjà produite par le snapshot client est primaire : le vieux
    // `unity-bestiary.json` ne doit pas réécrire ses paliers/sorts. On résout seulement les états.
    if (data.source === "client") return resolveDofusStateLabelsDeep(data);
    try {
        const unity = getUnityMonster(monsterId || data.id || monsterName);
        if (unity) {
            data.unity = unity;
            // Carac du grade (dégâts réels) — sert aux sorts Unity ajoutés/ajustés ci-dessous.
            const unityStats = unityDamageStats(unity);

            // ── Passif de début de combat ─────────────────────────────────────
            if (unity.passive && unity.passive.description) {
                data.passive = unity.passive;
            }

            // ── Stats par grade (tacle, fuite, esquive…) ─────────────────────
            if (Array.isArray(data.grades) && Array.isArray(unity.grades)) {
                data.grades = data.grades.map((g: any, i: number) => {
                    const ug = unity.grades[i] || unity.grades[0];
                    if (!ug) return g;
                    return {
                        ...g,
                        tackle: ug.tackle,
                        evade: ug.evade,
                        apRemoval: ug.apRemoval,
                        mpRemoval: ug.mpRemoval,
                        apDodge: ug.apDodge,
                        mpDodge: ug.mpDodge,
                        initiative: ug.initiative,
                    };
                });
            }

            // ── Sorts Unity : injecter iconId réel + description ─────────────
            if (Array.isArray(unity.spells) && unity.spells.length > 0) {
                // Construire un index Unity par nom normalisé
                const unitySpellByName = new Map<string, typeof unity.spells[0]>();
                const unitySpellById = new Map<number, typeof unity.spells[0]>();
                for (const us of unity.spells) {
                    unitySpellByName.set(normSpellName(us.name), us);
                    unitySpellById.set(us.id, us);
                }

                const matchedSpellIds = new Set<number>();

                // Enrichir les sorts DofusDB existants
                if (Array.isArray(data.spells) && data.spells.length > 0) {
                    data.spells = data.spells.map((s: any) => {
                        // Skip le passif de début de combat (déjà géré dans data.passive)
                        if (unity.passive && s.id === unity.passive.spellId) {
                            matchedSpellIds.add(s.id);
                            return {
                                ...s,
                                unityIconId: unity.passive.iconId,
                                unityDescription: unity.passive.description,
                                isPassive: true,
                            };
                        }
                        const us =
                            unitySpellById.get(s.id) ||
                            unitySpellByName.get(normSpellName(s.name));
                        if (!us) return s;
                        matchedSpellIds.add(us.id);
                        return {
                            ...s,
                            unityIconId: us.iconId,
                            unityDescription: us.description || s.description,
                            unityEffects: mapUnityEffects(us.effects),
                            unityCriticalEffects: mapUnityEffects(us.criticalEffects),
                            // Prioriser les effets officiels Unity si présents (libellés résolus)
                            ...(Array.isArray(us.effects) && us.effects.length > 0 ? { effects: mapUnityEffects(us.effects) } : {}),
                            ...(Array.isArray(us.criticalEffects) && us.criticalEffects.length > 0 ? { criticalEffects: mapUnityEffects(us.criticalEffects) } : {}),
                            // Priorité Unity pour les stats de sort
                            apCost: s.apCost ?? us.apCost,
                            minRange: s.minRange ?? us.minRange,
                            range: s.range ?? us.range,
                        };
                    });
                } else {
                    data.spells = [];
                }

                // Ajouter les sorts Unity manquants qui ne sont pas le passif de début de combat
                for (const us of unity.spells) {
                    if (unity.passive && us.id === unity.passive.spellId) continue;
                    if (matchedSpellIds.has(us.id) || unitySpellByName.get(normSpellName(us.name)) && matchedSpellIds.has(unitySpellByName.get(normSpellName(us.name))!.id)) {
                        continue;
                    }
                    data.spells.push({
                        id: us.id,
                        name: us.name,
                        unityIconId: us.iconId,
                        imageUrl: `/uploads/assets-dofus/spells/sort_${us.iconId}.webp`,
                        description: us.description || "",
                        unityDescription: us.description,
                        effects: mapUnityEffects(us.effects),
                        criticalEffects: mapUnityEffects(us.criticalEffects),
                        unityEffects: mapUnityEffects(us.effects),
                        unityCriticalEffects: mapUnityEffects(us.criticalEffects),
                        // Dégâts réels du grade (Lot F) : sinon la simu affiche les jets bruts.
                        effectDetails: unityEffectDetails(us.effects, unityStats),
                        apCost: us.apCost ?? 0,
                        minRange: us.minRange ?? 0,
                        range: us.range ?? 0,
                        castTestLos: us.castTestLos ?? true,
                        castInLine: us.castInLine ?? false,
                        castInDiagonal: us.castInDiagonal ?? false,
                        maxCastPerTurn: us.maxCastPerTurn,
                        minCastInterval: us.minCastInterval,
                    });
                }
            }
        }
    } catch (err) {
        // Non bloquant
    }
    return resolveDofusStateLabelsDeep(data);
}

/**
 * Pourquoi un repli bestiaire a-t-il été servi ?
 *
 * `quota` = budget DofusDB **partagé** épuisé (un 429 de DofusDB ou le nôtre) : réparable en
 * rejouant ; `network` = panne/timeout, aussi rejouable mais sans pause imposée. Cette distinction
 * évite de compter des dizaines de faux « sans source » (mesure du 31/10/2026 : 66 sur 83).
 */
function degradedReason(res: Response): "quota" | "network" {
    const local = res.headers?.get?.(LOCAL_THROTTLE_HEADER) === LOCAL_THROTTLE_VALUE;
    return res.status === 429 || local ? "quota" : "network";
}

/**
 * Construit une fiche complète à partir du bestiaire local Unity quand DofusDB
 * ne connaît pas le monstre (ex: raids Gigalodon, Jardins Éternels, nouveaux titans/anomalies)
 * ou en cas de coupure/quota réseau.
 */
function buildMonsterDataFromUnity(unity: UnityMonsterData): any {
    const damageStats = unityDamageStats(unity);
    const payload = {
        id: unity.id,
        name: unity.name,
        nameEn: null,
        // 🏷️ Origine **explicite** du payload (champ additif, aucune migration) : ce repli n'a
        // aucun butin (`drops: []`) et ne doit jamais passer pour une fiche DofusDB vide. Le
        // classement (`@/lib/monster-stat-choice`) le classe derrière toute ligne complète, et
        // la garde d'écriture de `persistMonsterStat` refuse qu'il écrase un butin existant.
        source: "unity",
        // Mesure du 09/10/2026 : ce chemin local derive n existe pas pour la plupart des
        // monstres (et melange deux espaces d ids) : la simulation affichait la couronne. Le proxy
        // resout l apparence par l API avec garde d identite et met en cache sous cet id.
        imageUrl: "/api/assets-dofus/monsters/" + unity.id,
        familyId: unity.raceId,
        coordinates: null,
        encyclo: {
            raceId: unity.raceId,
            names: {
                raceName: null,
                superRaceName: null,
                zoneName: null,
            },
        },
        grades: (unity.grades || []).map((g) => ({
            level: g.level,
            lifePoints: g.lifePoints,
            actionPoints: g.actionPoints,
            movementPoints: g.movementPoints,
            resists: gradeResists(g),
            carac: {
                wisdom: g.wisdom,
                strength: g.strength,
                intelligence: g.intelligence,
                chance: g.chance,
                agility: g.agility,
                paDodge: g.apDodge,
                pmDodge: g.mpDodge,
                gradeXp: g.xp,
            },
            tackle: g.tackle,
            evade: g.evade,
            apRemoval: g.apRemoval,
            mpRemoval: g.mpRemoval,
            apDodge: g.apDodge,
            mpDodge: g.mpDodge,
            initiative: g.initiative,
        })),
        drops: [],
        spells: (unity.spells || [])
            .filter((us) => !unity.passive || us.id !== unity.passive.spellId)
            .map((us) => ({
                id: us.id,
                name: us.name,
                unityIconId: us.iconId,
                imageUrl: `/uploads/assets-dofus/spells/sort_${us.iconId}.webp`,
                description: us.description || "",
                unityDescription: us.description,
                effects: mapUnityEffects(us.effects),
                criticalEffects: mapUnityEffects(us.criticalEffects),
                unityEffects: mapUnityEffects(us.effects),
                unityCriticalEffects: mapUnityEffects(us.criticalEffects),
                // Dégâts réels du grade (Lot F) — même règle que DofusDB/Dofensive.
                effectDetails: unityEffectDetails(us.effects, damageStats),
                apCost: us.apCost ?? 0,
                minRange: us.minRange ?? 0,
                range: us.range ?? 0,
                castTestLos: us.castTestLos ?? true,
                castInLine: us.castInLine ?? false,
                castInDiagonal: us.castInDiagonal ?? false,
                maxCastPerTurn: us.maxCastPerTurn,
                minCastInterval: us.minCastInterval,
            })),
        passive: unity.passive || undefined,
        unity,
    };
    return resolveDofusStateLabelsDeep(payload);
}

/** Origine d'une fiche monstre : `siphon` = ligne `MonsterStat`, `unity` = bestiaire du client. */
export type MonsterFicheSource = "siphon" | "unity";

export interface LocalMonsterFiche {
    monsterId: number;
    name: string;
    source: MonsterFicheSource;
    /** Fiche documentée (indexable/sitemap) — les fiches catalogue client ajoutées restent `noindex`. */
    documented: boolean;
    /** Payload de fiche (grades, sorts, butin, encyclopédie) — même forme que `getMonsterStats`. */
    data: any;
}

/**
 * Fiche monstre **100 % locale** : aucune requête réseau, aucun tiers joint au rendu.
 *
 * 1. la ligne `MonsterStat` du siphon (par **ID** quand il est connu — les homonymes
 *    existent —, sinon par nom) : c'est la fiche la plus riche (encyclopédie, butin,
 *    sorts détaillés), enrichie du bestiaire Unity (tacle/fuite, icônes) ;
 * 2. sinon le **bestiaire local du client** (`public/game-data/unity-bestiary.json`,
 *    5 205 monstres, versionné au dépôt) : identité, paliers complets, sorts, passif.
 *
 * 🎯 Demande user (11/10/2026) : `/bestiaire/<slug>` rendait **404** pour tout monstre
 * normal (mesure : `/bestiaire/piou-rouge` → 404 alors que la racine rend 200) parce que
 * la page ne résolvait que dans `MonsterStat`, table que le cron ne remplit que pour les
 * boss de donjon, titans, gardiens d'anomalie et avis de recherche — **283 lignes** en
 * base, **0** « Piou » (mesuré sur la base de dev). Ce n'est donc PAS un siphon manquant :
 * le bestiaire COMPLET est déjà versionné, il suffisait de le lire.
 */
/**
 * Résistances d'un grade, **quelle que soit la source**.
 *
 * 🐛 Mesure du 20/10/2026 : DofusDB ne sert **pas** `neutralResistance` mais
 * `reductionNeutral` / `reductionEarth` / … (les % de résistance du jeu). Le Comte
 * Harebourg (3416) sortait donc avec `resists = {}` — la fiche affichait « — » partout —
 * alors que Nileza, Sylargh, Missiz et Klime avaient la valeur (payload enrichi).
 * On accepte les deux formes ; `null` reste `null` (on n'invente pas 0 %).
 */
function gradeResists(g: any): {
    neutral: number | null;
    earth: number | null;
    fire: number | null;
    water: number | null;
    air: number | null;
} {
    return {
        neutral: g?.neutralResistance ?? g?.reductionNeutral ?? null,
        earth: g?.earthResistance ?? g?.reductionEarth ?? null,
        fire: g?.fireResistance ?? g?.reductionFire ?? null,
        water: g?.waterResistance ?? g?.reductionWater ?? null,
        air: g?.airResistance ?? g?.reductionAir ?? null,
    };
}

export async function getLocalMonsterFiche(identifier: string | number): Promise<LocalMonsterFiche | null> {
    const raw = typeof identifier === "number" ? String(identifier) : String(identifier ?? "").trim();
    if (!raw) return null;
    const numeric = /^\d+$/.test(raw) ? Math.floor(Number(raw)) : 0;

    // 1. Siphon local — la fiche la plus complète (lecture base ; `DB_READABLE` coupe les
    //    tests et les environnements sans base, exactement comme `getMonsterStats`).
    try {
        if (numeric > 0) {
            const byId = await getLocalMonsterStatByIdAny(numeric);
            if (byId?.data) {
                const name = String(byId.data.name ?? "").trim() || raw;
                return {
                    monsterId: numeric,
                    name,
                    source: "siphon",
                    documented: isMonsterStatDocumented(byId.data),
                    data: enrichWithUnityData(byId.data, name, numeric),
                };
            }
        } else {
            // Résolution d'un slug d'URL par le catalogue synchronisé (couvre les 5 205 fiches,
            // y compris un monstre ajouté par le client absent de l'ancien JSON statique).
            const catalogMatch = await findClientMonsterCatalogBySlug(raw);
            if (catalogMatch) {
                const byId = await getLocalMonsterStatByIdAny(catalogMatch.monsterId);
                if (byId?.data) {
                    const name = String(byId.data.name ?? "").trim() || catalogMatch.name;
                    return {
                        monsterId: catalogMatch.monsterId,
                        name,
                        source: "siphon",
                        documented: catalogMatch.documented && isMonsterStatDocumented(byId.data),
                        data: enrichWithUnityData(byId.data, name, catalogMatch.monsterId),
                    };
                }
            }
        }
        const unityEntry = numeric > 0 ? getUnityMonster(numeric) : findUnityMonsterBySlug(raw);
        const name = unityEntry?.name ?? raw;
        const byName = await getLocalMonsterStatAny(name);
        if (byName?.data) {
            return {
                monsterId: Number(byName.data.id) || unityEntry?.id || numeric,
                name: String(byName.data.name ?? "").trim() || name,
                source: "siphon",
                documented: isMonsterStatDocumented(byName.data),
                data: enrichWithUnityData(byName.data, name, unityEntry?.id),
            };
        }
    } catch (err) {
        logger.warn("[getLocalMonsterFiche] Lecture locale MonsterStat échouée:", { error: String(err) });
    }

    // 2. Bestiaire local du client (Unity) : repli si la base est indisponible.
    const unity = numeric > 0
        ? getUnityMonster(numeric)
        : (findUnityMonsterBySlug(raw) ?? getUnityMonster(raw));
    if (!unity) return null;
    return {
        monsterId: unity.id,
        name: unity.name,
        source: "unity",
        documented: false,
        data: buildMonsterDataFromUnity(unity),
    };
}


// #138 — cache mémoire 1h pour les fiches monstres (dofusdb externe, jusqu'à 5 requêtes/boss).
const monsterStatsCache = new Map<string, { data: any; expiresAt: number }>();
const MONSTER_STATS_TTL = 60 * 60 * 1000; // 1 h — data de jeu statique
/**
 * 🛰️ Lot 1 « stale-while-offline » : une fiche servie depuis une ligne PÉRIMÉE est mise en
 * cache très peu de temps — on l'affiche (datée) mais on veut re-tenter la synchronisation
 * vite, sans marteler la source à chaque clic.
 */
const STALE_STATS_TTL = 5 * 60 * 1000; // 5 min

/**
 * Options de fetch DofusDB pour les **fiches** (boss, monstre d'une salle) :
 * jamais de cache HTTP **et délai dur de 8 s**.
 *
 * Sans borne, un DofusDB (ou Dofensive) en carafe laissait la requête ouverte
 * indéfiniment ⇒ la fiche et la simulation « tournaient à l'infini sans charger »
 * (constat user du 15/09/2026). Le repli local (`getLocalMonsterStat`,
 * `getLocalDofensiveDungeon`) est déjà servi avant tout appel réseau ; cette borne
 * garantit qu'un incident amont se termine toujours en échec fail-closed, donc en
 * affichage local/état vide — jamais en spinner infini.
 */
export function dofusdbFicheInit(): RequestInit {
    return { cache: 'no-store', signal: AbortSignal.timeout(8_000) };
}

export async function getMonsterStats(
    monsterName: string,
    dungeonName?: string,
    forceRefresh = false,
    monsterId?: number,
    locale: "fr" | "en" = "fr",
    /**
     * `persist: false` = **lecture seule** : aucune auto-réparation, rien n'est écrit en base.
     * Indispensable aux outils qui promettent un **dry-run** (`reparer-butins` sans `--apply`) :
     * sans ça, le simple fait de « lire » une fiche la réparait déjà (mesure du 31/10/2026 :
     * un dry-run écrivait, puis le `--apply` répondait « 0 fiche analysée »).
     */
    options?: { persist?: boolean },
): Promise<ActionResponse<any>> {
    // 🎯 Résolution **par ID** (chantier « Avis de recherche ») : les homonymes existent en jeu
    // (3 × « Ronce » 3530/3555/3531, plusieurs « Mouchâme »). La recherche se fait sinon par
    // `name.fr`, qui renvoie TOUJOURS le premier homonyme ⇒ fiche croisée. Un appelant qui
    // connaît l'id (siphon, fiche d'avis) le passe et obtient la fiche EXACTE.
    const safeId = Number.isFinite(Number(monsterId)) && Math.floor(Number(monsterId)) > 0
        ? Math.floor(Number(monsterId))
        : 0;
    const clientOwned = isLegacyWriterDormant("monsters");
    // #138 — évite de re-frapper dofusdb à chaque sélection de donjon (la fiche est statique).
    // Le locale est inclus dans la clé uniquement pour EN car FR est le cas par défaut.
    const cacheKey = (safeId > 0
        ? `id:${safeId}`
        : `${monsterName.trim().toLowerCase()}::${(dungeonName ?? "").toLowerCase()}`) + (locale === "en" ? "::en" : "");
    const cached = monsterStatsCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
        return { success: true, data: cached.data };
    }

    let coordinates = null;

    // Attempt local coordinate lookup first (very fast and reliable)
    try {
        const filePath = path.join(process.cwd(), 'public', 'game-data', 'worldmap.json');
        if (fs.existsSync(filePath)) {
            const worldMapData = JSON.parse(fs.readFileSync(filePath, 'utf-8'));

            // 1. Try to find the dungeon by name if provided
            let dungeonInfo = null;
            if (dungeonName) {
                const searchName = dungeonName.toLowerCase().replace("défi du ", "").replace(/\s*\(\d+\)$/, "").trim();
                dungeonInfo = worldMapData.dungeons?.find((d: any) =>
                    d.name.toLowerCase().includes(searchName) ||
                    searchName.includes(d.name.toLowerCase())
                );
            }

            // 2. If no dungeon match, try to find monster subarea coordinate from file
            const entranceMapId = dungeonInfo?.entranceMapId || dungeonInfo?.mapId;
            if (entranceMapId) {
                const mapNode = worldMapData.maps?.find((m: any) => m.id === entranceMapId);
                if (mapNode) {
                    coordinates = {
                        x: mapNode.x,
                        y: mapNode.y,
                        worldMapId: mapNode.worldMap === -1 ? 1 : mapNode.worldMap
                    };
                }
            }
        }
    } catch (err) {
        logger.error("[getMonsterStats] Local coordinate fetch error:", { error: err });
    }

    // Local-first (siphon local) — 🛰️ Lot 1 « stale-while-offline » : une ligne **périmée**
    // est servie elle aussi (marquée `stale` + datée), jamais transformée en absence.
    // Seul « aucune ligne » autorise le repli live. Les coordonnées du donjon sont
    // ré-attachées si absentes (le cron ne les stocke pas — elles viennent du worldmap.json).
    // `forceRefresh` (crons de sync) re-fetch TOUJOURS la source.
    if (process.env.VITEST !== "true" && (!forceRefresh || clientOwned)) {
        try {
            const hit =
                (safeId > 0 ? await getLocalMonsterStatByIdAny(safeId) : null) ??
                (await getLocalMonsterStatAny(monsterName));
            if (hit) {
                const local = { ...hit.data, stale: hit.stale, syncedAt: hit.lastSyncedAt };
                if (!local.coordinates && coordinates) local.coordinates = coordinates;

                // 🇬🇧 Enrichissement EN des drops : si la DB locale n'a pas de `nameEn` sur les drops
                // (lignes persistées avant l'ajout du champ), on fait un fetch rapide DofusDB
                // items?id[$in][]=...&lang=en pour obtenir les noms anglais, sans bloquer la FR.
                if (!clientOwned && locale === "en" && Array.isArray(local.drops) && local.drops.length > 0) {
                    const missingEnIds = (local.drops as any[])
                        .filter((d: any) => !d.nameEn && (d.objectId || d.id))
                        .map((d: any) => d.objectId || d.id);
                    if (missingEnIds.length > 0) {
                        try {
                            const chunks: number[][] = [];
                            for (let i = 0; i < missingEnIds.length; i += 40) chunks.push(missingEnIds.slice(i, i + 40));
                            const enItemsMap: Record<number, string> = {};
                            await Promise.all(chunks.map(async (chunk) => {
                                const q = chunk.map((id: number) => `id[$in][]=${id}`).join("&");
                                const res = await dofusDbFetch(`https://api.dofusdb.fr/items?${q}&$limit=50&lang=en`, dofusdbFicheInit());
                                if (res.ok) {
                                    const data = await res.json();
                                    if (Array.isArray(data?.data)) {
                                        data.data.forEach((it: any) => { if (it.name?.en) enItemsMap[it.id] = it.name.en; });
                                    }
                                }
                            }));
                            if (Object.keys(enItemsMap).length > 0) {
                                local.drops = (local.drops as any[]).map((d: any) => ({
                                    ...d,
                                    nameEn: d.nameEn || enItemsMap[d.objectId] || enItemsMap[d.id] || null,
                                }));
                            }
                        } catch { /* enrichissement EN optionnel — jamais bloquant */ }
                    }
                }

                const enrichedLocal = enrichWithUnityData(local, monsterName, safeId);
                const ttl = hit.stale ? STALE_STATS_TTL : MONSTER_STATS_TTL;
                monsterStatsCache.set(cacheKey, { data: enrichedLocal, expiresAt: Date.now() + ttl });
                return { success: true, data: enrichedLocal };
            }
        } catch (err) {
            logger.warn("[getMonsterStats] Local-first échec:", { error: String(err) });
        }
    }

    // Passe E — en mode client, aucune requête DofusDB de fiche monstre : le bestiaire local
    // du client sert de repli sans écrire en base, et un monstre inconnu échoue explicitement.
    if (clientOwned) {
        const unityFallback = getUnityMonster(safeId > 0 ? safeId : monsterName);
        if (unityFallback) {
            const synthesized = buildMonsterDataFromUnity(unityFallback);
            return {
                success: true,
                data: { ...synthesized, source: "unity", degraded: "client-local" },
            };
        }
        return { success: false, error: "Monstre introuvable (source client)" };
    }

    try {
        // Search for the monster - search by name.fr (sauf quand l'id est fourni : résolution exacte)
        let monsterHeader: any = null;
        if (safeId > 0) {
            monsterHeader = { id: safeId };
        } else {
            const searchRes = await dofusDbFetch(
                `https://api.dofusdb.fr/monsters?name.fr=${encodeURIComponent(monsterName.trim())}&lang=fr&$limit=5`,
                dofusdbFicheInit()
            );
            if (!searchRes.ok) {
                // ⚠️ 23/09/2026 — un `throw` ici faisait cascader le siphon d'avis (concurrency 4)
                // sur la grille vide ET un log opaque : on rend la cause EXPLICITE et on laisse
                // l'appelant décider (il gère déjà `!res.ok`).
                const unityFallback = getUnityMonster(safeId > 0 ? safeId : monsterName);
                if (unityFallback) {
                    const synthesized = buildMonsterDataFromUnity(unityFallback);
                    // 🏷️ Pourquoi ce repli ? Sans cette étiquette, la passe de réparation comptait
                    // « sans source DofusDB » à la chaîne alors que c'était **notre** budget partagé
                    // (mesure du 31/10/2026 : 66 noms « sans source » en quelques secondes).
                    const tagged = { ...synthesized, degraded: degradedReason(searchRes) };
                    monsterStatsCache.set(cacheKey, { data: tagged, expiresAt: Date.now() + MONSTER_STATS_TTL });
                    return { success: true, data: tagged };
                }
                const reason = searchRes.status === 429
                    ? "Quota DofusDB atteint (429) — relancer plus tard"
                    : `DofusDB HTTP ${searchRes.status}`;
                logger.warn(`[getMonsterStats] ${monsterName}: ${reason}`);
                return { success: false, error: reason };
            }
            const searchData = await searchRes.json();

            monsterHeader = searchData.data?.find((m: any) => m.name?.fr?.toLowerCase() === monsterName.toLowerCase().trim()) || searchData.data?.[0];
        }

        // Fallback 1: Si non trouvé, chercher par nom de donjon sur DofusDB
        if (!monsterHeader && dungeonName && dungeonName.trim()) {
            try {
                const cleanDungeonQuery = dungeonName.replace(/\s*\(\d+\)$/, "").trim();
                const djRes = await dofusDbFetch(
                    `https://api.dofusdb.fr/dungeons?name.fr=${encodeURIComponent(cleanDungeonQuery)}&lang=fr&$limit=5`,
                    dofusdbFicheInit()
                );
                if (djRes.ok) {
                    const djData = await djRes.json();
                    const dj = djData.data?.[0];
                    if (dj && Array.isArray(dj.monsters) && dj.monsters.length > 0) {
                        const firstMobId = dj.monsters[0];
                        const mobRes = await dofusDbFetch(`https://api.dofusdb.fr/monsters/${firstMobId}?lang=fr`, dofusdbFicheInit());
                        if (mobRes.ok) {
                            monsterHeader = await mobRes.json();
                        }
                    }
                }
            } catch {}
        }

        // Fallback 2: Si non trouvé, chercher dans Dofensive preview
        if (!monsterHeader && dungeonName && dungeonName.trim()) {
            try {
                const dofDungeon = await getDofensiveDungeonForBoss(monsterName, dungeonName);
                if (dofDungeon.success && dofDungeon.data?.monsters?.length) {
                    const firstMob = dofDungeon.data.monsters[0];
                    const searchMob = await dofusDbFetch(
                        `https://api.dofusdb.fr/monsters?name.fr=${encodeURIComponent(firstMob.name)}&lang=fr&$limit=5`,
                        dofusdbFicheInit()
                    );
                    if (searchMob.ok) {
                        const smData = await searchMob.json();
                        monsterHeader = smData.data?.[0];
                    }
                }
            } catch {}
        }

        if (!monsterHeader) {
            const unityFallback = getUnityMonster(safeId > 0 ? safeId : monsterName);
            if (unityFallback) {
                const synthesized = buildMonsterDataFromUnity(unityFallback);
                // « introuvable » ≠ « quota » : le premier ne se répare jamais, le second oui.
                const tagged = { ...synthesized, degraded: "not_found" };
                monsterStatsCache.set(cacheKey, { data: tagged, expiresAt: Date.now() + MONSTER_STATS_TTL });
                return { success: true, data: tagged };
            }
            return { success: false, error: 'Monstre non trouvé' };
        }

        // Fetch FULL details
        const fullRes = await dofusDbFetch(
            `https://api.dofusdb.fr/monsters/${monsterHeader.id}?lang=fr`,
            dofusdbFicheInit()
        );
        if (!fullRes.ok) {
            const unityFallback = getUnityMonster(safeId > 0 ? safeId : monsterName);
            if (unityFallback) {
                const synthesized = buildMonsterDataFromUnity(unityFallback);
                const tagged = { ...synthesized, degraded: degradedReason(fullRes) };
                monsterStatsCache.set(cacheKey, { data: tagged, expiresAt: Date.now() + MONSTER_STATS_TTL });
                return { success: true, data: tagged };
            }
            const reason = fullRes.status === 429
                ? "Quota DofusDB atteint (429) — relancer plus tard"
                : `DofusDB HTTP ${fullRes.status}`;
            logger.warn(`[getMonsterStats] ${monsterName} (détails): ${reason}`);
            return { success: false, error: reason };
        }
        const monster = await fullRes.json();

        // Get items and spells mappings in parallel
        const rawDropObjectIds = monster.drops?.map((d: any) => d.objectId) || [];
        const dropObjectIds = Array.from(new Set(rawDropObjectIds)); // Deduplicate

        const allSpellIds = [...(monster.spells || [])];
        monster.grades?.forEach((g: any) => {
            if (g.startingSpellId) allSpellIds.push(g.startingSpellId);
        });
        const spellIds = Array.from(new Set(allSpellIds));

        const itemsMap: Record<number, any> = {};
        let spellsArr: any[] = [];

        const fetchPromises = [];

        // Chunk items fetch by 40 to prevent any URI length limits or DofusDB $limit=50 truncations
        for (let i = 0; i < dropObjectIds.length; i += 40) {
            const chunk = dropObjectIds.slice(i, i + 40);
            const queryQuery = chunk.map((id: unknown) => `id[$in][]=${id}`).join('&');
            fetchPromises.push(
                // ⚠️ 23/09/2026 — `dofusDbFetch` (et non `fetch` brut) : ces 2 appels étaient les
                // SEULS de la fiche à contourner le limiteur partagé (30 req/min). Mesure : le
                // siphon d'avis (concurrency 4 × ~5 requêtes) saturait la fenêtre ⇒ 429 local ⇒
                // « Error: {} » ×20 et repli sur une grille vide. Le limiteur espace et rejoue.
                dofusDbFetch(`https://api.dofusdb.fr/items?${queryQuery}&$limit=50&lang=fr`, dofusdbFicheInit())
                    .then(res => (res.ok ? res.json() : null))
                    .then(data => {
                        if (data && Array.isArray(data.data)) {
                            data.data.forEach((it: any) => { itemsMap[it.id] = it; });
                        }
                    })
                    .catch((err) => logger.warn('[getMonsterStats] Items liés indisponibles:', { error: err }))
            );
        }

        if (spellIds.length > 0) {
            const spellQuery = spellIds.map((id: unknown) => `id[$in][]=${id}`).join('&');
            fetchPromises.push(
                dofusDbFetch(`https://api.dofusdb.fr/spells?${spellQuery}&$limit=50&lang=fr`, dofusdbFicheInit())
                    .then(res => (res.ok ? res.json() : null))
                    .then(data => {
                        if (data && Array.isArray(data.data)) {
                            spellsArr = data.data;
                        }
                    })
                    .catch((err) => logger.warn('[getMonsterStats] Sorts indisponibles:', { error: err }))
            );
        }

        await Promise.all(fetchPromises);

        // Fetch spell levels details AFTER we have spells data
        const spellLevelsMap: Record<number, any> = {};
        if (spellsArr.length > 0) {
            const requestedLevels = spellsArr.flatMap(s => {
                const levels = s.spellLevels || [];
                // Use the last level for bosses as they are high level
                return levels.length > 0 ? levels[levels.length - 1] : null;
            }).filter(Boolean);

            if (requestedLevels.length > 0) {
                const levelQuery = requestedLevels.map((id: unknown) => `id[$in][]=${id}`).join('&');
                const levelRes = await dofusDbFetch(`https://api.dofusdb.fr/spell-levels?${levelQuery}&$limit=50&lang=fr`, dofusdbFicheInit());
                if (levelRes.ok) {
                    const levelData = await levelRes.json();
                    if (levelData && Array.isArray(levelData.data)) {
                        levelData.data.forEach((l: any) => {
                            spellLevelsMap[l.id] = l;
                        });
                    }
                }
            }
        }

        // 1. Scan for triggered spell IDs
        const triggeredSpellIds: number[] = [];
        spellsArr.forEach(s => {
            const levelId = s.spellLevels?.length > 0 ? s.spellLevels[s.spellLevels.length - 1] : s.spellLevels?.[0];
            const level = spellLevelsMap[levelId];
            if (level && Array.isArray(level.effects)) {
                level.effects.forEach((eff: any) => {
                    if (eff.effectId === 1160 || eff.effectId === 2160 || eff.effectId === 2161) {
                        const tid = eff.diceNum || eff.value;
                        if (tid && typeof tid === 'number') {
                            triggeredSpellIds.push(tid);
                        }
                    }
                });
            }
        });

        // Deduplicate triggeredSpellIds and remove any that are already in spellIds
        const uniqueTriggeredIds = Array.from(new Set(triggeredSpellIds)).filter((id: number) => !spellIds.includes(id));
        const subSpellsMap: Record<number, { name: string, effects: any[] }> = {};

        // Also add main spells to subSpellsMap in case they trigger each other
        spellsArr.forEach(s => {
            const levelId = s.spellLevels?.length > 0 ? s.spellLevels[s.spellLevels.length - 1] : s.spellLevels?.[0];
            const level = spellLevelsMap[levelId];
            subSpellsMap[s.id] = {
                name: s.name?.fr || "Sort",
                effects: level?.effects || []
            };
        });

        if (uniqueTriggeredIds.length > 0) {
            try {
                // Fetch sub-spells
                const subSpellQuery = uniqueTriggeredIds.map((id: number) => `id[$in][]=${id}`).join('&');
                const subSpellsRes = await dofusDbFetch(`https://api.dofusdb.fr/spells?${subSpellQuery}&$limit=50&lang=fr`, dofusdbFicheInit());
                if (subSpellsRes.ok) {
                    const subSpellsData = await subSpellsRes.json();
                    const subSpellsArr = subSpellsData.data || [];

                    // Fetch sub-spells levels
                    const subLevelsToFetch = subSpellsArr.flatMap((s: any) => {
                        const levels = s.spellLevels || [];
                        return levels.length > 0 ? levels[levels.length - 1] : null;
                    }).filter(Boolean);

                    if (subLevelsToFetch.length > 0) {
                        const subLevelQuery = subLevelsToFetch.map((id: any) => `id[$in][]=${id}`).join('&');
                        const subLevelRes = await dofusDbFetch(`https://api.dofusdb.fr/spell-levels?${subLevelQuery}&$limit=50&lang=fr`, dofusdbFicheInit());
                        if (subLevelRes.ok) {
                            const subLevelData = await subLevelRes.json();
                            const subLevelsMap: Record<number, any> = {};
                            if (subLevelData && Array.isArray(subLevelData.data)) {
                                subLevelData.data.forEach((l: any) => {
                                    subLevelsMap[l.id] = l;
                                });
                            }

                            subSpellsArr.forEach((s: any) => {
                                const levelId = s.spellLevels?.length > 0 ? s.spellLevels[s.spellLevels.length - 1] : s.spellLevels?.[0];
                                const level = subLevelsMap[levelId];
                                subSpellsMap[s.id] = {
                                    name: s.name?.fr || "Effet secondaire",
                                    effects: level?.effects || []
                                };
                            });
                        }
                    }
                }
            } catch (err) {
                logger.error("[getMonsterStats] Failed to fetch triggered sub-spells:", { error: err });
            }
        }

        // Final monster grade for scaling calculations
        const g5 = monster.grades?.[monster.grades.length - 1] || {};
        const monsterStats = {
            earth: g5.strength || 0,
            water: g5.chance || 0,
            fire: g5.intelligence || 0,
            air: g5.agility || 0,
            neutral: 0 // Le Neutre n'est boosté par aucune stat élémentaire.
        };

        // Mapping effect types for description with Stat Scaling & comprehensive effect dictionary
        const parseEffects = (effects: any[], isSubSpell = false): string | null => {
            if (!effects || effects.length === 0) return null;
            const parsed = effects.map(eff => {
                // If DofusDB provides a pre-formatted string, use it directly
                if (eff.formatted?.fr) return eff.formatted.fr;
                if (eff.description?.fr) return eff.description.fr;
                if (typeof eff.formatted === 'string' && eff.formatted.trim()) return eff.formatted.trim();

                const id = eff.effectId;
                const min = eff.diceNum || eff.value || 0;
                const max = eff.diceSide || 0;
                // Traction/repoussement : la distance vit parfois dans la zone (diceNum=0).
                const zoneParam = eff.zoneDescr?.param1 || 0;
                let text = "";

                // Helper to scale damage
                const scale = (val: number, stat: number) => Math.floor(val * (1 + stat / 100));
                const dmg = (scaledMin: number, scaledMax: number) =>
                    scaledMax > 0 && scaledMax !== scaledMin ? `${scaledMin} à ${scaledMax}` : `${scaledMin}`;

                // Element-based direct damage IDs — effectElement: 1=Terre 2=Feu 3=Eau 4=Air 5+=Neutre
                const elementDamageIds = [91, 92, 93, 94, 95, 112, 113, 117];
                if (elementDamageIds.includes(id) && min > 0) {
                    const elem = eff.effectElement;
                    if (elem === 1)      text = `Dommages Terre : ${dmg(scale(min, monsterStats.earth),   scale(max, monsterStats.earth))}`;
                    else if (elem === 2) text = `Dommages Feu : ${dmg(scale(min, monsterStats.fire),    scale(max, monsterStats.fire))}`;
                    else if (elem === 3) text = `Dommages Eau : ${dmg(scale(min, monsterStats.water),   scale(max, monsterStats.water))}`;
                    else if (elem === 4) text = `Dommages Air : ${dmg(scale(min, monsterStats.air),     scale(max, monsterStats.air))}`;
                    else                text = `Dommages Neutre : ${dmg(scale(min, monsterStats.neutral), scale(max, monsterStats.neutral))}`;
                // Vol de vie / classic steal-damage IDs
                } else if (id === 100 || id === 108) {
                    text = `Vol de vie Neutre : ${dmg(scale(min, monsterStats.neutral), scale(max, monsterStats.neutral))}`;
                } else if (id === 97) {
                    text = `Dommages Terre : ${dmg(scale(min, monsterStats.earth), scale(max, monsterStats.earth))}`;
                } else if (id === 96) {
                    text = `Dommages Eau : ${dmg(scale(min, monsterStats.water), scale(max, monsterStats.water))}`;
                } else if (id === 99) {
                    text = `Dommages Feu : ${dmg(scale(min, monsterStats.fire), scale(max, monsterStats.fire))}`;
                } else if (id === 98) {
                    text = `Dommages Air : ${dmg(scale(min, monsterStats.air), scale(max, monsterStats.air))}`;
                } else if (id === 275 || id === 276 || id === 277 || id === 278 || id === 279) {
                    // Dégâts en % de PV érodés / PV max
                    text = `Dommages : ${min}% des PV max`;
                } else if (id === 85 || id === 86 || id === 87 || id === 88 || id === 89) {
                    // Dégâts en % de la vie actuelle
                    text = `Dommages : ${min}% de la vie de la cible`;
                } else if (id === 6 || id === 8) {
                    const dist = min > 0 ? min : zoneParam;
                    text = dist > 0 ? `Attire de ${dist} case${dist > 1 ? "s" : ""}` : "";
                } else if (id === 5 || id === 4) {
                    const dist = min > 0 ? min : zoneParam;
                    text = dist > 0 ? `Repousse de ${dist} case${dist > 1 ? "s" : ""}` : "";
                } else if (id === 1103) {
                    const val = eff.value || min;
                    text = val > 0 ? `Repousse différée de ${val} case${val > 1 ? "s" : ""}` : `Repousse (effet différé)`;
                } else if (id === 753 || id === 754) {
                    text = `+${min} Tacle`;
                } else if (id === 752) {
                    text = `-${min} Fuite`;
                } else if (id === 132) {
                    text = `Retire tous les PM (État Pesanteur / Enraciné)`;
                } else if (id === 1039 || id === 1040) {
                    text = `Donne ${min} points de Bouclier`;
                } else if (id === 293 || id === 294) {
                    text = `+${eff.diceSide || eff.value || min || 5} Dommages fixes`;
                } else if (id === 138 || id === 114) {
                    text = `+${min} Puissance`;
                } else if (id === 115) {
                    text = `+${min} % Critique`;
                } else if (id === 1160 || id === 2160 || id === 2161) {
                    const triggeredId = eff.diceNum || eff.value;
                    if (isSubSpell) {
                        text = `Déclenche un sous-effet`;
                    } else {
                        const subSpell = subSpellsMap[triggeredId];
                        if (subSpell) {
                            const subEffectsParsed = parseEffects(subSpell.effects, true);
                            text = subEffectsParsed ? `Déclenche ${subSpell.name} : ${subEffectsParsed}` : `Déclenche ${subSpell.name}`;
                        } else {
                            text = `Déclenche un effet passif / secondaire`;
                        }
                    }
                } else if (id === 181 || id === 623) {
                    text = `Invoque une créature alliée`;
                } else if (id === 82 || id === 108) {
                    text = `Soigne : ${min}${max > 0 && max !== min ? ` à ${max}` : ""} PV`;
                } else if (id === 81) {
                    text = `Soigne ${min}% des PV max`;
                } else if (id === 1) {
                    text = `Transpose / Échange de place`;
                } else if (id === 4) {
                    text = `Avance de ${min} case${min > 1 ? "s" : ""}`;
                } else if (id === 140 || id === 126) {
                    text = `Retrait direct : ${min} PV`;
                } else if (id === 950 || id === 951 || id === 952) {
                    const stateId = eff.value || eff.diceNum || eff.diceSide;
                    text = `Applique un État`;
                } else if (id === 168 || id === 101) {
                    text = `Retrait de ${min} PA`;
                } else if (id === 169 || id === 127) {
                    text = `Retrait de ${min} PM`;
                } else if (id === 174) {
                    text = `Retrait de ${min} Portée`;
                } else if (id === 111) {
                    text = `+${min} PA`;
                } else if (id === 128) {
                    text = `+${min} PM`;
                } else if (id === 160) {
                    text = `Téléporte la cible`;
                } else if (id === 121) {
                    text = `Dommages subis x${(min / 100 + 1).toFixed(2)}`;
                } else if (id === 1122) {
                    text = `Applique ${min}% d'Érosion`;
                } else if (id === 131) {
                    text = `Applique un Poison élémentaire (${min} dégâts)`;
                } else if (id === 400 || id === 401 || id === 402) {
                    text = `Pose un Glyphe / Piège sur le terrain`;
                } else if (id === 141) {
                    text = `Tue instantanément la cible (OS)`;
                } else if (id === 265) {
                    text = `Réduit les dégâts de ${min}`;
                } else {
                    // Effet inconnu / mécanique scriptée → on ne l'affiche pas (pas de brut API).
                    text = "";
                }

                return text;
            }).filter((t): t is string => Boolean(t) && t.trim().length > 0);

            return parsed.length > 0 ? parsed.join(" · ") : null;
        };

        // Fallback to subarea lookup via local file if coordinates is still null
        if (!coordinates && monster.subareas?.length > 0) {
            try {
                const filePath = path.join(process.cwd(), 'public', 'game-data', 'worldmap.json');
                if (fs.existsSync(filePath)) {
                    const worldMapData = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
                    const firstMapInSubarea = worldMapData.maps?.find((m: any) =>
                        m.subAreaId === monster.subareas[0]
                    );
                    if (firstMapInSubarea) {
                        coordinates = {
                            x: firstMapInSubarea.x,
                            y: firstMapInSubarea.y,
                            worldMapId: firstMapInSubarea.worldMap === -1 ? 1 : firstMapInSubarea.worldMap
                        };
                    }
                }
            } catch (err) { logger.error("Fallback coordinate fetch error:", err); }
        }

        // Fiche encyclopédique (lot « encyclopédie Dofus ») : caractéristiques par
        // grade + identité (race, zone, agression, restrictions) + noms résolus.
        // Fail-soft : si DofusDB est injoignable pour les noms, `names` vaut null
        // et la fiche masque les lignes — jamais de valeur inventée.
        const encycloId = encycloIdentity(monster);
        const encycloNames = await resolveEncycloNames(encycloId).catch(() => ({
            raceName: null,
            superRaceName: null,
            zoneName: null,
        }));

        const resultData = {
            id: monster.id,
            name: monster.name?.fr || (typeof monster.name === "string" ? monster.name : ""),
            nameEn: monster.name?.en || null,
            imageUrl: monster.img || `https://static.ankama.com/dofus/www/game/monsters/${monster.id}.png`,
            familyId: monster.race ?? null,
            coordinates,
            encyclo: { ...encycloId, names: encycloNames },
            grades: monster.grades.map((g: any, idx: number) => {
                const carac = encycloGrade(g);
                return {
                    level: g.level,
                    lifePoints: g.lifePoints,
                    actionPoints: g.pa || g.actionPoints,
                    movementPoints: g.pm || g.movementPoints,
                    resists: gradeResists(g),
                    carac: {
                        wisdom: carac.wisdom,
                        strength: carac.strength,
                        intelligence: carac.intelligence,
                        chance: carac.chance,
                        agility: carac.agility,
                        paDodge: carac.paDodge,
                        pmDodge: carac.pmDodge,
                        gradeXp: carac.gradeXp,
                    },
                    power: g.power ?? g.Power ?? g.SecondaryCharacteristics?.Power ?? 0,
                    damage: g.damage ?? g.Damage ?? g.SecondaryCharacteristics?.Damage ?? 0,
                    healBonus: g.healBonus ?? g.HealBonus ?? g.SecondaryCharacteristics?.HealBonus ?? g.SecondaryCharacteristics?.Heals ?? 0,
                    criticalHit: g.criticalHit ?? g.CriticalHit ?? g.SecondaryCharacteristics?.CriticalHit ?? 0,
                    // Lot R-3 (chantier Raccord DofusDB) : ce producteur omettait les caractéristiques de
                    // combat que le premier écrit déjà (`:287-293`) — les fiches issues de ce chemin
                    // affichaient « Tacle — » / « Fuite — » (`tackle` mesuré 0/283 en base). Valeur publiée
                    // d'abord, tacle/fuite dérivés de l'agilité seulement si absents (`floor(agi/10) + bonus`).
                    ...deriveGradeCombatStats(g, carac),
                };
            }),
            drops: monster.drops?.map((d: any) => {
                const item = itemsMap[d.objectId];
                const iconId = item?.iconId || d.objectId;

                // Fallback de taux (conditionnels, globaux ou sans grade explicite)
                const fallbackDrop = (d.minPercentDrop > 0 ? d.minPercentDrop : null)
                    ?? (d.maxPercentDrop > 0 ? d.maxPercentDrop : null)
                    ?? (d.percent > 0 ? d.percent : null);

                const rawGrades = [
                    d.percentDropForGrade1,
                    d.percentDropForGrade2,
                    d.percentDropForGrade3,
                    d.percentDropForGrade4,
                    d.percentDropForGrade5
                ];

                const gradePercents = rawGrades.map((pg) => {
                    if (typeof pg === 'number' && pg > 0) return pg;
                    if (fallbackDrop !== null && fallbackDrop !== undefined) return fallbackDrop;
                    return typeof pg === 'number' ? pg : 0;
                });

                // Choix du taux représentatif (premier grade non-nul, ou fallback)
                const firstNonZero = gradePercents.find((p) => p > 0);
                const rawPercent = firstNonZero ?? fallbackDrop ?? d.percentDropForGrade5 ?? d.percentDropForGrade1 ?? 0;

                // Formateur intelligent : DofusDB arrondit à 2 décimales si >= 0.01 (ex: 0.045% -> 0.05%), 3 décimales si < 0.01
                const formatRate = (val: number): number => {
                    if (!val || val <= 0) return 0;
                    if (val < 0.01) return parseFloat(val.toFixed(3));
                    return parseFloat(val.toFixed(2));
                };

                const formattedPercent = formatRate(rawPercent);

                return {
                    objectId: d.objectId,
                    name: item?.name?.fr || (typeof item?.name === "string" ? item.name : "Objet"),
                    nameEn: item?.name?.en || null,
                    imageUrl: item?.img || `https://static.dofusdb.fr/items/illustr/${iconId}.png`,
                    percent: formattedPercent,
                    percentByGrade: gradePercents.map(formatRate)
                };
            }) || [],
            // 🏷️ Source **interrogée** et aucun butin documenté (mesure du 31/10/2026) : le marqueur
            // dit « vraiment rien à lâcher », évite de re-tester ce monstre chaque nuit (budget
            // DofusDB partagé) et distingue l'absence réelle d'un simple défaut de synchronisation.
            dropsUnavailable: (monster.drops ?? []).length === 0,
            spells: spellsArr.map(s => {
                const levelId = s.spellLevels?.length > 0 ? s.spellLevels[s.spellLevels.length - 1] : s.spellLevels?.[0];
                const level = spellLevelsMap[levelId] || {};
                const effectDesc = parseEffects(level.effects);

                // Priority for images: 
                // 1. s.img (sometimes relative)
                // 2. static.ankama.com
                // 3. dofusdb.fr/img/spells/sort_{iconId}.png (last resort usually works)
                let spellImg = s.img;
                if (!spellImg && s.iconId) {
                    spellImg = `https://api.dofusdb.fr/img/spells/sort_${s.iconId}.png`;
                }
                if (spellImg && spellImg.startsWith('/')) {
                    spellImg = `https://api.dofusdb.fr${spellImg}`;
                }

                return {
                    id: s.id,
                    name: s.name?.fr || (typeof s.name === "string" ? s.name : "Sort"),
                    nameEn: s.name?.en || null,
                    imageUrl: spellImg,
                    description: s.description?.fr || effectDesc || "",
                    descriptionEn: s.description?.en || null,
                    apCost: level.apCost || level.paCost || 0,
                    minRange: level.minRange || 0,
                    range: level.range || level.maxRange || 0,
                    castTestLos: level.castTestLos ?? true,
                    castInLine: level.castInLine ?? false,
                    castInDiagonal: level.castInDiagonal ?? false
                };
            })
        };
        const enrichedData = enrichWithUnityData(resultData, monsterName, safeId);
        monsterStatsCache.set(cacheKey, { data: enrichedData, expiresAt: Date.now() + MONSTER_STATS_TTL });
        // Self-healing (sync intelligente) : copie locale de la fiche pour le
        // mode local-first (prochaines lectures sans DofusDB). Jamais bloquant — et **jamais**
        // quand l'appelant demande une lecture seule (`persist: false`, dry-run des outils).
        try {
            if (process.env.VITEST !== "true" && options?.persist !== false) {
                await persistMonsterStat({ ...enrichedData, dungeonName });
            }
        } catch (err) {
            logger.warn("[getMonsterStats] Persist local échec:", { error: String(err) });
        }
        return { success: true, data: enrichedData };
    } catch (error) {
        logger.error('[getMonsterStats] Error:', { error });
        return { success: false, error: 'Erreur DofusDB' };
    }
}
