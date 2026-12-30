/**
 * Outil copilote `gameData` — fiches de jeu (objets, panoplies, monstres,
 * donjons, Dofus, quêtes, zones, avis de recherche).
 *
 * Fail-closed : `canRun` exige `canViewEncyclopedie` ou `canViewQuests`, et
 * `run` n'interroge que les tables couvertes par les flags réellement présents.
 * Les données de jeu sont partagées (aucun filtre de guilde en base), mais tous
 * les `href` restent des chemins internes du dashboard de la guilde courante.
 */
import type { CopilotCard, CopilotCardKind, CopilotFact } from "@/lib/search/contract";
import { db } from "@/lib/prisma";
import type { CopilotScope, CopilotTool, CopilotToolInput, CopilotToolOutput } from "@/server/search/tool";
import type { UserContext } from "@/server/actions/user-actions";
import {
    asRecord,
    candidateTake,
    clampLimit,
    isInternalHref,
    normalizeSearchText,
    resolveSearchTerm,
    sanitizeText,
    scoreSearch,
    truncateText,
} from "./_helpers";

type ScoredCard = {
    card: CopilotCard;
    score: number;
};

type GameItemRow = {
    id: string;
    ankamaId: number;
    name: string;
    level: number;
    typeName: string;
    category: string;
    description: string | null;
    effects: unknown;
    nativeEffects: unknown;
    itemSetName: string | null;
    iconUrl: string | null;
};

type GameItemSetRow = { id: number; name: string; itemCount: number };

type MonsterRow = { id: string; name: string; level: number | null; family: { name: string } | null };

type MonsterStatRow = { id: string; monsterId: number; monsterName: string; dungeonName: string | null };

type MonsterFamilyRow = { id: string; name: string; level: number | null; description: string | null };

type DungeonRow = {
    id: string;
    name: string;
    bossName: string;
    slug: string;
    level: number;
    isAnomalyBoss: boolean;
    isRaidBoss: boolean;
};

type ZoneRow = { id: string; name: string; level: number };

type BountyRow = {
    id: string;
    name: string;
    slug: string | null;
    level: number;
    levelMin: number | null;
    levelMax: number | null;
    zoneName: string | null;
    reward: string | null;
};

type DofusRow = {
    id: string;
    slug: string;
    name: string;
    nameShort: string;
    filterCategory: string;
    filterSubCategory: string | null;
    levelRecommended: number;
    rarity: string;
    element: string | null;
};

type GameQuestRow = {
    id: string;
    name: string;
    levelMin: number | null;
    levelMax: number | null;
    category: string | null;
    description: string | null;
};

function buildCard(
    scope: CopilotScope,
    kind: CopilotCardKind,
    id: string,
    title: string,
    subtitle: string | undefined,
    facts: CopilotFact[],
    href: string,
    icon?: string | null,
): CopilotCard {
    const safeHref = isInternalHref(href) ? href : `/dashboard/${scope.guildId}`;
    const safeFacts = facts
        .filter((fact) => fact.label.trim() && fact.value.trim())
        .slice(0, 4)
        .map((fact) => ({
            label: truncateText(sanitizeText(fact.label, 40), 40),
            value: truncateText(sanitizeText(fact.value, 160), 160),
        }));
    return {
        id: `${kind}:${truncateText(sanitizeText(id, 80), 80)}`,
        kind,
        domain: "gameData",
        title: truncateText(sanitizeText(title, 120), 120),
        ...(subtitle ? { subtitle: truncateText(sanitizeText(subtitle, 140), 140) } : {}),
        ...(safeFacts.length > 0 ? { facts: safeFacts } : {}),
        href: safeHref,
        ...(typeof icon === "string" && isInternalHref(icon) ? { icon } : {}),
    };
}

function summarizeEffects(raw: unknown): string {
    if (!Array.isArray(raw)) return "";
    const parts: string[] = [];
    for (const entry of raw) {
        const record = asRecord(entry);
        if (!record) continue;
        const label = sanitizeText(
            record.name ?? record.label ?? record.characteristicName ?? record.effectName ?? record.characteristic,
            40,
        );
        if (!label) continue;
        const from = record.from ?? record.min ?? record.value;
        const to = record.to ?? record.max;
        const fromText = typeof from === "number" || typeof from === "string" ? sanitizeText(from, 16) : "";
        const toText = typeof to === "number" || typeof to === "string" ? sanitizeText(to, 16) : "";
        let text = label;
        if (fromText) text += ` ${fromText}`;
        if (toText && toText !== fromText) text += `–${toText}`;
        parts.push(text);
        if (parts.length >= 2) break;
    }
    return truncateText(parts.join(" ; "), 120);
}

function levelRange(min: number | null | undefined, max: number | null | undefined): string {
    if (typeof min === "number" && typeof max === "number") return `${min}–${max}`;
    if (typeof min === "number") return `${min}+`;
    if (typeof max === "number") return `≤ ${max}`;
    return "";
}

function extractLevelFact(card: CopilotCard): string {
    const fact = card.facts?.find((entry) => normalizeSearchText(entry.label) === "niveau");
    return fact ? normalizeSearchText(fact.value).replace(/\D+/g, " ").trim().split(" ")[0] ?? "" : "";
}

function kindLabel(kind: CopilotCardKind): string {
    switch (kind) {
        case "item":
            return "Item";
        case "monster":
            return "Monstre";
        case "dungeon":
            return "Donjon";
        case "dofus":
            return "Dofus";
        case "quest":
            return "Quête";
        default:
            return "Fiche";
    }
}

function buildAnswer(cards: CopilotCard[]): string | undefined {
    if (cards.length === 0) return undefined;
    const first = cards[0];
    const firstLevel = extractLevelFact(first);
    const label = kindLabel(first.kind);
    const firstSentence = `${label}${firstLevel ? ` niveau ${firstLevel}` : ""} — ${first.title}${first.subtitle ? ` (${first.subtitle})` : ""}.`;
    if (cards.length === 1) return firstSentence;
    return `${cards.length} fiches trouvées — ${firstSentence}`;
}

export const gameDataTool: CopilotTool = {
    id: "gameData",
    label: "Données de jeu",
    canRun(ctx: UserContext): boolean {
        return Boolean(ctx?.isAuthenticated && (ctx.canViewEncyclopedie || ctx.canViewQuests));
    },
    async run(input: CopilotToolInput): Promise<CopilotToolOutput> {
        const { intent, scope, limit, signal } = input;
        const term = resolveSearchTerm(intent);
        if (!term || !scope?.guildId) return { cards: [] };

        const ctx = scope.ctx;
        const allowEncyclopedia = ctx?.canViewEncyclopedie === true;
        const allowQuests = ctx?.canViewQuests === true;
        if (!allowEncyclopedia && !allowQuests) return { cards: [] };

        const maxCards = clampLimit(limit);
        const take = candidateTake(maxCards);
        const guildId = scope.guildId;
        const nameFilter = { contains: term, mode: "insensitive" as const };
        if (signal?.aborted) return { cards: [] };

        const safe = <T,>(promise: Promise<T[]>): Promise<T[]> => promise.catch(() => []);
        const none = <T,>(): Promise<T[]> => Promise.resolve<T[]>([]);

        const [
            items,
            itemSets,
            monsters,
            monsterStats,
            monsterFamilies,
            dungeons,
            zones,
            bounties,
            dofusItems,
            gameQuests,
        ] = await Promise.all([
            allowEncyclopedia
                ? safe<GameItemRow>(
                      db.gameItem.findMany({
                          where: { isDeprecated: false, name: nameFilter },
                          select: {
                              id: true,
                              ankamaId: true,
                              name: true,
                              level: true,
                              typeName: true,
                              category: true,
                              description: true,
                              effects: true,
                              nativeEffects: true,
                              itemSetName: true,
                              iconUrl: true,
                          },
                          orderBy: [{ level: "desc" }, { name: "asc" }],
                          take,
                      }),
                  )
                : none<GameItemRow>(),
            allowEncyclopedia
                ? safe<GameItemSetRow>(
                      db.gameItemSet.findMany({
                          where: { name: nameFilter },
                          select: { id: true, name: true, itemCount: true },
                          orderBy: { name: "asc" },
                          take,
                      }),
                  )
                : none<GameItemSetRow>(),
            allowEncyclopedia
                ? safe<MonsterRow>(
                      db.monster.findMany({
                          where: { name: nameFilter },
                          select: { id: true, name: true, level: true, family: { select: { name: true } } },
                          orderBy: { name: "asc" },
                          take,
                      }),
                  )
                : none<MonsterRow>(),
            allowEncyclopedia
                ? safe<MonsterStatRow>(
                      db.monsterStat.findMany({
                          where: { monsterName: nameFilter },
                          select: { id: true, monsterId: true, monsterName: true, dungeonName: true },
                          orderBy: { monsterName: "asc" },
                          take,
                      }),
                  )
                : none<MonsterStatRow>(),
            allowEncyclopedia
                ? safe<MonsterFamilyRow>(
                      db.monsterFamily.findMany({
                          where: { name: nameFilter },
                          select: { id: true, name: true, level: true, description: true },
                          orderBy: { name: "asc" },
                          take,
                      }),
                  )
                : none<MonsterFamilyRow>(),
            allowEncyclopedia
                ? safe<DungeonRow>(
                      db.dungeon.findMany({
                          where: {
                              OR: [
                                  { name: { contains: term, mode: "insensitive" } },
                                  { bossName: { contains: term, mode: "insensitive" } },
                              ],
                          },
                          select: {
                              id: true,
                              name: true,
                              bossName: true,
                              slug: true,
                              level: true,
                              isAnomalyBoss: true,
                              isRaidBoss: true,
                          },
                          orderBy: [{ level: "desc" }, { name: "asc" }],
                          take,
                      }),
                  )
                : none<DungeonRow>(),
            allowEncyclopedia
                ? safe<ZoneRow>(
                      db.zone.findMany({
                          where: { name: nameFilter },
                          select: { id: true, name: true, level: true },
                          orderBy: { name: "asc" },
                          take,
                      }),
                  )
                : none<ZoneRow>(),
            allowEncyclopedia
                ? safe<BountyRow>(
                      db.bounty.findMany({
                          where: { name: nameFilter },
                          select: {
                              id: true,
                              name: true,
                              slug: true,
                              level: true,
                              levelMin: true,
                              levelMax: true,
                              zoneName: true,
                              reward: true,
                          },
                          orderBy: { name: "asc" },
                          take,
                      }),
                  )
                : none<BountyRow>(),
            allowQuests
                ? safe<DofusRow>(
                      db.dofusItem.findMany({
                          where: {
                              OR: [
                                  { name: { contains: term, mode: "insensitive" } },
                                  { nameShort: { contains: term, mode: "insensitive" } },
                              ],
                          },
                          select: {
                              id: true,
                              slug: true,
                              name: true,
                              nameShort: true,
                              filterCategory: true,
                              filterSubCategory: true,
                              levelRecommended: true,
                              rarity: true,
                              element: true,
                          },
                          orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
                          take,
                      }),
                  )
                : none<DofusRow>(),
            allowQuests
                ? safe<GameQuestRow>(
                      db.gameQuest.findMany({
                          where: { name: nameFilter },
                          select: {
                              id: true,
                              name: true,
                              levelMin: true,
                              levelMax: true,
                              category: true,
                              description: true,
                          },
                          orderBy: { name: "asc" },
                          take,
                      }),
                  )
                : none<GameQuestRow>(),
        ]);

        if (signal?.aborted) return { cards: [] };

        const scored: ScoredCard[] = [];
        const push = (card: CopilotCard, score: number) => {
            if (score > 0) scored.push({ card, score });
        };

        for (const item of items) {
            const score = scoreSearch(item.name, term);
            if (score <= 0) continue;
            const effects = summarizeEffects(item.effects) || summarizeEffects(item.nativeEffects);
            const fallbackDescription = sanitizeText(item.description, 120);
            const title = sanitizeText(item.name, 120);
            const typeName = sanitizeText(item.typeName, 60);
            const category = sanitizeText(item.category, 60);
            const setLabel = sanitizeText(item.itemSetName, 80);
            const facts: CopilotFact[] = [
                { label: "Niveau", value: String(item.level) },
                { label: "Type", value: typeName || "Item" },
                { label: "Catégorie", value: category || "equipment" },
            ];
            if (setLabel) facts.push({ label: "Panoplie", value: setLabel });
            else if (effects || fallbackDescription) {
                facts.push({ label: "Effets", value: effects || fallbackDescription });
            }
            push(
                buildCard(
                    scope,
                    "item",
                    `${item.ankamaId}`,
                    title,
                    `${typeName || "Item"} · Niv. ${item.level}`,
                    facts,
                    `/dashboard/${guildId}/ressources/encyclopedie/${item.ankamaId}`,
                    item.iconUrl,
                ),
                score,
            );
        }

        for (const set of itemSets) {
            const score = scoreSearch(set.name, term);
            if (score <= 0) continue;
            push(
                buildCard(
                    scope,
                    "item",
                    `set-${set.id}`,
                    sanitizeText(set.name, 120),
                    `Panoplie · ${set.itemCount} pièce${set.itemCount > 1 ? "s" : ""}`,
                    [
                        { label: "Pièces", value: String(set.itemCount) },
                        { label: "Type", value: "Panoplie" },
                    ],
                    `/dashboard/${guildId}/ressources?tab=encyclopedia`,
                ),
                score,
            );
        }

        for (const monster of monsters) {
            const score = scoreSearch(monster.name, term);
            if (score <= 0) continue;
            const family = sanitizeText(monster.family?.name, 80);
            const facts: CopilotFact[] = [];
            if (typeof monster.level === "number") facts.push({ label: "Niveau", value: String(monster.level) });
            if (family) facts.push({ label: "Famille", value: family });
            push(
                buildCard(
                    scope,
                    "monster",
                    `monster-${monster.id}`,
                    sanitizeText(monster.name, 120),
                    family ? `Monstre · ${family}` : "Monstre",
                    facts,
                    `/dashboard/${guildId}/encyclopedie?onglet=monstres`,
                ),
                score,
            );
        }

        for (const stat of monsterStats) {
            const score = scoreSearch(stat.monsterName, term);
            if (score <= 0) continue;
            const dungeonName = sanitizeText(stat.dungeonName, 80);
            push(
                buildCard(
                    scope,
                    "monster",
                    `stat-${stat.monsterId}`,
                    sanitizeText(stat.monsterName, 120),
                    dungeonName ? `Monstre · ${dungeonName}` : "Monstre",
                    [
                        ...(dungeonName ? [{ label: "Donjon", value: dungeonName }] : []),
                        { label: "Type", value: "Monstre" },
                    ],
                    `/dashboard/${guildId}/encyclopedie?onglet=monstres`,
                ),
                score,
            );
        }

        for (const family of monsterFamilies) {
            const score = scoreSearch(family.name, term);
            if (score <= 0) continue;
            const description = sanitizeText(family.description, 120);
            push(
                buildCard(
                    scope,
                    "monster",
                    `family-${family.id}`,
                    sanitizeText(family.name, 120),
                    "Famille de monstres",
                    [
                        ...(typeof family.level === "number" ? [{ label: "Niveau", value: String(family.level) }] : []),
                        { label: "Type", value: "Famille" },
                        ...(description ? [{ label: "Description", value: description }] : []),
                    ],
                    `/dashboard/${guildId}/encyclopedie?onglet=monstres`,
                ),
                score,
            );
        }

        for (const dungeon of dungeons) {
            const score = Math.max(scoreSearch(dungeon.name, term), scoreSearch(dungeon.bossName, term));
            if (score <= 0) continue;
            const bossName = sanitizeText(dungeon.bossName, 80);
            const typeLabel = dungeon.isAnomalyBoss ? "Anomalie" : dungeon.isRaidBoss ? "Raid" : "Donjon";
            const target = encodeURIComponent(dungeon.slug || dungeon.id);
            push(
                buildCard(
                    scope,
                    "dungeon",
                    `dungeon-${dungeon.id}`,
                    sanitizeText(dungeon.name, 120),
                    `Donjon · Boss ${bossName}`,
                    [
                        { label: "Niveau", value: String(dungeon.level) },
                        { label: "Boss", value: bossName },
                        { label: "Type", value: typeLabel },
                    ],
                    `/dashboard/${guildId}/encyclopedie?onglet=boss&dungeon=${target}`,
                ),
                score,
            );
        }

        for (const zone of zones) {
            const score = scoreSearch(zone.name, term);
            if (score <= 0) continue;
            push(
                buildCard(
                    scope,
                    "monster",
                    `zone-${zone.id}`,
                    sanitizeText(zone.name, 120),
                    `Zone · Niv. ${zone.level}`,
                    [
                        { label: "Niveau", value: String(zone.level) },
                        { label: "Type", value: "Zone" },
                    ],
                    `/dashboard/${guildId}/worldmap`,
                ),
                score,
            );
        }

        for (const bounty of bounties) {
            const score = scoreSearch(bounty.name, term);
            if (score <= 0) continue;
            const zoneName = sanitizeText(bounty.zoneName, 80);
            const reward = sanitizeText(bounty.reward, 80);
            const level = levelRange(bounty.levelMin, bounty.levelMax) || String(bounty.level);
            const target = encodeURIComponent(bounty.slug || bounty.id);
            push(
                buildCard(
                    scope,
                    "monster",
                    `bounty-${bounty.id}`,
                    sanitizeText(bounty.name, 120),
                    zoneName ? `Avis de recherche · ${zoneName}` : "Avis de recherche",
                    [
                        { label: "Niveau", value: level },
                        ...(zoneName ? [{ label: "Zone", value: zoneName }] : []),
                        ...(reward ? [{ label: "Prime", value: reward }] : []),
                        { label: "Type", value: "Avis de recherche" },
                    ],
                    `/dashboard/${guildId}/encyclopedie?onglet=avis&dungeon=${target}`,
                ),
                score,
            );
        }

        for (const dofus of dofusItems) {
            const score = Math.max(scoreSearch(dofus.name, term), scoreSearch(dofus.nameShort, term));
            if (score <= 0) continue;
            const category = sanitizeText(dofus.filterSubCategory || dofus.filterCategory, 80);
            const element = sanitizeText(dofus.element, 40);
            const facts: CopilotFact[] = [
                { label: "Catégorie", value: category || "Dofus" },
                { label: "Niveau recommandé", value: String(dofus.levelRecommended) },
                { label: "Rareté", value: sanitizeText(dofus.rarity, 40) || "MAJEUR" },
            ];
            if (element) facts.push({ label: "Élément", value: element });
            push(
                buildCard(
                    scope,
                    "dofus",
                    `dofus-${dofus.id}`,
                    sanitizeText(dofus.name, 120),
                    `${category || "Dofus"} · Niv. ${dofus.levelRecommended}`,
                    facts,
                    `/dashboard/${guildId}/quetes-dofus/${encodeURIComponent(dofus.slug)}`,
                ),
                score,
            );
        }

        for (const quest of gameQuests) {
            const score = scoreSearch(quest.name, term);
            if (score <= 0) continue;
            const category = sanitizeText(quest.category, 80);
            const range = levelRange(quest.levelMin, quest.levelMax);
            const description = sanitizeText(quest.description, 120);
            push(
                buildCard(
                    scope,
                    "quest",
                    `quest-${quest.id}`,
                    sanitizeText(quest.name, 120),
                    `${category || "Quête"}${range ? ` · Niv. ${range}` : ""}`,
                    [
                        ...(range ? [{ label: "Niveau", value: range }] : []),
                        ...(category ? [{ label: "Catégorie", value: category }] : []),
                        ...(description ? [{ label: "Description", value: description }] : []),
                    ],
                    `/dashboard/${guildId}/quetes-dofus`,
                ),
                score,
            );
        }

        scored.sort((a, b) => b.score - a.score || a.card.title.localeCompare(b.card.title, "fr"));

        const seen = new Set<string>();
        const cards: CopilotCard[] = [];
        for (const entry of scored) {
            const dedupeKey = `${entry.card.kind}:${normalizeSearchText(entry.card.title)}`;
            if (seen.has(dedupeKey)) continue;
            seen.add(dedupeKey);
            cards.push(entry.card);
            if (cards.length >= maxCards) break;
        }

        const answer = buildAnswer(cards);
        return {
            ...(answer ? { answer } : {}),
            cards,
        };
    },
};
