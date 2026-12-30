"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, RefreshCw, Trophy } from "lucide-react";
import {
    getPublicGuesserLadder,
    type PublicGuesserLadderResult,
} from "@/server/actions/public-guesser-ladder-actions";

/**
 * Bloc classement public du Sigil-Guesser — séparé des ladders de guilde.
 * Top 20 pseudonyme + rang personnel éventuel (cookie invité). Aucune guilde.
 */
export function PublicGuesserLadder({ refreshKey = 0 }: { refreshKey?: number }) {
    const [result, setResult] = useState<PublicGuesserLadderResult | null>(null);
    const [loading, setLoading] = useState(true);
    const [failed, setFailed] = useState(false);
    const [localReload, setLocalReload] = useState(0);

    const load = useCallback(async () => {
        setLoading(true);
        setFailed(false);
        try {
            const response = await getPublicGuesserLadder();
            if (response.unavailable) {
                setResult(response);
                setFailed(true);
            } else {
                setResult(response);
            }
        } catch {
            setFailed(true);
            setResult({ entries: [], me: null, unavailable: true });
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void load();
    }, [load, refreshKey, localReload]);

    const entries = result?.entries ?? [];
    const me = result?.me ?? null;

    return (
        <div className="da-guesser-panel da-guesser-ladder" aria-labelledby="guesser-ladder-titre">
            <div className="da-guesser-ladder-head">
                <div className="min-w-0 space-y-1">
                    <p className="da-worldmap-kicker">Classement public</p>
                    <h3 id="guesser-ladder-titre" className="da-worldmap-section-title">
                        Meilleurs explorateurs publics
                    </h3>
                    <p className="da-worldmap-note">
                        Scores des salons publics uniquement, pseudonymes invités conservés 90 jours.
                        Aucun lien avec les classements privés de guilde.
                    </p>
                </div>
                <button
                    type="button"
                    className="da-map-cta"
                    onClick={() => setLocalReload((value) => value + 1)}
                    disabled={loading}
                    aria-label="Rafraîchir le classement public"
                >
                    {loading ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                        <RefreshCw className="h-4 w-4" aria-hidden="true" />
                    )}
                    Rafraîchir
                </button>
            </div>

            {loading && entries.length === 0 && (
                <p className="da-guesser-loading" role="status">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Chargement du classement public…
                </p>
            )}

            {failed && !loading && (
                <div className="da-guesser-ladder-error" role="alert">
                    <p className="da-guesser-error">
                        Classement public momentanément indisponible.
                    </p>
                    <button
                        type="button"
                        className="da-map-cta"
                        onClick={() => setLocalReload((value) => value + 1)}
                    >
                        Réessayer
                    </button>
                </div>
            )}

            {!failed && !loading && entries.length === 0 && (
                <p className="da-worldmap-note">
                    Aucun score public pour le moment. Crée un salon public et termine une partie
                    à plusieurs pour ouvrir le tableau.
                </p>
            )}

            {entries.length > 0 && (
                <ol className="da-guesser-ladder-list">
                    {entries.map((entry) => (
                        <li key={`${entry.rank}-${entry.pseudo}`} className="da-guesser-ladder-row">
                            <span className="da-guesser-ladder-rank" aria-label={`Rang ${entry.rank}`}>
                                {entry.rank}
                            </span>
                            <span className="da-guesser-ladder-pseudo">{entry.pseudo}</span>
                            <span className="da-guesser-ladder-score">
                                <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
                                {entry.bestScore} pts
                            </span>
                        </li>
                    ))}
                </ol>
            )}

            {me && (
                <p className="da-guesser-ladder-me" role="status">
                    <strong>Ton meilleur rang public :</strong> #{me.rank} · {me.pseudo} ·{" "}
                    {me.bestScore} pts ({me.gamesPlayed} partie{me.gamesPlayed > 1 ? "s" : ""})
                </p>
            )}
        </div>
    );
}
