"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import dynamic from "next/dynamic";
import {
    AlertTriangle,
    ArrowLeft,
    CheckCircle2,
    Globe2,
    HelpCircle,
    Loader2,
    LogOut,
    MapPin,
    RotateCcw,
    Target,
    Timer,
    Trophy,
} from "lucide-react";
import { hasKnownGameCoords } from "@/lib/worldmap-tiles";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { MiniGameHeader } from "@/components/games/shell/MiniGameHeader";
import { MiniGameTutorial } from "@/components/games/tutorial/MiniGameTutorial";
import { useMiniGameTutorial } from "@/components/games/tutorial/useMiniGameTutorial";
import {
    startPublicGuesserRound,
    submitPublicGuesserGuess,
    type PublicGuesserMode,
} from "@/server/actions/public-guesser-actions";
import type { Dungeon, MapNode, SubArea, WorldData, WorldInfo } from "@/types/worldmap";

/**
 * Sigil-Guesser public — mode solo sans compte.
 *
 * Le client ne reçoit jamais la carte cible avant la réponse : seulement un
 * jeton opaque (`token`) qui sert la tuile HD via la route de round. La carte
 * interactive permet de placer sa position ; le score et la révélation
 * viennent du serveur après validation.
 */

const LeafletMapCore = dynamic<any>(() => import("@/components/worldmap/leaflet-map-core"), {
    ssr: false,
    loading: () => (
        <div className="da-guesser-map-loading" role="status">
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
            <span>Chargement de la carte…</span>
        </div>
    ),
});

const TOTAL_ROUNDS = 5;
const NORMAL_TIME_SECONDS = 30;
const SPECIAL_TIME_SECONDS = 10;
const NORMAL_WORLD_ID = 1;
/** Mondes exclus du mode Spécial (mêmes règles que `WorldMapService.getRandomMaps`). */
const SPECIAL_EXCLUDED_WORLDS = new Set([1, 3, 19, 29]);
const MAX_SCORE_TOTAL = 6250;
/** Position hors monde pour une expiration sans choix : distance > 100 ⇒ 0 point. */
const TIMEOUT_GUESS = { x: -10_000, y: -10_000 } as const;
const EMPTY_DUNGEONS_BY_MAP = new Map<number, unknown[]>();

type GameMode = PublicGuesserMode;
type Phase = "ready" | "loading" | "playing" | "result" | "finished" | "error";
type TileStatus = "idle" | "loading" | "ready" | "error";

const MODE_CONFIG: Record<GameMode, { label: string; seconds: number }> = {
    NORMAL: { label: "Normal", seconds: NORMAL_TIME_SECONDS },
    SPECIAL: { label: "Spécial", seconds: SPECIAL_TIME_SECONDS },
};

const MODE_OPTIONS: ReadonlyArray<{
    id: GameMode;
    label: string;
    tag: string;
    description: string;
}> = [
    {
        id: "NORMAL",
        label: "Normal",
        tag: "Monde des Douze · 30 s",
        description:
            "Cinq manches sur le Monde des Douze (monde 1), trente secondes par manche. Le mode idéal pour apprendre la carte.",
    },
    {
        id: "SPECIAL",
        label: "Spécial",
        tag: "Multi-mondes · 10 s",
        description:
            "Cinq manches de dix secondes : la carte cible peut se trouver sur n'importe quel monde, et le bon monde est affiché directement. Place ta position sur la carte et valide.",
    },
];

interface GuessPosition {
    x: number;
    y: number;
}

interface PublicTarget {
    x: number;
    y: number;
    worldId: number;
    mapId: number;
    subAreaName?: string;
}

interface RoundResult {
    round: number;
    guess: GuessPosition | null;
    guessWorldId: number;
    timedOut: boolean;
    distance: number;
    score: number;
    target: PublicTarget;
}

interface PublicGuessPayload {
    maps?: MapNode[];
    subareas?: SubArea[];
    dungeons?: Dungeon[];
    worlds?: WorldInfo[];
}

function localizedName(value: unknown): string | null {
    if (typeof value === "string" && value.trim()) return value.trim();
    if (value && typeof value === "object") {
        const record = value as Record<string, unknown>;
        const fr = record.fr;
        const en = record.en;
        if (typeof fr === "string" && fr.trim()) return fr.trim();
        if (typeof en === "string" && en.trim()) return en.trim();
    }
    return null;
}

export function PublicGuesserClient() {
    const reduceMotion = useReducedMotion();

    const [worldMap, setWorldMap] = useState<WorldData | null>(null);
    const [mapLoading, setMapLoading] = useState(true);
    const [mapError, setMapError] = useState<string | null>(null);
    const [mapReloadKey, setMapReloadKey] = useState(0);

    const [mode, setMode] = useState<GameMode>("NORMAL");
    const [selectedWorldId, setSelectedWorldId] = useState<number>(NORMAL_WORLD_ID);
    const [phase, setPhase] = useState<Phase>("ready");
    const [currentRound, setCurrentRound] = useState(0);
    const [token, setToken] = useState<string | null>(null);
    const [tileStatus, setTileStatus] = useState<TileStatus>("idle");
    const [tileAttempt, setTileAttempt] = useState(0);
    const [deadline, setDeadline] = useState<number | null>(null);
    const [timeLeft, setTimeLeft] = useState(NORMAL_TIME_SECONDS);
    const [guess, setGuess] = useState<GuessPosition | null>(null);
    const [result, setResult] = useState<RoundResult | null>(null);
    const [history, setHistory] = useState<RoundResult[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [submitting, setSubmitting] = useState(false);
    const [statusNotice, setStatusNotice] = useState<string | null>(null);

    const phaseRef = useRef<Phase>("ready");
    const roundRef = useRef(0);
    const tokenRef = useRef<string | null>(null);
    const guessRef = useRef<GuessPosition | null>(null);
    const submittingRef = useRef(false);
    const timeoutFiredRef = useRef(false);
    /** Incrémenté à chaque round / abandon : ignore toute réponse serveur tardive. */
    const roundGenerationRef = useRef(0);

    useEffect(() => {
        phaseRef.current = phase;
    }, [phase]);

    useEffect(() => {
        roundRef.current = currentRound;
    }, [currentRound]);

    const tutorial = useMiniGameTutorial({
        gameId: "guesser",
        viewerKey: "guest",
        canAutoOpen: phase === "ready",
    });

    // Données de la carte (mêmes fichiers que la carte publique / map-viewer).
    useEffect(() => {
        let active = true;
        async function load() {
            setMapLoading(true);
            setMapError(null);
            try {
                const [resMap, resWorlds] = await Promise.all([
                    fetch("/game-data/worldmap.json", { cache: "no-cache" }),
                    fetch("/game-data/worlds.json", { cache: "no-cache" }),
                ]);
                if (!resMap.ok || !resWorlds.ok) throw new Error("worldmap");
                const mapJson = (await resMap.json()) as PublicGuessPayload;
                const worldsJson = (await resWorlds.json()) as unknown;
                if (!active) return;
                const worlds = Array.isArray(worldsJson)
                    ? (worldsJson as WorldInfo[])
                    : Array.isArray(mapJson.worlds)
                      ? mapJson.worlds
                      : [];
                setWorldMap({
                    maps: Array.isArray(mapJson.maps) ? mapJson.maps : [],
                    subareas: Array.isArray(mapJson.subareas) ? mapJson.subareas : [],
                    dungeons: Array.isArray(mapJson.dungeons) ? mapJson.dungeons : [],
                    worlds,
                });
            } catch {
                if (active) {
                    setMapError(
                        "Impossible de charger la carte du monde. Vérifie ta connexion puis réessaie.",
                    );
                }
            } finally {
                if (active) setMapLoading(false);
            }
        }
        void load();
        return () => {
            active = false;
        };
    }, [mapReloadKey]);

    const worlds = useMemo(() => worldMap?.worlds ?? [], [worldMap?.worlds]);
    const allMaps = useMemo(() => worldMap?.maps ?? [], [worldMap?.maps]);
    const specialWorlds = useMemo(() => {
        const idsWithMaps = new Set<number>();
        allMaps.forEach((map) => {
            if (map.outdoor && !SPECIAL_EXCLUDED_WORLDS.has(map.worldMap)) {
                idsWithMaps.add(map.worldMap);
            }
        });
        return worlds.filter((world) => idsWithMaps.has(world.id));
    }, [allMaps, worlds]);
    const activeWorld = useMemo(
        () => worlds.find((world) => world.id === selectedWorldId) ?? null,
        [selectedWorldId, worlds],
    );
    const roundTimeSeconds = MODE_CONFIG[mode].seconds;

    // En mode Spécial, garde un monde valide sélectionné (le premier monde jouable par défaut).
    useEffect(() => {
        if (phase !== "ready") return;
        if (mode === "NORMAL") {
            if (selectedWorldId !== NORMAL_WORLD_ID) setSelectedWorldId(NORMAL_WORLD_ID);
            return;
        }
        if (
            specialWorlds.length > 0 &&
            !specialWorlds.some((world) => world.id === selectedWorldId)
        ) {
            setSelectedWorldId(specialWorlds[0].id);
        }
    }, [mode, phase, selectedWorldId, specialWorlds]);

    const activeMaps = useMemo(() => {
        const dungeonMapIds = new Set<number>();
        (worldMap?.dungeons ?? []).forEach((dungeon) => {
            const mapId = dungeon.mapId || dungeon.entranceMapId;
            if (typeof mapId === "number" && mapId > 0) dungeonMapIds.add(mapId);
        });
        return allMaps.filter((map) => {
            if (map.worldMap !== selectedWorldId) return false;
            if (map.outdoor === false && !dungeonMapIds.has(map.id)) return false;
            return true;
        });
    }, [allMaps, selectedWorldId, worldMap?.dungeons]);

    const worldLabel = useCallback(
        (worldId: number) => {
            const world = worlds.find((item) => item.id === worldId);
            return localizedName(world?.name) ?? `Monde ${worldId}`;
        },
        [worlds],
    );

    const mapsByCoords = useMemo(() => {
        const index = new Map<string, MapNode>();
        activeMaps.forEach((map) => {
            if (!hasKnownGameCoords(map)) return;
            const key = `${map.x},${map.y}`;
            const current = index.get(key);
            if (!current) {
                index.set(key, map);
                return;
            }
            const better =
                (map.outdoor && !current.outdoor) ||
                (map.outdoor === current.outdoor && map.id < current.id);
            if (better) index.set(key, map);
        });
        return index;
    }, [activeMaps]);

    const mapsBySubAreaId = useMemo(() => {
        const index = new Map<number, MapNode[]>();
        activeMaps.forEach((map) => {
            const list = index.get(map.subAreaId);
            if (list) list.push(map);
            else index.set(map.subAreaId, [map]);
        });
        return index;
    }, [activeMaps]);

    const subAreasById = useMemo(() => {
        const index = new Map<number, SubArea>();
        (worldMap?.subareas ?? []).forEach((subArea) => index.set(subArea.id, subArea));
        return index;
    }, [worldMap?.subareas]);

    const totalScore = useMemo(
        () => history.reduce((sum, item) => sum + item.score, 0),
        [history],
    );

    const targetZoneName = useMemo(() => {
        if (!result) return null;
        if (result.target.subAreaName) return result.target.subAreaName;
        const targetMap = allMaps.find((map) => map.id === result.target.mapId);
        const subArea = targetMap ? subAreasById.get(targetMap.subAreaId) : undefined;
        return localizedName(subArea?.name);
    }, [allMaps, result, subAreasById]);

    const startRound = useCallback(async (roundNumber: number) => {
        if (submittingRef.current) return;
        const generation = roundGenerationRef.current + 1;
        roundGenerationRef.current = generation;
        setPhase("loading");
        phaseRef.current = "loading";
        setCurrentRound(roundNumber);
        roundRef.current = roundNumber;
        setToken(null);
        tokenRef.current = null;
        setTileStatus("idle");
        setTileAttempt(0);
        setGuess(null);
        guessRef.current = null;
        setResult(null);
        setError(null);
        setStatusNotice(null);
        setDeadline(null);
        setTimeLeft(roundTimeSeconds);
        setSubmitting(false);
        submittingRef.current = false;
        timeoutFiredRef.current = false;
        if (mode === "NORMAL") {
            setSelectedWorldId(NORMAL_WORLD_ID);
        }

        try {
            const response = await startPublicGuesserRound(mode);
            // Réponse tardive d'un round abandonné : on ne touche à rien.
            if (generation !== roundGenerationRef.current) return;
            if ("error" in response) {
                setError(response.error);
                setPhase("error");
                phaseRef.current = "error";
                return;
            }
            tokenRef.current = response.token;
            setToken(response.token);
            setTileStatus("loading");
            setTileAttempt(0);
            const nextDeadline = Date.now() + roundTimeSeconds * 1000;
            setDeadline(nextDeadline);
            setTimeLeft(roundTimeSeconds);
            if (mode === "SPECIAL") {
                // Le serveur révèle le monde de la carte cible (jamais le mapId) :
                // on le sélectionne directement, sans dropdown à chercher.
                const nextWorldId = Number(response.worldId);
                if (Number.isSafeInteger(nextWorldId) && nextWorldId > 0) {
                    setSelectedWorldId(nextWorldId);
                }
            } else {
                setSelectedWorldId(NORMAL_WORLD_ID);
            }
            setPhase("playing");
            phaseRef.current = "playing";
        } catch {
            if (generation !== roundGenerationRef.current) return;
            setError("Impossible de lancer le round. Vérifie ta connexion puis réessaie.");
            setPhase("error");
            phaseRef.current = "error";
        }
    }, [mode, roundTimeSeconds]);

    const startGame = useCallback(async () => {
        setHistory([]);
        setResult(null);
        setStatusNotice(null);
        await startRound(1);
    }, [startRound]);

    const submitGuess = useCallback(async (auto = false) => {
        if (submittingRef.current || phaseRef.current !== "playing") return;
        const activeToken = tokenRef.current;
        if (!activeToken) return;
        const currentGuess = guessRef.current;
        if (!auto && !currentGuess) return;
        const payloadGuess = currentGuess ?? TIMEOUT_GUESS;
        const guessWorldId = mode === "NORMAL" ? NORMAL_WORLD_ID : selectedWorldId;
        const generation = roundGenerationRef.current;

        submittingRef.current = true;
        setSubmitting(true);
        setError(null);
        try {
            const response = await submitPublicGuesserGuess({
                token: activeToken,
                x: payloadGuess.x,
                y: payloadGuess.y,
                worldId: guessWorldId,
            });
            // Partie abandonnée pendant l'envoi : la réponse tardive est ignorée.
            if (generation !== roundGenerationRef.current) return;
            if ("error" in response) {
                setError(response.error);
                return;
            }
            const roundResult: RoundResult = {
                round: roundRef.current,
                guess: currentGuess,
                guessWorldId,
                timedOut: auto && !currentGuess,
                distance: response.distance,
                score: response.score,
                target: response.target,
            };
            setResult(roundResult);
            setHistory((previous) =>
                [...previous.filter((item) => item.round !== roundResult.round), roundResult].sort(
                    (a, b) => a.round - b.round,
                ),
            );
            tokenRef.current = null;
            setToken(null);
            setTileStatus("idle");
            setDeadline(null);
            // En mode Spécial, montre le monde de la solution s'il est affichable (sinon on
            // garde le monde courant pour ne pas bloquer le bouton « Round suivant »).
            if (
                mode === "SPECIAL" &&
                worlds.some((world) => world.id === response.target.worldId)
            ) {
                setSelectedWorldId(response.target.worldId);
            }
            setPhase("result");
            phaseRef.current = "result";
        } catch {
            if (generation !== roundGenerationRef.current) return;
            setError("Impossible d'envoyer la réponse. Réessaie.");
        } finally {
            if (generation === roundGenerationRef.current) {
                submittingRef.current = false;
                setSubmitting(false);
            }
        }
    }, [mode, selectedWorldId, worlds]);

    const submitGuessRef = useRef(submitGuess);
    useEffect(() => {
        submitGuessRef.current = submitGuess;
    }, [submitGuess]);

    // Minuteur par round (30 s en Normal, 10 s en Spécial) — géré côté client, le serveur ne pousse aucun tick.
    useEffect(() => {
        if (phase !== "playing" || deadline === null) return;
        const tick = () => {
            const remainingMs = deadline - Date.now();
            setTimeLeft(Math.max(0, Math.ceil(remainingMs / 1000)));
            if (remainingMs <= 0 && !timeoutFiredRef.current) {
                timeoutFiredRef.current = true;
                void submitGuessRef.current(true);
            }
        };
        tick();
        const intervalId = window.setInterval(tick, 250);
        return () => window.clearInterval(intervalId);
    }, [phase, deadline]);

    const handleMapSelect = useCallback((position: { x?: unknown; y?: unknown } | null) => {
        if (phaseRef.current !== "playing" || submittingRef.current) return;
        if (
            !position ||
            typeof position.x !== "number" ||
            typeof position.y !== "number" ||
            !Number.isFinite(position.x) ||
            !Number.isFinite(position.y)
        ) {
            setGuess(null);
            guessRef.current = null;
            return;
        }
        const next = { x: Math.trunc(position.x), y: Math.trunc(position.y) };
        setGuess(next);
        guessRef.current = next;
    }, []);

    const handleModeSelect = useCallback(
        (nextMode: GameMode) => {
            if (phase !== "ready" || mapLoading || submitting) return;
            setMode(nextMode);
            setError(null);
            setStatusNotice(null);
            setSelectedWorldId(
                nextMode === "NORMAL" ? NORMAL_WORLD_ID : (specialWorlds[0]?.id ?? 2),
            );
        },
        [mapLoading, phase, specialWorlds, submitting],
    );

    /** Quitte la partie à tout moment et revient immédiatement au choix de mode. */
    const handleQuitGame = useCallback(() => {
        // Invalide toute requête en cours (startRound / submitGuess) pour ignorer
        // une réponse serveur tardive après l'abandon.
        roundGenerationRef.current += 1;
        phaseRef.current = "ready";
        roundRef.current = 0;
        tokenRef.current = null;
        guessRef.current = null;
        submittingRef.current = false;
        timeoutFiredRef.current = false;
        setPhase("ready");
        setCurrentRound(0);
        setToken(null);
        setGuess(null);
        setDeadline(null);
        setResult(null);
        setHistory([]);
        setError(null);
        setSubmitting(false);
        setTileStatus("idle");
        setTileAttempt(0);
        setTimeLeft(MODE_CONFIG[mode].seconds);
        setSelectedWorldId(
            mode === "NORMAL" ? NORMAL_WORLD_ID : (specialWorlds[0]?.id ?? 2),
        );
        setStatusNotice("Partie abandonnée. Tu peux choisir un mode pour rejouer.");
    }, [mode, specialWorlds]);

    const mapGuessResult = useMemo(() => {
        if (phase !== "result" || !result) return null;
        return {
            target: {
                x: result.target.x,
                y: result.target.y,
                worldMap: result.target.worldId,
                worldId: result.target.worldId,
            },
            guess: result.guess
                ? {
                      x: result.guess.x,
                      y: result.guess.y,
                      worldId: result.guessWorldId,
                      distance: result.distance,
                  }
                : null,
        };
    }, [phase, result]);

    const selectedPosition = useMemo(() => {
        if (!guess || (phase !== "playing" && phase !== "result")) return null;
        return { x: guess.x, y: guess.y, displayX: guess.x, displayY: guess.y };
    }, [guess, phase]);

    const liveMessage = useMemo(() => {
        if (error) return error;
        if (statusNotice) return statusNotice;
        if (phase === "loading") return `Préparation du round ${Math.max(1, currentRound)}.`;
        if (phase === "playing") {
            const tilePrefix =
                tileStatus === "error"
                    ? "Tuile HD indisponible. Réessaie ou tire une nouvelle carte. "
                    : "";
            return `${tilePrefix}Round ${currentRound} sur ${TOTAL_ROUNDS}, mode ${MODE_CONFIG[mode].label}. Choisis une position sur la carte puis valide.`;
        }
        if (phase === "result" && result) {
            const distanceLabel = result.guess ? `${result.distance} cases` : "aucune position";
            return `Round ${currentRound} terminé. ${result.score} points, distance ${distanceLabel}.`;
        }
        if (phase === "finished") {
            return `Partie terminée. Score total ${totalScore} points sur ${MAX_SCORE_TOTAL}.`;
        }
        return "";
    }, [currentRound, error, mode, phase, result, statusNotice, tileStatus, totalScore]);

    const timerPercent = Math.max(
        0,
        Math.min(100, (timeLeft / roundTimeSeconds) * 100),
    );
    const showGameBoard =
        (phase === "playing" || phase === "result") && worldMap !== null && activeWorld !== null;

    return (
        <div
            data-da="wakfu"
            data-block="emeraude"
            data-reduced-motion={reduceMotion ? "true" : "false"}
            className="da-portal da-map-page da-worldmap-landing da-guesser-landing da-mg-page-public"
        >
            <p className="sr-only" role="status" aria-live="polite">
                {liveMessage}
            </p>

            <section className="da-worldmap-section" aria-labelledby="guesser-titre">
                <div className="da-worldmap-shell">
                    <MiniGameHeader
                        className="da-guesser-head"
                        icon={<Target className="h-6 w-6" aria-hidden="true" />}
                        iconClassName="da-guesser-head-icon"
                        kicker="Sigil-Guesser · Solo sans compte"
                        headingId="guesser-titre"
                        title="Devinez la carte du Monde des Douze"
                        titleClassName="da-worldmap-title"
                        subtitle="Deux modes solo sans compte : Normal (cinq manches de trente secondes sur le Monde des Douze) ou Spécial (cinq manches de dix secondes, la cible peut se cacher sur n'importe quel monde — le bon monde est affiché directement). Observe la tuile HD, place ta position sur la carte interactive et découvre la distance et le score calculés côté serveur. Aucune donnée enregistrée."
                        subtitleClassName="da-worldmap-lead"
                        actions={
                            <div className="da-guesser-head-actions">
                                {(phase === "playing" || phase === "result") && (
                                    <div className="da-guesser-status">
                                        <span className="da-guesser-chip">
                                            Round {currentRound} / {TOTAL_ROUNDS}
                                        </span>
                                        <span className="da-guesser-chip">
                                            {mode === "SPECIAL" ? (
                                                <Globe2 className="h-4 w-4" aria-hidden="true" />
                                            ) : (
                                                <MapPin className="h-4 w-4" aria-hidden="true" />
                                            )}
                                            {MODE_CONFIG[mode].label}
                                        </span>
                                        <span
                                            className="da-guesser-chip"
                                            data-tone={
                                                phase === "playing" &&
                                                timeLeft <=
                                                    Math.min(10, Math.ceil(roundTimeSeconds / 3))
                                                    ? "warn"
                                                    : undefined
                                            }
                                            role="timer"
                                            aria-label={`Temps restant : ${timeLeft} secondes`}
                                        >
                                            <Timer className="h-4 w-4" aria-hidden="true" />
                                            {phase === "playing" ? `${timeLeft} s` : "—"}
                                        </span>
                                        <span className="da-guesser-chip">
                                            <Trophy className="h-4 w-4" aria-hidden="true" />
                                            {totalScore} pts
                                        </span>
                                    </div>
                                )}
                                <button
                                    type="button"
                                    className="da-map-cta da-guesser-help"
                                    onClick={tutorial.openTutorial}
                                    title="Ouvrir le tutoriel Sigil-Guesser"
                                >
                                    <HelpCircle className="h-4 w-4" aria-hidden="true" />
                                    Comment jouer ?
                                </button>
                                {(phase === "loading" || phase === "playing" || phase === "result") && (
                                    <button
                                        type="button"
                                        className="da-map-cta da-guesser-quit"
                                        onClick={handleQuitGame}
                                        title="Quitter la partie et revenir au choix de mode"
                                    >
                                        <LogOut className="h-4 w-4" aria-hidden="true" />
                                        Quitter la partie
                                    </button>
                                )}
                            </div>
                        }
                    />

                    {phase === "ready" && (
                        <div className="da-guesser-ready mt-4">
                            <div className="da-guesser-mode-head">
                                <div className="min-w-0 space-y-1.5">
                                    <h2 className="da-worldmap-section-title">
                                        Choisis ton mode de jeu
                                    </h2>
                                    <p className="da-worldmap-lead">
                                        Le tirage de la carte et le calcul du score restent côté
                                        serveur : le numéro de la carte n'est révélé qu'après ta
                                        validation.
                                    </p>
                                </div>
                            </div>
                            <div
                                className="da-guesser-modes"
                                role="group"
                                aria-label="Mode de jeu"
                            >
                                {MODE_OPTIONS.map((option) => {
                                    const selected = mode === option.id;
                                    return (
                                        <button
                                            key={option.id}
                                            type="button"
                                            className="da-guesser-mode"
                                            data-selected={selected ? "true" : undefined}
                                            aria-pressed={selected}
                                            onClick={() => handleModeSelect(option.id)}
                                            disabled={mapLoading || submitting}
                                        >
                                            <span className="da-worldmap-kicker">
                                                {option.tag}
                                            </span>
                                            <strong className="da-guesser-mode-title">
                                                {option.label}
                                            </strong>
                                            <span className="da-worldmap-note">
                                                {option.description}
                                            </span>
                                        </button>
                                    );
                                })}
                            </div>
                            <div className="da-worldmap-cta-box da-guesser-intro">
                                <div className="min-w-0 space-y-1.5">
                                    <h2 className="da-worldmap-section-title">
                                        {mode === "NORMAL"
                                            ? "Prêt pour le Monde des Douze ?"
                                            : "Prêt pour le défi multi-mondes ?"}
                                    </h2>
                                    <p className="da-worldmap-lead">
                                        {mode === "NORMAL"
                                            ? "Cinq manches de trente secondes sur la carte du Monde des Douze."
                                            : "Cinq manches de dix secondes : le monde de la carte est affiché automatiquement, à toi de viser la bonne tuile."}
                                    </p>
                                    {mapError && (
                                        <p className="da-guesser-error" role="alert">
                                            {mapError}{" "}
                                            <button
                                                type="button"
                                                className="da-map-cta"
                                                onClick={() => setMapReloadKey((key) => key + 1)}
                                            >
                                                Réessayer
                                            </button>
                                        </p>
                                    )}
                                </div>
                                <div className="da-worldmap-cta-actions">
                                    <button
                                        type="button"
                                        className="da-map-cta"
                                        data-variant="main"
                                        onClick={() => void startGame()}
                                        disabled={mapLoading || !activeWorld || submitting}
                                    >
                                        {mapLoading ? (
                                            <Loader2
                                                className="h-4 w-4 animate-spin"
                                                aria-hidden="true"
                                            />
                                        ) : (
                                            <MapPin className="h-4 w-4" aria-hidden="true" />
                                        )}
                                        {mapLoading
                                            ? "Chargement de la carte…"
                                            : `Lancer la partie (${MODE_CONFIG[mode].label})`}
                                    </button>
                                    <Link href="/carte-du-monde" className="da-map-cta">
                                        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                                        Carte du monde
                                    </Link>
                                </div>
                            </div>
                        </div>
                    )}

                    {phase === "loading" && (
                        <div className="da-guesser-panel da-guesser-loading mt-4" role="status">
                            <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                            <span>Préparation du round {Math.max(1, currentRound)}…</span>
                        </div>
                    )}

                    {phase === "error" && (
                        <div className="da-guesser-panel da-guesser-error-panel mt-4" role="alert">
                            <h2 className="da-worldmap-section-title">Partie interrompue</h2>
                            <p className="da-worldmap-lead">
                                {error ?? "Une erreur est survenue. Relance une partie."}
                            </p>
                            <div className="da-guesser-actions">
                                <button
                                    type="button"
                                    className="da-map-cta"
                                    data-variant="main"
                                    onClick={() => void startGame()}
                                    disabled={mapLoading || !activeWorld}
                                >
                                    <RotateCcw className="h-4 w-4" aria-hidden="true" />
                                    Réessayer
                                </button>
                                <Link href="/carte-du-monde" className="da-map-cta">
                                    <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                                    Retour à la carte
                                </Link>
                            </div>
                        </div>
                    )}

                    {showGameBoard && (
                        <div className="da-guesser-board mt-4">
                            <div className="da-guesser-panel">
                                {phase === "playing" && token && (
                                    <>
                                        <div className="da-guesser-tile-frame">
                                            {tileStatus === "error" ? (
                                                <div
                                                    className="da-guesser-tile-fallback"
                                                    role="alert"
                                                >
                                                    <AlertTriangle
                                                        className="h-5 w-5"
                                                        aria-hidden="true"
                                                    />
                                                    <p className="da-guesser-error">
                                                        Impossible de charger la tuile HD de ce
                                                        round. Vérifie ta connexion puis réessaie.
                                                    </p>
                                                    <div className="da-guesser-actions">
                                                        <button
                                                            type="button"
                                                            className="da-map-cta"
                                                            data-variant="main"
                                                            onClick={() => {
                                                                setTileStatus("loading");
                                                                setTileAttempt(
                                                                    (attempt) => attempt + 1,
                                                                );
                                                            }}
                                                        >
                                                            <RotateCcw
                                                                className="h-4 w-4"
                                                                aria-hidden="true"
                                                            />
                                                            Réessayer la tuile
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className="da-map-cta"
                                                            onClick={() =>
                                                                void startRound(currentRound)
                                                            }
                                                            disabled={submitting}
                                                        >
                                                            Nouvelle carte
                                                        </button>
                                                    </div>
                                                </div>
                                            ) : (
                                                <>
                                                    <Image
                                                        key={`${token}-${tileAttempt}`}
                                                        src={`/api/games/geoguesser/round/${token}`}
                                                        alt="Tuile HD du round à localiser sur la carte"
                                                        width={900}
                                                        height={563}
                                                        unoptimized
                                                        priority
                                                        className="da-guesser-tile-img"
                                                        onLoad={() => setTileStatus("ready")}
                                                        onError={() => setTileStatus("error")}
                                                    />
                                                    {tileStatus === "loading" && (
                                                        <p
                                                            className="da-guesser-tile-loading"
                                                            role="status"
                                                        >
                                                            Chargement de la tuile HD…
                                                        </p>
                                                    )}
                                                </>
                                            )}
                                        </div>
                                        <div
                                            className="da-guesser-timerbar"
                                            role="progressbar"
                                            aria-label="Temps restant dans le round"
                                            aria-valuemin={0}
                                            aria-valuemax={roundTimeSeconds}
                                            aria-valuenow={timeLeft}
                                        >
                                            <span
                                                className="da-guesser-timerfill"
                                                style={{ width: `${timerPercent}%` }}
                                            />
                                        </div>
                                        <p className="da-worldmap-note">
                                            {mode === "SPECIAL"
                                                ? "Le monde de la carte est déjà sélectionné : "
                                                : ""}
                                            Clique sur la carte pour placer ta position, puis valide
                                            avant la fin du chronomètre.
                                        </p>
                                    </>
                                )}

                                {phase === "result" && result && (
                                    <>
                                        <p className="da-worldmap-kicker">
                                            Round {currentRound} terminé
                                        </p>
                                        <h2 className="da-worldmap-section-title">
                                            {result.timedOut
                                                ? "Temps écoulé"
                                                : result.distance === 0
                                                  ? "Carte exacte !"
                                                  : "Résultat du round"}
                                        </h2>
                                        {result.timedOut && (
                                            <p className="da-guesser-error">
                                                Temps écoulé — aucune position n'a été validée.
                                            </p>
                                        )}
                                        <div className="da-guesser-result-grid">
                                            <div
                                                className="da-guesser-result-card"
                                                data-kind="guess"
                                            >
                                                <span className="da-worldmap-kicker">Ton choix</span>
                                                <strong className="da-guesser-coords">
                                                    {result.guess
                                                        ? `(${result.guess.x}, ${result.guess.y})`
                                                        : "Aucune position"}
                                                </strong>
                                                {result.guess && mode === "SPECIAL" && (
                                                    <span className="da-worldmap-note">
                                                        {worldLabel(result.guessWorldId)}
                                                    </span>
                                                )}
                                            </div>
                                            <div
                                                className="da-guesser-result-card"
                                                data-kind="target"
                                            >
                                                <span className="da-worldmap-kicker">Solution</span>
                                                <strong className="da-guesser-coords">
                                                    ({result.target.x}, {result.target.y})
                                                </strong>
                                                {targetZoneName && (
                                                    <span className="da-worldmap-note">
                                                        {targetZoneName}
                                                    </span>
                                                )}
                                                {mode === "SPECIAL" && (
                                                    <span className="da-worldmap-note">
                                                        {worldLabel(result.target.worldId)}
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                        {mode === "SPECIAL" &&
                                            result.guess &&
                                            result.guessWorldId !== result.target.worldId && (
                                                <p className="da-worldmap-note">
                                                    Ton choix était sur un autre monde : la
                                                    distance compte comme 1 000 cases.
                                                </p>
                                            )}
                                        <dl className="da-guesser-stats">
                                            <div>
                                                <dt>Distance</dt>
                                                <dd>
                                                    {result.guess
                                                        ? `${result.distance} cases`
                                                        : "—"}
                                                </dd>
                                            </div>
                                            <div>
                                                <dt>Score</dt>
                                                <dd>{result.score} pts</dd>
                                            </div>
                                        </dl>
                                        <div className="da-guesser-actions">
                                            {currentRound < TOTAL_ROUNDS ? (
                                                <button
                                                    type="button"
                                                    className="da-map-cta"
                                                    data-variant="main"
                                                    onClick={() => void startRound(currentRound + 1)}
                                                    disabled={submitting}
                                                >
                                                    Round suivant
                                                </button>
                                            ) : (
                                                <button
                                                    type="button"
                                                    className="da-map-cta"
                                                    data-variant="main"
                                                    onClick={() => {
                                                        setPhase("finished");
                                                        phaseRef.current = "finished";
                                                        setResult(null);
                                                    }}
                                                >
                                                    <CheckCircle2
                                                        className="h-4 w-4"
                                                        aria-hidden="true"
                                                    />
                                                    Voir mon score
                                                </button>
                                            )}
                                        </div>
                                    </>
                                )}
                            </div>

                            <div className="da-guesser-panel da-guesser-map-panel">
                                {mode === "SPECIAL" && (
                                    <div
                                        className="da-guesser-world-picker da-guesser-world-readonly"
                                        role="status"
                                        aria-label={`Monde de la carte : ${worldLabel(selectedWorldId)}`}
                                    >
                                        <span className="da-worldmap-kicker">
                                            <Globe2 className="h-4 w-4" aria-hidden="true" />
                                            {phase === "result"
                                                ? "Monde de la solution"
                                                : "Monde fourni automatiquement"}
                                        </span>
                                        <strong className="da-guesser-world-readonly-name">
                                            Monde de la carte : {worldLabel(selectedWorldId)}
                                        </strong>
                                    </div>
                                )}
                                <div className="da-guesser-map">
                                    <LeafletMapCore
                                        key={`${currentRound}-${phase}-${selectedWorldId}`}
                                        activeWorld={activeWorld}
                                        selectedWorldId={selectedWorldId}
                                        activeMaps={activeMaps}
                                        mapsByCoords={mapsByCoords}
                                        subAreasById={subAreasById}
                                        dungeonsByMapId={EMPTY_DUNGEONS_BY_MAP}
                                        groupedDungeons={[]}
                                        showDebugGrid={false}
                                        showGameOverlays={phase === "result"}
                                        guessResult={mapGuessResult}
                                        selectedPosition={
                                            phase === "result" ? null : selectedPosition
                                        }
                                        setSelectedPosition={handleMapSelect}
                                        setSelectedDungeon={() => {}}
                                        mapsBySubAreaId={mapsBySubAreaId}
                                        isMiniMap={true}
                                        hideUI={false}
                                        interactive={phase === "playing" || phase === "result"}
                                        isSpectator={phase !== "playing"}
                                        participants={undefined}
                                        currentUserId={undefined}
                                        zoneHighlight={false}
                                        pinnedSubareaId={null}
                                        highlightMarker={null}
                                        showPassages={false}
                                        showZaaps={false}
                                        zaaps={undefined}
                                        isOverlay={false}
                                        autoCopyTravel={false}
                                    />
                                </div>
                                {phase === "playing" ? (
                                    <div className="da-guesser-actions">
                                        <span className="da-guesser-coords">
                                            {guess
                                                ? `Position choisie : (${guess.x}, ${guess.y})`
                                                : "Clique sur la carte pour placer ta position."}
                                        </span>
                                        <button
                                            type="button"
                                            className="da-map-cta"
                                            data-variant="main"
                                            onClick={() => void submitGuess(false)}
                                            disabled={!guess || submitting}
                                        >
                                            {submitting ? (
                                                <Loader2
                                                    className="h-4 w-4 animate-spin"
                                                    aria-hidden="true"
                                                />
                                            ) : (
                                                <Target className="h-4 w-4" aria-hidden="true" />
                                            )}
                                            Valider ma position
                                        </button>
                                    </div>
                                ) : (
                                    <p className="da-worldmap-note">
                                        Solution en rouge, ton choix en vert, reliés par la distance
                                        parcourue.
                                    </p>
                                )}
                                {error && phase === "playing" && (
                                    <p className="da-guesser-error" role="alert">
                                        {error}{" "}
                                        {!submitting && timeLeft <= 0 && (
                                            <button
                                                type="button"
                                                className="da-map-cta"
                                                onClick={() => {
                                                    timeoutFiredRef.current = true;
                                                    void submitGuessRef.current(true);
                                                }}
                                            >
                                                Réessayer l'envoi
                                            </button>
                                        )}
                                        {!submitting && (
                                            <button
                                                type="button"
                                                className="da-map-cta"
                                                onClick={() => void startRound(currentRound)}
                                            >
                                                Nouvelle carte
                                            </button>
                                        )}
                                    </p>
                                )}
                            </div>
                        </div>
                    )}

                    {phase === "finished" && (
                        <div className="da-guesser-panel da-guesser-finished mt-4">
                            <p className="da-worldmap-kicker">
                                Partie terminée · Mode {MODE_CONFIG[mode].label}
                            </p>
                            <h2 className="da-worldmap-section-title">
                                Score total : {totalScore} pts / {MAX_SCORE_TOTAL}
                            </h2>
                            <p className="da-worldmap-lead">
                                {TOTAL_ROUNDS} rounds joués. En solo, aucun score n'est enregistré :
                                relance une partie ou ouvre un salon public pour figurer au
                                classement public séparé.
                            </p>
                            <ol className="da-guesser-history">
                                {history.map((item) => (
                                    <li key={item.round} className="da-guesser-history-row">
                                        <span className="da-guesser-history-round">
                                            Round {item.round}
                                        </span>
                                        <span className="da-guesser-coords">
                                            {item.guess
                                                ? `(${item.guess.x}, ${item.guess.y})`
                                                : "Temps écoulé"}{" "}
                                            → ({item.target.x}, {item.target.y})
                                        </span>
                                        <span className="da-guesser-history-score">
                                            {item.score} pts
                                        </span>
                                    </li>
                                ))}
                            </ol>
                            <div className="da-guesser-actions">
                                <button
                                    type="button"
                                    className="da-map-cta"
                                    data-variant="main"
                                    onClick={() => void startGame()}
                                    disabled={submitting}
                                >
                                    <RotateCcw className="h-4 w-4" aria-hidden="true" />
                                    Rejouer
                                </button>
                                <button
                                    type="button"
                                    className="da-map-cta"
                                    onClick={() => {
                                        setPhase("ready");
                                        phaseRef.current = "ready";
                                        setResult(null);
                                        setError(null);
                                        setHistory([]);
                                        setToken(null);
                                        setTileStatus("idle");
                                        setSelectedWorldId(
                                            mode === "NORMAL"
                                                ? NORMAL_WORLD_ID
                                                : (specialWorlds[0]?.id ?? 2),
                                        );
                                    }}
                                    disabled={submitting}
                                >
                                    <Globe2 className="h-4 w-4" aria-hidden="true" />
                                    Changer de mode
                                </button>
                                <Link href="/carte-du-monde" className="da-map-cta">
                                    <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                                    Retour à la carte du monde
                                </Link>
                            </div>
                        </div>
                    )}

                    <p className="da-worldmap-note da-guesser-footnote">
                        Anti-triche : la carte cible est tirée et scellée côté serveur, le score
                        est recalculé à la validation. En solo, aucune donnée de partie n'est
                        stockée ; les salons publics ci-dessous alimentent un classement public
                        séparé (parties publiques sans compte, scores publics pseudonymes).
                    </p>
                </div>
            </section>
            <MiniGameTutorial
                gameId="guesser"
                open={tutorial.open}
                onClose={tutorial.closeTutorial}
                viewerKey="guest"
                block="emeraude"
            />
        </div>
    );
}
