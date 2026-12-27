"use server";

/**
 * Lot 6 « siphon spell-levels » — enrichissement sorts d'un monstre.
 *
 * Constat (Mureine 8333) : `spells/{id}.description` est vide à la source,
 * mais `monsters/{id}` + `spell-levels/{gradeId}` portent le combat réel —
 * dés, conditions de lancer, passif de début de combat (`startingSpellId`),
 * drops à critères et paramètres d'aggro. Cette action assemble ces données
 * (DofusDB, borné Zod, cache mémoire 1 h) ; le parsing est PUR et testé
 * (`src/lib/monster-spell-levels.ts`).
 *
 * Donnée de jeu publique (aucun guildId) : même régime que `getMonsterStats`
 * (local-first ailleurs, ici mémoire 1 h + limiteur DofusDB partagé).
 * Fail-closed : toute erreur ⇒ `{ success: false }`, l'appelant garde son
 * rendu local (jamais d'écran vide).
 */

import { logger } from "@/lib/logger";
import { db } from "@/lib/prisma";
import { dofusDbFetch } from "@/lib/dofusdb-limiter";
import {
    buildLocalMonsterSpellLevelsData,
    parseSpellLevelConditions,
    describeSpellLevelConditions,
    parseDropRange,
    type MonsterSpellLevelsData,
    type MonsterSpellLevelView,
} from "@/lib/monster-spell-levels";
import { getLocalMonsterFiche } from "@/lib/monster-stats-core";
import { isLegacyWriterDormant } from "@/lib/game-data-source-mode";
import { loadClientMonsterCatalog } from "@/lib/monster-catalog";

export type { MonsterSpellLevelsData, MonsterSpellLevelView } from "@/lib/monster-spell-levels";

type ActionResponse<T> = { success: boolean; data?: T; error?: string };

const CACHE = new Map<string, { data: MonsterSpellLevelsData; expiresAt: number }>();
const CACHE_TTL_MS = 60 * 60 * 1000;
const NAME_CACHE = new Map<string, { data: Record<number, string>; expiresAt: number }>();

const safeInt = (v: unknown): number | null => {
    const n = Math.floor(Number(v));
    return Number.isFinite(n) ? n : null;
};

async function fetchJson(url: string): Promise<any | null> {
    try {
        const res = await dofusDbFetch(url, { cache: "no-store", signal: AbortSignal.timeout(8_000) });
        if (!res.ok) return null;
        return await res.json();
    } catch {
        return null;
    }
}

/**
 * Niveaux de sorts + passif + drops + aggro d'un monstre DofusDB.
 * `monsterId` = id DofusDB du monstre (ex. 8333 Mureine). Réponse bornée
 * (≤ 12 sorts, effets ≤ 8/sort) : jamais de blob incontrôlé vers le client.
 */
export async function getMonsterSpellLevels(monsterId: number): Promise<ActionResponse<MonsterSpellLevelsData>> {
    const id = Math.floor(Number(monsterId));
    if (!Number.isFinite(id) || id <= 0) return { success: false, error: "Monstre invalide" };

    const cached = CACHE.get(`m:${id}`);
    if (cached && cached.expiresAt > Date.now()) return { success: true, data: cached.data };

    // Mode source `monsters` = client (bêta) : les sorts/conditions de la fiche viennent de
    // `MonsterStat` (Passe E). Aucun appel DofusDB, même si la ligne locale manque (échec explicite).
    if (isLegacyWriterDormant("monsters")) {
        try {
            const row = await db.monsterStat.findUnique({
                where: { monsterId: id },
                select: { monsterId: true, monsterName: true, stats: true },
            });
            const stats = row?.stats && typeof row.stats === "object" && !Array.isArray(row.stats)
                ? (row.stats as Record<string, unknown>)
                : null;
            // Seules les fiches issues de la Passe E (`source: "client"`) font foi en mode client ;
            // une ligne legacy DofusDB/Dofensive n'est jamais servie comme donnée client.
            if (!row || !stats || stats.source !== "client") {
                return { success: false, error: "Fiche locale absente (source client)" };
            }
            const payload = buildLocalMonsterSpellLevelsData(row.monsterId, row.monsterName, stats);
            CACHE.set(`m:${id}`, { data: payload, expiresAt: Date.now() + CACHE_TTL_MS });
            return { success: true, data: payload };
        } catch (error) {
            logger.warn("[getMonsterSpellLevels] lecture locale impossible (source client)", {
                monsterId: id,
                error: String(error),
            });
            return { success: false, error: "Fiche locale indisponible (source client)" };
        }
    }

    try {
        const monster = await fetchJson(`https://api.dofusdb.fr/monsters/${id}?lang=fr`);
        if (!monster || monster.id !== id) return { success: false, error: "Monstre introuvable" };

        const rawSpells: unknown[] = Array.isArray(monster.spells) ? monster.spells : [];
        const spellIds: number[] = [...new Set(
            rawSpells.map((s) => Math.floor(Number(s))).filter((n) => Number.isFinite(n) && n > 0)
        )].slice(0, 12);
        const startingSpellId = safeInt(monster.startingSpellId);

        // Détails des sorts (noms + niveaux) en une requête.
        let spellsMeta: Record<number, any> = {};
        if (spellIds.length > 0) {
            const q = spellIds.map((s) => `id[$in][]=${s}`).join("&");
            const data = await fetchJson(`https://api.dofusdb.fr/spells?${q}&$limit=50&lang=fr`);
            for (const s of data?.data ?? []) spellsMeta[Number(s?.id)] = s;
        }

        // Dernier niveau de chaque sort (palier du boss).
        const levelIds: number[] = [];
        for (const sid of spellIds) {
            const levels = spellsMeta[sid]?.spellLevels;
            if (Array.isArray(levels) && levels.length > 0) {
                const last = Math.floor(Number(levels[levels.length - 1]));
                if (Number.isFinite(last) && last > 0) levelIds.push(last);
            }
        }
        let levelsMap: Record<number, any> = {};
        if (levelIds.length > 0) {
            const q = levelIds.map((l) => `id[$in][]=${l}`).join("&");
            const data = await fetchJson(`https://api.dofusdb.fr/spell-levels?${q}&$limit=50&lang=fr`);
            for (const l of data?.data ?? []) levelsMap[Number(l?.id)] = l;
        }

        const spells: MonsterSpellLevelView[] = spellIds.map((sid) => {
            const meta = spellsMeta[sid] ?? {};
            const levels = Array.isArray(meta.spellLevels) ? meta.spellLevels : [];
            const lastLevel = levels.length > 0 ? levelsMap[Math.floor(Number(levels[levels.length - 1]))] ?? {} : {};
            const effects = Array.isArray(lastLevel.effects) ? lastLevel.effects.slice(0, 8) : [];
            return {
                spellId: sid,
                name: typeof meta.name?.fr === "string" ? meta.name.fr : String(meta.name ?? "Sort"),
                apCost: safeInt(lastLevel.apCost) ?? 0,
                minRange: safeInt(lastLevel.minRange) ?? 0,
                range: safeInt(lastLevel.range) ?? 0,
                maxCastPerTurn: safeInt(lastLevel.maxCastPerTurn),
                maxCastPerTarget: safeInt(lastLevel.maxCastPerTarget),
                conditions: describeSpellLevelConditions(parseSpellLevelConditions(lastLevel)),
                effects: effects.map((e: any) => ({
                    diceMin: safeInt(e?.diceNum ?? e?.value) ?? 0,
                    diceMax: safeInt(e?.diceSide) ?? 0,
                    element: safeInt(e?.effectElement) ?? -1,
                    actionId: safeInt(e?.actionId ?? e?.effectId) ?? 0,
                })),
            };
        });

        let startingSpell: MonsterSpellLevelsData["startingSpell"] = null;
        if (startingSpellId) {
            // `startingSpellId` est un id de NIVEAU : niveau → `spellId` → nom.
            // On ne devine rien : sans chaîne complète, on expose le niveau seul.
            const level = await fetchJson(`https://api.dofusdb.fr/spell-levels/${startingSpellId}?lang=fr`);
            const spellId = safeInt(level?.spellId);
            let name = "Passif de combat";
            if (spellId) {
                const data = await fetchJson(`https://api.dofusdb.fr/spells/${spellId}?lang=fr`);
                if (typeof data?.name?.fr === "string") name = data.name.fr;
                else if (typeof data?.name === "string") name = data.name;
            }
            startingSpell = { id: spellId ?? startingSpellId, name, levelId: startingSpellId };
        }

        const drops = (Array.isArray(monster.drops) ? monster.drops : []).slice(0, 24).map((d: any) => ({
            objectId: safeInt(d?.objectId) ?? -1,
            alterationId: safeInt(d?.alterationId) ?? -1,
            ...(parseDropRange(d) ?? { min: 0, max: 0 }),
            hasCriterions: d?.hasCriterions === true,
        }));

        const payload: MonsterSpellLevelsData = {
            monsterId: id,
            monsterName: typeof monster.name?.fr === "string" ? monster.name.fr : String(monster.name ?? ""),
            spells,
            startingSpell,
            drops,
            aggression: {
                zoneSize: safeInt(monster.aggressiveZoneSize),
                delayMs: safeInt(monster.aggressiveAttackDelay),
            },
        };
        CACHE.set(`m:${id}`, { data: payload, expiresAt: Date.now() + CACHE_TTL_MS });
        return { success: true, data: payload };
    } catch (error) {
        logger.warn("[getMonsterSpellLevels] échec", { monsterId: id, error: String(error) });
        return { success: false, error: "DofusDB indisponible" };
    }
}

/**
 * Noms de monstres par ids DofusDB (ex. `8334` → `Murare`), pour résoudre les
 * chaînes brutes « Invoque : 8334 » sans jamais afficher un id nu. Borné à
 * 20 ids, cache 1 h. Fail-soft : ids non résolus absents du résultat.
 */
export async function resolveMonsterNames(ids: number[]): Promise<ActionResponse<Record<number, string>>> {
    const clean = [...new Set(
        (Array.isArray(ids) ? ids : [])
            .map((n) => Math.floor(Number(n)))
            .filter((n) => Number.isFinite(n) && n > 0)
    )].slice(0, 20);
    if (clean.length === 0) return { success: true, data: {} };

    const key = `n:${clean.slice().sort((a, b) => a - b).join(",")}`;
    const cached = NAME_CACHE.get(key);
    if (cached && cached.expiresAt > Date.now()) return { success: true, data: cached.data };

    // Mode source `monsters` = client : annuaire local (catalogue bestiaire), zéro réseau.
    if (isLegacyWriterDormant("monsters")) {
        try {
            const rows = await loadClientMonsterCatalog();
            const byId = new Map(rows.map((row) => [row.monsterId, row.name]));
            const out: Record<number, string> = {};
            for (const monsterId of clean) {
                const name = byId.get(monsterId);
                if (name) out[monsterId] = name;
            }
            NAME_CACHE.set(key, { data: out, expiresAt: Date.now() + CACHE_TTL_MS });
            return { success: true, data: out };
        } catch (error) {
            logger.warn("[resolveMonsterNames] annuaire local impossible (source client)", {
                error: String(error),
            });
            return { success: false, error: "Annuaire local indisponible (source client)" };
        }
    }

    try {
        const q = clean.map((n) => `id[$in][]=${n}`).join("&");
        const data = await fetchJson(`https://api.dofusdb.fr/monsters?${q}&$limit=50&lang=fr`);
        const out: Record<number, string> = {};
        for (const m of data?.data ?? []) {
            const mid = Math.floor(Number(m?.id));
            const name = typeof m?.name?.fr === "string" ? m.name.fr : null;
            if (Number.isFinite(mid) && mid > 0 && name) out[mid] = name;
        }
        NAME_CACHE.set(key, { data: out, expiresAt: Date.now() + CACHE_TTL_MS });
        return { success: true, data: out };
    } catch (error) {
        logger.warn("[resolveMonsterNames] échec", { error: String(error) });
        return { success: false, error: "DofusDB indisponible" };
    }
}

export interface RaidBestiaryEntryView {
    slug: string;
    monsterId: number;
    name: string;
    lifePoints: number | null;
    actionPoints: number | null;
    movementPoints: number | null;
    resistances: { neutral: number | null; earth: number | null; fire: number | null; water: number | null; air: number | null };
    /** Stats élémentaires du palier max (dégâts calculés : dés × stats). */
    damageStats: { earth: number | null; fire: number | null; water: number | null; air: number | null };
    dodgeAp: number | null;
    dodgeMp: number | null;
    imageUrl: string;
    spells: { id: number; name: string; iconId: number | null; apCost: number; minRange: number; range: number; effects: string[] }[];
    passiveName: string | null;
}

/**
 * Lot 5 — fiche compacte d'une entité du bestiaire de raid, depuis le catalogue client
 * synchronisé en base (`MonsterStat`, repli statique fail-soft via `getLocalMonsterFiche`,
 * zéro réseau). `null` si le slug ne résout pas (jamais de fiche inventée). L'enrichissement
 * sorts (lot 6) se fait côté appelant via `getMonsterSpellLevels`.
 */
export async function getRaidBestiaryEntry(slug: string): Promise<ActionResponse<RaidBestiaryEntryView | null>> {
    const clean = String(slug ?? "").trim().toLowerCase().slice(0, 150);
    if (!clean) return { success: false, error: "Slug invalide" };
    try {
        const fiche = await getLocalMonsterFiche(clean);
        if (!fiche) return { success: true, data: null };
        const data: any = fiche.data ?? {};
        const grades = Array.isArray(data.grades) ? data.grades : [];
        const top = grades[grades.length - 1] ?? grades[0] ?? {};
        const res = top.resists ?? {};
        const carac = top.carac ?? {};
        const toNum = (value: unknown): number | null => (Number.isFinite(Number(value)) ? Number(value) : null);
        const monsterId = Math.floor(Number(fiche.monsterId) || Number(data.id) || 0);
        const spells = (Array.isArray(data.spells) ? data.spells : []).slice(0, 12).map((s: any) => ({
            id: Math.floor(Number(s?.id)) || 0,
            name: String(s?.name ?? "Sort"),
            iconId: Number.isFinite(Number(s?.iconId ?? s?.unityIconId)) ? Number(s.iconId ?? s.unityIconId) : null,
            apCost: Math.floor(Number(s?.apCost)) || 0,
            minRange: Math.floor(Number(s?.minRange)) || 0,
            range: Math.floor(Number(s?.range)) || 0,
            effects: Array.isArray(s?.effects) ? s.effects.map((e: unknown) => String(e)).slice(0, 8) : [],
        }));
        return {
            success: true,
            data: {
                slug: clean,
                monsterId,
                name: String(fiche.name || data.name || clean),
                lifePoints: toNum(top.lifePoints),
                actionPoints: toNum(top.actionPoints),
                movementPoints: toNum(top.movementPoints),
                resistances: {
                    neutral: toNum(res.neutral ?? top.neutralResistance),
                    earth: toNum(res.earth ?? top.earthResistance),
                    fire: toNum(res.fire ?? top.fireResistance),
                    water: toNum(res.water ?? top.waterResistance),
                    air: toNum(res.air ?? top.airResistance),
                },
                dodgeAp: toNum(top.apDodge),
                dodgeMp: toNum(top.mpDodge),
                damageStats: {
                    earth: toNum(carac.strength ?? top.strength),
                    fire: toNum(carac.intelligence ?? top.intelligence),
                    water: toNum(carac.chance ?? top.chance),
                    air: toNum(carac.agility ?? top.agility),
                },
                imageUrl: `/api/assets-dofus/monsters/${monsterId}`,
                spells,
                passiveName: typeof data.passive?.name === "string" ? data.passive.name : null,
            },
        };
    } catch (error) {
        logger.warn("[getRaidBestiaryEntry] échec", { slug: clean, error: String(error) });
        return { success: false, error: "Bestiaire indisponible" };
    }
}
