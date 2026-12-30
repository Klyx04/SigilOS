"use client";

import { useState } from "react";
import { PublicGuesserLadder } from "./PublicGuesserLadder";
import { PublicGuesserRooms } from "./PublicGuesserRooms";

/** Section « salons publics + classement public » sous le mode solo. */
export function PublicGuesserCommunity() {
    const [ladderVersion, setLadderVersion] = useState(0);

    return (
        <section
            className="da-worldmap-section da-guesser-community"
            aria-labelledby="guesser-community-titre"
        >
            <div className="da-worldmap-shell">
                <div className="da-guesser-community-head">
                    <p className="da-worldmap-kicker">Salons publics · sans compte</p>
                    <h2 id="guesser-community-titre" className="da-worldmap-title">
                        Joue à plusieurs et grimpe au classement public
                    </h2>
                    <p className="da-worldmap-lead">
                        Les parties publiques sont sans compte : un cookie invité httpOnly anonyme
                        porte un pseudo filtré et un identifiant aléatoire. Les salons accueillent
                        jusqu'à 8 joueurs et des spectateurs (mêmes modes Normal et Spécial, score
                        et chrono 100 % serveur). Seuls les salons publics à plusieurs alimentent
                        le classement public ci-dessous, séparé des classements privés de guilde.
                    </p>
                </div>
                <div className="da-guesser-community-grid">
                    <PublicGuesserRooms onGameFinished={() => setLadderVersion((value) => value + 1)} />
                    <PublicGuesserLadder refreshKey={ladderVersion} />
                </div>
            </div>
        </section>
    );
}
