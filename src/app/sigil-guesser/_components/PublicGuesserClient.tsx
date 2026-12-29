"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import dynamic from "next/dynamic";
import {
    ArrowLeft,
    CheckCircle2,
    Loader2,
    MapPin,
    RotateCcw,
    Target,
    Timer,
    Trophy,
} from "lucide-react";
import { hasKnownGameCoords } from "@/lib/worldmap-tiles";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import {
    startPublicGuesserRound,
    submitPublicGuesserGuess,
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
const ROUND_TIME_SECONDS = 30;
const NORMAL_WORLD_ID = 1;
const MAX_SCORE_TOTAL = 6250;
/** Position hors monde pour une expiration sans choix : distance > 100 ⇒ 0 point. */
const TIMEOUT_GUESS = { x: -10_000, y: -10_000 } as const;
const EMPTY_DUNGEONS_BY_MAP = new Map<number, unknown[]>();

type Phase = "ready" | "loading" | "playing" | "result" | "finished" | "error";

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

    const [phase, setPhase] = useState<Phase>("ready");
    const [currentRound, setCurrentRound] = useState(0);
    const [token, setToken] = useState<string | null>(null);
    const [deadline, setDeadline] = useState<number | null>(null);
    const [timeLeft, setTimeLeft] = useState(ROUND_TIME_SECONDS);
    const [guess, setGuess] = useState<GuessPosition | null>(null);
    const [result, setResult] = useState<RoundResult | null>(null);
    const [history, setHistory] = useState<RoundResult[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [submitting, setSubmitting] = useState(false);

    const phaseRef = useRef<Phase>("ready");
    const roundRef = useRef(0);
    const tokenRef = useRef<string | null>(null);
    const guessRef = useRef<GuessPosition | null>(null);
    const submittingRef = useRef(false);
    const timeoutFiredRef = useRef(false);

    useEffect(() => {
        phaseRef.current = phase;
    }, [phase]);

    useEffect(() => {
        roundRef.current = currentRound;
    }, [currentRound]);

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
    const activeWorld = useMemo(
        () => worlds.find((world) => world.id === NORMAL_WORLD_ID) ?? null,
        [worlds],
    );
    const allMaps = useMemo(() => worldMap?.maps ?? [], [worldMap?.maps]);

    const activeMaps = useMemo(() => {
        const dungeonMapIds = new Set<number>();
        (worldMap?.dungeons ?? []).forEach((dungeon) => {
            const mapId = dungeon.mapId || dungeon.entranceMapId;
            if (typeof mapId === "number" && mapId > 0) dungeonMapIds.add(mapId);
        });
        return allMaps.filter((map) => {
            if (map.worldMap !== NORMAL_WORLD_ID) return false;
            if (map.outdoor === false && !dungeonMapIds.has(map.id)) return false;
            return true;
        });
    }, [allMaps, worldMap?.dungeons]);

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
        setPhase("loading");
        phaseRef.current = "loading";
        setCurrentRound(roundNumber);
        roundRef.current = roundNumber;
        setToken(null);
        tokenRef.current = null;
        setGuess(null);
        guessRef.current = null;
        setResult(null);
        setError(null);
        setDeadline(null);
        setTimeLeft(ROUND_TIME_SECONDS);
        setSubmitting(false);
        submittingRef.current = false;
        timeoutFiredRef.current = false;

        try {
            const response = await startPublicGuesserRound();
            if ("error" in response) {
                setError(response.error);
                setPhase("error");
                phaseRef.current = "error";
                return;
            }
            tokenRef.current = response.token;
            setToken(response.token);
            const nextDeadline = Date.now() + ROUND_TIME_SECONDS * 1000;
            setDeadline(nextDeadline);
            setTimeLeft(ROUND_TIME_SECONDS);
            setPhase("playing");
            phaseRef.current = "playing";
        } catch {
            setError("Impossible de lancer le round. Vérifie ta connexion puis réessaie.");
            setPhase("error");
            phaseRef.current = "error";
        }
    }, []);

    const startGame = useCallback(async () => {
        setHistory([]);
        setResult(null);
        await startRound(1);
    }, [startRound]);

    const submitGuess = useCallback(async (auto = false) => {
        if (submittingRef.current || phaseRef.current !== "playing") return;
        const activeToken = tokenRef.current;
        if (!activeToken) return;
        const currentGuess = guessRef.current;
        if (!auto && !currentGuess) return;
        const payloadGuess = currentGuess ?? TIMEOUT_GUESS;

        submittingRef.current = true;
        setSubmitting(true);
        setError(null);
        try {
            const response = await submitPublicGuesserGuess({
                token: activeToken,
                x: payloadGuess.x,
                y: payloadGuess.y,
                worldId: NORMAL_WORLD_ID,
            });
            if ("error" in response) {
                setError(response.error);
                return;
            }
            const roundResult: RoundResult = {
                round: roundRef.current,
                guess: currentGuess,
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
            setDeadline(null);
            setPhase("result");
            phaseRef.current = "result";
        } catch {
            setError("Impossible d'envoyer la réponse. Réessaie.");
        } finally {
            submittingRef.current = false;
            setSubmitting(false);
        }
    }, []);

    const submitGuessRef = useRef(submitGuess);
    useEffect(() => {
        submitGuessRef.current = submitGuess;
    }, [submitGuess]);

    // Minuteur 30 s par round — géré côté client, le serveur ne pousse aucun tick.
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
                      worldId: NORMAL_WORLD_ID,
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
        if (phase === "loading") return `Préparation du round ${Math.max(1, currentRound)}.`;
        if (phase === "playing") {
            return `Round ${currentRound} sur ${TOTAL_ROUNDS}. Choisis une position sur la carte puis valide.`;
        }
        if (phase === "result" && result) {
            const distanceLabel = result.guess ? `${result.distance} cases` : "aucune position";
            return `Round ${currentRound} terminé. ${result.score} points, distance ${distanceLabel}.`;
        }
        if (phase === "finished") {
            return `Partie terminée. Score total ${totalScore} points sur ${MAX_SCORE_TOTAL}.`;
        }
        return "";
    }, [currentRound, error, phase, result, totalScore]);

    const timerPercent = Math.max(0, Math.min(100, (timeLeft / ROUND_TIME_SECONDS) * 100));
    const showGameBoard =
        (phase === "playing" || phase === "result") && worldMap !== null && activeWorld !== null;

    return (
        <div
            data-da="wakfu"
            data-block="emeraude"
            data-reduced-motion={reduceMotion ? "true" : "false"}
            className="da-portal da-map-page da-worldmap-landing da-guesser-landing"
        >
            <p className="sr-only" role="status" aria-live="polite">
                {liveMessage}
            </p>

            <section className="da-worldmap-section" aria-labelledby="guesser-titre">
                <div className="da-worldmap-shell">
                    <div className="da-guesser-head">
                        <div className="da-worldmap-hero">
                            <p className="da-worldmap-kicker">Sigil-Guesser · Solo sans compte</p>
                            <h1 id="guesser-titre" className="da-worldmap-title">
                                Devinez la carte du Monde des Douze
                            </h1>
                            <p className="da-worldmap-lead">
                                Cinq manches, trente secondes chacune. Observe la tuile HD, place ta
                                position sur la carte interactive et découvre la distance et le score
                                calculés côté serveur. Gratuit, sans compte, aucune donnée enregistrée.
                            </p>
                        </div>

                        {(phase === "playing" || phase === "result") && (
                            <div className="da-guesser-status">
                                <span className="da-guesser-chip">
                                    Round {currentRound} / {TOTAL_ROUNDS}
                                </span>
                                <span
                                    className="da-guesser-chip"
                                    data-tone={
                                        phase === "playing" && timeLeft <= 10 ? "warn" : undefined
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
                    </div>

                    {phase === "ready" && (
                        <div className="da-worldmap-cta-box da-guesser-intro mt-4">
                            <div className="min-w-0 space-y-1.5">
                                <h2 className="da-worldmap-section-title">Prêt à jouer ?</h2>
                                <p className="da-worldmap-lead">
                                    Chaque round tire une carte du Monde des Douze. Le numéro de la
                                    carte reste scellé jusqu'à ta validation.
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
                                    {mapLoading ? "Chargement de la carte…" : "Lancer la partie"}
                                </button>
                                <Link href="/carte-du-monde" className="da-map-cta">
                                    <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                                    Carte du monde
                                </Link>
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
                                            <Image
                                                key={token}
                                                src={`/api/games/geoguesser/round/${token}`}
                                                alt="Tuile HD du round à localiser sur la carte du Monde des Douze"
                                                width={900}
                                                height={563}
                                                unoptimized
                                                priority
                                                className="da-guesser-tile-img"
                                            />
                                        </div>
                                        <div
                                            className="da-guesser-timerbar"
                                            role="progressbar"
                                            aria-label="Temps restant dans le round"
                                            aria-valuemin={0}
                                            aria-valuemax={ROUND_TIME_SECONDS}
                                            aria-valuenow={timeLeft}
                                        >
                                            <span
                                                className="da-guesser-timerfill"
                                                style={{ width: `${timerPercent}%` }}
                                            />
                                        </div>
                                        <p className="da-worldmap-note">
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
                                            </div>
                                        </div>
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
                                <div className="da-guesser-map">
                                    <LeafletMapCore
                                        key={`${currentRound}-${phase}`}
                                        activeWorld={activeWorld}
                                        selectedWorldId={NORMAL_WORLD_ID}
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
                                        interactive={phase === "playing"}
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
                                    </p>
                                )}
                            </div>
                        </div>
                    )}

                    {phase === "finished" && (
                        <div className="da-guesser-panel da-guesser-finished mt-4">
                            <p className="da-worldmap-kicker">Partie terminée</p>
                            <h2 className="da-worldmap-section-title">
                                Score total : {totalScore} pts / {MAX_SCORE_TOTAL}
                            </h2>
                            <p className="da-worldmap-lead">
                                {TOTAL_ROUNDS} rounds joués. Aucun score n'est enregistré : relance
                                une partie pour retenter ta chance.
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
                                <Link href="/carte-du-monde" className="da-map-cta">
                                    <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                                    Retour à la carte du monde
                                </Link>
                            </div>
                        </div>
                    )}

                    <p className="da-worldmap-note da-guesser-footnote">
                        Anti-triche : la carte cible est tirée et scellée côté serveur, le score
                        est recalculé à la validation. Aucune donnée de partie n'est stockée.
                    </p>
                </div>
            </section>
        </div>
    );
}
