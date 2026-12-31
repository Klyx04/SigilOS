"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { Brain, ChevronDown, ChevronUp, Compass, Crown, ExternalLink, MapPin, PictureInPicture2, ScrollText, Search, Shield, Swords, Target, Users, X, Zap, Gem, Check, ArrowRight } from "lucide-react";
import { useBossOverlay } from "@/hooks/use-boss-overlay";
import { getDungeonsWithAchievements, getRaidBossEntries, getDungeonMonsters, getMonsterStats } from "@/server/actions/game-data-actions";
import { getLinkedQuests } from "@/server/actions/dofus-quest-actions";
import { SuccesBossQuests, type BossLinkedQuestsData } from "./SuccesBossQuests";
import { SuccesBossEncyclo, type EncycloGradeView, type EncycloView } from "./SuccesBossEncyclo";
import { MonsterStatsSummary } from "./MonsterStatsSummary";
import { mergeDofensiveSpells } from "@/lib/dofensive-spells";
import { useEncyclopedieEmbed } from "./encyclopedie-embed";
import { findEncyclopedieTarget, resolveInitialActiveMonster } from "@/lib/encyclopedie-match";
import { deriveDofensiveMonsterName } from "@/lib/dofensive-boss";
import {
    getBossDofensiveSpells,
    getDofensiveDungeonForBoss,
    type DofensiveDungeonInfo,
} from "@/server/actions/dofensive-actions";
import { getAnomalyBossBattleMap, getAnomalyBossFamily } from "@/server/actions/anomaly-boss-actions";
import { cn } from "@/lib/utils";
import { copyToClipboard } from "@/lib/clipboard";
import { isSafeDofusImageSrc, resolveMonsterDisplayImageUrl, resolveSpellIconUrl } from "@/lib/dofus-image-url";
import { toast } from "sonner";
import { getWorldName } from "@/lib/dofus-assets";
import { BRAND_ICONS } from "@/lib/source-icons";
import { SpellData, SpellRangeGrid } from "./SpellRangeGrid";
import { BossMechanicsView, type BossPassiveData } from "@/components/boss/BossMechanicsView";
import { formatDofusEffectLine, SpellDamageSummaryChips, cleanDofusText } from "@/lib/dofus-effects-formatter";
import { enrichPassiveIfNeeded, isRenderableDofusEffectLine, normalizeSpellEffectDetails } from "@/lib/dofus-spells";
import { ZoneLocationCard } from "@/components/worldmap/ZoneLocationCard";
import { DungeonMinimapCard } from "@/app/boss/[dungeonId]/_components/DungeonMinimapCard";
import { PublicBossAchievementsTab } from "@/app/boss/[dungeonId]/_components/PublicBossAchievementsTab";
import {
    getDungeonAchievementStates,
    toggleDungeonAchievement,
} from "@/server/actions/dungeon-achievement-actions";
import type { PublicDungeonAchievement } from "@/server/actions/public-boss-tabs-actions";
import {
    ALL_LEVELS_ID,
    BOSS_LEVEL_BRACKETS,
    findLevelBracket,
    levelBracketLabel,
    matchesLevelBracket,
} from "@/lib/level-brackets";
import { buildBossFicheTabs } from "@/lib/boss-fiche-tabs";
import { resolveDungeonBossPair } from "@/lib/dungeon-boss-pair";
import { getMultiBossConfig } from "@/lib/dungeon-multi-boss";
import { monsterFicheHref } from "@/lib/monster-fiche";

/**
 * Image de monstre avec fallback stylisé (icône Swords) si l'illustration DofusDB
 * est absente OU renvoie un 404 (image cassée). Évite les icônes brisées.
 */
function MonsterImage({
    src,
    alt = "",
    className = "",
    monsterId,
    assetId,
    assetType = "monsters",
}: {
    src?: string | null;
    alt?: string;
    className?: string;
    monsterId?: number | string;
    assetId?: number | string;
    assetType?: "monsters" | "items" | "spells";
}) {
    const targetId = monsterId ?? assetId;
    const resolveSrc = () => {
        if (assetType === "monsters") {
            return resolveMonsterDisplayImageUrl(src, targetId);
        }
        return targetId
            ? `/api/assets-dofus/${assetType}/${targetId}${src ? `?url=${encodeURIComponent(src)}` : ''}`
            : (isSafeDofusImageSrc(src) ? src! : null);
    };
    const initialSrc = resolveSrc();
    const [currentSrc, setCurrentSrc] = useState<string | null>(initialSrc);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        const newSrc = resolveSrc();
        setCurrentSrc(newSrc);
        setFailed(false);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [src, targetId, assetType]);

    // Aucun repli distant brut (CSP/souveraineté) : le proxy interne est la seule source.
    const handleError = () => setFailed(true);

    if (!currentSrc || failed) {
        return (
            <span className={cn("inline-flex items-center justify-center text-muted-foreground/40 bg-background", className)}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/assets/dofus/icons/crossedSwords.png" alt="" className="w-1/2 h-1/2 max-w-6 max-h-6 object-contain opacity-50" />
            </span>
        );
    }
    return (
        <img
            src={currentSrc}
            alt={alt}
            className={className}
            loading="lazy"
            onError={handleError}
            // Le proxy renvoie un PNG transparent 1×1 quand le sprite n'est pas encore
            // siphonné (statut 200) : on le traite comme un échec pour afficher le repli.
            onLoad={(event) => {
                if (event.currentTarget.naturalWidth <= 1 && !failed) setFailed(true);
            }}
        />
    );
}

interface BossDungeon {
    id: string;
    /** Slug public (`/boss/<slug>`) — le deep-link `?dungeon=` accepte les deux. */
    slug?: string | null;
    name: string;
    bossName: string;
    level: number;
    imageUrl?: string | null;
    dofensiveUrl?: string | null;
    dpnlUrl?: string | null;
    dofuspourlesnoobsUrl?: string | null;
    dofusdbId?: number | null;
    /** Id monstre explicite quand la ligne ne vient pas d'un donjon classique (raids). */
    bossMonsterId?: number | null;
    /* Chantier double boss — dissociation affichage / résolution Dofensive. */
    dofensiveMonsterName?: string | null;
    dofensiveDungeonName?: string | null;
    /* Chantier « boss d'anomalie » — contenu siphonné (Dofensive + DofusDB). */
    isAnomalyBoss?: boolean | null;
    anomalyMapId?: number | null;
    anomalyFamily?: string | null;
    mapId?: number | null;
    /* 🐉 Boss de raid (`isRaidBoss`) — onglet « Raids » : on filtre sur la DONNÉE, jamais sur une
       liste de noms de raids en dur, donc un raid publié demain entre dans l'onglet tout seul. */
    isRaidBoss?: boolean | null;
    achievements?: {
        id: string;
        points: number;
        /** Icône propre au donjon (`DungeonAchievement.imageUrl`) — vraie quand siphonnée. */
        imageUrl?: string | null;
        /** Succès lié (challenge) — `name` est le libellé publié, le reste sert l'icône/la description. */
        challenge?: { name: string; slug?: string | null; iconUrl?: string | null; description?: string | null };
    }[];
}

interface MonsterStats {
    id?: number;
    name?: string;
    imageUrl?: string;
    coordinates?: { x: number; y: number; worldMapId?: number } | null;
    grades?: {
        level: number;
        lifePoints: number;
        actionPoints: number;
        movementPoints: number;
        resists?: {
            neutral?: number;
            earth?: number;
            fire?: number;
            water?: number;
            air?: number;
        };
    }[];
    drops?: { objectId: number; name: string; imageUrl: string; percent: number; percentByGrade?: number[] }[];
    spells?: SpellData[];
    passive?: BossPassiveData;
    /** Fiche encyclopédique (identité, propriétés) — fournie par `getMonsterStats`. */
    encyclo?: EncycloView | null;
}

function SpellIcon({ spell, size = 8 }: { spell: SpellData; size?: number }) {
    const [useFallback, setUseFallback] = useState(false);
    const sizeClass = size === 8 ? "w-8 h-8" : size === 9 ? "w-9 h-9" : "w-10 h-10";

    // 🔑 Espace d'icône du proxy (`sort_<iconId>`) : le chemin disque
    // `/uploads/assets-dofus/spells/sort_N.webp` 404 tant que le siphon Unity hors ligne n'est pas
    // passé, et son repli `onError` est perdu si le 404 précède l'hydratation (mesure du
    // 11/10/2026, fiche publique /boss/sam-sagaz : icônes KO) ⇒ jamais rendu.
    const unityIconSrc = resolveSpellIconUrl(spell.unityIconId);
    if (unityIconSrc && !useFallback) {
        return (
            <div className={cn(sizeClass, "rounded-xl bg-background border border-border flex items-center justify-center p-0.5 shrink-0 overflow-hidden")}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                    src={unityIconSrc}
                    alt={spell.name}
                    className="w-full h-full object-contain"
                    loading="lazy"
                    onError={() => setUseFallback(true)}
                />
            </div>
        );
    }

    if (spell.imageUrl) {
        return (
            <div className={cn(sizeClass, "rounded-xl bg-background border border-border flex items-center justify-center p-0.5 shrink-0 overflow-hidden")}>
                <MonsterImage
                    src={spell.imageUrl}
                    alt={spell.name}
                    assetType="spells"
                    assetId={spell.id}
                    className="w-full h-full object-contain"
                />
            </div>
        );
    }

    return (
        <div className={cn(sizeClass, "rounded-xl bg-background border border-border flex items-center justify-center p-1 shrink-0")}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/assets/dofus/modules/spells.png" alt="" className="w-full h-full object-contain opacity-60" />
        </div>
    );
}

interface FamilyMember {
    id: number;
    name: string;
    imageUrl: string | null;
    isBoss: boolean;
    /** 🌀 Monstre de l'anomalie (Briko/Bruto/Gromo) — 3 tirés au hasard par combat. */
    isCompanion?: boolean;
    level?: number | null;
    raceName?: string | null;
}

interface DungeonFamily {
    familyId: number | null;
    monsters: FamilyMember[];
    /** Lot 6 — provenance de la composition (`local` / `network` / `empty`). */
    source?: "local" | "network" | "empty";
    /** Monstres de l'anomalie uniquement (accompagnateurs) — sous-ensemble de `monsters`. */
    companions?: FamilyMember[];
    /** « 3 au hasard parmi 16 » (fourni par la source siphonnée). */
    companionHint?: string | null;
}

/** Données de quêtes liées — forme d'affichage partagée (`SuccesBossQuests`). */
type LinkedQuestsData = BossLinkedQuestsData;

/** Périmètre de la liste : donjon classique, gardien d'anomalie, boss/monstre de raid. */
export type BossGuideScope = "boss" | "anomalie" | "raid";

/**
 * Un seul point de vérité par périmètre : **la donnée** (`isAnomalyBoss` / `isRaidBoss`), jamais
 * une liste de noms. Un raid publié demain apparaît donc dans l'onglet « Raids » sans toucher au
 * code — c'est la condition demandée pour que ce soit « propre dans le futur ».
 * Les périmètres sont étanches : « boss » = donjons classiques (ni anomalie, ni raid, ni arène de
 * Titan — ces arènes sont retirées en amont par `getDungeonsWithAchievements`).
 */
const SCOPE_RULES: Record<
    BossGuideScope,
    { match: (d: any) => boolean; noun: string; listed: string; search: string; empty: string }
> = {
    boss: {
        match: (d) => !d.isAnomalyBoss && !d.isRaidBoss,
        noun: "boss",
        listed: "boss répertoriés",
        search: "Rechercher un boss ou un donjon…",
        empty: "Aucun boss trouvé.",
    },
    anomalie: {
        match: (d) => !!d.isAnomalyBoss,
        noun: "gardien(s)",
        listed: "gardiens d'anomalie répertoriés",
        search: "Rechercher un gardien d'anomalie…",
        empty: "Aucun gardien d'anomalie trouvé.",
    },
    raid: {
        match: (d) => !!d.isRaidBoss,
        noun: "monstre(s) de raid",
        listed: "monstres de raid répertoriés",
        search: "Rechercher un monstre de raid…",
        empty: "Aucun monstre de raid trouvé.",
    },
};

export function SuccesBossGuide({
    guildId,
    scope = "boss",
    canEdit = false,
    initialDungeon = null,
    initialMonsterName = null,
}: {
    guildId: string;
    scope?: BossGuideScope;
    /** Droit de cocher ses propres succès (`canEditOwnSucces`), fail-closed par défaut. */
    canEdit?: boolean;
    /** Cible initiale (overlay PiP / deep-link) : id, slug, nom de donjon ou de boss. */
    initialDungeon?: string | null;
    /** Boss précis d'un donjon multi-boss à sélectionner à l'ouverture. */
    initialMonsterName?: string | null;
}) {
    const { openBossOverlay, isOpen: isOverlayOpen } = useBossOverlay(guildId);
    const embed = useEncyclopedieEmbed();
    const scrollRootRef = embed.scrollRootRef;
    const scrollTop = useCallback(() => {
        const scroller = scrollRootRef?.current;
        if (scroller) scroller.scrollTo({ top: 0, behavior: "smooth" });
        else window.scrollTo({ top: 0, behavior: "smooth" });
    }, [scrollRootRef]);
    const scopeRule = SCOPE_RULES[scope];
    const [dungeons, setDungeons] = useState<BossDungeon[]>([]);
    /** Tranche de niveau active — même échelle que le catalogue public (`@/lib/level-brackets`). */
    const [levelBracketId, setLevelBracketId] = useState<string>(ALL_LEVELS_ID);
    const [statsByBoss, setStatsByBoss] = useState<Record<string, MonsterStats>>({});
    const [loadingStatsByBoss, setLoadingStatsByBoss] = useState<Record<string, boolean>>({});
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState("");
    const [selected, setSelected] = useState<BossDungeon | null>(null);
    /** Double boss : bossName porte le nom du donjon, pas un monstre. */
    const pairOf = (d: BossDungeon) => resolveDungeonBossPair({
        name: d.name,
        bossName: d.bossName,
        dofensiveMonsterName: d.dofensiveMonsterName,
        dofensiveDungeonName: d.dofensiveDungeonName,
    });
    const multiConfigOf = (d: BossDungeon) => getMultiBossConfig(d);
    const focusOf = (d: BossDungeon) => {
        const multi = multiConfigOf(d);
        if (multi) return multi.bossNames[0];
        return pairOf(d).focus;
    };
    const selectedPair = selected ? pairOf(selected) : null;
    const selectedMulti = selected ? multiConfigOf(selected) : null;
    const isSelectedMulti = !!selectedMulti;
    const selectedFocus = selected ? focusOf(selected) : "";
    // Deep-link : l'overlay Rush ou un lien peut arriver sur `?onglet=boss&dungeon={id}` dans l'Encyclopédie.
    // On lit le paramètre pour ouvrir directement la fiche du bon boss (sinon on reste
    // sur la liste de toutes les fiches).
    const searchParams = useSearchParams();
    // En PiP embarquée, les paramètres d'URL de la page hôte ne doivent jamais fuiter.
    const dungeonParam = initialDungeon ?? (embed.embedded ? null : searchParams.get("dungeon"));
    const deepLinkHandledRef = useRef(false);
    /** Cible multi-boss à réappliquer après le reset de sélection (sinon écrasée). */
    const pendingInitialMonsterRef = useRef<{ dungeonId: string; name: string } | null>(null);
    const [selectedDrop, setSelectedDrop] = useState<any>(null);
    const [selectedSpellId, setSelectedSpellId] = useState<number | undefined>(undefined);
    const [familyByDungeon, setFamilyByDungeon] = useState<Record<string, DungeonFamily>>({});
    const [activeMonsterName, setActiveMonsterName] = useState<string | null>(null);
    const [activeGradeIndex, setActiveGradeIndex] = useState<number | null>(null);
    const [detailTab, setDetailTab] = useState<"sorts" | "sim" | "strategy" | "grades" | "loot" | "family" | "quests" | "achievements">("sorts");
    // Détail des sorts : chaque sort est replié par défaut (les mécaniques clés — le passif —
    // suffisent d'un coup d'œil). L'état est remis à zéro à chaque changement de fiche.
    // Deep-link `?onglet=quetes` (ancien) ou `?ongletDetail=quetes` (route Encyclopédie).
    const questTabRequested =
        !embed.embedded &&
        (searchParams.get("onglet") === "quetes" || searchParams.get("ongletDetail") === "quetes");
    const [linkedQuestsByDungeon, setLinkedQuestsByDungeon] = useState<Record<string, LinkedQuestsData>>({});
    // Maps du donjon (salles réelles) récupérées chez Dofensive pour le boss courant.
    const [dungeonMapsByBoss, setDungeonMapsByBoss] = useState<Record<string, DofensiveDungeonInfo | null>>({});
    const [copiedTravel, setCopiedTravel] = useState(false);
    const [expandedSpells, setExpandedSpells] = useState<Record<number, boolean>>({});
    // 🏅 Succès « fait » (fiche interne) — `UserDungeonAchievement`, une coche par succès.
    const [doneAchievements, setDoneAchievements] = useState<string[]>([]);
    const [pendingAchievement, setPendingAchievement] = useState<string | null>(null);
    const toggleSpellExpanded = (id: number) => {
        setExpandedSpells((prev) => ({ ...prev, [id]: !prev[id] }));
    };

    // 🏅 Coche « fait » des succès du donjon sélectionné (fiche interne uniquement).
    // La fiche publique garde le composant en lecture seule (`scope` ≠ "boss" ⇒ aucune coche).
    const achievementDungeonId = selected?.id ?? null;
    useEffect(() => {
        if (!canEdit || embed.embedded || !achievementDungeonId || scope !== "boss") {
            setDoneAchievements([]);
            return;
        }
        let cancelled = false;
        (async () => {
            const res = await getDungeonAchievementStates(guildId, achievementDungeonId);
            if (cancelled) return;
            if (res.success && Array.isArray(res.doneIds)) setDoneAchievements(res.doneIds);
        })();
        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [achievementDungeonId, guildId, scope, canEdit]);

    const handleToggleAchievement = async (achievementId: string) => {
        if (!achievementDungeonId || pendingAchievement) return;
        const wasDone = doneAchievements.includes(achievementId);

        // Optimiste : la case répond tout de suite, on revient en arrière si le serveur refuse.
        setDoneAchievements((prev) =>
            wasDone ? prev.filter((id) => id !== achievementId) : [...prev, achievementId],
        );
        setPendingAchievement(achievementId);

        const res = await toggleDungeonAchievement({
            guildId,
            dungeonId: achievementDungeonId,
            achievementId,
        });
        setPendingAchievement(null);

        if (!res.success) {
            setDoneAchievements((prev) =>
                wasDone ? [...prev, achievementId] : prev.filter((id) => id !== achievementId),
            );
            toast.error(res.error || "Impossible d'enregistrer la coche");
            return;
        }
        setDoneAchievements((prev) => {
            const has = prev.includes(achievementId);
            if (res.done && !has) return [...prev, achievementId];
            if (!res.done && has) return prev.filter((id) => id !== achievementId);
            return prev;
        });
    };

    // 1. Charger la liste des donjons (instantané ~50ms, sans spammer 89 requêtes réseau)
    useEffect(() => {
        let cancelled = false;
        Promise.all([
            getDungeonsWithAchievements(),
            scope === "raid"
                ? getRaidBossEntries()
                : Promise.resolve({ success: true as const, data: [] as any[] }),
        ])
            .then(([res, raidRes]) => {
                if (cancelled) return;
                if (res.success && Array.isArray(res.data)) {
                    const withBoss = (res.data as any[])
                        .filter((d) => d && (d.bossName || d.name))
                        // Onglet « Boss Anomalie » : uniquement le contenu siphonné marqué
                        // `isAnomalyBoss` (onglet « Fiches Boss » : les donjons classiques).
                        // Onglet « Raids » : `isRaidBoss` — filtre sur la donnée, aucun nom en dur.
                        .filter((d) => SCOPE_RULES[scope].match(d))
                        .map((d) => ({
                            id: d.id,
                            slug: d.slug ?? null,
                            name: d.name,
                            bossName: d.bossName || d.name,
                            level: d.level ?? 0,
                            imageUrl: d.imageUrl ?? null,
                            dofensiveUrl: d.dofensiveUrl ?? null,
                            dpnlUrl: d.dpnlUrl ?? null,
                            dofuspourlesnoobsUrl: d.dofuspourlesnoobsUrl ?? null,
                            dofusdbId: d.dofusdbId ?? null,
                            bossMonsterId: typeof d.bossMonsterId === "number" ? d.bossMonsterId : null,
                            dofensiveMonsterName: d.dofensiveMonsterName ?? null,
                            dofensiveDungeonName: d.dofensiveDungeonName ?? null,
                            isAnomalyBoss: !!d.isAnomalyBoss,
                            isRaidBoss: !!d.isRaidBoss,
                            anomalyMapId: d.anomalyMapId ?? null,
                            anomalyFamily: d.anomalyFamily ?? null,
                            mapId: d.mapId ?? null,
                            achievements: Array.isArray(d.achievements) ? d.achievements : [],
                        }));
                    if (scope === "raid" && raidRes.success && Array.isArray(raidRes.data)) {
                        const mapRaid = (d: any) => ({
                            id: d.id,
                            slug: d.slug ?? null,
                            name: d.name,
                            bossName: d.bossName || d.name,
                            level: d.level ?? 0,
                            imageUrl: d.imageUrl ?? null,
                            dofensiveUrl: d.dofensiveUrl ?? null,
                            dpnlUrl: d.dpnlUrl ?? null,
                            dofuspourlesnoobsUrl: d.dofuspourlesnoobsUrl ?? null,
                            dofusdbId: d.dofusdbId ?? null,
                            bossMonsterId: typeof d.bossMonsterId === "number" ? d.bossMonsterId : null,
                            dofensiveMonsterName: d.dofensiveMonsterName ?? null,
                            dofensiveDungeonName: d.dofensiveDungeonName ?? null,
                            isAnomalyBoss: false,
                            isRaidBoss: true,
                            anomalyMapId: null,
                            anomalyFamily: null,
                            mapId: null,
                            achievements: [],
                        });
                        const norm = (value: string) =>
                            value
                                .toLowerCase()
                                .normalize("NFD")
                                .replace(/[\u0300-\u036f]/g, "")
                                .replace(/[^a-z0-9]/g, "");
                        const catalog = (raidRes.data as any[]).map(mapRaid);
                        const catalogNames = new Set(catalog.map((d) => norm(d.bossName)));
                        const dbOnly = withBoss.filter((d) => !catalogNames.has(norm(d.bossName)));
                        setDungeons([...catalog, ...dbOnly]);
                    } else {
                        setDungeons(withBoss);
                    }
                }
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [scope]);

    // 2. Deep-link `?dungeon={id}` : dès que la liste des donjons est chargée, on ouvre
    //    directement la fiche du boss ciblé (au lieu de laisser l'onglet sur la liste).
    useEffect(() => {
        if (!dungeonParam || dungeons.length === 0) return;
        if (deepLinkHandledRef.current) return;
        const match = findEncyclopedieTarget(dungeons, dungeonParam, initialMonsterName);
        if (!match) return;
        deepLinkHandledRef.current = true;
        const initialMonster = resolveInitialActiveMonster(initialMonsterName, match.bossName);
        pendingInitialMonsterRef.current = initialMonster ? { dungeonId: match.id, name: initialMonster } : null;
        setSelected(match);
        setSelectedSpellId(undefined);
        scrollTop();
    }, [dungeonParam, dungeons, initialMonsterName, scrollTop]);

    // 3. Charger les stats du monstre sélectionné à la demande (lazy-load avec mise en cache)
    useEffect(() => {
        const d = selected;
        if (!d) return;
        const targetMonster = activeMonsterName ?? focusOf(d);
        const key = activeMonsterName ? `${d.id}::${activeMonsterName}` : d.id;

        if (!statsByBoss[key] && !loadingStatsByBoss[key]) {
            setLoadingStatsByBoss((prev) => ({ ...prev, [key]: true }));
            getMonsterStats(targetMonster, d.name, false, d.bossMonsterId ?? undefined)
                .then(async (statsRes) => {
                    if (statsRes.success && statsRes.data) {
                        let data = statsRes.data;
                        const dRes = await getBossDofensiveSpells(targetMonster, d.name);
                        if (dRes.success && dRes.data) {
                            data = { ...data, spells: mergeDofensiveSpells(data.spells ?? [], dRes.data) };
                        }
                        setStatsByBoss((prev) => ({ ...prev, [key]: data }));
                    }
                })
                .catch(() => {})
                .finally(() => {
                    setLoadingStatsByBoss((prev) => ({ ...prev, [key]: false }));
                });
        }
    }, [selected?.id, activeMonsterName]);

    // Famille du boss : chargée à la sélection d'un donjon (auto-population DofusDB, cache 24h).
    useEffect(() => {
        const d = selected;
        if (!d) {
            setActiveMonsterName(null);
            return;
        }
        // Cible multi-boss initiale : consommée UNE fois, après le reset de sélection.
        const pendingMonster = pendingInitialMonsterRef.current;
        if (pendingMonster && pendingMonster.dungeonId === d.id) {
            pendingInitialMonsterRef.current = null;
            setActiveMonsterName(pendingMonster.name);
        } else {
            setActiveMonsterName(null);
        }
        setActiveGradeIndex(null);
        // `?onglet=quetes` (redirect `?view=quetes`) ouvre directement les quêtes — boss classiques uniquement.
        // L'id d'onglet interne est `quests` (source unique `buildBossFicheTabs`) ; le paramètre
        // d'URL reste `quetes` (contrat externe conservé).
        setDetailTab(!d.isAnomalyBoss && questTabRequested ? "quests" : "sorts");
        // Reset de l'accordéon des sorts : aucun dépliage ne survit au changement de fiche.
        setExpandedSpells({});
        setSelectedSpellId(undefined);
        if (!familyByDungeon[d.id]) {
            // 🌀 Boss d'anomalie : la « famille » = les autres gardiens de la MÊME carte
            // (métadonnées siphonnées) — aucun donjon Dofensive à interroger.
            const request = d.isAnomalyBoss
                ? getAnomalyBossFamily(d.bossName)
                : getDungeonMonsters(focusOf(d), d.name, d.bossMonsterId ?? undefined);
            request.then((res) => {
                if (res.success && res.data) {
                    setFamilyByDungeon((prev) => ({ ...prev, [d.id]: res.data as DungeonFamily }));
                }
            });
        }

        if (!embed.publicMode && !linkedQuestsByDungeon[d.id]) {
            getLinkedQuests(guildId, d.name, d.bossName, d.dofusdbId ?? null).then((res) => {
                if (res.success && res.data) {
                    setLinkedQuestsByDungeon((prev) => ({ ...prev, [d.id]: res.data as LinkedQuestsData }));
                }
            });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selected?.id]);

    // Salles du donjon (maps Dofensive) pour le boss courant — lazy, une seule fois par boss.
    useEffect(() => {
        const d = selected;
        if (!d) return;
        const boss = activeMonsterName ?? focusOf(d);
        if (!boss || dungeonMapsByBoss[boss] !== undefined) return;
        let cancelled = false;
        // On passe aussi le nom du donjon (`d.name`) : le resolver Dofensive a un
        // fallback par nom de donjon (token overlap) — indispensable pour les donjons
        // multi-boss dont le `bossName` DofusDB ne matche pas le nom Dofensive.
        // 🌀 Boss d'anomalie : résolution LOCALE (carte siphonnée, sinon map par défaut).
        const resolution = d.isAnomalyBoss
            ? getAnomalyBossBattleMap(boss, d.anomalyMapId)
            : getDofensiveDungeonForBoss(boss, d.name, {
                dofensiveMonsterName: d.dofensiveMonsterName,
                dofensiveDungeonName: d.dofensiveDungeonName,
            });
        resolution
            .then((res) => {
                if (cancelled) return;
                setDungeonMapsByBoss((prev) => ({ ...prev, [boss]: res.success && res.data ? res.data : null }));
            })
            .catch(() => {
                if (!cancelled) setDungeonMapsByBoss((prev) => ({ ...prev, [boss]: null }));
            });
        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selected?.id, activeMonsterName]);

    // Re-fetch des sorts Dofensive quand le grade change (données de combat PAR GRADE).
    useEffect(() => {
        const d = selected;
        if (!d || activeGradeIndex === null) return;
        const key = activeMonsterName ? `${d.id}::${activeMonsterName}` : d.id;
        const grades = statsByBoss[key]?.grades;
        if (!grades || grades.length === 0) return;
        const gradeNumber = activeGradeIndex + 1; // grade ordinal Dofensive (1..N)
        let cancelled = false;
        getBossDofensiveSpells(activeMonsterName ?? focusOf(d), d.name, gradeNumber, false, {
            dofensiveMonsterName: d.dofensiveMonsterName,
            dofensiveDungeonName: d.dofensiveDungeonName,
        })
            .then((res) => {
                if (cancelled || !res.success || !res.data) return;
                setStatsByBoss((prev) => {
                    const cur = prev[key];
                    if (!cur) return prev;
                    return { ...prev, [key]: { ...cur, spells: mergeDofensiveSpells(cur.spells ?? [], res.data) } };
                });
            })
            .catch(() => {});
        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selected?.id, activeMonsterName, activeGradeIndex]);

    const levelBracket = findLevelBracket(levelBracketId);
    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        return dungeons.filter((d) => {
            // 🎚️ Tranche de niveau d'abord (le filtre le plus large), puis la recherche texte.
            if (!matchesLevelBracket(d.level, levelBracket)) return false;
            if (!q) return true;
            return d.bossName.toLowerCase().includes(q) || d.name.toLowerCase().includes(q);
        });
    }, [dungeons, search, levelBracket]);

    const statsOf = (d: BossDungeon): MonsterStats | undefined =>
        statsByBoss[activeMonsterName && d.id === selected?.id ? `${d.id}::${activeMonsterName}` : d.id];

    const selectMonster = (d: BossDungeon, m: FamilyMember) => {
        if (m.name === (activeMonsterName ?? focusOf(d))) {
            setActiveMonsterName(null);
            setActiveGradeIndex(null);
            setSelectedSpellId(undefined);
            return;
        }
        setActiveMonsterName(m.name);
        setActiveGradeIndex(null);
        setSelectedSpellId(undefined);
    };
    const activeBossId = selected ? selected.id : null;

    if (loading) {
        return (
            <div className="flex flex-col items-center justify-center py-20 text-muted-foreground">
                <Swords className="w-8 h-8 animate-spin mb-4 text-muted-foreground" />
                <p className="font-medium">Chargement des fiches boss…</p>
            </div>
        );
    }

    return (
        <div className="space-y-5">
            <div className="da-encyclo-filters flex flex-col md:flex-row md:items-center gap-3" data-tour="succes-filters">
                <div className="da-encyclo-search-wrap relative flex-1" data-tour="succes-search">
                    <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <input
                        type="search"
                        value={search}
                        onChange={(e) => {
                            const val = e.target.value;
                            setSearch(val);
                            if (val.trim().length > 0 && selected) {
                                setSelected(null);
                                setSelectedSpellId(undefined);
                            }
                        }}
                        placeholder={scopeRule.search}
                        className="da-encyclo-search-input w-full h-11 pl-9 pr-8 rounded-xl bg-surface border border-border text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                    {search && (
                        <button
                            type="button"
                            onClick={() => setSearch("")}
                            className="da-encyclo-search-clear absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                            aria-label="Effacer la recherche"
                        >
                            <X className="w-4 h-4" />
                        </button>
                    )}
                </div>
                <p className="da-encyclo-count text-xs text-muted-foreground font-semibold">
                    {search
                        ? `${filtered.length} ${scopeRule.noun} trouvé(s) sur ${dungeons.length}`
                        : `${dungeons.length} ${scopeRule.listed}`}
                </p>
            </div>

            {/* 🎚️ Tranches de niveau — MÊME échelle que le catalogue public (`@/lib/level-brackets`),
                jamais une seconde liste locale. Changer de tranche referme la fiche ouverte : la
                fiche affichée pourrait sortir du filtre. */}
            <div className="da-encyclo-levels flex flex-wrap items-center gap-2" data-tour="succes-levels">
                <span className="da-encyclo-levels-label text-[11px] font-bold tracking-wide text-muted-foreground">Niveau</span>
                {BOSS_LEVEL_BRACKETS.map((bracket) => {
                    const active = levelBracketId === bracket.id;
                    return (
                        <button
                            key={bracket.id}
                            type="button"
                            onClick={() => {
                                setLevelBracketId(bracket.id);
                                if (selected) {
                                    setSelected(null);
                                    setSelectedSpellId(undefined);
                                }
                            }}
                            aria-pressed={active}
                            className={cn(
                                "da-encyclo-level-chip rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer",
                                active
                                    ? "border-border-strong bg-elevated text-foreground"
                                    : "border-border text-muted-foreground hover:text-foreground hover:border-border-strong"
                            )}
                        >
                            {levelBracketLabel(bracket)}
                        </button>
                    );
                })}
            </div>

            {!selected && (filtered.length === 0 ? (
                <div className="py-16 text-center text-muted-foreground border border-dashed border-border rounded-2xl bg-background/40">
                    <Swords className="w-10 h-10 mx-auto mb-3 opacity-20" />
                    <p className="font-medium">{scopeRule.empty}</p>
                </div>
            ) : (
                <div className="da-encyclo-boss-grid grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4" data-tour="succes-tracker-list">
                    {filtered.map((d) => {
                        const stats = statsOf(d);
                        return (
                            <button
                                key={d.id}
                                type="button"
                                data-active={activeBossId === d.id ? "true" : undefined}
                                onClick={() => {
                                    if (activeBossId === d.id) {
                                        setSelected(null);
                                        setSelectedSpellId(undefined);
                                        return;
                                    }
                                    setSelected(d);
                                    setSelectedSpellId(undefined);
                                    scrollTop();
                                }}
                                className={cn(
                                    "da-encyclo-boss-card flex flex-col rounded-2xl border overflow-hidden transition-colors text-left group",
                                    activeBossId === d.id
                                        ? "border-border-strong bg-elevated"
                                        : "border-border bg-surface/70 hover:bg-elevated/80 hover:border-border-strong"
                                )}
                            >
                                <div className="relative h-24 bg-background flex items-center justify-center p-2 overflow-hidden">
                                    <MonsterImage
                                        src={stats?.imageUrl ?? d.imageUrl}
                                        alt={d.bossName}
                                        monsterId={stats?.id ?? d.bossMonsterId ?? undefined}
                                        className="max-h-full max-w-full object-contain transition-opacity"
                                    />
                                    <div className="da-encyclo-level-badge absolute top-1.5 left-1.5 rounded-md bg-background/85 backdrop-blur px-1.5 py-0.5 text-[11px] font-bold text-foreground border border-border">
                                        LVL {d.level}
                                    </div>
                                    {/* Chantier « boss d'anomalie » : marqueur visuel du contenu siphonné. */}
                                    {d.isAnomalyBoss && (
                                        <div className="da-encyclo-type-badge absolute top-1.5 right-1.5 flex items-center gap-1 rounded-md bg-info/20 backdrop-blur px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-info border border-info/30">
                                            <img src="/assets/missions/ano1.png" alt="" aria-hidden className="w-3.5 h-3.5 object-contain" />
                                            Anomalie
                                        </div>
                                    )}
                                    {/* Onglet « Raids » : même donnée (`isRaidBoss`), marqueur honnête
                                        (aucun raid nommé en dur — un nouveau raid hérite du badge). */}
                                    {!d.isAnomalyBoss && d.isRaidBoss && (
                                        <div className="da-encyclo-type-badge absolute top-1.5 right-1.5 rounded-md bg-warning/20 backdrop-blur px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-warning border border-warning/30">
                                            Raid
                                        </div>
                                    )}
                                </div>
                                <div className="p-3 border-t border-border">
                                    <p className="text-sm font-bold text-foreground leading-tight truncate group-hover:text-foreground transition-colors">{d.bossName}</p>
                                    <p className="text-xs text-muted-foreground mt-0.5 truncate">{d.name}</p>
                                </div>
                            </button>
                        );
                    })}
                </div>
            ))}

            {selected && (
                <div className="da-encyclo-detail bg-surface/90 border border-border rounded-2xl p-5 sm:p-6 space-y-6" data-tour="succes-tracker-detail">
                    {/* Header Boss + Stats + Minimap (Iso Fiche Publique) */}
                    {(() => {
                        const targetKey = activeMonsterName && selected ? `${selected.id}::${activeMonsterName}` : selected?.id;
                        const isLoadingCurrent = targetKey ? loadingStatsByBoss[targetKey] : false;
                        const currentStats = statsOf(selected);
                        const grades: any[] = currentStats?.grades ?? [];
                        const coords = currentStats?.coordinates as { x: number; y: number; worldMapId?: number } | null | undefined;
                        const effectiveCoords = (isSelectedMulti && selectedMulti) ? selectedMulti.coordinates : coords;
                        const travelCmd = effectiveCoords ? `/travel ${effectiveCoords.x} ${effectiveCoords.y}` : null;
                        const hasZoneLocation = !!(effectiveCoords || selected.mapId);
                        const zoneWorldId = Number(effectiveCoords?.worldMapId ?? 0) > 0 ? (effectiveCoords!.worldMapId as number) : 1;
                        const dpnlUrl = selected.dpnlUrl ?? selected.dofuspourlesnoobsUrl ?? null;

                        return (
                            <div className="space-y-4">
                                <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-2">
                                    <a
                                        href={`/boss/${selected.slug ?? selected.id}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-border bg-surface text-foreground text-xs font-bold hover:bg-elevated hover:border-border-strong transition-colors"
                                    >
                                        <ExternalLink className="w-3.5 h-3.5" />
                                        Fiche publique
                                    </a>
                                    {dpnlUrl && (
                                        <a href={dpnlUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-border bg-surface text-foreground text-xs font-bold hover:bg-elevated hover:border-border-strong transition-colors">
                                            <img src={BRAND_ICONS.dofuspourlesnoobs.src} alt="" className="w-3.5 h-3.5 object-contain" loading="lazy" />
                                            DPLN
                                        </a>
                                    )}
                                    {!embed.embedded && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                openBossOverlay({
                                                    monsterName: activeMonsterName ?? selectedFocus,
                                                    dungeonName: selected.name,
                                                    tab: scope === "anomalie" ? "anomalies" : scope === "raid" ? "raids" : "boss",
                                                });
                                            }}
                                            title="Ouvrir la fiche dans l'Encyclopédie Overlay"
                                            className={cn(
                                                "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition-colors",
                                                isOverlayOpen
                                                    ? "border-border-strong bg-white/[0.08] text-foreground hover:bg-white/[0.12]"
                                                    : "border border-border text-muted-foreground hover:border-border-strong hover:text-foreground"
                                            )}
                                        >
                                            <PictureInPicture2 className="w-3.5 h-3.5" />
                                            {isOverlayOpen ? "Encyclopédie ouverte" : "Encyclopédie Overlay"}
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setSelected(null);
                                            setSelectedSpellId(undefined);
                                        }}
                                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-surface border border-border text-xs font-bold text-muted-foreground hover:text-foreground hover:bg-elevated transition-colors"
                                    >
                                        <X className="w-3.5 h-3.5" /> Fermer
                                    </button>
                                </div>

                                <div className={cn("grid gap-4", hasZoneLocation && "lg:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)] lg:items-start")}>
                                    {/* ── Colonne gauche : identité, entrée du donjon, caractéristiques ── */}
                                    <div className="min-w-0 space-y-3.5">
                                        <div className="flex items-center gap-4 min-w-0">
                                            <div className="w-16 h-16 rounded-xl border border-border bg-background/60 flex items-center justify-center p-1.5 shrink-0 overflow-hidden shadow-xs">
                                                <MonsterImage
                                                    src={
                                                        isSelectedMulti
                                                            ? (activeMonsterName ? (currentStats?.imageUrl ?? selected.imageUrl) : (selected.imageUrl ?? currentStats?.imageUrl))
                                                            : (currentStats?.imageUrl ?? selected.imageUrl)
                                                    }
                                                    alt={activeMonsterName ?? selectedFocus}
                                                    monsterId={currentStats?.id ?? selected.bossMonsterId ?? undefined}
                                                    className="max-w-full max-h-full object-contain"
                                                />
                                            </div>
                                            <div className="min-w-0">
                                                <p className="flex items-center gap-2 text-[11px] uppercase tracking-wide text-muted-foreground">
                                                    {selected.isAnomalyBoss ? "Gardien d'anomalie" : selected.isRaidBoss ? "Monstre de raid" : "Boss de donjon"}
                                                    <span className="font-mono normal-case">Niv. {selected.level ?? 200}</span>
                                                </p>
                                                <h3 className="mt-0.5 truncate text-2xl font-bold text-foreground">
                                                    {activeMonsterName ?? (selectedPair?.isDoubleBoss || isSelectedMulti ? selected.name : selectedFocus)}
                                                </h3>
                                                <p className="mt-0.5 flex items-center gap-1.5 text-sm text-muted-foreground">
                                                    <Compass className="w-3.5 h-3.5 opacity-70" />
                                                    {selected.isAnomalyBoss ? "Carte :" : selected.isRaidBoss ? "Raid :" : "Donjon :"}{" "}
                                                    <span className="text-foreground/90 font-medium">{selected.name}</span>
                                                    {selected.isAnomalyBoss && selected.anomalyFamily ? (
                                                        <span className="ml-1 text-[11px] font-semibold text-info/90">· {selected.anomalyFamily}</span>
                                                    ) : null}
                                                </p>
                                            </div>
                                        </div>

                                        {/* Entrée du donjon : coordonnées copiables (clic) + zone. */}
                                        {(selectedPair?.isDoubleBoss || isSelectedMulti) && (
                                            <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                                <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{isSelectedMulti ? (selectedMulti?.label ?? "Quatuor") : "Double boss"}</span>
                                                {(isSelectedMulti && selectedMulti ? selectedMulti.bossNames : (selectedPair ? [selectedPair.partner, selectedPair.focus].filter((n): n is string => !!n) : [])).map((name) => {
                                                    const m = (familyByDungeon[selected.id]?.monsters ?? []).find((x) => x.name === name);
                                                    const active = (activeMonsterName ?? selectedFocus) === name;
                                                    return (
                                                        <button
                                                            key={name}
                                                            type="button"
                                                            onClick={() => {
                                                                if (m) {
                                                                    selectMonster(selected, m);
                                                                } else {
                                                                    setActiveMonsterName(name);
                                                                    setActiveGradeIndex(null);
                                                                    setSelectedSpellId(undefined);
                                                                }
                                                            }}
                                                            className={cn("inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] transition-colors", active ? "border-border-strong bg-surface/80 text-foreground" : "border-border bg-surface/40 text-muted-foreground hover:text-foreground")}
                                                        >
                                                            {m?.imageUrl ? (
                                                                <MonsterImage
                                                                    src={m.imageUrl}
                                                                    alt=""
                                                                    monsterId={m.id}
                                                                    className="h-3.5 w-3.5 object-contain"
                                                                />
                                                            ) : null}
                                                            {name}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        )}
                                        {effectiveCoords && (
                                            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-muted-foreground">
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        if (!travelCmd) return;
                                                        void copyToClipboard(travelCmd)
                                                            .then((ok) => {
                                                                if (!ok) {
                                                                    toast.error("Copie impossible : presse-papier indisponible.");
                                                                    return;
                                                                }
                                                                setCopiedTravel(true);
                                                                toast.success(`Commande ${travelCmd} copiée !`);
                                                                window.setTimeout(() => setCopiedTravel(false), 2000);
                                                            })
                                                            .catch(() => toast.error("Copie impossible : presse-papier indisponible."));
                                                    }}
                                                    className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-surface border border-border hover:border-border-strong text-foreground transition-colors cursor-pointer"
                                                    title="Cliquer pour copier la commande /travel"
                                                >
                                                    <MapPin className="w-3.5 h-3.5 shrink-0 opacity-70" />
                                                    <span>
                                                        Entrée du donjon :{" "}
                                                        <strong className="font-mono text-foreground/90">
                                                            [{effectiveCoords.x}, {effectiveCoords.y}]
                                                        </strong>
                                                    </span>
                                                    {copiedTravel ? (
                                                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                                                    ) : (
                                                        <span className="text-[11px] px-1.5 py-0.5 rounded-md bg-background border border-border text-muted-foreground font-mono">
                                                            {travelCmd}
                                                        </span>
                                                    )}
                                                </button>
                                                <span className="text-xs font-semibold text-muted-foreground">
                                                    Zone : <strong className="text-foreground">{selectedMulti?.zoneName ?? getWorldName(effectiveCoords.worldMapId)}</strong>
                                                </span>
                                            </div>
                                        )}

                                        {/* Caractéristiques : LE MÊME bloc que la fiche publique et la fiche Titan
                                            (`MonsterStatsSummary` — lot B3, mesure du 30/10/2026). */}
                                        <MonsterStatsSummary
                                            grades={grades}
                                            activeGradeIndex={activeGradeIndex ?? (grades.length > 0 ? grades.length - 1 : null)}
                                            onGradeChange={(idx) => setActiveGradeIndex(idx)}
                                            loading={isLoadingCurrent}
                                            loadingLabel={`Chargement des caractéristiques de ${activeMonsterName ?? (isSelectedMulti ? (selectedMulti?.bossNames[0] ?? selectedFocus) : selectedFocus)}…`}
                                        />




                                    </div>

                                    {/* ── Colonne droite : minimap / aperçu de la zone ── */}
                                    {selectedMulti?.locationImageUrl ? (
                                        <div className="overflow-hidden rounded-xl border border-border bg-surface/60 lg:max-w-md lg:ml-auto w-full">
                                            <div className="border-b border-border px-4 py-2.5 text-sm font-semibold text-foreground">
                                                Localisation du donjon
                                            </div>
                                            <div className="relative aspect-[5/3] w-full overflow-hidden bg-black/40">
                                                <img
                                                    src={selectedMulti.locationImageUrl}
                                                    alt={selectedMulti.zoneName ?? selected.name}
                                                    className="h-full w-full object-cover"
                                                />
                                                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                                                    <img
                                                        src="/assets/worldmap/dungeon-boss.png"
                                                        alt=""
                                                        className="w-7 h-7 drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]"
                                                    />
                                                </div>
                                            </div>
                                            <div className="border-t border-border px-4 py-2.5 text-sm font-medium text-foreground/90">
                                                {selectedMulti.zoneName ?? selected.name}
                                            </div>
                                        </div>
                                    ) : hasZoneLocation && (
                                        <ZoneLocationCard
                                            mapId={selected.mapId ?? null}
                                            worldId={zoneWorldId}
                                            mapHref={
                                                effectiveCoords
                                                    ? `/carte-du-monde?play=1&x=${effectiveCoords.x}&y=${effectiveCoords.y}&zoom=-2&world=${zoneWorldId}`
                                                    : null
                                            }
                                            title="Localisation du donjon"
                                            placeName={selected.name}
                                            openLabel="Explorer sur la carte"
                                            markerIcon="/assets/worldmap/dungeon-boss.png"
                                            fallback={
                                                effectiveCoords ? (
                                                    <DungeonMinimapCard
                                                        x={effectiveCoords.x}
                                                        y={effectiveCoords.y}
                                                        worldMapId={effectiveCoords.worldMapId}
                                                        title="Localisation du donjon"
                                                        placeName={selected.name}
                                                        openLabel="Explorer sur la carte"
                                                    />
                                                ) : null
                                            }
                                        />
                                    )}
                                </div>
                            </div>
                        );
                    })()}

                    {/* 3. Onglets secondaires : la liste vient de `buildBossFicheTabs`
                        (source unique partagée avec la fiche publique `/boss/<slug>`). */}
                    {(() => {
                        const roomMonsters = selected && familyByDungeon[selected.id]?.monsters ? familyByDungeon[selected.id].monsters : [];
                        const currentStats = statsOf(selected);
                        // Quêtes liées (boss classiques uniquement — déjà chargées, zéro requête en plus).
                        const questCount = selected && !selected.isAnomalyBoss ? (linkedQuestsByDungeon[selected.id]?.quests.length ?? 0) : 0;

                        // Un seul onglet Sorts : mécaniques clés + détail complet.
                        // La LISTE des onglets vient de la **source unique** partagée avec la fiche
                        // publique (`@/lib/boss-fiche-tabs`) : même jeu d'onglets, mêmes règles de
                        // masquage — une surface ne peut plus en proposer un que l'autre ignore.
                        const tabs = buildBossFicheTabs({
                            entity: selected?.isAnomalyBoss ? "anomaly" : selected?.isRaidBoss ? "raid" : "dungeon",
                            counts: {
                                grades: currentStats?.grades?.length ?? 0,
                                roomMonsters: roomMonsters.length,
                                quests: selected?.isAnomalyBoss ? 0 : questCount,
                                achievements: selected?.achievements?.length ?? 0,
                            },
                            // Une mécanique n'existe que si un vrai texte de passif est renseigné.
                            hasMechanics: !!enrichPassiveIfNeeded(currentStats?.passive, currentStats?.spells ?? [])?.description,
                        });

                        return (
                            <div className="flex items-center gap-1 overflow-x-auto border-b border-border no-scrollbar">
                                {tabs.map((tab) => {
                                    const isActive = detailTab === tab.id;
                                    return (
                                        <button
                                            key={tab.id}
                                            type="button"
                                            onClick={() => setDetailTab(tab.id)}
                                            className={cn(
                                                "flex items-center gap-2 border-b-2 -mb-px px-3 py-2 text-xs transition-colors whitespace-nowrap cursor-pointer",
                                                isActive
                                                    ? "border-foreground/60 text-foreground"
                                                    : "border-transparent text-muted-foreground hover:text-foreground"
                                            )}
                                        >
                                            {/* eslint-disable-next-line @next/next/no-img-element */}
                                            <img src={tab.icon} alt="" className={cn("w-4 h-4 object-contain", !isActive && "opacity-60")} />
                                            <span>{tab.label}</span>
                                        </button>
                                    );
                                })}
                            </div>
                        );
                    })()}

                    {/* Onglet dédié : Monstres de la salle + monstres de l'anomalie */}
                    {detailTab === "family" && (() => {
                        const family = familyByDungeon[selected.id];
                        const companionCount = family?.companions?.length ?? 0;
                        return (
                        <div className="space-y-3">
                            <div className="flex flex-wrap items-center gap-2">
                                <h4 className="text-sm font-bold text-foreground flex items-center gap-1.5">
                                    <Users className="w-4 h-4 opacity-70" /> Monstres accompagnateurs de la salle
                                </h4>
                                {companionCount > 0 && (
                                    <span
                                        className="text-[11px] font-bold px-2 py-0.5 rounded-full border border-info/30 text-info bg-info/10"
                                        title="En combat, le gardien est accompagné de 3 de ces monstres, tirés au hasard à l'ouverture de l'anomalie."
                                    >
                                        Anomalie · {family?.companionHint ?? `${companionCount} monstres possibles`}
                                    </span>
                                )}
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
                                {(family?.monsters || []).map((m) => {
                                    const isActive = (activeMonsterName ?? selectedFocus) === m.name;
                                    return (
                                        <div
                                            key={m.id}
                                            className={cn(
                                                "p-3 rounded-2xl border transition-colors flex flex-col justify-between space-y-2.5 group",
                                                isActive
                                                    ? "border-border-strong bg-white/[0.06]"
                                                    : "border-border bg-surface hover:border-border-strong"
                                            )}
                                        >
                                            <div className="flex items-center gap-3">
                                                <div className="w-10 h-10 rounded-xl bg-background border border-border flex items-center justify-center p-1 shrink-0 overflow-hidden">
                                                    {m.imageUrl ? (
                                                        <MonsterImage src={m.imageUrl} alt={m.name} monsterId={m.id} className="w-full h-full object-contain" />
                                                    ) : (
                                                        <Swords className="w-4 h-4 text-muted-foreground" />
                                                    )}
                                                </div>
                                                <div className="min-w-0 flex-1">
                                                    <p className={cn("text-xs font-bold truncate", isActive ? "text-foreground" : "text-muted-foreground")}>
                                                        {m.isBoss && "👑 "}{m.name}
                                                    </p>
                                                    <span className="text-[11px] text-muted-foreground block">
                                                        {m.isBoss
                                                            ? "Boss principal"
                                                            : m.isCompanion
                                                            ? `Monstre de l'anomalie${m.raceName ? ` · ${m.raceName}` : ""}`
                                                            : "Monstre de salle"}
                                                    </span>
                                                </div>
                                            </div>

                                            <div className="flex items-center gap-2 pt-1 border-t border-border/50">
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        selectMonster(selected, m);
                                                        setDetailTab("sorts");
                                                    }}
                                                    className="flex-1 py-1 px-2 rounded-lg bg-surface border border-border text-[11px] font-bold text-muted-foreground hover:text-foreground hover:bg-elevated transition-colors text-center"
                                                >
                                                    Fiche & Sorts
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        selectMonster(selected, m);
                                                        setDetailTab("sim");
                                                    }}
                                                    className="py-1 px-2.5 rounded-lg border border-border text-muted-foreground text-[11px] hover:text-foreground transition-colors text-center flex items-center gap-1"
                                                    title="Simuler la portée de ce monstre"
                                                >
                                                    <Target className="w-3 h-3" /> Simuler
                                                </button>
                                                {/* Lien vers la fiche publique (remplace l'ancien onglet
                                                    « Monstres ») : monstres normaux uniquement. */}
                                                {(() => {
                                                    const href = m.isBoss ? null : monsterFicheHref(m.name);
                                                    return href ? (
                                                        <Link
                                                            href={href}
                                                            target="_blank"
                                                            className="py-1 px-2.5 rounded-lg border border-border text-muted-foreground text-[11px] hover:text-foreground transition-colors text-center"
                                                            title={`Ouvrir la fiche de ${m.name}`}
                                                        >
                                                            Fiche
                                                        </Link>
                                                    ) : null;
                                                })()}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                        );
                    })()}

                    {/* Onglet : Stratégie — la mécanique de combat réelle (passif officiel Unity).
                        L'onglet n'est proposé que si un vrai texte de passif existe
                        (`buildBossFicheTabs({ hasMechanics })`), donc le garde-fou est ici
                        redondant mais volontaire : jamais de bloc vide. */}
                    {detailTab === "strategy" && (() => {
                        const currentStats = statsOf(selected);
                        const enrichedPassive = enrichPassiveIfNeeded(currentStats?.passive, currentStats?.spells ?? []);
                        if (!enrichedPassive?.description) return null;
                        return (
                            <div className="space-y-3">
                                <h4 className="text-sm font-bold text-foreground flex items-center gap-1.5">
                                    <Shield className="w-4 h-4 opacity-70" /> Stratégie &amp; mécaniques de combat
                                </h4>
                                <BossMechanicsView passive={enrichedPassive} collapsible defaultCollapsed={false} />
                            </div>
                        );
                    })()}

                    {/* Onglet : Rangs & Paliers — composant encyclopédie partagé (aucun recodage). */}
                    {detailTab === "grades" && (
                        <SuccesBossEncyclo
                            level={selected.level}
                            grades={(statsOf(selected)?.grades ?? []) as EncycloGradeView[]}
                            encyclo={statsOf(selected)?.encyclo ?? null}
                            activeGradeIndex={activeGradeIndex}
                            onGradeChange={(idx) => setActiveGradeIndex(idx)}
                            dungeonName={selected.name}
                        />
                    )}

                    {/* Onglet : Succès du donjon — composant de la fiche publique réutilisé tel quel.
                        Les succès (`achievements` + challenge) sont déjà chargés avec la liste des
                        donjons : zéro requête supplémentaire. */}
                    {detailTab === "achievements" && (
                        <PublicBossAchievementsTab
                            achievements={(selected.achievements ?? []).map((a): PublicDungeonAchievement => ({
                                id: a.id,
                                name: a.challenge?.name ?? "Succès",
                                slug: a.challenge?.slug ?? null,
                                iconUrl: a.challenge?.iconUrl ?? null,
                                imageUrl: a.imageUrl ?? null,
                                points: a.points ?? 0,
                                description: a.challenge?.description ?? null,
                            }))}
                            bossName={selected.bossName}
                            onToggle={scope === "boss" && canEdit ? handleToggleAchievement : undefined}
                            doneIds={scope === "boss" ? doneAchievements : undefined}
                            pendingId={pendingAchievement}
                        />
                    )}

                    {/* Onglet : Sorts (fusionné, iso fiche publique) */}
                    {detailTab === "sorts" && (
                        <div className="space-y-4">

                            {(() => {
                                const spells = statsOf(selected)?.spells ?? [];
                                if (spells.length === 0) {
                                    return (
                                        <p className="text-xs text-muted-foreground py-8 text-center">
                                            Aucun sort répertorié pour cette entité.
                                        </p>
                                    );
                                }
                                return (
                                    <div>
                                        <div className="flex items-center gap-2 mb-3">
                                            <Zap className="w-4 h-4 opacity-70" />
                                            <h4 className="text-sm font-bold text-foreground">
                                                Tous les sorts ({spells.length})
                                            </h4>
                                        </div>
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-start">
                                            {spells.map((spell: any) => {
                                                const isExpanded = !!expandedSpells[spell.id];
                                                const details = normalizeSpellEffectDetails(spell);
                                                const criticals = (spell.unityCriticalEffects?.length > 0
                                                    ? spell.unityCriticalEffects
                                                    : (Array.isArray(spell.criticalEffects) ? spell.criticalEffects : []))
                                                    .filter(isRenderableDofusEffectLine);
                                                const hasBody = details.length > 0 || spell.description || spell.unityDescription || criticals.length > 0 || spell.hasCriticalEffects === false;

                                                return (
                                                    <div key={spell.id} className="p-3.5 rounded-xl bg-surface/50 border border-border/70 flex flex-col space-y-2 hover:border-border transition-colors">
                                                        <div className="flex items-start justify-between gap-2">
                                                            <button
                                                                type="button"
                                                                onClick={() => hasBody && toggleSpellExpanded(spell.id)}
                                                                className={cn("flex items-center gap-2.5 text-left flex-1 min-w-0", hasBody && "cursor-pointer group")}
                                                                title={hasBody ? (isExpanded ? "Replier les détails" : "Déplier les détails") : undefined}
                                                            >
                                                                <SpellIcon spell={spell} size={8} />
                                                                <div className="min-w-0">
                                                                    <span className="flex items-center gap-1.5">
                                                                        <span className="block text-sm font-bold text-foreground truncate group-hover:text-warning transition-colors">
                                                                            {spell.name}
                                                                        </span>
                                                                        {spell.grade !== undefined && (
                                                                            <span className="text-[11px] font-mono text-muted-foreground bg-background border border-border px-1 py-px rounded shrink-0">
                                                                                Niv. {spell.grade}
                                                                            </span>
                                                                        )}
                                                                        {hasBody && (
                                                                            <span className="text-muted-foreground group-hover:text-foreground transition-colors ml-0.5">
                                                                                {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                                                                            </span>
                                                                        )}
                                                                    </span>
                                                                    <span className="text-[11px] font-mono text-muted-foreground flex items-center gap-1.5 mt-0.5 flex-wrap">
                                                                        <span className="inline-flex items-center gap-0.5">
                                                                            <img src="/assets/dofus/stats/pa.png" alt="PA" className="w-3 h-3 object-contain inline" />
                                                                            <span>{spell.apCost || 0}</span>
                                                                        </span>
                                                                        <span>·</span>
                                                                        <span className="inline-flex items-center gap-0.5">
                                                                            <img src="/assets/dofus/stats/po.png" alt="PO" className="w-3 h-3 object-contain inline" />
                                                                            <span>{spell.minRange === spell.range ? `${spell.range}` : `${spell.minRange ?? 0}-${spell.range ?? 0}`}</span>
                                                                        </span>
                                                                        <SpellDamageSummaryChips effectDetails={details} />
                                                                    </span>
                                                                </div>
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => { setSelectedSpellId(spell.id); setDetailTab("sim"); }}
                                                                className="text-[11px] font-semibold px-2.5 py-1 rounded-md border border-border text-muted-foreground hover:text-foreground transition-colors shrink-0 cursor-pointer"
                                                            >
                                                                Simuler
                                                            </button>
                                                        </div>

                                                        {isExpanded && hasBody && (
                                                            <div className="pt-2 border-t border-border/60 space-y-2 text-[11px] leading-relaxed">
                                                                {(spell.unityDescription || spell.description) && (
                                                                    <p className="text-muted-foreground">{cleanDofusText(spell.unityDescription || spell.description)}</p>
                                                                )}
                                                                {details.length > 0 && (
                                                                    <div className="space-y-1">
                                                                        <span className="block text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                                                            Effets
                                                                        </span>
                                                                        <ul className="space-y-1">
                                                                            {details.map((det: any, i: number) => (
                                                                                <li key={i} className="text-muted-foreground flex items-center gap-1.5 flex-wrap">
                                                                                    <span className="w-1 h-1 rounded-full bg-border shrink-0" />
                                                                                    <span>{formatDofusEffectLine(det.label)}</span>
                                                                                    {det.duration && <span className="font-mono text-[10px] text-muted-foreground/70">({det.duration})</span>}
                                                                                </li>
                                                                            ))}
                                                                        </ul>
                                                                    </div>
                                                                )}
                                                                {spell.hasCriticalEffects === false ? (
                                                                    <p className="text-muted-foreground/80">Aucun coup critique</p>
                                                                ) : criticals.length > 0 ? (
                                                                    <div className="space-y-1 pt-1 border-t border-border">
                                                                        <span className="block text-[11px] font-semibold uppercase tracking-wide text-amber-500/90">
                                                                            Effets critiques
                                                                        </span>
                                                                        <ul className="space-y-1">
                                                                            {criticals.map((ce: string, k: number) => (
                                                                                <li key={k} className="text-muted-foreground flex items-center gap-1.5">
                                                                                    <span className="w-1 h-1 rounded-full bg-amber-500/40 shrink-0" />
                                                                                    <span>{formatDofusEffectLine(ce)}</span>
                                                                                </li>
                                                                            ))}
                                                                        </ul>
                                                                    </div>
                                                                ) : null}
                                                            </div>
                                                        )}
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                );
                            })()}
                        </div>
                    )}

                    {/* Onglet : Simulation — un seul panneau (la grille porte déjà son
                        cadre) et une ligne d'entité sobre, sans or décoratif. */}
                    {detailTab === "sim" && (
                        <div className="space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <h4 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                                    <Target className="w-4 h-4 opacity-70" />
                                    Simulation &amp; portée des sorts
                                </h4>

                                {/* Lot 6 — la composition n'est pas locale : on le dit ici aussi. */}
                                {familyByDungeon[selected.id]?.source === "network" && (
                                    <span className="rounded-full border border-warning/40 px-2 py-0.5 text-[10px] font-semibold uppercase text-warning">
                                        Composition : repli réseau
                                    </span>
                                )}

                                {familyByDungeon[selected.id]?.monsters && familyByDungeon[selected.id].monsters.length > 1 && (
                                    <div className="flex max-w-full items-center gap-1 overflow-x-auto rounded-lg border border-border bg-background/40 p-1">
                                        <span className="hidden shrink-0 px-1.5 text-[11px] text-muted-foreground sm:inline">
                                            Entité :
                                        </span>
                                        {familyByDungeon[selected.id].monsters.map((m) => {
                                            const isActive = (activeMonsterName ?? selectedFocus) === m.name;
                                            return (
                                                <button
                                                    key={m.id}
                                                    type="button"
                                                    onClick={() => selectMonster(selected, m)}
                                                    className={cn(
                                                        "flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-[11px] transition-colors",
                                                        isActive
                                                            ? "bg-white/[0.10] text-foreground"
                                                            : "text-muted-foreground hover:text-foreground"
                                                    )}
                                                >
                                                    {m.imageUrl && (
                                                        <MonsterImage src={m.imageUrl} alt="" monsterId={m.id} className="w-3 h-3 object-contain" />
                                                    )}
                                                    {m.isBoss && <Crown className="h-3 w-3 text-amber-300/80" />}
                                                    {m.name}
                                                </button>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>

                            {/* 🎛️ Parité avec la landing publique : le toggle « Boss libre »
                                (déplacement libre du boss pour tester les portées) est aussi
                                disponible dans le dashboard — prévisualisation pure, aucune
                                écriture de donnée. */}
                            <SpellRangeGrid
                                spells={statsOf(selected)?.spells ?? []}
                                activeSpellId={selectedSpellId}
                                onSelectSpell={(spell) => setSelectedSpellId(spell.id)}
                                bossName={selected.dofensiveMonsterName ?? (activeMonsterName ?? deriveDofensiveMonsterName(selected.bossName) ?? selected.bossName)}
                                bossImageUrl={statsOf(selected)?.imageUrl}
                                bossId={statsOf(selected)?.id ?? undefined}
                                dungeonMaps={dungeonMapsByBoss[activeMonsterName ?? selectedFocus]?.maps}
                                dungeonName={dungeonMapsByBoss[activeMonsterName ?? selectedFocus]?.dungeonName}
                                grades={statsOf(selected)?.grades?.map((g) => ({ level: g.level })) ?? []}
                                activeGradeIndex={activeGradeIndex ?? ((statsOf(selected)?.grades?.length ?? 1) - 1)}
                                onGradeChange={(idx) => setActiveGradeIndex(idx)}
                                monsters={familyByDungeon[selected.id]?.monsters ?? []}
                                allowFreeCasterMove
                            />
                        </div>
                    )}

                    {/* Onglet : Butin */}
                    {detailTab === "loot" && (
                        <div>
                            <h4 className="text-sm font-semibold text-foreground mb-3 flex items-center gap-1.5">
                                <Brain className="w-4 h-4 opacity-70" /> Butins notables &amp; taux de drop
                            </h4>
                            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2">
                                {(() => {
                                    // États à l'écran (31/10/2026) : **uniquement** « en chargement » ou
                                    // « aucun butin renseigné ». Aucun état technique (synchronisation,
                                    // repli, source) n'est montré — le membre n'a pas à le lire.
                                    const lootStats = statsOf(selected);
                                    const lootKey = activeMonsterName ? `${selected.id}::${activeMonsterName}` : selected.id;
                                    if (loadingStatsByBoss[lootKey] && !lootStats) {
                                        return (
                                            <p className="text-xs text-muted-foreground py-8 text-center col-span-full">
                                                Chargement du butin…
                                            </p>
                                        );
                                    }
                                    const loot = lootStats?.drops ?? [];
                                    if (loot.length === 0) {
                                        return (
                                            <p className="text-xs text-muted-foreground py-8 text-center col-span-full">
                                                Aucun butin renseigné pour ce boss.
                                            </p>
                                        );
                                    }
                                    return loot.map((drop, idx) => (
                                    <button
                                        key={idx}
                                        type="button"
                                        onClick={() => setSelectedDrop(drop)}
                                        title={`${drop.name} — ${drop.percent > 0 && drop.percent < 0.01 ? parseFloat(drop.percent.toFixed(3)) : parseFloat(Number(drop.percent || 0).toFixed(2))}%`}
                                        className="flex items-center gap-2.5 rounded-xl bg-surface border border-border p-2 text-left hover:bg-elevated hover:border-border-strong transition-colors"
                                    >
                                        <div className="w-9 h-9 rounded-lg bg-background border border-border p-1 flex items-center justify-center shrink-0 overflow-hidden">
                                            <MonsterImage src={drop.imageUrl} alt={drop.name} assetType="items" assetId={drop.objectId} className="w-full h-full object-contain" />
                                        </div>
                                        <div className="min-w-0">
                                            <p className="text-xs font-semibold text-foreground truncate">{drop.name}</p>
                                            <span className="text-[11px] font-bold text-info">
                                                {drop.percent > 0 && drop.percent < 0.01 ? parseFloat(drop.percent.toFixed(3)) : parseFloat(Number(drop.percent || 0).toFixed(2))}%
                                            </span>
                                        </div>
                                    </button>
                                    ));
                                })()}
                            </div>
                        </div>
                    )}

                    {/* Onglet : Quêtes liées (boss classiques — les succès vivent dans « Mes Succès »). */}
                    {detailTab === "quests" && !selected.isAnomalyBoss && (
                        <div className="space-y-3">
                            <h4 className="text-sm font-bold text-foreground flex items-center gap-1.5">
                                <ScrollText className="w-4 h-4 opacity-70" /> Quêtes liées au donjon
                                {linkedQuestsByDungeon[selected.id] ? (
                                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full border border-border text-muted-foreground">
                                        {linkedQuestsByDungeon[selected.id].quests.length} quête{linkedQuestsByDungeon[selected.id].quests.length > 1 ? "s" : ""}
                                    </span>
                                ) : null}
                            </h4>
                            {linkedQuestsByDungeon[selected.id] ? (
                                <SuccesBossQuests guildId={guildId} bossName={selected.bossName} data={linkedQuestsByDungeon[selected.id]} />
                            ) : (
                                <p className="text-xs text-muted-foreground py-4 text-center">Chargement des quêtes liées…</p>
                            )}
                        </div>
                    )}

                    {/* Coordonnées (toujours visibles et cliquables en /travel) */}
                    {(selectedMulti?.coordinates || statsOf(selected)?.coordinates) && (() => {
                        const coords = selectedMulti?.coordinates ?? statsOf(selected)!.coordinates!;
                        const worldName = selectedMulti?.zoneName ?? getWorldName(coords.worldMapId);
                        const travelCmd = `/travel ${coords.x} ${coords.y}`;

                        return (
                            <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground pt-3 border-t border-border">
                                <button
                                    type="button"
                                    onClick={() => {
                                        void copyToClipboard(travelCmd)
                                            .then((ok) => {
                                                if (ok) toast.success(`Commande ${travelCmd} copiée !`);
                                                else toast.error("Copie impossible : presse-papier indisponible.");
                                            })
                                            .catch(() => toast.error("Copie impossible : presse-papier indisponible."));
                                    }}
                                    className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-background border border-border hover:border-border-strong text-foreground transition-colors group"
                                    title="Cliquer pour copier la commande /travel"
                                >
                                    <MapPin className="w-3.5 h-3.5 shrink-0 opacity-70" />
                                    <span>
                                        Entrée du donjon : <strong className="font-mono text-foreground/90">[{coords.x}, {coords.y}]</strong>
                                    </span>
                                    <span className="text-[11px] px-1.5 py-0.5 rounded-md bg-surface border border-border text-muted-foreground font-mono">
                                        {travelCmd}
                                    </span>
                                </button>
                                <span className="text-xs font-bold text-muted-foreground">
                                    Zone : <strong className="text-foreground">{worldName}</strong>
                                </span>
                            </div>
                        );
                    })()}

                    {/* Drop modal */}
                    {selectedDrop && (
                        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4">
                            <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={() => setSelectedDrop(null)} />
                            <div className="relative bg-surface border border-border rounded-2xl p-6 w-full max-w-xs text-center">
                                <div className="w-16 h-16 rounded-2xl bg-background border border-border p-2 mx-auto mb-3">
                                    <MonsterImage src={selectedDrop.imageUrl} alt={selectedDrop.name} assetType="items" assetId={selectedDrop.objectId} className="w-full h-full object-contain" />
                                </div>
                                <h3 className="text-sm font-bold text-foreground">{selectedDrop.name}</h3>
                                <p className="text-xs text-info font-bold mt-1">
                                    Taux de drop : {selectedDrop.percentByGrade?.length
                                        ? `${Math.min(...selectedDrop.percentByGrade) < 0.01 ? parseFloat(Math.min(...selectedDrop.percentByGrade).toFixed(3)) : parseFloat(Number(Math.min(...selectedDrop.percentByGrade) || 0).toFixed(2))} % – ${Math.max(...selectedDrop.percentByGrade) < 0.01 ? parseFloat(Math.max(...selectedDrop.percentByGrade).toFixed(3)) : parseFloat(Number(Math.max(...selectedDrop.percentByGrade) || 0).toFixed(2))} % (grade 1-5)`
                                        : `${selectedDrop.percent > 0 && selectedDrop.percent < 0.01 ? parseFloat(selectedDrop.percent.toFixed(3)) : parseFloat(Number(selectedDrop.percent || 0).toFixed(2))}%`}
                                </p>
                                <div className="flex gap-2 mt-5">
                                    <button
                                        onClick={() => setSelectedDrop(null)}
                                        className="flex-1 px-4 py-2 rounded-xl border border-border bg-surface text-xs font-bold text-muted-foreground hover:text-foreground transition-colors"
                                    >
                                        Fermer
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
