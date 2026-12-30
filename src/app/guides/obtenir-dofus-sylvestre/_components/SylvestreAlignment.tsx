"use client";

import { useMemo, useState } from "react";
import Image from "next/image";
import { ChevronRight, Users } from "lucide-react";
import {
    SYLVESTRE_ALIGNMENT_CITIES,
    SYLVESTRE_ALIGNMENT_ORDERS,
    SYLVESTRE_ALIGNMENT_STAGES,
    SYLVESTRE_ORDERS,
    type SylvestreCityId,
} from "@/lib/sylvestre-guide";

export function SylvestreAlignment() {
    const [cityId, setCityId] = useState<SylvestreCityId>("bonta");

    const city = useMemo(
        () => SYLVESTRE_ALIGNMENT_CITIES.find((entry) => entry.id === cityId) ?? SYLVESTRE_ALIGNMENT_CITIES[0],
        [cityId],
    );
    const orders = useMemo(() => SYLVESTRE_ORDERS.filter((order) => order.city === cityId), [cityId]);

    return (
        <div className="syl-align" data-da="wakfu" data-block={cityId === "bonta" ? "emeraude" : "ocre"}>
            <div className="syl-align-top">
                <div className="syl-align-emblem">
                    <Image
                        src="/assets/dofus/modules/alignment.png"
                        alt=""
                        width={76}
                        height={76}
                        className="syl-align-emblem-img"
                    />
                    <span>Alignement</span>
                </div>

                <div className="syl-align-choice">
                    <p className="syl-align-lead">
                        Ton alignement se choisit <strong>une seule fois</strong> pour de bon : Bonta ou Brâkmar. Il
                        conditionne la série d&apos;alignement, les quêtes d&apos;Ordre et une partie des prérequis du
                        Dofus Ivoire et du Dofus Ébène.
                    </p>
                    <div className="syl-align-switch" role="group" aria-label="Choisir une Cité">
                        {SYLVESTRE_ALIGNMENT_CITIES.map((entry) => (
                            <button
                                key={entry.id}
                                type="button"
                                className="syl-align-city-btn"
                                data-active={entry.id === cityId}
                                aria-pressed={entry.id === cityId}
                                onClick={() => setCityId(entry.id)}
                            >
                                {entry.name}
                                <ChevronRight className="h-4 w-4" aria-hidden="true" />
                            </button>
                        ))}
                    </div>
                    <div className="syl-align-city-summary" aria-live="polite">
                        <p className="syl-align-city-title">
                            <strong>{city.name}</strong> — {city.tagline}
                        </p>
                        <p className="syl-align-city-meta">
                            {city.series} · {city.tone}
                        </p>
                    </div>
                </div>
            </div>

            <div className="syl-align-body">
                <section className="syl-align-orders" aria-labelledby="syl-orders-title">
                    <h3 id="syl-orders-title" className="syl-align-h3">
                        Les 3 Ordres de {city.name}
                    </h3>
                    <ul className="syl-order-list">
                        {orders.map((order) => (
                            <li key={order.id} className="syl-order-card">
                                <div className="syl-order-head">
                                    <div className="syl-order-title">
                                        <span className="syl-order-icon" aria-hidden="true">
                                            <Image src={order.iconSrc} alt="" width={44} height={44} />
                                        </span>
                                        <strong>{order.name}</strong>
                                    </div>
                                    <span>{order.focus}</span>
                                </div>
                                <p>{order.note}</p>
                                <ol className="syl-order-paliers" aria-label="Paliers d'alignement">
                                    {SYLVESTRE_ALIGNMENT_ORDERS.map((palier) => (
                                        <li key={palier}>
                                            <span>{palier}</span>
                                        </li>
                                    ))}
                                </ol>
                            </li>
                        ))}
                    </ul>
                    <p className="syl-align-note">
                        <Users className="h-4 w-4 shrink-0" aria-hidden="true" />
                        Une quête d&apos;Ordre par palier : 20, 40, 60, 80 et 100. Cinq quêtes d&apos;Ordre exigent
                        d&apos;autres joueurs aux paliers élevés — prévois ta guilde.
                    </p>
                </section>

                <section className="syl-align-stages" aria-labelledby="syl-stages-title">
                    <h3 id="syl-stages-title" className="syl-align-h3">
                        La colonne d&apos;alignement en 4 temps
                    </h3>
                    <ol className="syl-stage-list">
                        {SYLVESTRE_ALIGNMENT_STAGES.map((stage) => (
                            <li key={stage.step} className="syl-stage-item">
                                <span className="syl-stage-icon" aria-hidden="true">
                                    <Image src={stage.iconSrc} alt="" width={48} height={48} />
                                </span>
                                <div className="min-w-0">
                                    <strong>
                                        <span className="syl-stage-step">{stage.step}</span> {stage.range}
                                    </strong>
                                    <p>{stage.detail}</p>
                                </div>
                            </li>
                        ))}
                    </ol>
                    <div className="syl-align-visual">
                        <Image
                            src="/assets/landing/overlays-donjon.webp"
                            alt=""
                            fill
                            sizes="(min-width: 1024px) 360px, 100vw"
                            className="syl-align-visual-img"
                        />
                        <p>Ta série d&apos;alignement va du premier palier au palier 100, sans jamais changer de Cité.</p>
                    </div>
                </section>
            </div>
        </div>
    );
}
