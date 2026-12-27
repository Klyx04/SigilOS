"use client";

import { selectableRoomMonsters } from "@/lib/simulation-room-monsters";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Eye, EyeOff, Grid, HelpCircle, Loader2, Map as MapIcon, Maximize2, Minimize2, Move, RotateCcw, SlidersHorizontal, Sparkles, Swords, Users, X, Zap } from "lucide-react";
import { cn } from "@/lib/utils";
import { usePipPortalDocument } from "@/components/shared/pip-portal";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/lib/i18n/client";
import { getDofensiveMap, type DofensiveMapData, type DofensiveMapLite } from "@/server/actions/dofensive-actions";
import { SimulationTacticalLegend } from "@/components/succes/SimulationTacticalLegend";
import { SimulationSpellPicker } from "@/components/succes/SimulationSpellPicker";
import { SimulationDamageHud, damageBadgeLayout, damageBadgeWidth } from "@/components/succes/SimulationDamageHud";
import {
    damageLinesFromEffects,
    formatDamageRange,
    totalCritRange,
    totalDamageRange,
    type SpellDamageLine,
    type SpellElementKey,
    type ZoneDamageDecrease,
} from "@/lib/dofus-spells";
import { normalizeDofusAssetStoredUrl, resolveSpellIconUrl, internalDofusDbImageUrl } from "@/lib/dofus-image-url";
import {
    zoneFalloffPercent,
    zoneLinesAtOffset,
    zoneOffsetBetween,
    zoneTotalAtOffset,
} from "@/lib/dofus-zone-damage";
import {
    applyDamageTakenToLines,
    applyDamageTakenToTotal,
    damageTakenPercentFromFactor,
} from "@/lib/dofus-boosts";
import { DOFUS_STAT_ASSET_BASE, STAT_THEMES, dofusStatHex } from "@/lib/dofus-stats-theme";
import {
    CellState,
    allyStartPositions,
    castRangeDistance,
    cellIdToXY,
    cellToScreen,
    classifyGrid,
    computeMonsterPlacements,
    computePushDestination,
    distance,
    getLosPath,
    getSpellRangeDistance,
    spellZoneCells,
    toLos,
} from "@/lib/dofus-grid";
import {
    classifySpellEffects,
    computePositionalEffect,
    effectShortLabel,
    EFFECT_KIND_COLOR,
} from "@/lib/dofus-spell-effects";
import {
    clearPaintedCells,
    countPaintedCells,
    mapPaintKey,
    migrateStoredPaint,
    readPaintedCells,
    sanitizePaintedCells,
    togglePaintedCell,
    type PaintedByMap,
    type PaintMode,
} from "@/lib/sim-paint";

export interface SpellZone {
    shape: "Cercle" | "Croix" | "Ligne" | "Cône" | "Perpend" | "Rectangle" | "Point" | "Cercle de distance" | "Inconnue";
    size: number;
    range: number;
}

export interface SpellData {
    id: number;
    name: string;
    nameEn?: string;
    imageUrl?: string;
    description?: string;
    unityIconId?: number;
    unityDescription?: string;
    unityEffects?: string[];
    unityCriticalEffects?: string[];
    apCost?: number;
    minRange?: number;
    range?: number;
    castTestLos?: boolean;
    castInLine?: boolean;
    castInDiagonal?: boolean;
    /** Probabilité de coup critique (%). */
    criticalChance?: number;
    /** Nombre de lancers par tour. */
    maxCastPerTurn?: number;
    /** Nombre de lancers par cible. */
    maxCastPerTarget?: number;
    /** Cooldown (tours d'intervalle minimum). */
    minCastInterval?: number;
    /** Effets résumés (texte FR formaté, source Dofensive). */
    effects?: string[];
    /** Grade/Niveau Dofensive du level utilisé (« Niv. X »). */
    grade?: number;
    /**
     * Sort **à charge** (Glas du Xelor, Torrent de l'Huppermage…) : les dégâts dépendent du
     * nombre de charges accumulées. Signalé dans le panneau, **jamais** chiffré au hasard.
     */
    chargeBased?: boolean;
    /** Effets structurés (durées, déclencheurs, masques) — affichage détaillé. */
    effectDetails?: {
        label: string;
        duration: string | null;
        triggers: string[];
        masks: string[];
        /** Jet de dégâts numérique de la ligne (déjà calculé côté serveur) — prévisu de dégâts. */
        damage?: {
            element: string;
            min: number;
            max: number;
            /** Jet du **même effet** en coup critique (`GroupCriticalEffects`), si la source en publie un. */
            critMin?: number | null;
            critMax?: number | null;
            /** Dégressivité de la ligne (`zoneDescr` 3.6) — absente ⇒ défaut mesuré. */
            decrease?: ZoneDamageDecrease | null;
        } | null;
        /** Distance de poussée (cases) — affichée telle quelle, aucun dégât de poussée calculé. */
        pushDistance?: number | null;
    }[];
    /** Effets critiques (lignes) — section « Effets critiques ». */
    criticalEffects?: string[];
    /** false si le sort n'a aucun effet critique (« Aucun effet critique »). */
    hasCriticalEffects?: boolean;
    /** Zone d'effet AoE normalisée (source Dofensive) — prévisu sur la grille. */
    zone?: SpellZone;
}

interface DofusPos { x: number; y: number }
interface AllyToken { x: number; y: number; facing: number }

/**
 * Élément → entrée de notre thème de stats Dofus (icône **locale** + jeton de couleur).
 * Une seule source pour les couleurs « réelles du jeu » : `src/lib/dofus-stats-theme.ts`.
 */
const ELEMENT_STAT_KEY: Record<SpellElementKey, keyof typeof STAT_THEMES> = {
    terre: "earthDamage",
    feu: "fireDamage",
    eau: "waterDamage",
    air: "airDamage",
    neutre: "neutralDamage",
};

/** Ordre d'affichage des éléments (feu · terre · eau · air · neutre = ordre des fiches Dofus). */
const ELEMENT_ORDER: SpellElementKey[] = ["feu", "terre", "eau", "air", "neutre"];

/** Icône locale d'un élément (`/assets/dofus/stats/*.png` — aucune dépendance externe). */
function elementIcon(element: SpellElementKey): string {
    return `${DOFUS_STAT_ASSET_BASE}/${STAT_THEMES[ELEMENT_STAT_KEY[element]].asset}`;
}

/** Jeton de couleur d'un élément (thème de stats : Terre=warning, Feu=danger, Eau=info, Air=success). */
function elementColor(element: SpellElementKey): string {
    return STAT_THEMES[ELEMENT_STAT_KEY[element]].color;
}

/**
 * Couleur **réelle du jeu** d'un élément, pour les rendus **SVG** (badges de dégâts) où une classe
 * de thème ne s'applique pas. Source unique : la palette DofusBook partagée (`dofusStatHex`).
 */
function elementHex(element: SpellElementKey): string {
    return dofusStatHex(STAT_THEMES[ELEMENT_STAT_KEY[element]].asset);
}

/** Ambre du plateau — repli d'un badge de dégâts sans ligne exploitable (jamais de valeur inventée). */
const GRID_DAMAGE_FALLBACK_COLOR = "#e0a320";

interface SpellRangeGridProps {
    spells: SpellData[];
    activeSpellId?: number;
    onSelectSpell?: (spell: SpellData) => void;
    bossName?: string;
    bossImageUrl?: string;
    /** ID numérique du monstre boss (DofusDB/Unity). Quand fourni, `SpellRangeGrid` construit
     *  l'URL proxy `/api/assets-dofus/monsters/{id}` pour éviter les 403 static.ankama.com. */
    bossId?: number | string;
    /** Salles du donjon du boss (Dofensive) — alimentent le sélecteur de map. */
    dungeonMaps?: DofensiveMapLite[];
    /** Nom du donjon (label du sélecteur). */
    dungeonName?: string;
    /** Grades du monstre (fiche) — affiche un sélecteur de grade dans la simulation. */
    grades?: { level: number }[];
    /** Index du grade actif (fiche). Lié au grade affiché côté fiche. */
    activeGradeIndex?: number;
    onGradeChange?: (idx: number) => void;
    /** Monstres de la famille du donjon pour peupler la salle selon le butin (4..8). */
    monsters?: { id: number; name: string; isBoss?: boolean; imageUrl?: string | null }[];
    /**
     * Second boss d'une salle **double boss** (ex. « Comte et Nileza ») : posé d'office sur
     * une case de départ alliée libre, avec son icône et son nom (mesure du 20/10/2026 —
     * la grille ne modélisait qu'un caster + des jetons anonymes).
     */
    companion?: { id?: number; name: string; imageUrl?: string | null } | null;
    /** Mode compact optimisé pour l'overlay PiP (largeur réduite, zoom libre, marges réduites). */
    compact?: boolean;
    /** Échelle du sprite du boss (les titans occupent plusieurs cases en vrai combat). */
    entityScale?: number;
    /** Bypass public : autorise le déplacement libre du boss sur n'importe quelle
     *  case marchable (ignore les placements de départ) pour jouer avec la préview
     *  des sorts. Opt-in explicite (landing publique) — le dashboard reste épinglé. */
    allowFreeCasterMove?: boolean;
    /** Bascule « Boss libre » **pilotée par le parent** (overlay Bestiaire) : quand elle
     *  est fournie, c'est SA valeur qui fait foi (les boutons internes remontent leur
     *  clic via `onFreeCasterMoveChange`). Absente ⇒ état interne (landing, démo). */
    freeCasterMove?: boolean;
    /** Notification d'un changement de bascule (clic interne ou parent). */
    onFreeCasterMoveChange?: (value: boolean) => void;
    /** Masque la pose d'alliés (Fécas) : toolbar, jetons et sélection (simulation de build). */
    hideAllies?: boolean;
    /** Quand défini, active la pose d'ennemis (jusqu'à `maxEnemies`) avec cette icône (ex. poutch). */
    enemyIconUrl?: string;
    /** Plafond d'ennemis posables (défaut 4). */
    maxEnemies?: number;
    /**
     * Facteur de **dommages subis** appliqué aux cibles (`1.15` = +15 %, cf. boosts/malus).
     * Absent ⇒ `1` : aucune modification (les jets restent ceux du sort).
     */
    damageTakenMultiplier?: number;
    /** Masque les pastilles flottantes de dégâts affichées directement sur les cases de la grille tactique. */
    hideMapDamageBadges?: boolean;
    /** Ouvre le plateau en plein écran par défaut. */
    defaultFullscreen?: boolean;
    /**
     * La fiche hôte porte déjà la carte (fiche avis, monstre, boss) : le simulateur ne
     * rajoute **pas** une seconde boîte (`border` + `bg-surface`) autour du plateau.
     * Sans cet opt-in, les contextes autonomes (démo, overlay) gardent leur carte.
     */
    embedded?: boolean;
}

// Ligne de Bresenham entre deux cellules (grille orthogonale) — pour la ligne de vue.
function lineCells(x0: number, y0: number, x1: number, y1: number): { x: number; y: number }[] {
    const pts: { x: number; y: number }[] = [];
    const dx = Math.abs(x1 - x0);
    const dy = Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx - dy;
    let x = x0;
    let y = y0;
    while (true) {
        pts.push({ x, y });
        if (x === x1 && y === y1) break;
        const e2 = 2 * err;
        if (e2 > -dy) { err -= dy; x += sx; }
        if (e2 < dx) { err += dx; y += sy; }
    }
    return pts;
}

/**
 * 🎮 SIMULATION TACTIQUE STYLE DOFUS / DOFENSIVE
 * Grille en quinconce authentique (40×14) sur les maps réelles Dofensive :
 * obstacles réels, placements de départ (toggle), ligne de vue, portée temps réel.
 * « Map vide » conserve la grille libre 17×17.
 */
export function SpellRangeGrid({
    spells,
    activeSpellId,
    onSelectSpell,
    bossName = "Boss",
    bossImageUrl,
    bossId,
    dungeonMaps,
    dungeonName,
    grades,
    activeGradeIndex,
    onGradeChange,
    monsters,
    companion,
    compact = false,
    entityScale = 1,
    allowFreeCasterMove = false,
    freeCasterMove: controlledFreeCasterMove,
    onFreeCasterMoveChange,
    hideAllies = false,
    enemyIconUrl,
    maxEnemies = 4,
    damageTakenMultiplier = 1,
    hideMapDamageBadges = false,
    defaultFullscreen = false,
    embedded = false,
}: SpellRangeGridProps) {
    const { t, locale } = useI18n();
    const simT = t.tacticalSim;

    // Sort actif — le parent peut contrôler la sélection (activeSpellId/onSelectSpell) ;
    // sinon l'état interne prend le relais (aperçu intégré sans état contrôlé).
    const [internalSpellId, setInternalSpellId] = useState<number | undefined>(activeSpellId);
    const effectiveSpellId = activeSpellId ?? internalSpellId;
    const currentSpell = useMemo(() => {
        if (!spells || spells.length === 0) return null;
        if (effectiveSpellId !== undefined) {
            return spells.find((s) => s.id === effectiveSpellId) || spells[0];
        }
        return spells[0];
    }, [spells, effectiveSpellId]);

    const selectSpell = (spell: SpellData) => {
        setInternalSpellId(spell.id);
        // Changer de sort efface le verrou de case visée (les portées/zones diffèrent).
        setLockedAnchor(null);
        onSelectSpell?.(spell);
    };

    // Grille libre par défaut (17×17) ; dimensionnée par la map réelle sinon.
    const GRID_SIZE = 17;
    const CENTER = Math.floor(GRID_SIZE / 2);

    // Position du lanceur (boss).
    const [casterPos, setCasterPos] = useState<DofusPos>({
        x: CENTER,
        y: CENTER,
    });

    // Second boss d'une salle double (Comte + Nileza…) : posé sur une case de départ alliée.
    const [companionPos, setCompanionPos] = useState<DofusPos | null>(null);

    // Orientation du lanceur (0: SE, 1: SO, 2: NO, 3: NE).
    const [casterFacing, setCasterFacing] = useState<number>(0);

    // Alliés (Fécas) posés sur la grille pour tester les zones d'effet.
    const MAX_ALLIES = 4;
    const [allies, setAllies] = useState<AllyToken[]>([]);
    const [selectedAlly, setSelectedAlly] = useState<number | null>(null);
    const [placingAlly, setPlacingAlly] = useState<boolean>(false);

    // Ennemis (ex. poutchs) posés sur la grille pour tester portées et zones.
    // Opt-in via `enemyIconUrl` (simulation de build) ; `hideAllies` retire les Fécas.
    const enemiesEnabled = !!enemyIconUrl;
    const MAX_ENEMIES = Math.min(8, Math.max(1, Math.floor(maxEnemies)));
    const [enemies, setEnemies] = useState<DofusPos[]>([]);
    const [selectedEnemy, setSelectedEnemy] = useState<number | null>(null);
    const [placingEnemy, setPlacingEnemy] = useState<boolean>(false);
    /** Clé `x,y` de l'ennemi survolé dans le panneau de dégâts ↔ halo doré sur la carte SVG. */
    const [hoveredDamageTargetKey, setHoveredDamageTargetKey] = useState<string | null>(null);

    // Cases de départ réelles (map Dofensive).
    const [showStartCells, setShowStartCells] = useState<boolean>(false);

    // Bypass « boss libre » (opt-in landing publique) : actif par défaut quand la
    // prop est présente, désactivable via le toggle de la toolbar. Le dashboard
    // interne garde le comportement historique (boss épinglé sur son placement).
    //
    // Mode **piloté** (overlay Bestiaire) : si le parent fournit `freeCasterMove`, sa
    // valeur fait foi — l'icône compacte ET la bascule libellée remontent le clic via
    // `onFreeCasterMoveChange`, donc les deux commandes ne peuvent jamais diverger.
    // Aucune donnée n'est touchée : la position du boss reste un état de prévisualisation.
    const [internalFreeCasterMove, setInternalFreeCasterMove] = useState<boolean>(allowFreeCasterMove);
    const freeCasterMove = controlledFreeCasterMove ?? internalFreeCasterMove;
    const setFreeCasterMove = (next: boolean | ((prev: boolean) => boolean)) => {
        const value =
            typeof next === "function"
                ? (next as (prev: boolean) => boolean)(controlledFreeCasterMove ?? internalFreeCasterMove)
                : next;
        setInternalFreeCasterMove(value);
        onFreeCasterMoveChange?.(value);
    };

    // Survol souris
    const [hoveredCell, setHoveredCell] = useState<DofusPos | null>(null);
    /**
     * **Case visée verrouillée** — fixée par un clic de l'utilisateur (comme dans le vrai jeu).
     * Sans ce verrou, `zoneAnchor` (basé sur `hoveredCell`) s'efface dès que le curseur quitte
     * la cellule ; le panneau de dégâts affiche alors « 0 cible » même si des ennemis sont dans
     * la zone. Le verrou persist jusqu'au prochain clic ou changement de sort.
     */
    const [lockedAnchor, setLockedAnchor] = useState<DofusPos | null>(null);

    // ── Sélecteur de map (salles du donjon, source Dofensive) ──
    const [selectedMapId, setSelectedMapId] = useState<number | "empty">("empty");
    const [mapData, setMapData] = useState<DofensiveMapData | null>(null);
    const [mapLoading, setMapLoading] = useState(false);
    const [mapError, setMapError] = useState<string | null>(null);

    // Le second boss suit la carte : première case de départ alliée libre, jamais celle du
    // caster. Sans carte réelle (grille vide), il n'est pas posé — on n'invente pas de case.
    useEffect(() => {
        if (!companion || !mapData) {
            setCompanionPos(null);
            return;
        }
        const free = allyStartPositions(mapData.allyCells, MAX_ALLIES).find(
            (p) => !(p.x === casterPos.x && p.y === casterPos.y)
        );
        setCompanionPos(free ?? null);
        // ⚠️ Dépendre de l'**identité** du compagnon, pas de l'objet (recréé à chaque rendu).
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [companion?.name, companion?.id, mapData, casterPos.x, casterPos.y]);

    // Menu déroulant « Salle » (salles du donjon) : état local au composant. Le **sélecteur de
    // sort** vit désormais dans `SimulationSpellPicker` (source unique des deux modes) : plus de
    // second menu recopié ici.
    const [isMapMenuOpen, setIsMapMenuOpen] = useState(false);
    const mapMenuRef = useRef<HTMLDivElement>(null);
    const pipDocument = usePipPortalDocument();

    useEffect(() => {
        if (!pipDocument) return;
        const handleClickOutside = (e: MouseEvent | TouchEvent) => {
            if (mapMenuRef.current && !mapMenuRef.current.contains(e.target as Node)) {
                setIsMapMenuOpen(false);
            }
        };
        pipDocument.addEventListener("mousedown", handleClickOutside);
        pipDocument.addEventListener("touchstart", handleClickOutside);
        return () => {
            pipDocument.removeEventListener("mousedown", handleClickOutside);
            pipDocument.removeEventListener("touchstart", handleClickOutside);
        };
    }, [pipDocument]);

    // Index du placement actif (1..N) et Butin (4..8)
    const [placementIndex, setPlacementIndex] = useState<number>(1);
    const [lootCount, setLootCount] = useState<number>(4);
    const [showRulesModal, setShowRulesModal] = useState<boolean>(false);
    // Panneau « Options » (placement, butin, toggles) et légende : **repliés par défaut**.
    // La simulation n'empile plus 4 à 5 niveaux de chrome au-dessus de la carte (retour user
    // 21/09/2026 : « c trop le bordel et trop slopesque dans tous les boutons au-dessus le
    // composant, faut un rangement pro »).
    const [showOptions, setShowOptions] = useState<boolean>(false);
    /**
     * 🎨 **Peinture de cases** — obstacles et trous posés par le joueur pour reproduire SA
     * situation (ligne de vue, poussée bloquée, case infranchissable). `null` = mode sélection.
     * Constat user du 23/10/2026 : « faudrait permettre de poser des obstacles à la volée et
     * des trous sur la map pour simuler les lignes de vue ».
     */
    const [paintMode, setPaintMode] = useState<PaintMode | null>(null);
    /**
     * Cases peintes **par carte** (`paintedByMap[mapId]`) — persistées avec le reste de la
     * simulation. Cloisonner par carte évite qu'une peinture faite sur A s'applique (invisible)
     * sur B : c'était l'un des deux défauts mesurés le 23/10/2026 (règle pure `src/lib/sim-paint.ts`).
     */
    const [paintedCellsByMap, setPaintedCellsByMap] = useState<PaintedByMap>({});
    const [showLegend, setShowLegend] = useState<boolean>(false);
    // Prévisu de DÉGÂTS : les jets **réels** du grade, calculés côté serveur (ou via
    // `computeSpellDamage` pour un stuff), jamais une estimation inventée.
    //
    // 🔁 22/09/2026 — retour user : « regarde l'ui : c juste catastrophique les entiers on voit rien
    // au degat sur les autres » + « toggle degat estimé de 0 » ⇒ la prévisu est **allumée par
    // défaut**, et son interrupteur vit désormais dans la **barre d'outils** des DEUX modes (il
    // n'était atteignable qu'en dépliant le panneau « Options »). Elle reste débrayable.
    const [showDamage, setShowDamage] = useState<boolean>(true);
    /**
     * **Vraie modale** du plateau (retour user 22/09/2026, verbatim) : « revois complètement les
     * composants isométriques des simulations interne/externe · fais-le en vrai modale · regarde
     * les bugs d'affichage superposé · le composant en général est pas pratique quand faut
     * s'échapper pour scroller/zoomer · le damage preview aussi à revoir, à mettre ailleurs ».
     *
     * Une seule source de vérité : le plateau est le MÊME composant ; en plein écran il est monté
     * dans une boîte `Dialog` (Radix — focus piégé, scroll de page verrouillé, Échap), le plateau
     * occupe tout l'espace utile (pan/zoom **dedans**, plus besoin de sortir du composant) et les
     * deux panneaux (prévisu de dégâts, légende) passent dans un **rail latéral** : ils ne
     * s'empilent plus sur la carte. Tout l'état du plateau (sort, salle, entités, zoom) est
     * conservé, il vit dans ce composant.
     */
    const [fullscreen, setFullscreen] = useState<boolean>(defaultFullscreen);

    // Illustration titan (galerie God : /game-data/titans/<slug>.webp).
    // Convention + onError : aucune base ni session requise (marche partout,
    // y compris landing publique). Essayée seulement en contexte titan.
    const slugifyTitan = (name: string): string =>
        name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    const bossScale = Math.min(5, Math.max(0.5, entityScale));
    const titanCandidate = bossScale > 1 && bossName ? `/game-data/titans/${slugifyTitan(bossName)}.webp` : null;

    // Normalisation proxy : transforme tout chemin stocké ou static.ankama.com en URL proxy locale
    const resolvedBossImageUrl = useMemo(() => {
        return normalizeDofusAssetStoredUrl("monsters", bossImageUrl, bossId) ?? bossImageUrl ?? null;
    }, [bossImageUrl, bossId]);

    const [artSrc, setArtSrc] = useState<string | null>(null);
    useEffect(() => {
        setArtSrc(titanCandidate ?? resolvedBossImageUrl ?? null);
    }, [titanCandidate, resolvedBossImageUrl, bossName]);

    // Bas d'encre réel du sprite (les fichiers ont des marges transparentes
    // variables — sans mesure, les pieds flottent au-dessus de la case).
    // Mesuré une fois par image via canvas (même origine OK, distant = repli).
    const [inkFile, setInkFile] = useState<{ f: number; w: number; h: number } | null>(null);
    useEffect(() => {
        setInkFile(null);
        if (!artSrc || typeof window === "undefined") return;
        const img = new window.Image();
        img.crossOrigin = "anonymous";
        img.onload = () => {
            try {
                const w = img.naturalWidth;
                const h = img.naturalHeight;
                if (!w || !h) return;
                const cv = document.createElement("canvas");
                cv.width = w;
                cv.height = h;
                const ctx = cv.getContext("2d", { willReadFrequently: true });
                if (!ctx) return;
                ctx.drawImage(img, 0, 0);
                const data = ctx.getImageData(0, 0, w, h).data;
                for (let y = h - 1; y >= 0; y--) {
                    for (let x = 0; x < w; x += 2) {
                        if (data[(y * w + x) * 4 + 3] > 16) {
                            setInkFile({ f: y + 1, w, h });
                            return;
                        }
                    }
                }
            } catch {
                // Canvas contaminé (CORS distant) → on garde l'ancrage historique.
            }
        };
        img.onerror = () => {};
        img.src = artSrc;
    }, [artSrc]);
    // Bas d'encre converti dans une boîte donnée (meet) + replis historiques.
    const boxInkBottom = (boxW: number, boxH: number, fallback: number): number => {
        if (!inkFile) return fallback;
        return inkFile.f * Math.min(boxW / inkFile.w, boxH / inkFile.h);
    };
    const feetY = boxInkBottom(92, 88, 56);
    const feetYFree = boxInkBottom(68, 64, 44);

    const gridRows = mapData ? mapData.cells.length : GRID_SIZE;
    const gridCols = mapData && mapData.cells[0] ? mapData.cells[0].length : GRID_SIZE;

    // États classés (VOID/HOLE/GROUND/OBSTACLE) à partir de la grille brute 0/1/2.
    const mapStates = useMemo(() => (mapData ? classifyGrid(mapData.cells) : null), [mapData]);

    /**
     * Peinture de la **carte courante**, bornée à la grille rendue : une case hors grille ne peut
     * pas être dessinée, la garder produirait « Vider (n) » sans rien à l'écran.
     * Mémoïsée : l'effet de sauvegarde dépend de cette valeur.
     */
    const paintMap = mapPaintKey(selectedMapId === "empty" ? null : String(selectedMapId));
    const paintedCells = useMemo(
        () => sanitizePaintedCells(readPaintedCells(paintedCellsByMap, paintMap), gridRows, gridCols),
        [paintedCellsByMap, paintMap, gridRows, gridCols],
    );

    const cellState = (x: number, y: number): CellState => {
        // 🎨 Peinture du joueur (obstacle / trou posés à la volée) : prioritaire sur la carte,
        // c'est ce qui permet de tester lignes de vue, obstacles et poussées sur SA situation.
        const painted = paintedCells[`${x},${y}`];
        if (painted === "obstacle") return CellState.OBSTACLE;
        if (painted === "hole") return CellState.HOLE;
        if (!mapStates) return CellState.GROUND;
        return mapStates[y]?.[x] ?? CellState.VOID;
    };
    const isObstacle = (x: number, y: number): boolean => cellState(x, y) === CellState.OBSTACLE;

    // Monstres posables de la salle : TOUS, boss compris (double boss Frigost, 4 Cavaliers),
    // moins celui qui occupe déjà la place 1 (le boss de l'en-tête). Règle pure partagée.
    const roomMonsters = useMemo(
        () => selectableRoomMonsters(monsters, bossName),
        [monsters, bossName],
    );

    // Calcul complet des positions de monstres pour le Butin et Placement sélectionnés.
    // Convention Dofus prouvée (Ankama_Fight.d2ui) : défenseurs = BLEU = `allyCells` dans Dofensive.
    // Les joueurs (attaquants = ROUGE) arrivent par `enemyCells`.
    const monsterPlacements = useMemo(() => {
        if (!mapData || !mapData.allyCells || mapData.allyCells.length === 0) return [];
        const computed = computeMonsterPlacements(mapData.allyCells, placementIndex);
        const list: {
            order: number;
            name: string;
            imageUrl?: string | null;
            cellId: number;
            x: number;
            y: number;
            isBoss: boolean;
        }[] = [];

        // 1. Boss
        const bossPos = cellIdToXY(computed.bossCell);
        list.push({
            order: 1,
            name: bossName,
            imageUrl: resolvedBossImageUrl,
            cellId: computed.bossCell,
            x: bossPos.x,
            y: bossPos.y,
            isBoss: true,
        });

        // 2..lootCount : Monstres suivants
        const needed = Math.min(lootCount - 1, computed.otherMonsterCells.length);
        for (let i = 0; i < needed; i++) {
            const cellId = computed.otherMonsterCells[i];
            const pos = cellIdToXY(cellId);
            const mob = roomMonsters[i % (roomMonsters.length || 1)];
            const mobImageUrl = mob
                ? normalizeDofusAssetStoredUrl("monsters", mob.imageUrl, mob.id) ?? mob.imageUrl
                : null;
            list.push({
                order: i + 2,
                name: mob?.name ?? `Monstre ${i + 2}`,
                imageUrl: mobImageUrl,
                cellId,
                x: pos.x,
                y: pos.y,
                // Un boss posé en place 2+ (double boss Frigost, 4 Cavaliers) reste un boss :
                // la grille et les cartes de départ doivent pouvoir le nommer comme tel.
                isBoss: mob?.isBoss ?? false,
            });
        }

        return list;
    }, [mapData, placementIndex, lootCount, bossName, resolvedBossImageUrl, roomMonsters]);

    // Cases de départ (alliés/ennemis) rendues quand le toggle est actif.
    // Convention Dofus (Ankama_Fight.d2ui, prouvée) : joueurs/attaquants = ROUGE = `enemyCells`,
    // monstres/défenseurs = BLEU = `allyCells`.
    // Filtrage strict : seules les cases monstres OCCUPÉES par le butin actuel (4..8) sont allumées.
    const startCells = useMemo(() => {
        if (!mapData || !showStartCells) return null;
        const ally = new Set<string>();
        const enemy = new Map<string, number>(); // key -> order (1..lootCount)

        // Joueurs (Attaquants) : cases de départ joueurs = enemyCells (rouges)
        for (const id of mapData.enemyCells) {
            const p = cellIdToXY(id);
            ally.add(`${p.x},${p.y}`);
        }

        // Monstres (Boss + Mobs) : UNIQUEMENT les cases utilisées pour ce butin
        for (const mp of monsterPlacements) {
            enemy.set(`${mp.x},${mp.y}`, mp.order);
        }

        return { ally, enemy };
    }, [mapData, showStartCells, monsterPlacements]);

    const totalPlacements = useMemo(() => {
        if (!mapData || !mapData.allyCells) return 0;
        return mapData.allyCells.length;
    }, [mapData]);

    // Placements de départ calculés selon l'algorithme Dofus :
    // - Le boss et les monstres sont positionnés selon le placement et butin choisis
    // - Les joueurs (alliés) ne sont pas posés par défaut (les cases rouges restent libres et disponibles).
    const applyStartCells = (data: DofensiveMapData, enabled: boolean, pIdx: number = placementIndex) => {
        if (data.allyCells.length > 0) {
            const { bossCell } = computeMonsterPlacements(data.allyCells, pIdx);
            const p = cellIdToXY(bossCell);
            setCasterPos({ x: p.x, y: p.y });
        } else if (data.enemyCells.length > 0) {
            const p = cellIdToXY(data.enemyCells[0]);
            setCasterPos({ x: p.x, y: p.y });
        } else {
            setCasterPos({ x: Math.floor(gridCols / 2), y: Math.floor(gridRows / 2) });
        }
    };

    // Garde « Boss libre » : dès qu'on repasse en mode épinglé, on repose le boss sur
    // son vrai placement de départ (prévisualisation pure, aucune écriture de donnée).
    useEffect(() => {
        if (!freeCasterMove && mapData && showStartCells) {
            applyStartCells(mapData, true, placementIndex);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [freeCasterMove]);

    // Donjon « double boss » : on ne propose QUE la map du boss courant.
    //  - les maps marquées `isBoss` (PreferredMaps du monstre) ;
    //  - sinon celles dont le nom contient le nom du boss.
    // Si aucune map dédiée n'existe (boss sans salle spécifique), on retombe sur toutes les maps
    // pour ne jamais afficher un sélecteur vide.
    const shownMaps = useMemo(() => {
        if (!dungeonMaps || dungeonMaps.length === 0) return [];
        const boss = (bossName || "").toLowerCase();
        const filtered = dungeonMaps.filter(
            (m) => m.isBoss || (boss && m.name.toLowerCase().includes(boss))
        );
        if (filtered.length > 0) return filtered;
        // Chantier double boss : si le boss a été résolu avec un monstre Dofensive dédié
        // (nom contenu dans bossName), ne JAMAIS retomber sur toutes les maps — cela noierait
        // le sélecteur avec les autres « Balcon de … ». À la place, on retourne les maps qui
        // contiennent le même emplacement de donjon (préfixe « Balcon de … ») pour rester utile.
        const prefixMap = dungeonMaps.filter((m) => boss && /balcon/i.test(m.name) && m.name.toLowerCase().includes(boss));
        if (prefixMap.length > 0) return prefixMap;
        return dungeonMaps;
    }, [dungeonMaps, bossName]);

    const currentMapName = useMemo(() => {
        if (selectedMapId === "empty") return simT.emptyMap;
        const found = shownMaps.find((m) => m.id === selectedMapId);
        return found ? (found.isBoss ? `⚔ ${found.name}` : found.name) : simT.emptyMap;
    }, [selectedMapId, shownMaps, simT.emptyMap]);

    // Reset / garde de cohérence quand le boss (et donc ses maps) change.
    // Sélection automatique de la première map de combat du boss (si présente).
    useEffect(() => {
        if (!shownMaps.length) {
            setSelectedMapId("empty");
            setMapData(null);
            return;
        }
        if (selectedMapId === "empty") {
            const bossMap = shownMaps.find((m) => m.isBoss);
            if (bossMap) setSelectedMapId(bossMap.id);
            return;
        }
        if (!shownMaps.some((m) => m.id === selectedMapId)) {
            setSelectedMapId("empty");
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [shownMaps]);

    // Chargement de la map sélectionnée : grille + placements de départ réels.
    useEffect(() => {
        setPan({ x: 0, y: 0 });
        // Recadrage auto à l'ouverture (comme le bouton Fit) : fini l'arrivée sur du vide.
        setZoom(compact ? 0.6 : 1);
        if (selectedMapId === "empty") {
            setMapData(null);
            setMapError(null);
            setMapLoading(false);
            setAllies([]);
            setCasterPos({ x: CENTER, y: CENTER });
            return;
        }
        let cancelled = false;
        setMapLoading(true);
        setMapError(null);
        getDofensiveMap(selectedMapId)
            .then((res) => {
                if (cancelled) return;
                setMapLoading(false);
                if (res.success && res.data) {
                    setMapData(res.data);
                    applyStartCells(res.data, showStartCells);
                    setSelectedAlly(null);
                    setPlacingAlly(false);
                } else {
                    setMapError(res.error ?? "Erreur de chargement de la map");
                }
            })
            .catch(() => {
                if (!cancelled) {
                    setMapLoading(false);
                    setMapError("Erreur réseau");
                }
            });
        return () => { cancelled = true; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selectedMapId]);

    /**
     * Alliés (Fécas) posés sur les cases de départ **joueurs** de la carte réelle.
     * `allyCells` = cases joueurs (bleues côté jeu). Aucune case joueur ⇒ aucun allié posé.
     */
    const allyStartTokens = (data: DofensiveMapData): AllyToken[] =>
        allyStartPositions(data.allyCells, MAX_ALLIES).map((p) => ({ x: p.x, y: p.y, facing: 0 }));

    // Toggle « placements de départ » : pose/retire boss + alliés sur les cases réelles.
    const toggleStartCells = () => {
        const next = !showStartCells;
        setShowStartCells(next);
        if (mapData) {
            applyStartCells(mapData, next);
            // Les alliés ne sont posés qu'à l'ACTIVATION et jamais par-dessus des Fécas déjà
            // placés (le bouton « Vider » doit rester vide) : le toggle promet « boss + alliés
            // sur leurs cases réelles », or il ne posait que le boss (constat user 15/09/2026).
            if (next) {
                const tokens = allyStartTokens(mapData);
                if (tokens.length > 0) {
                    setAllies((prev) => (prev.length > 0 ? prev : tokens));
                }
            }
        }
    };

    // Pan / Drag de la carte avec la souris (clic maintenu / glisser avec la main)
    const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
    const [isDragging, setIsDragging] = useState<boolean>(false);
    const isPointerDownRef = useRef<boolean>(false);
    const isDraggingRef = useRef<boolean>(false);
    const justDraggedRef = useRef<boolean>(false);
    const dragStartRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
    const panStartRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

    const handlePointerDown = (e: React.PointerEvent) => {
        // Clic gauche (0) ou clic molette (1)
        if (e.button !== 0 && e.button !== 1) return;
        const target = e.target as HTMLElement;
        if (target.closest("button") || target.closest("select") || target.closest("input") || target.closest("[data-no-drag]")) return;

        // Sans ce `preventDefault`, le clic-molette déclenche l'**auto-défilement natif** du
        // navigateur : le panneau se déplaçait TOUT SEUL pendant qu'on croyait déplacer la carte
        // (retour user 21/09/2026 : « le composant complet peut être déplacé en maintenant
        // enfoncé la souris c pas normal »). Il coupe aussi la sélection de texte au glisser.
        e.preventDefault();

        isPointerDownRef.current = true;
        isDraggingRef.current = false;
        dragStartRef.current = { x: e.clientX, y: e.clientY };
        panStartRef.current = { ...pan };


    };

    const handlePointerMove = (e: React.PointerEvent) => {
        if (!isPointerDownRef.current) return;
        const dx = e.clientX - dragStartRef.current.x;
        const dy = e.clientY - dragStartRef.current.y;

        if (!isDraggingRef.current && (Math.abs(dx) > 3 || Math.abs(dy) > 3)) {
            isDraggingRef.current = true;
            setIsDragging(true);
        }

        if (isDraggingRef.current) {
            setPan({
                x: Math.round(panStartRef.current.x + dx),
                y: Math.round(panStartRef.current.y + dy),
            });
        }
    };

    const handlePointerUp = (e: React.PointerEvent) => {
        if (!isPointerDownRef.current) return;
        isPointerDownRef.current = false;

        if (isDraggingRef.current) {
            justDraggedRef.current = true;
            setTimeout(() => {
                justDraggedRef.current = false;
            }, 80);
            setIsDragging(false);
            isDraggingRef.current = false;
        }


    };

    const handleCellClick = (x: number, y: number) => {
        // Ignorer le clic si l'utilisateur était en train de déplacer la carte
        if (isDraggingRef.current || justDraggedRef.current) return;

        // 🎨 Mode peinture : le clic pose (ou retire) un obstacle / un trou. On sort AVANT
        // toutes les autres règles (viser, placer un jeton, déplacer le lanceur) : peindre sur
        // une case déjà occupée doit rester possible pour corriger un mur.
        if (paintMode) {
            setPaintedCellsByMap((prev) => togglePaintedCell(prev, paintMap, x, y, paintMode));
            setLockedAnchor(null);
            return;
        }

        if (isObstacle(x, y)) return;

        // ── Verrou de zone ──────────────────────────────────────────────────────
        // Posé EN PREMIER, avant toute logique d'entité. Sans ça, cliquer
        // directement SUR une case ennemi déclenchait setSelectedEnemy → return,
        // et setLockedAnchor n'était jamais atteint ⇒ « 0 cible » (bug 23/10).
        // Toggle : re-clic sur la même case verrouillée = déverrouillage.
        if (currentSpell && !placingAlly && !placingEnemy && isCellInRange(x, y)) {
            setLockedAnchor((prev) =>
                prev?.x === x && prev?.y === y ? null : { x, y }
            );
        } else if (!placingAlly && !placingEnemy) {
            setLockedAnchor(null);
        }
        // ────────────────────────────────────────────────────────────────────────

        if (!hideAllies && placingAlly) {
            if (x === casterPos.x && y === casterPos.y) return;
            setAllies((prev) => {
                const idx = prev.findIndex((a) => a.x === x && a.y === y);
                if (idx >= 0) return prev.filter((_, i) => i !== idx);
                if (prev.length >= MAX_ALLIES) return prev;
                return [...prev, { x, y, facing: 0 }];
            });
            return;
        }

        if (enemiesEnabled && placingEnemy) {
            if (x === casterPos.x && y === casterPos.y) return;
            if (!hideAllies && allies.some((a) => a.x === x && a.y === y)) return;
            setEnemies((prev) => {
                const idx = prev.findIndex((e) => e.x === x && e.y === y);
                if (idx >= 0) return prev.filter((_, i) => i !== idx);
                if (prev.length >= MAX_ENEMIES) return prev;
                return [...prev, { x, y }];
            });
            return;
        }

        // Un Féca est sélectionné : on le déplace ou on le fait pivoter.
        if (!hideAllies && selectedAlly !== null) {
            const ally = allies[selectedAlly];
            if (ally && x === ally.x && y === ally.y) {
                setAllies((prev) => prev.map((a, i) => (i === selectedAlly ? { ...a, facing: (a.facing + 45) % 360 } : a)));
                return;
            }
            const hitIdx = allies.findIndex((a) => a.x === x && a.y === y);
            if (hitIdx >= 0) {
                setSelectedAlly(hitIdx);
            } else {
                setAllies((prev) => prev.map((a, i) => (i === selectedAlly ? { ...a, x, y } : a)));
                setSelectedAlly(null);
            }
            return;
        }

        // Un ennemi est sélectionné : on le déplace (re-clic = désélection).
        if (enemiesEnabled && selectedEnemy !== null) {
            const enemy = enemies[selectedEnemy];
            if (enemy && x === enemy.x && y === enemy.y) {
                setSelectedEnemy(null);
                return;
            }
            const hitIdx = enemies.findIndex((e) => e.x === x && e.y === y);
            if (hitIdx >= 0) {
                setSelectedEnemy(hitIdx);
            } else {
                setEnemies((prev) => prev.map((e, i) => (i === selectedEnemy ? { x, y } : e)));
                setSelectedEnemy(null);
            }
            return;
        }

        // Aucun Féca sélectionné : on sélectionne un Féca.
        // Par défaut le Boss est ÉPINGLÉ sur sa case de placement (non déplaçable).
        // Bypass public (`allowFreeCasterMove` + toggle actif) : un clic sur une case
        // marchable déplace le boss librement pour jouer avec la préview des sorts.
        if (!hideAllies) {
            const allyIdx = allies.findIndex((a) => a.x === x && a.y === y);
            if (allyIdx >= 0) {
                setSelectedAlly(allyIdx);
                return;
            }
        }
        if (enemiesEnabled) {
            const enemyIdx = enemies.findIndex((e) => e.x === x && e.y === y);
            if (enemyIdx >= 0) {
                setSelectedEnemy(enemyIdx);
                return;
            }
        }
        if (freeCasterMove) {
            const st = cellState(x, y);
            if (st !== CellState.GROUND) return;
            setCasterPos({ x, y });
            // Le caster a bougé → la zone active n'est plus pertinente.
            setLockedAnchor(null);
        }
    };

    // Zoom de la carte (boutons + molette).
    const [zoom, setZoom] = useState(compact ? 0.7 : 1);
    const ZOOM_MIN = 0.3;
    const ZOOM_MAX = 3.5;
    const zoomRef = useRef<HTMLDivElement | null>(null);
    // Marqueur SVG du lanceur (boss) — sert au « recentrage auto sur le lanceur ».
    const casterMarkerRef = useRef<SVGGElement | null>(null);
    useEffect(() => {
        const el = zoomRef.current;
        if (!el) return;
        const onWheel = (e: WheelEvent) => {
            // La map est une surface interactive : la molette ZOOME (interne ET landing) et ne
            // fait JAMAIS défiler le parent (sinon la toolbar/les onglets « sortent » de
            // l'overlay et la page saute pendant la simulation).
            // `preventDefault` n'est possible que sur un listener natif NON passif : un `onWheel`
            // React est passif par défaut ⇒ `preventDefault` ignoré et le zoom restait KO.
            e.preventDefault();
            // Normalisation des unités : Firefox peut rapporter des « lignes » (deltaMode 1)
            // ou des « pages » (2) au lieu de pixels.
            const pixels = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
            setZoom((z) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Number((z - pixels * 0.0015).toFixed(2)))));
        };
        el.addEventListener("wheel", onWheel, { passive: false });
        return () => el.removeEventListener("wheel", onWheel);
    }, [compact]);

    const minRange = currentSpell?.minRange ?? 0;
    const maxRange = currentSpell?.range ?? 0;
    const castInLine = currentSpell?.castInLine ?? false;
    const castInDiagonal = currentSpell?.castInDiagonal ?? false;
    const castTestLos = currentSpell?.castTestLos ?? true;

    const isRealMap = !!mapData;

    // Calcul de portée Dofus robuste et unifié :
    // - Sur map réelle (40x14) : repère Losange (u, v)
    // - Sur grille libre (17x17) : repère orthogonal Losange direct (x, y)
    const isCellInRange = (x: number, y: number): boolean => {
        if (!currentSpell) return false;
        // Un obstacle OU un trou peint ne peut jamais être ciblé (même règle sur carte réelle
        // et sur grille libre — le trou restait auparavant « en portée »).
        const targetState = cellState(x, y);
        if (targetState === CellState.OBSTACLE || targetState === CellState.HOLE) return false;

        const a = isRealMap ? toLos(casterPos.x, casterPos.y) : { x: casterPos.x, y: casterPos.y };
        const b = isRealMap ? toLos(x, y) : { x, y };
        const du = b.x - a.x;
        const dv = b.y - a.y;

        // Auto-ciblage / mêlée PO 0
        if (du === 0 && dv === 0) {
            return minRange === 0;
        }

        // Distance de lancer selon contraintes de lancer (ligne, diagonale, étoile, libre)
        const dist = getSpellRangeDistance(du, dv, castInLine, castInDiagonal);
        if (dist < 0) return false;
        if (dist < minRange || dist > maxRange) return false;

        // Test Ligne de Vue (LoS) : aucun obstacle 3D ou bordure opaque traversée
        if (castTestLos) {
            const path = getLosPath(casterPos, { x, y }, isRealMap);
            if (path.some((c) => isObstacle(c.x, c.y))) return false;
        }

        return true;
    };

    // Nombre de cases couvertes
    const reachableCount = useMemo(() => {
        let count = 0;
        for (let y = 0; y < gridRows; y++) {
            for (let x = 0; x < gridCols; x++) {
                if (isCellInRange(x, y)) count++;
            }
        }
        return count;
    }, [casterPos, currentSpell, gridRows, gridCols, mapData, paintedCells]);

    // Persistance localStorage (placements, map sélectionnée, toggle départ)
    const storageKey = `sigilos_sim_${dungeonName || bossName || "default"}`;
    // Garde-fou de restauration : la restauration ne s'applique QU'UNE FOIS par carte/donjon.
    const restoredKeyRef = useRef<string | null>(null);

    useEffect(() => {
        if (typeof window === "undefined") return;
        // 🐞 Sans ce garde-fou, l'effet rejouait une sauvegarde TRANSITOIRE (map encore « vide »
        // au 1er rendu) dès qu'une dépendance changeait (`dungeonMaps` arrive après coup, remontage
        // d'onglet…) ⇒ il ÉCRASAIT la carte de combat auto-sélectionnée et la fiche restait bloquée
        // sur « Map Tactique Isométrique » (constat user 16/09 : landing sans carte, donc sans
        // « Placements de départ », sans Placement, sans Butin, sans alliés).
        if (restoredKeyRef.current === storageKey) return;
        restoredKeyRef.current = storageKey;
        try {
            const saved = localStorage.getItem(storageKey);
            if (saved) {
                const parsed = JSON.parse(saved);
                if (parsed.mapId && (parsed.mapId === "empty" || dungeonMaps?.some((m) => m.id === parsed.mapId))) {
                    setSelectedMapId(parsed.mapId);
                }
                if (Array.isArray(parsed.allies)) {
                    setAllies(parsed.allies);
                }
                if (Array.isArray(parsed.enemies)) {
                    setEnemies(parsed.enemies.filter((e: unknown) => !!e && typeof (e as DofusPos).x === "number"));
                }
                if (parsed.casterPos && typeof parsed.casterPos.x === "number") {
                    setCasterPos(parsed.casterPos);
                }
                if (typeof parsed.showStartCells === "boolean") {
                    setShowStartCells(parsed.showStartCells);
                }
                // 🎨 Peinture : cloisonnée par carte ; l'ancien stockage plat est migré.
                setPaintedCellsByMap(migrateStoredPaint(parsed, parsed.mapId ?? selectedMapId));
            }
        } catch {
            // Ignorer si parse error
        }
    }, [storageKey, dungeonMaps]);

    // Sauvegarde automatique des changements dans localStorage
    useEffect(() => {
        if (typeof window === "undefined") return;
        // Jamais d'écriture AVANT la restauration courante : sinon on persiste l'état transitoire
        // (« mapId: empty ») qui sera relu et appliqué au remontage suivant.
        if (restoredKeyRef.current !== storageKey) return;
        try {
            localStorage.setItem(
                storageKey,
                JSON.stringify({
                    mapId: selectedMapId,
                    allies,
                    enemies,
                    casterPos,
                    showStartCells,
                    paintedByMap: paintedCellsByMap,
                })
            );
        } catch {
            // Ignorer
        }
    }, [storageKey, selectedMapId, allies, enemies, casterPos, showStartCells, paintedCellsByMap]);

    /**
     * **Case VISÉE** par le sort — la « cible blanche » du jeu. C'est à la fois la **matrice de la
     * zone d'effet** et l'**origine de la dégressivité** : « l'éloignement est le nombre minimal de
     * cases entre la case ciblée par le sort et le personnage qui subit les dégâts. Attention, la
     * case ciblée n'est pas forcément le centre de la zone ! » (règle du jeu).
     * Sort 0 PO = auto-ciblage ⇒ la case du lanceur ; hors case en portée ⇒ aucune visée.
     */
    const zoneAnchor = useMemo<DofusPos | null>(() => {
        const isSelfSpell = currentSpell?.range === 0 && (currentSpell?.minRange ?? 0) === 0;
        if (isSelfSpell) return casterPos;
        // Priorité : case verrouillée par clic (si toujours en portée) > case survolée.
        // Sans le verrou, `zoneAnchor` disparaît dès que la souris quitte la portée ⇒ le
        // panneau affichait « 0 cible » alors que des ennemis étaient dans la zone (bug 23/10).
        // lockedAnchor : posé par un clic valide, il n'est PAS re-validé à chaque rendu.
        // Sans ça, un sort "en ligne" (castInLine) invalidait le verrou dès que le caster
        // n'était plus aligné avec la case verrouillée → zoneAnchor=null → 0 cible (bug 23/10).
        if (lockedAnchor) return lockedAnchor;
        return hoveredCell && isCellInRange(hoveredCell.x, hoveredCell.y) ? hoveredCell : null;
    }, [hoveredCell, lockedAnchor, currentSpell, casterPos, isCellInRange]);

    // Prévisu de zone d'effet (AoE) — bâtie sur la case visée (`zoneAnchor`) : une seule source.
    //
    // ⚠️ RÈGLES (23/10/2026) :
    //   · Sort sans zone DofusDB → traité comme "Point" (seule la case visée).
    //   · Sort "Point" (size=0) → même règle : l'ancienne garde `size < 1 → null`
    //     effaçait zonePreview pour tous les sorts single-cible, d'où « 0 cible ».
    //   · size > 15 : garde conservée (données corrompues, éviter O(n²) massif).
    const zonePreview = useMemo(() => {
        if (!zoneAnchor || !currentSpell) return null;
        const zone = currentSpell.zone;
        const size = zone?.size ?? 0;
        // Pas de zone définie OU sort Point (size 0) : seule la case visée.
        if (!zone || size === 0 || zone.shape === "Point") {
            return new Set([`${zoneAnchor.x},${zoneAnchor.y}`]);
        }
        if (size > 15) return new Set([`${zoneAnchor.x},${zoneAnchor.y}`]);
        const cells = spellZoneCells({
            zone,
            target: zoneAnchor,
            caster: casterPos,
            cols: gridCols,
            rows: gridRows,
            isRealMap,
        });
        return new Set(cells.map((cell) => `${cell.x},${cell.y}`));
    }, [zoneAnchor, currentSpell, casterPos, gridCols, gridRows, isRealMap]);
    const isInZone = (x: number, y: number): boolean => !!zonePreview && zonePreview.has(`${x},${y}`);

    // Alliés touchés dans la zone d'impact actuelle
    const hitAllies = useMemo(() => {
        if (!zonePreview) return new Set<number>();
        const hits = new Set<number>();
        allies.forEach((a, idx) => {
            if (zonePreview.has(`${a.x},${a.y}`)) {
                hits.add(idx);
            }
        });
        return hits;
    }, [zonePreview, allies]);

    // Ennemis touchés dans la zone d'impact actuelle (poutchs = mannequins de test).
    const hitEnemies = useMemo(() => {
        if (!zonePreview) return new Set<number>();
        const hits = new Set<number>();
        enemies.forEach((e, idx) => {
            if (zonePreview.has(`${e.x},${e.y}`)) {
                hits.add(idx);
            }
        });
        return hits;
    }, [zonePreview, enemies]);

    /**
     * Effets classifiés du sort actif — source unique pour les badges SVG et les infobulles.
     */
    const spellEffects = useMemo(
        () => classifySpellEffects(currentSpell?.effectDetails ?? currentSpell?.effects as string[] | undefined),
        [currentSpell]
    );

    /**
     * Destinations positionnelles pour chaque ennemi dans la zone (push, pull, tp, swap…).
     * Clé = index ennemi, valeur = tableau des résultats positionnels.
     */
    const effectPreviews = useMemo(() => {
        const positional = spellEffects.filter(e =>
            ["push","pull","tp_caster","tp_target","swap","tp_cell","tp_symmetric","tp_random"].includes(e.kind)
        );
        if (!positional.length || !zonePreview || !zoneAnchor) {
            return new Map<string, NonNullable<ReturnType<typeof computePositionalEffect>>[]>();
        }
        const result = new Map<string, NonNullable<ReturnType<typeof computePositionalEffect>>[]>();
        const blocked = (x: number, y: number) => {
            const st = cellState(x, y);
            return st === CellState.OBSTACLE || st === CellState.VOID || st === CellState.HOLE;
        };
        // Ennemis (poutchs)
        if (enemiesEnabled) { enemies.forEach((enemy, idx) => {
            if (!zonePreview.has(enemy.x + "," + enemy.y)) return;
            const dests = positional.map(effect =>
                computePositionalEffect({
                    effect,
                    caster: casterPos,
                    target: enemy,
                    anchor: zoneAnchor,
                    cols: gridCols,
                    rows: gridRows,
                    isRealMap,
                    isBlocked: blocked,
                })
            ).filter((r): r is NonNullable<typeof r> => r !== null);
            if (dests.length > 0) result.set("enemy-" + idx, dests);
        }); }
        // Alliés (Fécas et autres)
        if (!hideAllies) {
            allies.forEach((ally, idx) => {
                if (!zonePreview.has(ally.x + "," + ally.y)) return;
                const allyDests = positional.map(effect =>
                    computePositionalEffect({
                        effect,
                        caster: casterPos,
                        target: { x: ally.x, y: ally.y },
                        anchor: zoneAnchor,
                        cols: gridCols,
                        rows: gridRows,
                        isRealMap,
                        isBlocked: blocked,
                    })
                ).filter((r): r is NonNullable<typeof r> => r !== null);
                if (allyDests.length > 0) result.set("ally-" + idx, allyDests);
            });
        }
        return result;
    }, [spellEffects, enemies, allies, zonePreview, zoneAnchor, casterPos, gridCols, gridRows, isRealMap, enemiesEnabled, hideAllies, cellState]);

    // Recentre sur la case de départ du boss (map) ou le centre (grille libre).
    const recenter = () => {
        setPan({ x: 0, y: 0 });
        if (mapData && mapData.enemyCells.length) {
            // Monstres sur les ROUGES (`enemyCells`).
            const p = cellIdToXY(mapData.enemyCells[0]);
            setCasterPos({ x: p.x, y: p.y });
            return;
        }
        setCasterPos({ x: Math.floor(gridCols / 2), y: Math.floor(gridRows / 2) });
    };

    // Scrolle le conteneur pour ramener le lanceur au centre (mini-carte / zoom).
    const scrollCasterIntoView = () => {
        if (typeof window === "undefined") return;
        try {
            casterMarkerRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
        } catch {
            // scrollIntoView non supporté → on ne fait rien
        }
    };

    // Recentrage auto sur le lanceur quand on passe au-dessus du seuil de zoom.
    const wasZoomed = useRef(false);
    useEffect(() => {
        const isZoomed = zoom > 1.2;
        if (isZoomed && !wasZoomed.current) {
            const t = window.setTimeout(scrollCasterIntoView, 60);
            return () => window.clearTimeout(t);
        }
        wasZoomed.current = isZoomed;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [zoom]);

    // Fit auto à l'ouverture du plein écran (et au changement de carte) : le zoom
    // persisté (`sigilos_sim_*`) ou le 100 % par défaut débordent du conteneur
    // (`overflow-hidden` en plein écran) et forcent un dézoom du navigateur
    // (constat Qilby). On réduit au ratio mesuré, jamais d'upscale, pan réinitialisé.
    useEffect(() => {
        if (!fullscreen || typeof window === "undefined") return;
        const frame = window.requestAnimationFrame(() => {
            try {
                const inner = zoomRef.current;
                const box = inner?.parentElement;
                const svg = inner?.querySelector("svg");
                if (!inner || !box || !svg) return;
                const r = svg.getBoundingClientRect();
                const pr = box.getBoundingClientRect();
                if (r.width <= 0 || r.height <= 0 || pr.width <= 0 || pr.height <= 0) return;
                const overflow = Math.max(r.width / pr.width, r.height / pr.height);
                if (overflow > 1) {
                    setZoom((z) => Math.max(ZOOM_MIN, Number((z / overflow).toFixed(2))));
                    setPan({ x: 0, y: 0 });
                }
            } catch {
                // Mesure impossible → on garde le zoom courant
            }
        });
        return () => window.cancelAnimationFrame(frame);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [fullscreen, selectedMapId, mapData]);

    // Mini-carte : pixels 1 case → 1 px pour l'aperçu global (cliquable → déplacer le lanceur).
    const miniMap = useMemo(() => {
        if (!mapData) return null;
        const rows = mapData.cells.length;
        const cols = mapData.cells[0]?.length ?? 0;
        if (rows === 0 || cols === 0) return null;
        const px = 4;
        const w = cols * px;
        const h = rows * px;
        const cellsEls: React.ReactNode[] = [];
        for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
                const state = mapStates?.[r]?.[c];
                const key = `${c},${r}`;
                const isC = c === casterPos.x && r === casterPos.y;
                const isA = allies.some((a) => a.x === c && a.y === r);
                const isE = enemies.some((e) => e.x === c && e.y === r);
                let fill = "#1a1a18";
                if (state === CellState.OBSTACLE) fill = "#6b6548";
                else if (state === CellState.GROUND) fill = "#8D8A66";
                else if (state === CellState.HOLE) fill = "#050505";
                if (isC) fill = "#c53030";
                else if (isA) fill = "#3b82f6";
                else if (isE) fill = "#ef4444";
                cellsEls.push(<rect key={key} x={c * px} y={r * px} width={px - 0.5} height={px - 0.5} rx={0.6} fill={fill} />);
            }
        }
        return { rows, cols, px, w, h, cellsEls };
    }, [mapData, mapStates, casterPos, allies, enemies]);

    // ── Dimensions de rendu ──
    // Maps réelles : grille brick Dofus (losanges 64×32, quinconce). Grille libre : 17×17 isométrique.
    const tileW = mapData ? 64 : 40;
    const tileH = mapData ? 32 : 20;
    const tileHalfW = tileW / 2;
    const tileHalfH = tileH / 2;
    const DEPTH = mapData ? 0 : 6; // extrusion 3D réservée à la grille libre
    // (bossScale calculé plus haut, avec l'échelle titan explicite.)
    // Descente des pieds sur la ligne du losange repère (le sprite s'ancre
    // par défaut au centre de la case, trop haut visuellement).
    const BOSS_NUDGE = 12;
    const bossPadX = Math.ceil(46 * (bossScale - 1));
    // Ancré pieds au centre de la case : le corps s'élève au-dessus (88·s vers le haut).
    const bossPadUp = Math.ceil(88 * (bossScale - 1));

    let viewX = 0;
    let viewY = 0;
    let viewW = 1;
    let viewH = 1;
    if (mapData) {
        const pad = 36 + Math.max(bossPadX, bossPadUp); // marge (inclut la hauteur des obstacles remontés de 24 px)
        const xMax = gridCols * tileW + tileHalfW;
        const yMax = (gridRows - 1) * tileHalfH + tileH;
        viewX = -pad;
        // Le sprite monte au-dessus de sa case : étendre le haut du viewBox (pas le bas).
        viewY = -pad - bossPadUp;
        viewW = xMax + pad;
        viewH = yMax + pad + bossPadUp;
    } else {
        const originX = ((gridCols + gridRows) / 2) * tileHalfW;
        const originY = 20;
        const xMin = originX - gridRows * tileHalfW;
        const xMax = originX + gridCols * tileHalfW;
        const yMin = originY;
        const yMax = originY + (gridRows + gridCols) * tileHalfH + DEPTH;
        const padX = tileHalfW + bossPadX;
        const padY = tileHalfH;
        viewX = Math.floor(xMin - padX);
        viewY = Math.floor(yMin - padY - bossPadUp);
        viewW = Math.ceil(xMax - xMin + 2 * padX);
        viewH = Math.ceil(yMax - yMin + 2 * padY + bossPadUp);
    }

    const freeOriginX = ((gridCols + gridRows) / 2) * tileHalfW;
    const freeOriginY = 20;

    /**
     * **Position écran d'une case dans LE repère du rendu courant** — source unique des repères
     * flottants (case visée « cible blanche » + badges de dégâts) **et** des cases elles-mêmes :
     *   · vraie map → grille « brique » (`cellToScreen`, décalage d'une demi-tuile par ligne impaire) ;
     *   · grille libre → losange isométrique (`freeOrigin*`).
     *
     * 🔍 Bug mesuré le 22/09/2026 (« c'est quoi ce cercle blanc ? ») : les repères flottants
     * appelaient `cellToScreen` **dans les deux modes** ⇒ sur la grille libre (Map vide, simulation
     * de stuff, avis/anomalies sans carte) l'anneau blanc et les badges tombaient à ~5 cases de la
     * case visée, sans aucun rapport avec le survol. Un seul calcul, deux rendus.
     */
    const cellScreenPos = useCallback(
        (x: number, y: number): { sx: number; sy: number } =>
            isRealMap
                ? cellToScreen(x, y, tileW, tileH)
                : { sx: freeOriginX + (x - y) * tileHalfW, sy: freeOriginY + (x + y) * tileHalfH },
        [isRealMap, tileW, tileH, tileHalfW, tileHalfH, freeOriginX, freeOriginY]
    );

    // Réglages actifs — pastille du panneau « Options » : quand le panneau est replié, on doit
    // continuer à voir QUE quelque chose est actif (boss libre, placements de départ, alliés…).
    const activeOptionCount = [
        showStartCells,
        allowFreeCasterMove && freeCasterMove,
        !hideAllies && allies.length > 0,
        enemiesEnabled && enemies.length > 0,
        showDamage,
    ].filter(Boolean).length;

    // Dégâts du sort affiché : jets **réels** du grade, par élément (données calculées par le
    // serveur ou repli textuel) + distance de poussée quand le sort pousse.
    const damageInfo = useMemo(
        () => damageLinesFromEffects(
            currentSpell?.effectDetails ?? (currentSpell as any)?.unityEffects ?? (currentSpell as any)?.effects,
            // Une ligne PAR COUP (comme l'infobulle du jeu) : les sorts à deux jets ne sont plus
            // affichés comme une seule valeur additionnée (mesure du 23/10/2026).
            { keepHits: true },
        ),
        [currentSpell]
    );
    const damageTotal = useMemo(() => totalDamageRange(damageInfo.lines), [damageInfo.lines]);

    /**
     * **Prévisu par cible** — source **unique** des badges posés sur la grille ET du panneau de
     * prévisu. Cibles = les **entités présentes dans la zone** : les alliés (les Fécas des
     * simulations de monstre) et les ennemis, ou les poutchs d'une fiche stuff. **Une case vide
     * n'est jamais une cible** : rien ne s'affiche dessus (retour user 22/09/2026, verbatim :
     * « une case vide visée ne doit rien afficher, on vise les fécas (simu monstres) et les poutchs
     * (simu stuff) »).
     *
     * Pour chaque cible on applique la **dégressivité du jeu** (règle 3.6 : `−step%` par case
     * d'éloignement, plafonnée à `maxApplyCount` applications — voir `dofus-zone-damage`),
     * l'éloignement étant mesuré depuis la **case visée** (`zoneAnchor` — l'origine de la zone,
     * pas forcément son centre), puis les **dommages subis** éventuels (boosts/malus de cible,
     * `damageTakenMultiplier`). Un personnage à 5 cases de la visée affiche ce qu'il encaisse
     * vraiment, jet normal ET jet critique quand le sort en publie un.
     */
    const damageTargets = useMemo(() => {
        if (!showDamage || !zonePreview || !zoneAnchor || damageInfo.lines.length === 0) return [];
        // Repère LISIBLE de chaque cible — le jeu nomme ses cibles dans son infobulle, nous aussi.
        // 🔁 22/09/2026 : « on voit rien au degat sur les autres » ⇒ le panneau et les badges disent
        // maintenant QUI encaisse quoi (« Ennemi 2 », « Allié 1 »…), jamais une case anonyme.
        const labels = new Map<string, string>();
        if (!hideAllies) {
            for (const ally of allies) {
                if (zonePreview.has(`${ally.x},${ally.y}`)) {
                    labels.set(
                        `${ally.x},${ally.y}`,
                        simT.damageTargetAlly.replace("{index}", String(allies.indexOf(ally) + 1))
                    );
                }
            }
        }
        if (enemiesEnabled) {
            for (const enemy of enemies) {
                if (zonePreview.has(`${enemy.x},${enemy.y}`)) {
                    labels.set(
                        `${enemy.x},${enemy.y}`,
                        simT.damageTargetEnemy.replace("{index}", String(enemies.indexOf(enemy) + 1))
                    );
                }
            }
        }
        return [...labels.entries()].map(([key, label]) => {
            const [x, y] = key.split(",").map(Number);
            const offset = zoneOffsetBetween(zoneAnchor, { x, y }, isRealMap);
            return {
                key,
                label,
                x,
                y,
                offset,
                falloff: zoneFalloffPercent(offset, damageInfo.lines[0]?.decrease ?? null),
                lines: applyDamageTakenToLines(zoneLinesAtOffset(damageInfo.lines, offset), damageTakenMultiplier),
                total: applyDamageTakenToTotal(zoneTotalAtOffset(damageInfo.lines, offset), damageTakenMultiplier),
                // Effets positionnels de CETTE cible — mêmes calculs que les flèches du plateau
                // (distance réellement parcourue, effet bloqué par un obstacle/bord).
                effects: (() => {
                    const enemyIndex = enemies.findIndex((e) => e.x === x && e.y === y);
                    const fromEnemy = enemyIndex >= 0 ? effectPreviews.get("enemy-" + enemyIndex) : undefined;
                    const fromAlly = enemyIndex < 0
                        ? (() => {
                              const allyIndex = allies.findIndex((a) => a.x === x && a.y === y);
                              return allyIndex >= 0 ? effectPreviews.get("ally-" + allyIndex) : undefined;
                          })()
                        : undefined;
                    return (fromEnemy ?? fromAlly ?? []).map((r) => ({
                        kind: r.kind,
                        cases: r.actualCases,
                        blocked: r.blocked,
                    }));
                })(),
            };
        });
    }, [showDamage, zonePreview, zoneAnchor, damageInfo.lines, allies, enemies, enemiesEnabled, hideAllies, isRealMap, damageTakenMultiplier, simT, effectPreviews]);

    /** Dégâts **réellement** infligés sur toute la zone (somme des cibles, dégressivité comprise). */
    const damageZoneTotal = useMemo(
        () =>
            damageTargets.reduce(
                (acc, target) => ({
                    min: acc.min + target.total.min,
                    max: acc.max + target.total.max,
                    critMin:
                        target.total.critMin !== null && acc.critMin !== null
                            ? acc.critMin + target.total.critMin
                            : null,
                    critMax:
                        target.total.critMax !== null && acc.critMax !== null
                            ? acc.critMax + target.total.critMax
                            : null,
                }),
                { min: 0, max: 0, critMin: 0, critMax: 0 } as {
                    min: number;
                    max: number;
                    critMin: number | null;
                    critMax: number | null;
                }
            ),
        [damageTargets]
    );

    /** Total du sort **sans dégressivité** (la cible est sur la case visée), dommages subis compris. */
    const damageFullTotal = useMemo(() => {
        const crit = totalCritRange(damageInfo.lines);
        return applyDamageTakenToTotal(
            { ...damageTotal, critMin: crit?.min ?? null, critMax: crit?.max ?? null },
            damageTakenMultiplier
        );
    }, [damageTotal, damageInfo.lines, damageTakenMultiplier]);

    /** `% Dommages subis` cumulés, tel qu'affiché par le panneau de prévisu (0 = aucun). */
    const damageTakenPercent = useMemo(
        () => damageTakenPercentFromFactor(damageTakenMultiplier),
        [damageTakenMultiplier]
    );

    /**
     * Interrupteur « Dégâts estimés » — **source unique**, monté dans la barre d'outils des DEUX
     * modes (vue de jeu compacte = icône + total ; page = vrai interrupteur libellé).
     *
     * 🔁 22/09/2026 (retour user « toggle degat estimé de 0 ») : il n'est plus enterré dans le
     * panneau « Options » replié — la prévisu est **allumée par défaut** et son état se lit d'un
     * coup d'œil (pastille + total du sort au grade courant).
     *
     * `board` = palette du plateau (vue de jeu) : des jetons de thème y feraient une tache claire
     * dès que le thème clair est actif.
     */
    const damageToggle = (board: boolean) => {
        const unavailable = damageInfo.lines.length === 0;
        const active = showDamage && !unavailable;
        const totalLabel = unavailable ? simT.damageUnavailable : formatDamageRange(damageTotal.min, damageTotal.max);
        const title = unavailable ? simT.damageUnavailable : simT.damageToggleTitle;

        // Vue de jeu (overlay PiP) : la place est comptée ⇒ icône + total, rien de plus.
        if (compact) {
            return (
                <button
                    type="button"
                    onClick={() => setShowDamage((v) => !v)}
                    aria-pressed={showDamage}
                    disabled={unavailable}
                    aria-label={simT.damageToggle}
                    title={title}
                    className={cn(
                        "inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-medium tabular-nums transition-colors",
                        unavailable
                            ? "cursor-not-allowed border-border/40 bg-surface/30 text-muted-foreground/40"
                            : active
                                ? "cursor-pointer border-foreground/30 bg-foreground/10 text-foreground font-semibold"
                                : "cursor-pointer border-border bg-surface text-muted-foreground hover:text-foreground hover:bg-elevated"
                    )}
                >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src="/assets/dofus/stats/dommages.png" alt="" className="h-3 w-3 object-contain shrink-0 opacity-70" />
                    <span>{unavailable ? "Dégâts : —" : totalLabel}</span>
                </button>
            );
        }

        return (
            <button
                type="button"
                onClick={() => setShowDamage((v) => !v)}
                aria-pressed={showDamage}
                disabled={unavailable}
                title={title}
                className={cn(
                    "inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition-all",
                    unavailable
                        ? cn(
                              "cursor-not-allowed",
                              board
                                  ? "border-white/10 bg-white/[0.03] text-zinc-500"
                                  : "border-border bg-surface text-muted-foreground/50"
                          )
                        : active
                            ? cn(
                                  "cursor-pointer",
                                  board
                                      ? "border-warning/40 bg-warning/15 text-white"
                                      : "border-accent/40 bg-accent/10 text-foreground"
                              )
                            : cn(
                                  "cursor-pointer",
                                  board
                                      ? "border-white/15 bg-white/[0.04] text-zinc-300 hover:text-white"
                                      : "border-border bg-surface text-muted-foreground hover:bg-elevated hover:text-foreground"
                              )
                )}
            >
                {/* Vrai interrupteur : l'état se lit sans lire le libellé. */}
                <span
                    className={cn(
                        "relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors",
                        active ? (board ? "bg-warning/70" : "bg-accent/60") : board ? "bg-white/15" : "bg-border"
                    )}
                >
                    <span
                        className={cn(
                            "absolute h-3 w-3 rounded-full bg-white shadow-xs transition-all",
                            active ? "left-3.5" : "left-0.5"
                        )}
                    />
                </span>
                <span className="truncate">{simT.damageToggle}</span>
                <span className="shrink-0 font-mono text-[11px] font-black tabular-nums">{totalLabel}</span>
            </button>
        );
    };

    /**
     * **Légende du plateau** — une seule définition, montée soit en overlay du plateau (fiche,
     * landing, fenêtre de jeu PiP), soit dans le **rail** de la modale plein écran (`rail` ⇒ pleine
     * largeur du rail). Le markup n'est jamais recopié.
     */
    const legendPanel = (rail: boolean) => (
        <SimulationTacticalLegend
            variant={rail ? "full" : "board"}
            open={showLegend}
            onToggle={() => setShowLegend((v) => !v)}
            isRealMap={!!mapData}
            showAllies={!hideAllies}
            showEnemies={enemiesEnabled}
            showStarts={showStartCells}
            enemyIconUrl={enemyIconUrl ?? ""}
            className={rail ? "w-full" : undefined}
        />
    );

    /**
     * **Prévisu de dégâts** — un seul jeu de props (les mêmes données que les badges ; le composant
     * ne calcule rien). En plein écran il vit dans le **rail** (`rail` ⇒ pleine largeur, hauteur
     * libre) : c'était le « damage preview à mettre ailleurs » du retour user — il ne flotte plus
     * sur la carte, donc plus aucun chevauchement avec le plateau, les badges ou la légende.
     * En **fenêtre de jeu PiP** il reste **superposé** (borné par le plateau) : il apparaît au
     * **survol** de la case visée — monté dans le flux, il redimensionnerait la carte à chaque
     * survol (la case visée bougerait sous le curseur). La légende, elle, n'a pas ce problème
     * (elle ne change d'état que sur un clic explicite) : elle est donc sortie de l'overlay.
     */
    /**
     * 🎨 **Peinture de cases** (obstacle / trou) — même définition pour le panneau « Options »
     * du plateau sombre (boss) et du panneau thémé (fiche stuff).
     */
    const paintControls = (variant: "board" | "page") => {
        const dim = variant === "board" ? "text-white/45" : "text-muted-foreground";
        const idle = variant === "board"
            ? "border-white/15 text-white/65 hover:text-white hover:border-white/30"
            : "border-border text-muted-foreground hover:text-foreground hover:border-border-strong";
        const active = variant === "board"
            ? "border-amber-400/60 bg-amber-400/15 text-amber-200"
            : "border-warning/50 bg-warning/10 text-warning";
        const paintedCount = countPaintedCells(paintedCells);
        return (
            <div className="space-y-1.5" data-no-drag>
                <p className={cn("text-[9px] font-bold uppercase tracking-wider", dim)}>
                    Peinture — obstacle ou trou
                </p>
                <div className="flex gap-1.5">
                    {(["obstacle", "hole"] as const).map((mode) => (
                        <button
                            key={mode}
                            type="button"
                            aria-pressed={paintMode === mode}
                            onClick={() => setPaintMode((prev) => (prev === mode ? null : mode))}
                            className={cn(
                                "h-8 flex-1 rounded-lg border text-[10px] font-bold transition-colors cursor-pointer",
                                paintMode === mode ? active : idle
                            )}
                        >
                            {mode === "obstacle" ? "Obstacle" : "Trou"}
                        </button>
                    ))}
                    <button
                        type="button"
                        onClick={() => setPaintedCellsByMap((prev) => clearPaintedCells(prev, paintMap))}
                        disabled={paintedCount === 0}
                        className={cn(
                            "h-8 rounded-lg border px-2 text-[10px] font-bold transition-colors cursor-pointer disabled:opacity-40",
                            idle
                        )}
                    >
                        Vider{paintedCount > 0 ? ` (${paintedCount})` : ""}
                    </button>
                </div>
                <p className={cn("text-[9px] leading-snug", dim)}>
                    {paintMode
                        ? "Clique une case pour la peindre (re-clic = effacer). Un mur bloque la ligne de vue, un trou bloque les poussées. Les cases peintes sont cerclées en pointillé."
                        : "Pose des murs ou des trous pour reproduire ta situation réelle — les cases peintes restent visibles (pointillés ambre = mur, blanc = trou)."}
                </p>
            </div>
        );
    };

    const damagePanel = (rail: boolean) =>
        showDamage && damageInfo.lines.length > 0 ? (
            <SimulationDamageHud
                variant="board"
                lines={damageInfo.lines}
                total={damageFullTotal}
                push={damageInfo.push}
                targets={{ count: damageTargets.length, total: damageZoneTotal }}
                damageTakenPercent={damageTakenPercent}
                // Mêmes données que les badges (source unique) : le panneau liste
                // maintenant CHAQUE cible (« on voit rien au degat sur les autres »).
                perTarget={damageTargets}
                spell={
                    currentSpell
                        ? {
                              name: currentSpell.name,
                              // Icône **interne** (proxy du siphon) : jamais de hotlink
                              // DofusDB/Dofensive depuis le navigateur, et aucune icône
                              // étrangère (le proxy résout `iconId`).
                              // Icône **interne** : `sort_<iconId>` DofusDB → proxy du siphon
                              // (l'id du SORT servait d'iconId ⇒ icône d'un autre sort, constat
                              // du 23/10/2026). Repli : chemin déjà interne, puis proxy par id.
                              imageUrl:
                                  internalDofusDbImageUrl(currentSpell.imageUrl ?? null) ??
                                  (currentSpell.imageUrl && currentSpell.imageUrl.startsWith("/")
                                      ? currentSpell.imageUrl
                                      : `/api/assets-dofus/spells/${currentSpell.id}`),
                              apCost: currentSpell.apCost,
                              minRange,
                              maxRange,
                              // Description officielle du sort : le panneau la montre sous le nom.
                              description: currentSpell.description,
                              chargeBased: currentSpell.chargeBased,
                          }
                        : null
                }
                hoveredTargetKey={hoveredDamageTargetKey}
                onHoverTarget={setHoveredDamageTargetKey}
                enemyIconUrl={enemyIconUrl}
                onClose={() => setShowDamage(false)}
                className={rail ? "w-full max-h-none" : undefined}
                spellEffects={spellEffects}
            />
        ) : null;

    /**
     * Bouton **« Plein écran »** — une seule définition, montée dans la **mise en page en ligne**
     * (fiche, landing, onglet stuff) **et** dans l'en-tête de la modale (pour en sortir) : le
     * plateau s'ouvre alors dans la **vraie modale** (`Dialog`, focus piégé, rail des panneaux).
     *
     * 🚫 **Jamais dans la barre compacte** : elle n'existe que dans la fenêtre de jeu PiP
     * (Document PiP ~380×680), où agrandir n'a aucun sens et où le bouton volait une place
     * comptée (retour user 28/09/2026 : « le bouton plein écran n'a pas lieu d'être dans
     * l'overlay »). D'où l'absence de variante : une seule apparence, celle du thème.
     */
    const fullscreenToggle = () => (
        <button
            type="button"
            onClick={() => setFullscreen((v) => !v)}
            aria-pressed={fullscreen}
            title={fullscreen ? simT.fullscreenExit : simT.fullscreenTitle}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-surface px-2 py-1 text-[11px] font-bold text-muted-foreground transition-colors hover:bg-elevated hover:text-foreground"
        >
            {fullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">{fullscreen ? simT.fullscreenExit : simT.fullscreenTitle}</span>
        </button>
    );

    /**
     * Le plateau en **plein écran** occupe la hauteur disponible et borne son propre débordement
     * (même géométrie que la fenêtre de jeu PiP) : c'est ce qui rend le pan/zoom utilisables sans
     * sortir du composant (« obligé de s'échapper pour scroller/zoomer »).
     */
    const fitsViewport = compact || fullscreen;

    /**
     * Source unique du plateau : la MÊME arborescence est rendue en ligne (fiche, landing, PiP) ou
     * dans la boîte `Dialog` du plein écran — l'état (sort, salle, entités, zoom) est conservé.
     */
    // 🔑 Identité du sort simulé : espace d'icône du proxy (`sort_<iconId>`) — le chemin disque
    // 404 tant que le siphon Unity hors ligne n'est pas passé, et son repli `onError` est perdu
    // quand le 404 précède l'hydratation (mesure du 11/10/2026 : icônes KO sur la fiche publique).
    const activeSpellIconSrc = resolveSpellIconUrl(currentSpell?.unityIconId);
    const simSurface = (
        <div className={cn("da-sim", compact ? "flex flex-col h-full space-y-1.5 p-0 bg-transparent border-0 shadow-none min-h-0" : cn("@container space-y-3", !embedded && "da-sim-frame rounded-2xl bg-surface border border-border p-4 sm:p-5 shadow-xs"), fullscreen && "h-full min-h-0 flex flex-col space-y-0 rounded-none border-0 bg-transparent p-0 sm:p-0 shadow-none")}>
            {/* 🎨 Mode peinture ACTIF : bandeau hors du panneau « Options » — le panneau peut être
                replié, le mode ne doit jamais rester actif sans signe visible (un clic peindrait
                au lieu de viser). Un seul clic pour en sortir. */}
            {paintMode && (
                <div
                    data-no-drag
                    className={cn(
                        "flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[11px]",
                        compact
                            ? "border-amber-400/50 bg-amber-400/15 text-amber-200"
                            : "border-warning/40 bg-warning/10 text-warning-foreground"
                    )}
                >
                    <span className="truncate font-semibold">
                        Peinture : {paintMode === "obstacle" ? "obstacle" : "trou"} — clique une case pour la poser
                    </span>
                    <button
                        type="button"
                        onClick={() => setPaintMode(null)}
                        aria-label="Quitter le mode peinture"
                        className="shrink-0 cursor-pointer rounded px-1.5 py-0.5 font-semibold underline-offset-2 hover:underline"
                    >
                        Terminer
                    </button>
                </div>
            )}
            {/* Toolbar Simulation Compacte : Choix du sort & Paramètres de portée */}
            {!compact && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-surface/30 p-2.5">
                    {/* Identité du sort simulé */}
                    <div className="flex min-w-0 shrink items-center gap-2.5 rounded-lg bg-surface/40 px-3 py-1.5">
                        {activeSpellIconSrc ? (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img
                                src={activeSpellIconSrc}
                                alt=""
                                className="h-7 w-7 shrink-0 rounded-[4px] object-contain"
                                onError={(e) => {
                                    if (currentSpell?.imageUrl) {
                                        (e.target as HTMLImageElement).src = `/api/assets-dofus/spells/${currentSpell.id}?url=${encodeURIComponent(currentSpell.imageUrl)}`;
                                    } else {
                                        (e.target as HTMLImageElement).style.display = "none";
                                    }
                                }}
                            />
                        ) : currentSpell?.imageUrl ? (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img
                                src={currentSpell.imageUrl}
                                alt=""
                                className="h-7 w-7 shrink-0 rounded-[4px] object-contain"
                                onError={(e) => {
                                    const el = e.target as HTMLImageElement;
                                    if (!el.dataset.fb && currentSpell.imageUrl) {
                                        el.dataset.fb = "1";
                                        el.src = `/api/assets-dofus/spells/${currentSpell.id}?url=${encodeURIComponent(currentSpell.imageUrl)}`;
                                    } else {
                                        el.style.display = "none";
                                    }
                                }}
                            />
                        ) : (
                            <Zap className="h-5 w-5 shrink-0 opacity-70" />
                        )}

                        <div className="flex min-w-0 flex-col">
                            <span className="text-[9px] font-bold uppercase tracking-wider text-muted-foreground/80">
                                {simT.simulatedSpell}
                            </span>
                            <SimulationSpellPicker
                                variant="page"
                                showTriggerIcon={false}
                                className="max-w-[17rem]"
                                spells={spells}
                                activeSpellId={currentSpell?.id ?? null}
                                onSelect={(spell) => {
                                    const found = spells.find((s) => s.id === spell.id);
                                    if (found) selectSpell(found);
                                }}
                                aria-label={simT.selectSpell}
                            />
                        </div>

                        {currentSpell && (
                            <div className="flex shrink-0 items-center gap-2 pl-2 border-l border-border/50">
                                <span className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-foreground/90">
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img src="/assets/dofus/stats/pa.png" alt="PA" className="h-3.5 w-3.5 object-contain" />
                                    {currentSpell.apCost || 0}
                                </span>
                                <span className="text-muted-foreground/30">·</span>
                                <span className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-foreground/90">
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img src="/assets/dofus/stats/po.png" alt="PO" className="h-3.5 w-3.5 object-contain" />
                                    {minRange === maxRange ? `${maxRange}` : `${minRange}-${maxRange}`}
                                </span>
                                {!castTestLos && (
                                    <span className="rounded-md bg-background/70 px-1.5 py-0.5 text-[10px] font-medium text-foreground">
                                        {simT.noLos}
                                    </span>
                                )}
                                {currentSpell.zone && currentSpell.zone.shape !== "Inconnue" && (
                                    <span className="rounded-md bg-background/70 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                                        {simT.zoneShape.replace("{shape}", currentSpell.zone.shape)}
                                    </span>
                                )}
                            </div>
                        )}
                    </div>

                    <button
                        type="button"
                        onClick={recenter}
                        className="inline-flex items-center gap-1 text-xs font-bold text-muted-foreground hover:text-foreground bg-surface border border-border px-2.5 py-1.5 rounded-lg transition-colors shadow-2xs shrink-0 cursor-pointer"
                    >
                        <RotateCcw className="w-3.5 h-3.5" /> {simT.recenter}
                    </button>
                </div>
            )}

            {/* SIMULATION TACTIQUE — le chrome (toolbar, bandeau, légende) est fixe ;
                seule la zone viewport ci-dessous reçoit le pan/zoom.

                🔁 22/09/2026 (retour user : « j'en ai par dessus la tête, tout se marche dessus »)
                — en mise en page EN LIGNE (fiche / landing) le plateau et un **rail latéral** sont
                posés côte à côte : la prévisu de dégâts et la légende ne sont plus SUR la carte.
                Le rail passe sous le plateau sur écran étroit, jamais par-dessus.

                🐛 17/11/2026 (retour user : « le simulateur non responsive qui sort à droite ») :
                `2xl:flex-row` interroge la **fenêtre**, alors que le composant vit dans une colonne
                de ~700 px sur la fiche avis (même sur un écran ≥ 1536 px) : le rail de 384 px
                écrasait le plateau. Le seuil est désormais celui du **conteneur** (`@container`
                sur la surface + `@5xl` = 64 rem), donc le plateau passe sous le rail dès que
                SA largeur ne suffit plus — quel que soit l'écran. */}
            <div
                className={cn(
                    "flex min-w-0 flex-col gap-3 @5xl:flex-row @5xl:items-start",
                    fitsViewport && "min-h-0 flex-1"
                )}
            >
            <div className={cn("min-w-0 flex-1", fitsViewport && "flex min-h-0 flex-col")}>
            <div
                className={cn(
                    "relative rounded-xl bg-[#161614] border border-white/10 flex flex-col items-center select-none shadow-inner",
                    fitsViewport
                        ? "p-1.5 flex-1 min-h-0 justify-start overflow-hidden [scrollbar-width:thin] [scrollbar-color:rgba(255,255,255,0.15)_transparent]"
                        : "p-2 sm:p-4 justify-center overflow-x-auto",
                    isDragging ? "cursor-grabbing" : "cursor-grab"
                )}
            >
                {/* Mode compact : barre d'outils épurée en 2 lignes (sticky en haut) */}
                {compact ? (
                    <div className="w-full space-y-1.5 mb-1.5 px-1 relative z-40 shrink-0 bg-[#161614] pb-1.5 border-b border-white/5" data-no-drag>
                        {/* Ligne 1 : Choix du Sort + Choix de la Salle */}
                        <div className="flex items-center gap-1.5 w-full">
                            {/* Sélecteur de sort partagé (`SimulationSpellPicker`, variante
                                « plateau ») : le même composant que le mode fiche — une seule
                                source, donc plus de menu recopié ni de sorts utilitaires. */}
                            <SimulationSpellPicker
                                variant="board"
                                className="flex-1"
                                spells={spells}
                                activeSpellId={currentSpell?.id ?? null}
                                onSelect={(spell) => {
                                    const found = spells.find((s) => s.id === spell.id);
                                    if (found) selectSpell(found);
                                }}
                                aria-label={simT.selectSpell}
                            />

                            {/* Sélecteur de salle / map stylé */}
                            {shownMaps.length > 0 && (
                                <div ref={mapMenuRef} className="relative flex-1 min-w-0">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setIsMapMenuOpen((prev) => !prev);
                                        }}
                                        className={cn(
                                            "w-full flex items-center justify-between gap-1.5 bg-zinc-900/95 border rounded-lg px-2 py-1 text-[11px] font-medium transition-all",
                                            isMapMenuOpen
                                                ? "border-white/20 bg-white/[0.08] text-white"
                                                : "border-white/10 hover:border-white/20 text-zinc-300 hover:text-white hover:bg-zinc-800"
                                        )}
                                        title={currentMapName}
                                    >
                                        <div className="flex items-center gap-1.5 min-w-0 truncate">
                                            {selectedMapId === "empty" ? (
                                                <Grid className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                                            ) : (
                                                <MapIcon className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                                            )}
                                            <span className="truncate">{currentMapName}</span>
                                        </div>
                                        <ChevronDown
                                            className={cn(
                                                "w-3 h-3 text-zinc-400 transition-transform duration-200 shrink-0",
                                                isMapMenuOpen && "rotate-180 text-white/70"
                                            )}
                                        />
                                    </button>

                                    {isMapMenuOpen && (
                                        <div className="absolute right-0 top-full mt-1 w-64 max-h-56 overflow-y-auto rounded-xl bg-[#121218]/95 backdrop-blur-md border border-white/15 shadow-2xl p-1 z-50 animate-in fade-in zoom-in-95 duration-100 [scrollbar-width:thin] [scrollbar-color:rgba(255,255,255,0.2)_transparent]">
                                            <div className="px-2 py-1 text-[9px] font-bold text-white/40 uppercase tracking-wider">
                                                Salles du Donjon
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setSelectedMapId("empty");
                                                    setIsMapMenuOpen(false);
                                                }}
                                                className={cn(
                                                    "w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-[11px] text-left transition-colors",
                                                    selectedMapId === "empty"
                                                        ? "bg-white/[0.10] text-white"
                                                        : "text-zinc-300 hover:text-white hover:bg-white/[0.06]"
                                                )}
                                            >
                                                <div className="flex items-center gap-2 min-w-0">
                                                    <Grid className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                                                    <span className="truncate">{simT.emptyMapGrid}</span>
                                                </div>
                                                {selectedMapId === "empty" && <Check className="w-3 h-3 text-zinc-400 shrink-0" />}
                                            </button>

                                            {shownMaps.map((m) => {
                                                const isSelected = selectedMapId === m.id;
                                                return (
                                                    <button
                                                        key={m.id}
                                                        type="button"
                                                        onClick={() => {
                                                            setSelectedMapId(m.id);
                                                            setIsMapMenuOpen(false);
                                                        }}
                                                        className={cn(
                                                            "w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-[11px] text-left transition-colors mt-0.5",
                                                            isSelected
                                                                ? "bg-white/[0.10] text-white"
                                                                : "text-zinc-300 hover:text-white hover:bg-white/[0.06]"
                                                        )}
                                                    >
                                                        <div className="flex items-center gap-2 min-w-0 flex-1">
                                                            {m.isBoss ? (
                                                                <Swords className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                                                            ) : (
                                                                <MapIcon className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                                                            )}
                                                            <span className="truncate" title={m.name}>{m.name}</span>
                                                        </div>
                                                        {m.isBoss && (
                                                            <span className="text-[8px] px-1.5 py-0.2 rounded bg-white/[0.10] text-white/80 shrink-0">
                                                                Boss
                                                            </span>
                                                        )}
                                                        {m.fromClient && (
                                                            <span
                                                                // eslint-disable-next-line sigil/no-hardcoded-colors -- badge « Client jeu » : même palette imposée que le plateau (cf. fond #050505)
                                                                className="text-[8px] px-1.5 py-0.2 rounded-full border border-white/20 text-white/85 shrink-0"
                                                                title={m.name}
                                                            >
                                                                {simT.mapSourceClient}
                                                            </span>
                                                        )}
                                                        {isSelected && <Check className="w-3 h-3 text-zinc-400 shrink-0" />}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>
                            )}
                            {mapLoading && <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-400 shrink-0" />}
                        </div>

                        {/* Ligne 2 : Zoom + Options + Recentrer. Tout le secondaire (placement,
                            butin, toggles) vit dans le panneau « Options » replié. */}
                        <div className="relative flex items-center justify-between gap-1 flex-wrap text-[10px]">
                            {/* Zoom controls — trois cibles de MÊME taille (deslop 23/10/2026) :
                                plus de `font-black`, plus de cibles inégales entre −, %, Fit. */}
                            <div className="inline-flex h-6 items-center gap-0.5 rounded-md border border-white/10 bg-zinc-900 p-0.5">
                                <button
                                    type="button"
                                    onClick={() => setZoom((z) => Math.max(ZOOM_MIN, Number((z - 0.2).toFixed(2))))}
                                    aria-label="Zoom arrière"
                                    title="Zoom arrière"
                                    className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded text-[11px] font-semibold leading-none text-zinc-400 transition-colors hover:bg-white/10 hover:text-white"
                                >
                                    −
                                </button>
                                <span className="min-w-[2.25rem] text-center text-[9px] font-semibold tabular-nums text-zinc-300">{Math.round(zoom * 100)}%</span>
                                <button
                                    type="button"
                                    onClick={() => setZoom((z) => Math.min(ZOOM_MAX, Number((z + 0.2).toFixed(2))))}
                                    aria-label="Zoom avant"
                                    title="Zoom avant"
                                    className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded text-[11px] font-semibold leading-none text-zinc-400 transition-colors hover:bg-white/10 hover:text-white"
                                >
                                    +
                                </button>
                                <span className="mx-0.5 h-3.5 w-px bg-white/10" aria-hidden="true" />
                                <button
                                    type="button"
                                    onClick={() => { setZoom(0.6); setPan({ x: 0, y: 0 }); }}
                                    title="Ajuster et recentrer"
                                    className="inline-flex h-5 cursor-pointer items-center rounded px-1.5 text-[9px] font-semibold uppercase tracking-wide text-white/70 transition-colors hover:bg-white/10 hover:text-white"
                                >
                                    Fit
                                </button>
                            </div>

                            {/* « Dégâts estimés » : interrupteur VISIBLE (retour user « toggle degat
                                estimé de 0 ») — plus besoin de déplier « Options » pour l'allumer. */}
                            {damageToggle(true)}

                            {/* 🚫 **Pas de « Plein écran » dans cette barre** : elle n'est montée que
                                dans la fenêtre de jeu PiP (`compact`, ~380×680 px) — y ouvrir la
                                modale plein écran n'a pas de sens et le bouton y volait une place
                                comptée (retour user 28/09/2026). Le bouton reste dans la mise en page
                                EN LIGNE, seule à pouvoir s'agrandir. */}

                            {/* Rangement : une seule rangée visible. Le reste est derrière ce
                                bouton — avec une pastille du nombre de réglages actifs pour ne
                                rien perdre de vue quand le panneau est replié. */}
                            <div className="flex items-center gap-1">
                                <button
                                    type="button"
                                    onClick={() => setShowOptions((v) => !v)}
                                    aria-expanded={showOptions}
                                    title={simT.optionsTitle}
                                    className={cn(
                                        "inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold transition-colors",
                                        showOptions ? "bg-white/[0.12] border-white/25 text-white" : "bg-zinc-900 border-white/10 text-zinc-400 hover:text-white"
                                    )}
                                >
                                    <SlidersHorizontal className="w-3 h-3" />
                                    {simT.options}
                                    {activeOptionCount > 0 && (
                                        <span className="rounded-full bg-warning/25 px-1 text-[9px] font-bold tabular-nums text-warning">
                                            {activeOptionCount}
                                        </span>
                                    )}
                                </button>
                                <button
                                    type="button"
                                    onClick={recenter}
                                    className="p-1 rounded-md bg-zinc-900 border border-white/10 text-zinc-400 hover:text-white"
                                    title="Recentrer le boss"
                                >
                                    <RotateCcw className="w-3 h-3" />
                                </button>
                            </div>

                            {showOptions && (
                                <div
                                    data-no-drag
                                    className="absolute right-0 top-full z-50 mt-1.5 w-[18rem] space-y-1.5 overflow-y-auto rounded-xl border border-white/15 bg-[#121218]/97 p-2 shadow-2xl backdrop-blur-md [scrollbar-width:thin]"
                                    style={{ maxHeight: "min(60vh, 22rem)" }}
                                >
                                    <div className="flex items-center justify-between gap-2">
                                        <p className="text-[9px] font-black uppercase tracking-[0.14em] text-white/40">
                                            {simT.optionsTitle}
                                        </p>
                                        <button
                                            type="button"
                                            onClick={() => setShowOptions(false)}
                                            aria-label={simT.optionsClose}
                                            className="cursor-pointer p-0.5 text-zinc-400 transition-colors hover:text-white"
                                        >
                                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                                        </button>
                                    </div>

                            {/* 🎨 Peinture : murs / trous posés à la volée (lignes de vue, poussées). */}
                            {paintControls("board")}

                            {/* Sections NOMMÉES : le panneau ne propose plus une liste à plat —
                                on lit une section avant de la régler (retour user « composant
                                ultra optimisé ui ux »). */}
                            <p className="pt-0.5 text-[9px] font-black uppercase tracking-[0.14em] text-white/35">
                                {simT.optionsSectionPlacement}
                            </p>

                            {/* Placement & Butin : libellés COMPLETS (fini les « P1 » / « B4 »
                                illisibles) et contrôles alignés sur la palette du plateau. */}
                            {mapData && (
                                <div className="space-y-1.5">
                                    {totalPlacements > 1 && (
                                        <label className="flex items-center justify-between gap-2 text-[10px] font-bold text-zinc-400">
                                            {simT.placement}
                                            <select
                                                value={placementIndex}
                                                onChange={(e) => {
                                                    const nextIdx = Number(e.target.value);
                                                    setPlacementIndex(nextIdx);
                                                    setShowStartCells(true);
                                                    applyStartCells(mapData, true, nextIdx);
                                                }}
                                                className="cursor-pointer rounded-md border border-white/10 bg-zinc-900 px-1.5 py-0.5 text-[10px] font-black text-zinc-200 focus:outline-none"
                                            >
                                                {Array.from({ length: totalPlacements }).map((_, i) => (
                                                    <option key={i + 1} value={i + 1}>
                                                        {i + 1} / {totalPlacements}
                                                    </option>
                                                ))}
                                            </select>
                                        </label>
                                    )}

                                    <p className="pt-0.5 text-[9px] font-black uppercase tracking-[0.14em] text-white/35">
                                        {simT.optionsSectionLoot}
                                    </p>

                                    <label className="flex items-center justify-between gap-2 text-[10px] font-bold text-zinc-400">
                                        {simT.loot}
                                        <select
                                            value={lootCount}
                                            onChange={(e) => {
                                                const nextLoot = Number(e.target.value);
                                                setLootCount(nextLoot);
                                                setShowStartCells(true);
                                                applyStartCells(mapData, true, placementIndex);
                                            }}
                                            className="cursor-pointer rounded-md border border-white/10 bg-zinc-900 px-1.5 py-0.5 text-[10px] font-black text-info focus:outline-none"
                                        >
                                            {[4, 5, 6, 7, 8].map((b) => (
                                                <option key={b} value={b}>
                                                    {simT.lootOption.replace(/\{count\}/g, String(b))}
                                                </option>
                                            ))}
                                        </select>
                                    </label>
                                </div>
                            )}

                            {/* Personnages & plateau : mêmes réglages que la fiche stuff, en icônes. */}
                            <p className="pt-0.5 text-[9px] font-black uppercase tracking-[0.14em] text-white/35">
                                {simT.optionsSectionBoard}
                            </p>

                            {/* Actions rapides icônes */}
                            <div className="inline-flex items-center gap-1">
                                {!hideAllies && (
                                    <button
                                        type="button"
                                        onClick={() => { setPlacingAlly((v) => !v); setSelectedAlly(null); }}
                                        className={cn(
                                            "px-1.5 py-0.5 rounded-md border text-[10px] font-semibold transition-colors flex items-center gap-1",
                                            placingAlly ? "bg-sky-500/20 border-sky-400 text-sky-300" : "bg-zinc-900 border-white/10 text-zinc-400 hover:text-white"
                                        )}
                                        title="Placer des alliés"
                                    >
                                        <Users className="w-3 h-3" />
                                        <span>{allies.length}</span>
                                    </button>
                                )}
                                {enemiesEnabled && (
                                    <button
                                        type="button"
                                        onClick={() => { setPlacingEnemy((v) => !v); setSelectedEnemy(null); }}
                                        className={cn(
                                            "px-1.5 py-0.5 rounded-md border text-[10px] font-semibold transition-colors flex items-center gap-1",
                                            placingEnemy ? "bg-red-500/20 border-red-400 text-red-300" : "bg-zinc-900 border-white/10 text-zinc-400 hover:text-white"
                                        )}
                                        title={`Placer des ennemis (max ${MAX_ENEMIES})`}
                                    >
                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                        <img src={enemyIconUrl} alt="" className="w-3 h-3 object-contain" loading="lazy" />
                                        <span>{enemies.length}</span>
                                    </button>
                                )}

                                {mapData && (
                                    <button
                                        type="button"
                                        onClick={toggleStartCells}
                                        className={cn(
                                            "px-1.5 py-0.5 rounded-md border text-[10px] font-semibold transition-colors",
                                            showStartCells ? "bg-white/[0.12] border-white/25 text-white" : "bg-zinc-900 border-white/10 text-zinc-400 hover:text-white"
                                        )}
                                        title="Placements de départ : pose le boss, les monstres et les alliés sur leurs cases réelles"
                                    >
                                        <MapIcon className="w-3 h-3" />
                                    </button>
                                )}

                                {allowFreeCasterMove && (
                                    <button
                                        type="button"
                                        onClick={() => setFreeCasterMove((v) => !v)}
                                        className={cn(
                                            "px-1.5 py-0.5 rounded-md border text-[10px] font-semibold transition-colors",
                                            freeCasterMove ? "bg-warning/30 border-warning/60 text-warning" : "bg-zinc-900 border-white/10 text-zinc-400 hover:text-white"
                                        )}
                                        title={freeCasterMove ? "Boss libre : cliquez une case pour le déplacer (actif)" : "Boss libre : cliquez une case pour le déplacer"}
                                    >
                                        <Move className="w-3 h-3" />
                                    </button>
                                )}
                            </div>
                                </div>
                            )}
                        </div>
                    </div>
                ) : (
                    /* Mode complet standard */
                    <>
                        <div className="w-full flex items-center justify-between text-xs text-zinc-400 mb-2 px-2">
                            <span className="font-bold text-zinc-300">
                                {simT.entity} <strong className="text-zinc-300">{bossName}</strong>
                            </span>
                            <span className="text-zinc-500">
                                {simT.map} <strong className="text-zinc-400">{mapData ? mapData.name : simT.tacticalMapName}</strong>
                                {mapData?.coordinates ? ` · ${mapData.coordinates.x}, ${mapData.coordinates.y}` : ""} · {simT.cellsCovered.replace("{count}", String(reachableCount))}
                            </span>
                        </div>

                        {/* Sélecteur de map (salles du donjon) — z-40 : le menu déroulant
                            doit passer AU-DESSUS des barres d'outils suivantes (z-10/z-30),
                            sinon la barre « Ordre d'apparition » masque la liste des salles. */}
                        {shownMaps.length > 0 && (
                            <div className="w-full flex flex-wrap items-center gap-2 mb-2 px-2 relative z-40">
                                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-zinc-400">
                                    <MapIcon className="w-3.5 h-3.5 text-zinc-300" /> {simT.room}
                                </span>
                                <div ref={mapMenuRef} className="relative min-w-[240px] max-w-[360px]">
                                    <button
                                        type="button"
                                        onClick={() => setIsMapMenuOpen((prev) => !prev)}
                                        className={cn(
                                            "w-full flex items-center justify-between gap-2 bg-zinc-900/90 border rounded-lg px-2.5 py-1.5 text-xs font-bold transition-all cursor-pointer",
                                            isMapMenuOpen
                                                ? "border-white/20 bg-white/[0.08] text-white"
                                                : "border-white/10 hover:border-white/20 text-zinc-200 hover:bg-zinc-800"
                                        )}
                                        title={currentMapName}
                                    >
                                        <div className="flex items-center gap-2 min-w-0 truncate">
                                            {selectedMapId === "empty" ? (
                                                <Grid className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                                            ) : (
                                                <MapIcon className="w-3.5 h-3.5 text-zinc-300 shrink-0" />
                                            )}
                                            <span className="truncate">{selectedMapId === "empty" ? simT.emptyMap : currentMapName}</span>
                                        </div>
                                        <ChevronDown className={cn("w-3.5 h-3.5 text-zinc-400 transition-transform duration-200 shrink-0", isMapMenuOpen && "rotate-180 text-zinc-300")} />
                                    </button>

                                    {isMapMenuOpen && (
                                        <div className="absolute left-0 top-full mt-1 w-full max-h-60 overflow-y-auto rounded-xl bg-[#121218]/95 backdrop-blur-md border border-white/15 shadow-2xl p-1 z-50 animate-in fade-in zoom-in-95 duration-100 [scrollbar-width:thin] [scrollbar-color:rgba(255,255,255,0.2)_transparent]">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setSelectedMapId("empty");
                                                    setIsMapMenuOpen(false);
                                                }}
                                                className={cn(
                                                    "w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs text-left transition-colors cursor-pointer",
                                                    selectedMapId === "empty"
                                                        ? "bg-white/[0.10] text-white"
                                                        : "text-zinc-300 hover:text-white hover:bg-white/[0.06]"
                                                )}
                                            >
                                                <div className="flex items-center gap-2 min-w-0">
                                                    <Grid className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                                                    <span>{simT.emptyMap}</span>
                                                </div>
                                                {selectedMapId === "empty" && <Check className="w-3.5 h-3.5 text-zinc-300 shrink-0" />}
                                            </button>
                                            {shownMaps.map((m) => {
                                                const isSelected = selectedMapId === m.id;
                                                return (
                                                    <button
                                                        key={m.id}
                                                        type="button"
                                                        onClick={() => {
                                                            setSelectedMapId(m.id);
                                                            setIsMapMenuOpen(false);
                                                        }}
                                                        className={cn(
                                                            "w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs text-left transition-colors mt-0.5 cursor-pointer",
                                                            isSelected
                                                                ? "bg-white/[0.10] text-white"
                                                                : "text-zinc-300 hover:text-white hover:bg-white/[0.06]"
                                                        )}
                                                    >
                                                        <div className="flex items-center gap-2 min-w-0 flex-1">
                                                            {m.isBoss ? <Swords className="w-3.5 h-3.5 text-zinc-300 shrink-0" /> : <MapIcon className="w-3.5 h-3.5 text-zinc-400 shrink-0" />}
                                                            <span className="truncate" title={m.name}>{m.name}</span>
                                                        </div>
                                                        {m.isBoss && <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-white/[0.10] text-white/85">Boss</span>}
                                                        {m.fromClient && (
                                                            <span
                                                                // eslint-disable-next-line sigil/no-hardcoded-colors -- badge « Client jeu » : même palette imposée que le plateau (cf. fond #050505)
                                                                className="text-[9px] font-bold px-1.5 py-0.5 rounded-full border border-white/20 text-white/85 shrink-0"
                                                                title={m.name}
                                                            >
                                                                {simT.mapSourceClient}
                                                            </span>
                                                        )}
                                                        {isSelected && <Check className="w-3.5 h-3.5 text-zinc-300 shrink-0" />}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>
                                {mapLoading && <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-300" />}
                                {mapError && <span className="text-[11px] text-red-400">{mapError}</span>}
                            </div>
                        )}

                        <div className="w-full flex flex-wrap items-center gap-2 mb-2 px-2 relative z-10">
                            <div className="inline-flex items-center gap-1 bg-surface border border-border rounded-lg p-0.5">
                                <button type="button" onClick={() => setZoom((z) => Math.max(ZOOM_MIN, Number((z - 0.2).toFixed(2))))} className="px-2 py-1 rounded-md text-xs font-black text-muted-foreground hover:text-foreground hover:bg-elevated transition-all cursor-pointer" title={locale === "en" ? "Zoom out" : "Zoom arrière"}>−</button>
                                <span className="text-[10px] font-bold text-muted-foreground px-1 tabular-nums w-9 text-center">{Math.round(zoom * 100)}%</span>
                                <button type="button" onClick={() => setZoom((z) => Math.min(ZOOM_MAX, Number((z + 0.2).toFixed(2))))} className="px-2 py-1 rounded-md text-xs font-black text-muted-foreground hover:text-foreground hover:bg-elevated transition-all cursor-pointer" title={locale === "en" ? "Zoom in" : "Zoom avant"}>+</button>
                                <button type="button" onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }} className="px-1.5 py-1 rounded-md text-[10px] font-bold text-muted-foreground hover:text-foreground hover:bg-elevated transition-all cursor-pointer" title={locale === "en" ? "1:1 (recenter)" : "1:1 (recentrer)"}>1:1</button>
                            </div>

                            {/* « Dégâts estimés » : interrupteur VISIBLE (retour user « toggle degat
                                estimé de 0 ») — état du vrai switch + total du sort au grade courant. */}
                            {damageToggle(false)}

                            {/* **Plein écran** : la fiche ouvre le plateau dans une vraie modale
                                (pan/zoom dedans, prévisu de dégâts et légende dans un rail).
                                En plein écran, « Réduire » est déjà dans l'en-tête de la modale. */}
                            <span className={fullscreen ? "hidden" : undefined}>{fullscreenToggle()}</span>

                            {/* Rangement : la rangée ne montre plus QUE le zoom et ce bouton.
                                Le reste (alliés, ennemis, placements de départ, boss libre,
                                placement, butin, vider) est derrière, avec une pastille du
                                nombre de réglages actifs. */}
                            <button
                                type="button"
                                onClick={() => setShowOptions((v) => !v)}
                                aria-expanded={showOptions}
                                title={simT.optionsTitle}
                                className={cn(
                                    "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition-all cursor-pointer",
                                    showOptions
                                        ? "border-white/25 bg-white/[0.12] text-white"
                                        : "border-border bg-surface text-muted-foreground hover:bg-elevated hover:text-foreground"
                                )}
                            >
                                <SlidersHorizontal className="h-3.5 w-3.5" />
                                {simT.options}
                                {activeOptionCount > 0 && (
                                    <span className="rounded-full bg-warning/20 px-1.5 text-[10px] font-black tabular-nums text-warning">
                                        {activeOptionCount}
                                    </span>
                                )}
                            </button>

                            {showOptions && (
                                <div
                                    data-no-drag
                                    className={cn(
                                        "mt-1 w-full space-y-2 overflow-y-auto rounded-xl border p-2.5 [scrollbar-width:thin]",
                                        compact
                                            ? "border-border/70 bg-surface/90 backdrop-blur-md"
                                            : "border-border bg-surface/95 backdrop-blur-md"
                                    )}
                                    style={{ maxHeight: "min(40vh, 16rem)" }}
                                >
                                    <div className="flex items-center justify-between gap-2 border-b border-border/50 pb-2">
                                        <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                                            {simT.optionsTitle}
                                        </p>
                                        <button
                                            type="button"
                                            onClick={() => setShowOptions(false)}
                                            aria-label={simT.optionsClose}
                                            className="cursor-pointer p-0.5 text-muted-foreground transition-colors hover:text-foreground"
                                        >
                                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                                        </button>
                                    </div>

                                    {/* 🎨 Peinture : murs / trous posés à la volée (lignes de vue, poussées). */}
                                    {paintControls("page")}

                                    {/* Rangée 1 : Actions & Modes de plateau */}
                                    <div className="flex flex-wrap items-center gap-2">
                                        {!hideAllies && (
                                            <button
                                                type="button"
                                                onClick={() => { setPlacingAlly((v) => !v); setSelectedAlly(null); }}
                                                className={cn(
                                                    "inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-lg border transition-all cursor-pointer",
                                                    placingAlly
                                                        ? "bg-foreground/10 border-foreground/30 text-foreground"
                                                        : "bg-surface border-border text-muted-foreground hover:text-foreground hover:bg-elevated"
                                                )}
                                            >
                                                <Users className="w-3.5 h-3.5" />
                                                {placingAlly ? simT.alliesPlacementHint : `${simT.allies} ${allies.length}/${MAX_ALLIES}`}
                                            </button>
                                        )}
                                        {enemiesEnabled && (
                                            <button
                                                type="button"
                                                onClick={() => { setPlacingEnemy((v) => !v); setSelectedEnemy(null); }}
                                                className={cn(
                                                    "inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-lg border transition-all cursor-pointer",
                                                    placingEnemy
                                                        ? "bg-foreground/10 border-foreground/30 text-foreground"
                                                        : "bg-surface border-border text-muted-foreground hover:text-foreground hover:bg-elevated"
                                                )}
                                            >
                                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                                <img src={enemyIconUrl} alt="" className="w-3.5 h-3.5 object-contain" loading="lazy" />
                                                {placingEnemy ? simT.enemiesPlacementHint : `${simT.enemies} ${enemies.length}/${MAX_ENEMIES}`}
                                            </button>
                                        )}
                                        {mapData && (
                                            <button
                                                type="button"
                                                onClick={toggleStartCells}
                                                className={cn(
                                                    "inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-lg border transition-all cursor-pointer",
                                                    showStartCells
                                                        ? "bg-foreground/10 border-foreground/30 text-foreground"
                                                        : "bg-surface border-border text-muted-foreground hover:text-foreground hover:bg-elevated"
                                                )}
                                                title={simT.startCellsTitle}
                                            >
                                                <MapIcon className="w-3.5 h-3.5" /> {simT.startCells}
                                            </button>
                                        )}
                                        {allowFreeCasterMove && (
                                            <button
                                                type="button"
                                                onClick={() => setFreeCasterMove((v) => !v)}
                                                className={cn(
                                                    "inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-lg border transition-all cursor-pointer",
                                                    freeCasterMove
                                                        ? "bg-warning/20 border-warning/60 text-warning font-bold shadow-sm"
                                                        : "bg-surface border-border text-muted-foreground hover:text-foreground hover:bg-elevated"
                                                )}
                                                title={simT.freeBossTitle}
                                            >
                                                <Move className="w-3.5 h-3.5" /> {freeCasterMove ? simT.freeBossOn : simT.freeBoss}
                                            </button>
                                        )}
                                        {(allies.length > 0 || enemies.length > 0) && (
                                            <button
                                                type="button"
                                                onClick={() => { setAllies([]); setEnemies([]); setSelectedAlly(null); setSelectedEnemy(null); }}
                                                className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground bg-surface border border-border px-2.5 py-1.5 rounded-lg transition-all cursor-pointer ml-auto"
                                            >
                                                <RotateCcw className="w-3 h-3" /> {simT.clear}
                                            </button>
                                        )}
                                    </div>

                                    {/* Rangée 2 : Sélecteurs de configuration de salle */}
                                    {mapData && (
                                        <div className="flex flex-wrap items-center gap-3 pt-1 border-t border-border/40 text-xs">
                                            {totalPlacements > 1 && (
                                                <div className="inline-flex items-center gap-1.5 bg-surface/50 border border-border rounded-lg px-2 py-1">
                                                    <span className="text-[11px] font-medium text-muted-foreground">{simT.placement}</span>
                                                    <select
                                                        value={placementIndex}
                                                        onChange={(e) => {
                                                            const nextIdx = Number(e.target.value);
                                                            setPlacementIndex(nextIdx);
                                                            if (mapData) {
                                                                setShowStartCells(true);
                                                                applyStartCells(mapData, true, nextIdx);
                                                            }
                                                        }}
                                                        className="bg-transparent text-foreground text-xs font-bold focus:outline-none cursor-pointer"
                                                    >
                                                        {Array.from({ length: totalPlacements }).map((_, i) => (
                                                            <option key={i + 1} value={i + 1} className="bg-popover text-foreground">
                                                                {i + 1} / {totalPlacements}
                                                            </option>
                                                        ))}
                                                    </select>
                                                    <button
                                                        type="button"
                                                        onClick={() => setShowRulesModal(true)}
                                                        className="text-muted-foreground hover:text-foreground transition-colors p-0.5 cursor-pointer"
                                                        title={simT.rulesModalTooltip}
                                                    >
                                                        <HelpCircle className="w-3.5 h-3.5" />
                                                    </button>
                                                </div>
                                            )}

                                            <div className="inline-flex items-center gap-1.5 bg-surface/50 border border-border rounded-lg px-2 py-1">
                                                <span className="text-[11px] font-medium text-muted-foreground">{simT.loot}</span>
                                                <select
                                                    value={lootCount}
                                                    onChange={(e) => {
                                                        const nextLoot = Number(e.target.value);
                                                        setLootCount(nextLoot);
                                                        if (mapData) {
                                                            setShowStartCells(true);
                                                            applyStartCells(mapData, true, placementIndex);
                                                        }
                                                    }}
                                                    className="bg-transparent text-foreground text-xs font-bold focus:outline-none cursor-pointer"
                                                >
                                                    {[4, 5, 6, 7, 8].map((b) => (
                                                        <option key={b} value={b} className="bg-popover text-foreground">
                                                            {simT.lootOption.replace(/\{count\}/g, String(b))}
                                                        </option>
                                                    ))}
                                                </select>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    </>
                )}

                {/* Bandeau Composition de la salle */}
                {mapData && showStartCells && monsterPlacements.length > 0 && (
                    <div className="w-full flex flex-wrap items-center gap-1.5 mb-2 px-2 py-1.5 bg-zinc-900/90 border border-white/10 rounded-xl text-[11px] relative z-10 shrink-0">
                        <span className="font-bold text-zinc-300 flex items-center gap-1 shrink-0">
                            <Users className="w-3.5 h-3.5" /> {simT.appearanceOrder.replace("{count}", String(lootCount))}
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                            {monsterPlacements.map((mp) => (
                                <span
                                    key={mp.order}
                                    className={cn(
                                        "inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-bold text-[10px] border",
                                        mp.isBoss
                                            ? "bg-white/[0.12] text-white border-white/25"
                                            : "bg-zinc-800 text-zinc-300 border-white/10"
                                    )}
                                >
                                    <span className={cn(
                                        "w-3.5 h-3.5 rounded-full inline-flex items-center justify-center text-[9px] font-black text-white",
                                        mp.isBoss ? "bg-amber-600" : "bg-blue-600"
                                    )}>
                                        {mp.order}
                                    </span>
                                    {mp.name}
                                </span>
                            ))}
                        </div>
                    </div>
                )}

                {/* Viewport pan/zoom isolé : lui seul bouge, le chrome reste fixe. */}
                <div
                    // ⚠️ Le fond sombre est porté par le CONTENEUR (donc fixe). Avant, il était
                    // dessiné par un `<rect fill="#050505">` À L'INTÉRIEUR du calque transformé :
                    // déplacer la carte déplaçait aussi le fond, d'où l'impression que « le
                    // composant complet » bougeait. Ici, seul le plateau isométrique se déplace.
                    className={cn("relative w-full min-h-0 bg-[#050505]", fitsViewport ? "flex-1 overflow-hidden" : "overflow-x-auto")}
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    onPointerCancel={handlePointerUp}
                    style={{ touchAction: "none" }}
                >
                <div
                    ref={zoomRef}
                    className={cn("flex justify-center relative z-0 w-full shrink-0 select-none", fitsViewport ? "my-auto py-1" : "")}
                    style={{
                        transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
                        transformOrigin: "center center",
                        transition: isDragging ? "none" : "transform 0.15s ease-out",
                        willChange: isDragging ? "transform" : "auto",
                    }}
                >
                <svg
                    viewBox={`${viewX} ${viewY} ${viewW} ${viewH}`}
                    className={cn(
                        "w-full h-auto drop-shadow-2xl",
                        fullscreen && "max-h-full",
                        paintMode && "cursor-crosshair"
                    )}
                    data-paint-mode={paintMode ?? undefined}
                    style={{ minWidth: fitsViewport ? "100%" : "380px" }}
                >
                    {/* Le fond sombre du plateau est porté par le conteneur (cf. ci-dessus) :
                        il ne défile pas avec la carte. */}
                    {mapData ? (
                        /* ── MAP RÉELLE : grille en quinconce Dofus (40×14) ── */
                        (() => {
                            // Palette structurelle V2 (lot C 27/12/2026) : sable chaud + pierre
                            // contrastée + tranche de dalle pour lire le relief isométrique.
                            const C = {
                                floor: "#B8AF87",
                                floorMuted: "#A89F79",
                                grid: "rgba(248, 242, 214, 0.18)",
                                slabLeft: "#8D8564",
                                slabRight: "#777052",
                                obsTop: "#6F6B57",
                                obsLeft: "#565243",
                                obsRight: "#403D32",
                                obsStroke: "rgba(255, 246, 214, 0.45)",
                            };
                            const OBST_H = 24;
                            const SLAB_H = 5;
                            const isObs = (cc: number, rr: number) => cellState(cc, rr) === CellState.OBSTACLE;
                            // 🎨 Une case peinte hors du sol d'origine reste RENDUE (sinon la
                            // peinture disparaît sans explication) : elle est simplement traitée
                            // comme un obstacle (mur) ou un trou.
                            const isPaintedCell = (cc: number, rr: number) => !!paintedCells[`${cc},${rr}`];

                            // Cellules non-VOID triées par profondeur isométrique (row + col).
                            const cells: { c: number; r: number; depth: number }[] = [];
                            for (let r = 0; r < gridRows; r++) {
                                for (let c = 0; c < gridCols; c++) {
                                    if (cellState(c, r) === CellState.VOID && !isPaintedCell(c, r)) continue;
                                    cells.push({ c, r, depth: r + c });
                                }
                            }
                            cells.sort((a, b) => a.depth - b.depth || a.r - b.r || a.c - b.c);

                            return [
                                cells.map(({ c, r }) => {
                                const state = cellState(c, r);
                                // HOLE (trou) : case impossible → **rendue** en noir profond (le
                                // `return null` d'avant faisait exactement « je peins, il n'y a rien »).
                                const isHole = state === CellState.HOLE;
                                const obs = state === CellState.OBSTACLE;
                                const key = `${c},${r}`;
                                const isStartAlly = !!startCells?.ally.has(key);
                                const monsterOrder = startCells?.enemy?.get(key);
                                const isStartEnemy = monsterOrder !== undefined;
                                const { sx, sy } = cellToScreen(c, r, tileW, tileH);
                                const isCaster = !obs && !isHole && c === casterPos.x && r === casterPos.y;
                                const isAllyCell = !obs && !isHole && !hideAllies && allies.some((a) => a.x === c && a.y === r);
                                const isEnemyCell = !obs && !isHole && enemiesEnabled && enemies.some((e) => e.x === c && e.y === r);
                                const isTokenCell = isAllyCell || isEnemyCell;
                                const inRange = !obs && !isHole && isCellInRange(c, r);
                                const isHovered = hoveredCell?.x === c && hoveredCell?.y === r;
                                const isZoneAnchor = zoneAnchor?.x === c && zoneAnchor?.y === r;

                                const points = `
                                    ${sx},${sy}
                                    ${sx + tileHalfW},${sy + tileHalfH}
                                    ${sx},${sy + tileH}
                                    ${sx - tileHalfW},${sy + tileHalfH}
                                `;

                                let fillColor = r % 2 === 0 ? C.floor : C.floorMuted;
                                let strokeColor = C.grid;
                                let strokeWidth = 0.4;

                                if (isHole) {
                                    // Trou V2 : puits creusé (bord + fond) au lieu d'un simple aplat noir.
                                    fillColor = "#0b0b0f";
                                    strokeColor = "rgba(255, 255, 255, 0.16)";
                                    strokeWidth = 0.7;
                                } else if (obs) {
                                    fillColor = C.obsTop;
                                    strokeColor = C.obsStroke;
                                    strokeWidth = 0.5;
                                } else if (isStartAlly) {
                                    // Cases de départ Joueurs / Attaquants (Rouge dans Dofus — prouvé Ankama_Fight.d2ui)
                                    fillColor = "#8a3a30";
                                    strokeColor = "#c65a4a";
                                    strokeWidth = 1.1;
                                } else if (isStartEnemy) {
                                    // Cases de départ Monstres / Boss (Bleu dans Dofus — défenseurs) — filtrées sur ce butin
                                    fillColor = "#2e5a8a";
                                    strokeColor = "#4a86c4";
                                    strokeWidth = 1.1;
                                }

                                if (inRange && !obs) {
                                    fillColor = r % 2 === 0 ? "#79b638" : "#6ea830";
                                    strokeColor = "#8fd443";
                                    strokeWidth = 0.7;
                                }

                                if (isCaster) {
                                    fillColor = "#6b1d1d";
                                    strokeColor = "#c53030";
                                    strokeWidth = 1.4;
                                } else if (isTokenCell) {
                                    fillColor = inRange ? "#a11c1c" : "#1e3a5f";
                                    strokeColor = inRange ? "#ef4444" : "#3b82f6";
                                    strokeWidth = 1.4;
                                }

                                if (isHovered && !isCaster && !isTokenCell && !obs && !isHole) {
                                    fillColor = inRange ? "#9ae44c" : "#a39e90";
                                }

                                // Prévisu de zone d'effet (AoE) : ambre, prioritaire sur la portée ET
                                // sur les jetons — un personnage DANS la zone doit sauter aux yeux
                                // (retour user 21/09/2026 : « on voit pas quand on touche les cibles »).
                                if (isInZone(c, r) && !obs && !isHole && !isCaster) {
                                    fillColor = isTokenCell ? "#f2b53a" : "#e0a320";
                                    strokeColor = isTokenCell ? "#ffffff" : "#ffcf5e";
                                    strokeWidth = isTokenCell ? 1.8 : 1.1;
                                }

                                // Case VISÉE (la « cible blanche » du jeu) : contour blanc posé en
                                // dernier pour rester visible par-dessus la zone.
                                if (isZoneAnchor) {
                                    strokeColor = "#ffffff";
                                    strokeWidth = 1.8;
                                }

                                // Prisme 3D : seules les faces exposées vers le bas (Sud-Ouest et Sud-Est) sont rendues.
                                const isEvenRow = r % 2 === 0;
                                const obsSW = isEvenRow ? isObs(c - 1, r + 1) : isObs(c, r + 1);
                                const obsSE = isEvenRow ? isObs(c, r + 1) : isObs(c + 1, r + 1);
                                const ty = sy - OBST_H;
                                const tTop = { x: sx, y: ty };
                                const tRight = { x: sx + tileHalfW, y: ty + tileHalfH };
                                const tBottom = { x: sx, y: ty + tileH };
                                const tLeft = { x: sx - tileHalfW, y: ty + tileHalfH };
                                const bRight = { x: sx + tileHalfW, y: sy + tileHalfH };
                                const bBottom = { x: sx, y: sy + tileH };
                                const bLeft = { x: sx - tileHalfW, y: sy + tileHalfH };

                                return (
                                    <g key={`${c}-${r}`} className={obs ? "" : "cursor-pointer"}>
                                        {!obs && !isHole && (
                                            <>
                                                {/* Tranche de dalle : donne du relief au sol isométrique. */}
                                                <polygon
                                                    points={`${sx - tileHalfW},${sy + tileHalfH} ${sx},${sy + tileH} ${sx},${sy + tileH + SLAB_H} ${sx - tileHalfW},${sy + tileHalfH + SLAB_H}`}
                                                    fill={C.slabLeft}
                                                    stroke="none"
                                                    pointerEvents="none"
                                                />
                                                <polygon
                                                    points={`${sx},${sy + tileH} ${sx + tileHalfW},${sy + tileHalfH} ${sx + tileHalfW},${sy + tileHalfH + SLAB_H} ${sx},${sy + tileH + SLAB_H}`}
                                                    fill={C.slabRight}
                                                    stroke="none"
                                                    pointerEvents="none"
                                                />
                                            </>
                                        )}
                                        {isHole && (
                                            <polygon
                                                points={`${sx - tileHalfW * 0.68},${sy + tileHalfH} ${sx},${sy + tileH * 0.66} ${sx + tileHalfW * 0.68},${sy + tileHalfH} ${sx},${sy + tileH * 1.34}`}
                                                fill="#020203"
                                                stroke="rgba(255,255,255,0.08)"
                                                strokeWidth={0.5}
                                                pointerEvents="none"
                                            />
                                        )}
                                        {obs && !obsSW && (
                                            <polygon
                                                points={`${tLeft.x},${tLeft.y} ${tBottom.x},${tBottom.y} ${bBottom.x},${bBottom.y} ${bLeft.x},${bLeft.y}`}
                                                fill={C.obsLeft}
                                                stroke={C.obsStroke}
                                                strokeWidth={0.4}
                                                className="transition-colors duration-150"
                                            />
                                        )}
                                        {obs && !obsSE && (
                                            <polygon
                                                points={`${tRight.x},${tRight.y} ${bRight.x},${bRight.y} ${bBottom.x},${bBottom.y} ${tBottom.x},${tBottom.y}`}
                                                fill={C.obsRight}
                                                stroke={C.obsStroke}
                                                strokeWidth={0.4}
                                                className="transition-colors duration-150"
                                            />
                                        )}
                                        <polygon
                                            points={obs ? `${tTop.x},${tTop.y} ${tRight.x},${tRight.y} ${tBottom.x},${tBottom.y} ${tLeft.x},${tLeft.y}` : points}
                                            fill={fillColor}
                                            stroke={strokeColor}
                                            strokeWidth={strokeWidth}
                                            onClick={() => handleCellClick(c, r)}
                                            onMouseEnter={() => setHoveredCell({ x: c, y: r })}
                                            onMouseLeave={() => setHoveredCell(null)}
                                            className="transition-colors duration-150"
                                        />
                                    </g>
                                );
                            }),
                            /* Passe 2 — entités triées par profondeur (au-dessus des obstacles) */
                            cells.map(({ c, r }) => {
                                const cellKind = cellState(c, r);
                                if (cellKind === CellState.OBSTACLE || cellKind === CellState.HOLE) return null;
                                const { sx, sy } = cellToScreen(c, r, tileW, tileH);
                                if (c === casterPos.x && r === casterPos.y) {
                                    // Boss mis à l'échelle (titan ≈ 2) : les pieds restent plantés
                                    // sur la case, le sprite déborde comme en vrai combat.
                                    return (
                                        <g key="boss" ref={casterMarkerRef} transform={`translate(${sx}, ${sy + BOSS_NUDGE}) scale(${bossScale}) translate(-46, ${-feetY})`} pointerEvents="none">
                                            {artSrc ? (
                                                <image
                                                    href={artSrc}
                                                    x="0"
                                                    y="0"
                                                    width="92"
                                                    height="88"
                                                    className="drop-shadow-2xl"
                                                    preserveAspectRatio="xMidYMax meet"
                                                    onError={() => {
                                                        // Art titan HS → repli icône, puis 👑.
                                                        setArtSrc((prev) => (titanCandidate && prev === titanCandidate && resolvedBossImageUrl ? resolvedBossImageUrl : null));
                                                    }}
                                                />
                                            ) : (
                                                <text x="46" y="-40" textAnchor="middle" fontSize="44" className="select-none">👑</text>
                                            )}
                                            {showStartCells && (
                                                <g transform={`translate(38, ${feetY - 30})`}>
                                                    <circle cx="6" cy="6" r="8" fill="#d97706" stroke="#ffffff" strokeWidth="1.2" />
                                                    <text x="6" y="9" textAnchor="middle" fill="#ffffff" fontSize="8" fontWeight="900" className="select-none">1</text>
                                                </g>
                                            )}
                                        </g>
                                    );
                                }

                                // Monstres accompagnateurs (ordre 2..lootCount) si placements de départ actifs
                                if (showStartCells) {
                                    const mob = monsterPlacements.find((mp) => !mp.isBoss && mp.x === c && mp.y === r);
                                    if (mob) {
                                        return (
                                            <g key={`mob-${mob.order}-${mob.cellId}`} transform={`translate(${sx - 24}, ${sy - 38})`} pointerEvents="none">
                                                {mob.imageUrl ? (
                                                    <image href={mob.imageUrl} x="0" y="0" width="48" height="48" className="drop-shadow-2xl" />
                                                ) : (
                                                    <g>
                                                        <circle cx="24" cy="24" r="18" fill="#1e293b" stroke="#3b82f6" strokeWidth="2" />
                                                        <text x="24" y="29" textAnchor="middle" fill="#93c5fd" fontSize="16">👾</text>
                                                    </g>
                                                )}
                                                {/* Badge numéro d'apparition (2, 3, 4...) */}
                                                <g transform="translate(4, 4)">
                                                    <circle cx="6" cy="6" r="7.5" fill="#2563eb" stroke="#ffffff" strokeWidth="1.2" />
                                                    <text x="6" y="9" textAnchor="middle" fill="#ffffff" fontSize="8" fontWeight="900" className="select-none">{mob.order}</text>
                                                </g>
                                            </g>
                                        );
                                    }
                                }
                                if (!hideAllies) {
                                    const ai = allies.findIndex((a) => a.x === c && a.y === r);
                                    if (ai >= 0) {
                                        const isSel = selectedAlly === ai;
                                        const isHit = hitAllies.has(ai);
                                        return (
                                            <g key={`ally-${ai}`} pointerEvents="none">
                                                {isSel && (<circle cx={sx} cy={sy + 10} r="22" fill="none" stroke="#fbbf24" strokeWidth="2" strokeDasharray="4 3" opacity="0.9" />)}
                                                {isHit && (
                                                    <circle cx={sx} cy={sy + 10} r="20" fill="rgba(239, 68, 68, 0.4)" stroke="#ef4444" strokeWidth="2.5">
                                                        <animate attributeName="opacity" values="0.4;0.9;0.4" dur="1s" repeatCount="indefinite" />
                                                    </circle>
                                                )}
                                                <g transform={`translate(${sx - 22}, ${sy - 32})`}>
                                                    <image href="/assets/module-succes/feca.webp" x="0" y="0" width="44" height="44" className="drop-shadow-2xl" />
                                                </g>
                                                {isHit && (
                                                    <text x={sx} y={sy - 36} textAnchor="middle" fill="#ef4444" fontSize="11" fontWeight="900" className="select-none">⚠️ ZONE</text>
                                                )}
                                            </g>
                                        );
                                    }
                                }
                                if (enemiesEnabled) {
                                    const ei = enemies.findIndex((e) => e.x === c && e.y === r);
                                    if (ei >= 0) {
                                        const isSel = selectedEnemy === ei;
                                        const isHit = hitEnemies.has(ei);
                                        const isHudHovered2 = hoveredDamageTargetKey === `${c},${r}`;
                                        return (
                                            <g
                                                key={`enemy-${ei}`}
                                                style={{ cursor: "pointer" }}
                                                onClick={() => handleCellClick(c, r)}
                                                onMouseEnter={() => { setHoveredCell({ x: c, y: r }); setHoveredDamageTargetKey(`${c},${r}`); }}
                                                onMouseLeave={() => { setHoveredCell(null); setHoveredDamageTargetKey(null); }}
                                            >
                                                {/* Halo doré — survol via le panneau de dégâts */}
                                                {isHudHovered2 && (
                                                    <circle cx={sx} cy={sy + 10} r="28" fill="rgba(224,163,32,0.18)" stroke="#e0a320" strokeWidth="2.5" opacity="1">
                                                        <animate attributeName="opacity" values="0.6;1;0.6" dur="0.9s" repeatCount="indefinite" />
                                                    </circle>
                                                )}
                                                {isSel && (<circle cx={sx} cy={sy + 10} r="22" fill="none" stroke="#fbbf24" strokeWidth="2" strokeDasharray="4 3" opacity="0.9" />)}
                                                {isHit && (
                                                    <circle cx={sx} cy={sy + 10} r="20" fill="rgba(239, 68, 68, 0.4)" stroke="#ef4444" strokeWidth="2.5">
                                                        <animate attributeName="opacity" values="0.4;0.9;0.4" dur="1s" repeatCount="indefinite" />
                                                    </circle>
                                                )}
                                                <g transform={`translate(${sx - 22}, ${sy - 32})`} pointerEvents="none">
                                                    <image href={enemyIconUrl} x="0" y="0" width="44" height="44" className="drop-shadow-2xl" />
                                                </g>
                                                {isHit && (
                                                    <text x={sx} y={sy - 36} textAnchor="middle" fill="#ef4444" fontSize="11" fontWeight="900" className="select-none">ZONE</text>
                                                )}
                                            </g>
                                        );
                                    }
                                }
                                return null;
                            }),
                            /* Passe 3 — PEINTURE : surlignage **toujours** visible.
                               Avant, un trou peint était noir (`#050505`) sur un fond noir, et une
                               case peinte hors du sol ne montrait rien : « Vider (6) » sans rien à
                               l'écran (constat user du 23/10/2026). */
                            Object.entries(paintedCells).map(([key, mode]) => {
                                const [pc, pr] = key.split(",").map(Number);
                                if (!Number.isInteger(pc) || !Number.isInteger(pr)) return null;
                                const { sx, sy } = cellToScreen(pc, pr, tileW, tileH);
                                const hole = mode === "hole";
                                return (
                                    <polygon
                                        key={`paint-${key}`}
                                        points={`${sx},${sy} ${sx + tileHalfW},${sy + tileHalfH} ${sx},${sy + tileH} ${sx - tileHalfW},${sy + tileHalfH}`}
                                        fill={hole ? "rgba(255, 255, 255, 0.10)" : "rgba(255, 207, 94, 0.22)"}
                                        stroke={hole ? "#ffffff" : "#ffcf5e"}
                                        strokeWidth={1.4}
                                        strokeDasharray="4 3"
                                        pointerEvents="none"
                                    />
                                );
                            }),
                        ];
                    })()
                    ) : (
                        /* ── GRILLE LIBRE : damier isométrique 17×17 ── */
                        Array.from({ length: gridRows }).map((_, rIdx) =>
                            Array.from({ length: gridCols }).map((_, cIdx) => {
                                const x = cIdx;
                                const y = rIdx;
                                const sx = freeOriginX + (x - y) * tileHalfW;
                                const sy = freeOriginY + (x + y) * tileHalfH;
                                // 🎨 Peinture sur grille libre : obstacle = bloc en relief, trou =
                                // puits sombre cerné (avant, la grille libre ignorait la peinture).
                                const paintedMode = paintedCells[`${x},${y}`];
                                const freeState = cellState(x, y);
                                const isHole = freeState === CellState.HOLE;
                                const obs = freeState === CellState.OBSTACLE;
                                const isCaster = !obs && !isHole && x === casterPos.x && y === casterPos.y;
                                const isAllyCell = !obs && !isHole && !hideAllies && allies.some((a) => a.x === x && a.y === y);
                                const isEnemyCell = !obs && !isHole && enemiesEnabled && enemies.some((e) => e.x === x && e.y === y);
                                const isTokenCell = isAllyCell || isEnemyCell;
                                const inRange = !obs && !isHole && isCellInRange(x, y);
                                const isHovered = hoveredCell?.x === x && hoveredCell?.y === y;
                                const isZoneAnchor = zoneAnchor?.x === x && zoneAnchor?.y === y;
                                const isEven = (x + y) % 2 === 0;

                                const points = `
                                    ${sx},${sy}
                                    ${sx + tileHalfW},${sy + tileHalfH}
                                    ${sx},${sy + tileH}
                                    ${sx - tileHalfW},${sy + tileHalfH}
                                `;

                                if (obs) {
                                    const h = 18;
                                    const ty = sy - h;
                                    return (
                                        <g key={`${x}-${y}`} className={paintMode ? "cursor-crosshair" : "cursor-pointer"}>
                                            <polygon
                                                points={`${sx - tileHalfW},${ty + tileHalfH} ${sx},${ty + tileH} ${sx},${sy + tileH} ${sx - tileHalfW},${sy + tileHalfH}`}
                                                fill="#4f4c3e"
                                                stroke="rgba(255,246,214,0.28)"
                                                strokeWidth={0.4}
                                                onClick={() => handleCellClick(x, y)}
                                                onMouseEnter={() => setHoveredCell({ x, y })}
                                                onMouseLeave={() => setHoveredCell(null)}
                                            />
                                            <polygon
                                                points={`${sx},${ty + tileH} ${sx + tileHalfW},${ty + tileHalfH} ${sx + tileHalfW},${sy + tileHalfH} ${sx},${sy + tileH}`}
                                                fill="#3a382e"
                                                stroke="rgba(255,246,214,0.28)"
                                                strokeWidth={0.4}
                                                onClick={() => handleCellClick(x, y)}
                                                onMouseEnter={() => setHoveredCell({ x, y })}
                                                onMouseLeave={() => setHoveredCell(null)}
                                            />
                                            <polygon
                                                points={`${sx},${ty} ${sx + tileHalfW},${ty + tileHalfH} ${sx},${ty + tileH} ${sx - tileHalfW},${ty + tileHalfH}`}
                                                fill="#6F6B57"
                                                stroke="rgba(255,246,214,0.45)"
                                                strokeWidth={0.6}
                                                onClick={() => handleCellClick(x, y)}
                                                onMouseEnter={() => setHoveredCell({ x, y })}
                                                onMouseLeave={() => setHoveredCell(null)}
                                            />
                                            {paintedMode === "obstacle" && (
                                                <polygon
                                                    points={`${sx},${ty} ${sx + tileHalfW},${ty + tileHalfH} ${sx},${ty + tileH} ${sx - tileHalfW},${ty + tileHalfH}`}
                                                    fill="none"
                                                    stroke="#ffcf5e"
                                                    strokeWidth={1.4}
                                                    strokeDasharray="4 3"
                                                    pointerEvents="none"
                                                />
                                            )}
                                        </g>
                                    );
                                }

                                if (isHole) {
                                    return (
                                        <g key={`${x}-${y}`} className={paintMode ? "cursor-crosshair" : "cursor-pointer"}>
                                            <polygon
                                                points={points}
                                                fill="#0b0b0f"
                                                stroke="rgba(255,255,255,0.16)"
                                                strokeWidth={0.7}
                                                onClick={() => handleCellClick(x, y)}
                                                onMouseEnter={() => setHoveredCell({ x, y })}
                                                onMouseLeave={() => setHoveredCell(null)}
                                            />
                                            <polygon
                                                points={`${sx - tileHalfW * 0.68},${sy + tileHalfH} ${sx},${sy + tileH * 0.66} ${sx + tileHalfW * 0.68},${sy + tileHalfH} ${sx},${sy + tileH * 1.34}`}
                                                fill="#020203"
                                                stroke="rgba(255,255,255,0.08)"
                                                strokeWidth={0.5}
                                                pointerEvents="none"
                                            />
                                            {paintedMode === "hole" && (
                                                <polygon
                                                    points={points}
                                                    fill="rgba(255,255,255,0.06)"
                                                    stroke="#ffffff"
                                                    strokeWidth={1.4}
                                                    strokeDasharray="4 3"
                                                    pointerEvents="none"
                                                />
                                            )}
                                        </g>
                                    );
                                }

                                let fillColor = isEven ? "#635f52" : "#565246";
                                let strokeColor = "#3d3930";
                                let strokeWidth = 0.5;

                                if (inRange) {
                                    fillColor = isEven ? "#79b638" : "#6ea830";
                                    strokeColor = "#8fd443";
                                    strokeWidth = 0.8;
                                }

                                if (isCaster) {
                                    fillColor = "#6b1d1d";
                                    strokeColor = "#c53030";
                                    strokeWidth = 1.5;
                                } else if (isTokenCell) {
                                    fillColor = inRange ? "#a11c1c" : "#1e3a5f";
                                    strokeColor = inRange ? "#ef4444" : "#3b82f6";
                                    strokeWidth = 1.5;
                                }

                                if (isHovered && !isCaster && !isTokenCell) {
                                    fillColor = inRange ? "#9ae44c" : "#7c7767";
                                }

                                // Prévisu de zone d'effet (AoE) : ambre, prioritaire sur la portée ET
                                // sur les jetons (une cible touchée doit être évidente).
                                if (isInZone(x, y) && !isCaster) {
                                    fillColor = isTokenCell ? "#f2b53a" : "#e0a320";
                                    strokeColor = isTokenCell ? "#ffffff" : "#ffcf5e";
                                    strokeWidth = isTokenCell ? 1.9 : 1.2;
                                }

                                // Case VISÉE (« cible blanche » du jeu) : contour blanc prioritaire.
                                if (isZoneAnchor) {
                                    strokeColor = "#ffffff";
                                    strokeWidth = 1.9;
                                }

                                const sideColor = inRange ? "#4c7a1f" : isCaster ? "#4a1212" : isTokenCell ? (inRange ? "#6f1010" : "#122a4a") : "#3a372e";

                                return (
                                    <g key={`${x}-${y}`} className="cursor-pointer">
                                        <polygon
                                            points={`${sx - tileHalfW},${sy + tileHalfH} ${sx + tileHalfW},${sy + tileHalfH} ${sx + tileHalfW},${sy + tileHalfH + DEPTH} ${sx - tileHalfW},${sy + tileHalfH + DEPTH}`}
                                            fill={sideColor}
                                            stroke={sideColor}
                                            strokeWidth={0.4}
                                            onClick={() => handleCellClick(x, y)}
                                            onMouseEnter={() => setHoveredCell({ x, y })}
                                            onMouseLeave={() => setHoveredCell(null)}
                                            className="transition-colors duration-150"
                                        />
                                        <polygon
                                            points={points}
                                            fill={fillColor}
                                            stroke={strokeColor}
                                            strokeWidth={strokeWidth}
                                            onClick={() => handleCellClick(x, y)}
                                            onMouseEnter={() => setHoveredCell({ x, y })}
                                            onMouseLeave={() => setHoveredCell(null)}
                                            className="transition-colors duration-150"
                                        />
                                        {isCaster && (
                                            <g ref={casterMarkerRef} transform={`translate(${sx}, ${sy + BOSS_NUDGE}) scale(${bossScale}) translate(-34, ${-feetYFree})`} pointerEvents="none">
                                                {artSrc ? (
                                                    <image
                                                        href={artSrc}
                                                        x="0"
                                                        y="0"
                                                        width="68"
                                                        height="64"
                                                        className="drop-shadow-2xl"
                                                        preserveAspectRatio="xMidYMax meet"
                                                        onError={() => {
                                                            setArtSrc((prev) => (titanCandidate && prev === titanCandidate && resolvedBossImageUrl ? resolvedBossImageUrl : null));
                                                        }}
                                                    />
                                                ) : (
                                                    <text x="34" y="-28" textAnchor="middle" fontSize="36" className="select-none">👑</text>
                                                )}
                                            </g>
                                        )}
                                        {!hideAllies && allies.map((ally, ai) => {
                                            if (ally.x !== x || ally.y !== y) return null;
                                            const isSel = selectedAlly === ai;
                                            return (
                                                <g key={`ally-${ai}`} pointerEvents="none">
                                                    {isSel && (<circle cx={sx} cy={sy + 10} r="21" fill="none" stroke="#fbbf24" strokeWidth="2" strokeDasharray="4 3" opacity="0.9" />)}
                                                    <g transform={`translate(${sx - 21}, ${sy - 30})`}>
                                                        <image href="/assets/module-succes/feca.webp" x="0" y="0" width="42" height="42" className="drop-shadow-2xl" />
                                                    </g>
                                                </g>
                                            );
                                        })}
                                        {companion && companionPos && companionPos.x === x && companionPos.y === y && (() => {
                                            // Second boss d'une salle double : son icône réelle + son nom,
                                            // pour qu'on voie les DEUX combattants sur la grille.
                                            const src = companion.id
                                                ? `/api/assets-dofus/monsters/${companion.id}${companion.imageUrl ? `?url=${encodeURIComponent(companion.imageUrl)}` : ""}`
                                                : companion.imageUrl ?? "/assets/dofus/icons/waveMonsters.png";
                                            return (
                                                <g pointerEvents="none" data-companion="1">
                                                    <g transform={`translate(${sx - 21}, ${sy - 30})`}>
                                                        <image href={src} x="0" y="0" width="42" height="42" className="drop-shadow-2xl" />
                                                    </g>
                                                    <text x={sx} y={sy + 27} textAnchor="middle" fontSize="9" className="fill-current opacity-80 select-none">
                                                        {companion.name}
                                                    </text>
                                                </g>
                                            );
                                        })()}
                                        {enemiesEnabled && enemies.map((enemy, ei) => {
                                            if (enemy.x !== x || enemy.y !== y) return null;
                                            const isSel = selectedEnemy === ei;
                                            const isHit = hitEnemies.has(ei);
                                            const isHudHovered = hoveredDamageTargetKey === `${enemy.x},${enemy.y}`;
                                            return (
                                                <g
                                                    key={`enemy-${ei}`}
                                                    style={{ cursor: "pointer" }}
                                                    onClick={() => handleCellClick(enemy.x, enemy.y)}
                                                    onMouseEnter={() => { setHoveredCell({ x: enemy.x, y: enemy.y }); setHoveredDamageTargetKey(`${enemy.x},${enemy.y}`); }}
                                                    onMouseLeave={() => { setHoveredCell(null); setHoveredDamageTargetKey(null); }}
                                                >
                                                    {/* Halo doré quand survolé via le panneau de dégâts */}
                                                    {isHudHovered && (
                                                        <circle cx={sx} cy={sy + 10} r="26" fill="rgba(224,163,32,0.18)" stroke="#e0a320" strokeWidth="2.5" opacity="1">
                                                            <animate attributeName="opacity" values="0.6;1;0.6" dur="0.9s" repeatCount="indefinite" />
                                                        </circle>
                                                    )}
                                                    {isSel && (<circle cx={sx} cy={sy + 10} r="21" fill="none" stroke="#fbbf24" strokeWidth="2" strokeDasharray="4 3" opacity="0.9" />)}
                                                    {isHit && (
                                                        <circle cx={sx} cy={sy + 10} r="19" fill="rgba(239, 68, 68, 0.4)" stroke="#ef4444" strokeWidth="2.5">
                                                            <animate attributeName="opacity" values="0.4;0.9;0.4" dur="1s" repeatCount="indefinite" />
                                                        </circle>
                                                    )}
                                                    <g transform={`translate(${sx - 21}, ${sy - 30})`} pointerEvents="none">
                                                        <image href={enemyIconUrl} x="0" y="0" width="42" height="42" className="drop-shadow-2xl" />
                                                    </g>
                                                </g>
                                            );
                                        })}
                                    </g>
                                );
                            })
                        )
                    )}
                {/* ── PREVIEW D'EFFETS ──────────────────────────────────────────────────
                    Affiche pour chaque ennemi dans la zone :
                    ① case fantôme + flèche pour chaque effet positionnel (push/pull/tp/swap)
                    ② badges non-positionnels (états, PA, PM, soins…) au-dessus du jeton. */}
                {zonePreview && (enemiesEnabled || (!hideAllies && allies.length > 0)) && (
                    <g pointerEvents="none" data-effects-preview="1">
                        {[...effectPreviews.entries()].map(([key, results]) => {
                            // Récupère l'entité depuis la clé "enemy-N" / "ally-N"
                            const isAlly = key.startsWith("ally-");
                            const entityIdx = parseInt(key.split("-")[1], 10);
                            const entity = isAlly ? allies[entityIdx] : enemies[entityIdx];
                            if (!entity) return null;
                            const srcScr = cellScreenPos(entity.x, entity.y);
                            const sx0 = srcScr.sx;
                            const sy0 = srcScr.sy + tileHalfH;
                            return results.map((res, ri) => {
                                const dstScr = cellScreenPos(res.dest.x, res.dest.y);
                                const sx1 = dstScr.sx;
                                const sy1 = dstScr.sy + tileHalfH;
                                const sameCell = res.dest.x === entity.x && res.dest.y === entity.y;
                                const col = EFFECT_KIND_COLOR[res.kind];
                                const ghostPts = isRealMap
                                    ? (() => { const { sx, sy } = cellToScreen(res.dest.x, res.dest.y, tileW, tileH); return sx+","+sy+" "+(sx+tileHalfW)+","+(sy+tileHalfH)+" "+sx+","+(sy+tileH)+" "+(sx-tileHalfW)+","+(sy+tileHalfH); })()
                                    : (() => { const gsx = freeOriginX+(res.dest.x-res.dest.y)*tileHalfW; const gsy = freeOriginY+(res.dest.x+res.dest.y)*tileHalfH; return gsx+","+gsy+" "+(gsx+tileHalfW)+","+(gsy+tileHalfH)+" "+gsx+","+(gsy+tileH)+" "+(gsx-tileHalfW)+","+(gsy+tileHalfH); })();
                                const ang = Math.atan2(sy1 - sy0, sx1 - sx0);
                                const hl = 9;
                                const ax = sx1 - hl * Math.cos(ang - 0.42);
                                const ay = sy1 - hl * Math.sin(ang - 0.42);
                                const bx = sx1 - hl * Math.cos(ang + 0.42);
                                const by = sy1 - hl * Math.sin(ang + 0.42);
                                return (
                                    <g key={"pos-"+key+"-"+ri}>
                                        {!sameCell && <polygon points={ghostPts} fill={col.bg} stroke={col.border} strokeWidth={1.8} strokeDasharray="4 3" opacity={0.9} />}
                                        {!sameCell && <line x1={sx0} y1={sy0} x2={sx1} y2={sy1} stroke={col.border} strokeWidth={2.5} strokeDasharray="5 3" opacity={0.8} />}
                                        {!sameCell && <polygon points={sx1+","+sy1+" "+ax+","+ay+" "+bx+","+by} fill={col.border} opacity={0.9} />}
                                        {/* ⚠️ Plus AUCUN texte sur le plateau ici : la pastille noire
                                            « ↗ 2c » recouvrait la pastille de dégâts et le libellé
                                            « Case visée » (constat user du 23/10/2026). La géométrie
                                            reste (case fantôme + flèche), la valeur vit dans le
                                            panneau de droite (« Effets du sort » + badge par cible). */}
                                        {/* Fin de la preview positionnelle : **géométrie seule** — plus
                                            aucune valeur chiffrée sur le plateau (les dégâts de choc
                                            « 50 × cases » sont une approximation, et les libellés
                                            masquaient les pastilles de dégâts). */}
                                    </g>
                                );
                            });
                        })}
                        {[
                            ...enemies.map((e, i) => ({ entity: e, eKey: "enemy-"+i })),
                            ...(!hideAllies ? allies.map((a, i) => ({ entity: { x: a.x, y: a.y }, eKey: "ally-"+i })) : []),
                        ].map(({ entity, eKey }) => {
                            if (!zonePreview || !zonePreview.has(entity.x+","+entity.y)) return null;
                            const nonPos = spellEffects.filter(e =>
                                !["push","pull","tp_caster","tp_target","swap","tp_cell","tp_symmetric","tp_random"].includes(e.kind) && e.kind !== "unknown"
                            );
                            if (!nonPos.length) return null;
                            const { sx, sy } = cellScreenPos(entity.x, entity.y);
                            return (
                                <g key={"fx-"+eKey} transform={"translate("+(sx - tileHalfW)+","+(sy - tileH - 4)+")"}>
                                    {nonPos.slice(0, 5).map((eff, fi) => {
                                        const col = EFFECT_KIND_COLOR[eff.kind];
                                        const lbl = effectShortLabel(eff) + (eff.duration ? " "+eff.duration : "");
                                        const bw = Math.max(34, lbl.length * 6 + 10);
                                        return (
                                            <g key={fi} transform={"translate(0,"+(fi * 17)+")"}>
                                                <rect x={0} y={0} width={bw} height={14} rx={4} fill="rgba(0,0,0,0.82)" stroke={col.border} strokeWidth={1} />
                                                <text x={bw/2} y={10} textAnchor="middle" fontSize={8.5} fontWeight="900" fill={col.text} className="select-none">{lbl}</text>
                                            </g>
                                        );
                                    })}
                                </g>
                            );
                        })}
                    </g>
                )}
                {/* Case VISÉE — la « cible blanche » du jeu (convention relevée sur la page de
                    règles) : elle matérialise la matrice de la zone ET l'origine de la dégressivité.
                    Toujours affichée, même option de dégâts éteinte : on doit voir ce qu'on cible. */}
                {zoneAnchor && (() => {
                    const { sx, sy } = cellScreenPos(zoneAnchor.x, zoneAnchor.y);
                    return (
                        <g pointerEvents="none" className="select-none" data-zone-anchor="1">
                            {/* Rappel natif au survol : ce repère n'est pas décoratif (matrice de la
                                zone d'effet + origine de la dégressivité des dégâts de zone). */}
                            <title>{simT.legend.targetCell}</title>
                            <circle cx={sx} cy={sy + tileHalfH} r={11} fill="none" stroke="#ffffff" strokeWidth={1.4} opacity={0.9} />
                            <circle cx={sx} cy={sy + tileHalfH} r={3.4} fill="#ffffff" opacity={0.95} />
                            {/* « C'est quoi ce cercle blanc ? » (retour user 22/09/2026) : le mot est
                                écrit À CÔTÉ du repère — plus besoin de déplier la légende pour savoir
                                ce qu'on regarde. Halo noir (`paintOrder`) pour rester lisible sur le sol. */}
                            <text
                                x={sx}
                                y={sy + tileHalfH + 21}
                                textAnchor="middle"
                                fontSize={10}
                                fontWeight="900"
                                fill="#ffffff"
                                stroke="#000000"
                                strokeWidth={2.6}
                                paintOrder="stroke"
                            >
                                {simT.targetCellShort}
                            </text>
                        </g>
                    );
                })()}

                {/* Prévisu de DÉGÂTS (option « Dégâts estimés ») : les jets RÉELS du sort sur la
                    cible visée et sur les personnages présents dans la zone — la donnée vient du
                    serveur (caractéristiques du monstre appliquées), rien n'est estimé ici.
                    Chaque badge porte la **dégressivité du jeu** propre à SA cible et affiche les
                    lignes par élément avec les couleurs réelles du jeu. */}
                {showDamage && !hideMapDamageBadges && damageInfo.lines.length > 0 && zonePreview && (
                    <g pointerEvents="none">
                        {/* ① On mesure d'abord TOUTES les pastilles (contenu + taille déduite),
                            ② on les place d'un coup (bornage au cadre **et** anti-chevauchement),
                            ③ on les rend — une seule définition de la géométrie. */}
                        {(() => {
                        const boxes = damageTargets.map((target) => {
                            const { sx, sy } = cellScreenPos(target.x, target.y);
                            const hasFalloff = target.falloff < 100;
                            const hasCrit = target.total.critMin !== null && target.total.critMax !== null;
                            const critRange =
                                hasCrit && target.total.critMin !== null && target.total.critMax !== null
                                    ? formatDamageRange(target.total.critMin, target.total.critMax)
                                    : "";
                            // Lignes empilées : NOM de la cible, son total, puis « −X % »
                            // (dégressivité), puis « CC … » — la hiérarchie de l'infobulle du jeu.
                            // 🔁 22/09/2026 : le badge nomme sa cible (« on voit rien au degat sur
                            // les autres » ⇒ on doit savoir QUI porte la valeur).
                            const labelY = 10;
                            const totalY = 24;
                            const falloffY = 35;
                            const critY = hasFalloff ? 46 : 35;
                            const rowsTop = 39 + (hasFalloff ? 11 : 0) + (hasCrit ? 11 : 0);
                            // Largeur de la **pastille déduite de son contenu** (règle pure
                            // `damageBadgeWidth`) : la boîte était auparavant figée à 78 px (104 avec
                            // un jet critique) pour un texte qui va de 5 à 12+ caractères — un pari
                            // implicite, qui laissait déborder les plus longs jets et laissait du
                            // vide pour les autres (« les dégâts affichés sortent du composant »).
                            const boxW = damageBadgeWidth([
                                { text: target.label, fontSize: 9 },
                                { text: formatDamageRange(target.total.min, target.total.max), fontSize: 12 },
                                ...(hasFalloff
                                    ? [{ text: simT.damageFalloffShort.replace("{percent}", String(100 - target.falloff)), fontSize: 9 }]
                                    : []),
                                ...(hasCrit ? [{ text: simT.damageCritShort.replace("{range}", critRange), fontSize: 9 }] : []),
                                ...target.lines.map((line) => ({
                                    text: formatDamageRange(line.min, line.max),
                                    fontSize: 10,
                                    icon: true,
                                })),
                            ]);
                            const boxH = rowsTop + target.lines.length * 13 + 3;
                            const mainHex = target.lines[0] ? elementHex(target.lines[0].element) : GRID_DAMAGE_FALLBACK_COLOR;
                            return { target, sx, sy, hasFalloff, hasCrit, critRange, labelY, totalY, falloffY, critY, rowsTop, boxW, boxH, mainHex };
                        });

                        // ② Placement borné au cadre (`damageBadgePlacement`) PUIS passe globale
                        // d'anti-chevauchement (`damageBadgeLayout`) : deux cibles voisines ne
                        // peuvent plus se superposer (retour user 22/09/2026 : « regarde les bugs
                        // d'affichage superposé · j'en ai par dessus la tête »).
                        const placedByKey = new Map(
                            damageBadgeLayout(
                                boxes.map(({ target, sx, sy, boxW, boxH }) => ({
                                    key: target.key,
                                    sx,
                                    sy,
                                    width: boxW,
                                    height: boxH,
                                })),
                                { viewX, viewY, viewW, viewH }
                            ).map((p) => [p.key, p])
                        );

                        return boxes.map(({ target, sx, sy, hasFalloff, hasCrit, critRange, labelY, totalY, falloffY, critY, rowsTop, boxW, boxH, mainHex }) => {
                            const badge = placedByKey.get(target.key) ?? { x: sx - boxW / 2, y: sy, above: true, shifted: 0 };
                            return (
                                <g key={`dmg-${target.key}`} transform={`translate(${badge.x}, ${badge.y})`}>
                                    {/* Détail de la cible au survol du badge : éloignement, perte de zone,
                                        jet normal ET jet critique — la même information que la grille montre
                                        à l'œil, mais complète (retour user : « crit ou non crit »). */}
                                    <title>
                                        {`${target.label} · ${simT.damageOffsetShort.replace("{count}", String(target.offset))} · ${simT.damageFalloffShort.replace("{percent}", String(100 - target.falloff))}${
                                            hasCrit ? ` · ${simT.damageCritShort.replace("{range}", critRange)}` : ""
                                        }`}
                                    </title>
                                    <rect
                                        x={0}
                                        y={0}
                                        width={boxW}
                                        height={boxH}
                                        rx={5}
                                        fill="rgba(5,5,5,0.92)"
                                        stroke={mainHex}
                                        strokeWidth={1.2}
                                    />
                                    {/* Nom de la cible : on lit « qui » AVANT « combien ». */}
                                    <text
                                        x={boxW / 2}
                                        y={labelY}
                                        textAnchor="middle"
                                        fill="#e4e4e7"
                                        fontSize={9}
                                        fontWeight="800"
                                        className="select-none"
                                    >
                                        {target.label}
                                    </text>
                                    <text
                                        x={boxW / 2}
                                        y={totalY}
                                        textAnchor="middle"
                                        fill="#ffffff"
                                        fontSize={12}
                                        fontWeight="900"
                                        className="select-none"
                                    >
                                        {formatDamageRange(target.total.min, target.total.max)}
                                    </text>
                                    {hasFalloff && (
                                        <text
                                            x={boxW / 2}
                                            y={falloffY}
                                            textAnchor="middle"
                                            fill="#fbbf24"
                                            fontSize={9}
                                            fontWeight="800"
                                            className="select-none"
                                        >
                                            {simT.damageFalloffShort.replace("{percent}", String(100 - target.falloff))}
                                        </text>
                                    )}
                                    {hasCrit && (
                                        <text
                                            x={boxW / 2}
                                            y={critY}
                                            textAnchor="middle"
                                            fill="#f0abfc"
                                            fontSize={9}
                                            fontWeight="800"
                                            className="select-none"
                                        >
                                            {simT.damageCritShort.replace("{range}", critRange)}
                                        </text>
                                    )}
                                    {target.lines.map((line, i) => (
                                        <g key={line.element} transform={`translate(6, ${rowsTop + i * 13})`}>
                                            {/* eslint-disable-next-line @next/next/no-img-element */}
                                            <image href={elementIcon(line.element)} x={0} y={-8} width={10} height={10} />
                                            <text
                                                x={13}
                                                y={0}
                                                fill={elementHex(line.element)}
                                                fontSize={10}
                                                fontWeight="700"
                                                className="select-none"
                                            >
                                                {formatDamageRange(line.min, line.max)}
                                            </text>
                                        </g>
                                    ))}
                                </g>
                            );
                            });
                        })()}
                    </g>
                )}
                </svg>
                </div>
                </div>

                {/* 🗺️ **Légende de la fenêtre de jeu PiP** : elle prend sa place **DANS LE FLUX**,
                    sous la carte. Le plateau (`flex-1`) la laisse passer ⇒ elle n'est plus jamais
                    posée par-dessus.

                    🔁 28/09/2026 — retour user, verbatim : « la légende qui bouffe l'overlay ».
                    Elle était montée en `absolute inset-2` : ouverte, elle masquait le bas du
                    plateau dans une fenêtre de 380×680 où la place est comptée. En flux, elle ne
                    coûte que la place qu'elle occupe et reste atteignable sans sortir du composant
                    (retour user 21/09/2026 conservé).

                    En ligne (fiche / landing) et en plein écran, elle est montée dans un **rail** :
                    le markup n'est jamais recopié (une seule définition — `legendPanel`). */}
                {compact && !fullscreen && (
                    <div
                        data-no-drag
                        className="flex w-full min-w-0 shrink-0 flex-wrap items-center gap-2 pt-1.5"
                    >
                        {legendPanel(false)}
                    </div>
                )}

                {/* 📊 **Prévisu de dégâts** : il apparaît au **survol** de la case visée (`zoneAnchor`
                    suit le curseur) ⇒ il reste **superposé** au plateau, borné par lui (`inset-2` +
                    `max-h-full`) : dans le flux, la carte se redimensionnerait à chaque survol et
                    la case visée bougerait sous le curseur.

                    La rangée ne contient plus QUE lui, calée à droite (`justify-end`) : la légende
                    ne le pousse plus hors de la carte (bug mesuré le 22/09 : « poussé dehors par la
                    légende (336 px, shrink-0) »). */}
                {compact && !fullscreen && (
                    <div
                        data-no-drag
                        className="pointer-events-none absolute inset-2 z-40 flex min-w-0 flex-wrap items-end justify-end gap-2"
                    >
                        {damagePanel(false)}
                    </div>
                )}
            </div>
            </div>

            {/* Rail de la mise en page EN LIGNE : prévisu de dégâts + légende, à CÔTÉ du plateau.
                En fenêtre de jeu PiP le rail n'existe pas (place comptée : la légende est dans une
                rangée en flux sous la carte, le prévisu reste superposé et borné au plateau) ; en
                plein écran c'est la modale qui le porte. */}
            {!compact && !fullscreen && (
                <aside
                    data-no-drag
                    className="flex w-full shrink-0 flex-col gap-2 @5xl:w-96 [scrollbar-width:thin] [scrollbar-color:rgba(255,255,255,0.15)_transparent]"
                >
                    {damagePanel(true)}
                    {legendPanel(true)}
                </aside>
            )}
            </div>

            {/* Modale d'explication des règles de placement Dofus */}
            {showRulesModal && (
                <div
                    role="dialog"
                    aria-modal="true"
                    className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs"
                    onClick={() => setShowRulesModal(false)}
                >
                    <div
                        className="relative w-full max-w-xl bg-surface border border-border rounded-2xl p-5 sm:p-6 shadow-2xl text-left space-y-4 max-h-[85vh] overflow-y-auto"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex items-center justify-between border-b border-border pb-3">
                            <h3 className="text-base font-black text-foreground flex items-center gap-2">
                                <Sparkles className="w-4 h-4 text-warning" /> {simT.rulesModalTitle}
                            </h3>
                            <button
                                type="button"
                                onClick={() => setShowRulesModal(false)}
                                className="text-muted-foreground hover:text-foreground font-black text-lg p-1 cursor-pointer"
                            >
                                ✕
                            </button>
                        </div>

                        <div className="space-y-3 text-xs text-muted-foreground leading-relaxed">
                            <div className="p-3 rounded-xl bg-warning/10 border border-warning/20 text-warning-foreground">
                                <p className="font-bold text-foreground mb-1">🎯 {simT.rulesTeamTitle}</p>
                                <ul className="space-y-1 list-disc pl-4 text-muted-foreground">
                                    <li><strong className="text-foreground">{simT.rulesTeamRule1Label}</strong> {simT.rulesTeamRule1}</li>
                                    <li><strong className="text-foreground">{simT.rulesTeamRule2Label}</strong> {simT.rulesTeamRule2}</li>
                                    <li><strong className="text-foreground">{simT.rulesTeamRule3Label}</strong> {simT.rulesTeamRule3}</li>
                                    <li><strong className="text-foreground">{simT.rulesTeamRule4Label}</strong> {simT.rulesTeamRule4}</li>
                                </ul>
                            </div>

                            <div className="p-3 rounded-xl bg-surface-raised border border-border">
                                <p className="font-bold text-foreground mb-1">👾 {simT.rulesMonsterTitle}</p>
                                <ol className="space-y-1 list-decimal pl-4">
                                    <li>{simT.rulesMonsterStep1}</li>
                                    <li>{simT.rulesMonsterStep2}</li>
                                    <li>{simT.rulesMonsterStep3}</li>
                                </ol>
                            </div>
                        </div>

                        <div className="flex justify-end pt-2">
                            <button
                                type="button"
                                onClick={() => setShowRulesModal(false)}
                                className="px-4 py-2 rounded-xl bg-warning text-warning-foreground font-black text-xs hover:brightness-110 transition-all cursor-pointer"
                            >
                                {simT.rulesModalGotIt}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );

    // Hors plein écran : le plateau est rendu là où l'appelant le monte (fiche, landing, PiP).
    if (!fullscreen) return simSurface;

    /**
     * **Vraie modale** (`Dialog` Radix) — le MÊME plateau, en plein écran utile :
     *   · overlay + focus piégé + verrouillage du scroll de la page + Échap (natif Radix) ;
     *   · le plateau occupe `flex-1` ⇒ pan et **molette de zoom** s'utilisent sans jamais quitter
     *     le composant (« obligé de s'échapper pour scroller/zoomer ») ;
     *   · prévisu de dégâts + légende dans un **rail** (colonne à droite en grand écran, sous le
     *     plateau sinon) ⇒ plus aucun panneau superposé à la carte.
     */
    return (
        <Dialog
            open
            onOpenChange={(next) => {
                if (!next) setFullscreen(false);
            }}
        >
            <DialogContent
                {...DA_DASHBOARD_SCOPE}
                className="da-portal da-sim-dialog flex h-[97dvh] w-[99vw] max-w-none flex-col gap-0 overflow-hidden rounded-xl p-0 shadow-2xl"
                showCloseButton={false}
                // Échap annule d'abord ce qui est en cours (pose d'un allié/ennemi, cible
                // sélectionnée) ; il ne referme la modale que s'il n'y a rien à annuler.
                onEscapeKeyDown={(event) => {
                    if (placingAlly || placingEnemy || selectedAlly !== null || selectedEnemy !== null) {
                        event.preventDefault();
                        setPlacingAlly(false);
                        setPlacingEnemy(false);
                        setSelectedAlly(null);
                        setSelectedEnemy(null);
                    }
                }}
            >
                <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-background px-3 py-2">
                    <DialogTitle className="flex min-w-0 items-center gap-2 text-sm font-black text-foreground">
                        <Grid className="h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
                        <span className="truncate">
                            {simT.simulatedSpell}{" "}
                            {currentSpell
                                ? locale === "en"
                                    ? currentSpell.nameEn || currentSpell.name
                                    : currentSpell.name
                                : bossName}
                        </span>
                    </DialogTitle>
                    <div className="flex shrink-0 items-center gap-2">
                        {fullscreenToggle()}
                        <button
                            type="button"
                            onClick={() => setFullscreen(false)}
                            aria-label={simT.fullscreenExit}
                            title={simT.fullscreenExit}
                            className="cursor-pointer rounded-lg border border-border bg-surface p-1.5 text-muted-foreground transition-colors hover:bg-elevated hover:text-foreground"
                        >
                            <X className="h-4 w-4" aria-hidden="true" />
                        </button>
                    </div>
                </div>

                <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
                    <div className="flex min-h-0 min-w-0 flex-1 flex-col">{simSurface}</div>
                    <aside
                        data-no-drag
                        className="flex max-h-[48%] w-full shrink-0 flex-col gap-2 overflow-y-auto border-t border-border bg-surface p-3 [scrollbar-width:thin] [scrollbar-color:rgba(255,255,255,0.12)_transparent] lg:max-h-none lg:w-96 lg:border-l lg:border-t-0"
                    >
                        {/* Résumé du plateau : le rail n'est jamais un grand vide quand la prévisu
                            et la légende sont repliées (lot C 27/12/2026). */}
                        <div className="space-y-1.5 rounded-xl border border-border bg-background/60 p-3">
                            <p className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
                                {simT.simulatedSpell}
                            </p>
                            <p className="flex min-w-0 items-center gap-2 text-sm font-bold text-foreground">
                                {activeSpellIconSrc ? (
                                    /* eslint-disable-next-line @next/next/no-img-element */
                                    <img src={activeSpellIconSrc} alt="" className="h-6 w-6 shrink-0 rounded object-contain" />
                                ) : (
                                    <Zap className="h-4 w-4 shrink-0 opacity-70" aria-hidden="true" />
                                )}
                                <span className="truncate">
                                    {currentSpell
                                        ? locale === "en"
                                            ? currentSpell.nameEn || currentSpell.name
                                            : currentSpell.name
                                        : simT.tacticalMapName}
                                </span>
                            </p>
                            <p className="text-[11px] text-muted-foreground">
                                {simT.entity} <strong className="text-foreground">{bossName}</strong>
                            </p>
                            <p className="text-[11px] text-muted-foreground">
                                {simT.map} <strong className="text-foreground">{mapData ? mapData.name : simT.tacticalMapName}</strong>
                            </p>
                            {currentSpell && (
                                <div className="flex flex-wrap gap-1.5 pt-1 text-[10px] font-semibold text-muted-foreground">
                                    <span className="rounded-md border border-border bg-surface px-2 py-0.5">
                                        {currentSpell.apCost ?? 0} PA
                                    </span>
                                    <span className="rounded-md border border-border bg-surface px-2 py-0.5">
                                        {minRange === maxRange ? `${maxRange}` : `${minRange}-${maxRange}`} PO
                                    </span>
                                    {currentSpell.zone && currentSpell.zone.shape !== "Inconnue" && (
                                        <span className="rounded-md border border-border bg-surface px-2 py-0.5">
                                            {simT.zoneShape.replace("{shape}", currentSpell.zone.shape)}
                                        </span>
                                    )}
                                    <span className="rounded-md border border-border bg-surface px-2 py-0.5">
                                        {castTestLos ? simT.los : simT.noLos}
                                    </span>
                                </div>
                            )}
                        </div>
                        {damagePanel(true)}
                        {legendPanel(true)}
                    </aside>
                </div>
            </DialogContent>
        </Dialog>
    );
}
