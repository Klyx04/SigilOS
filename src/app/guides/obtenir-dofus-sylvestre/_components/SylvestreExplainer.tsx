"use client";

import { useState } from "react";
import Image from "next/image";
import { AlertTriangle, Layers, Timer } from "lucide-react";
import {
    SYLVESTRE_CHAIN_LAYERS,
    SYLVESTRE_TIME_SAVERS,
    SYLVESTRE_TRAPS,
} from "@/lib/sylvestre-guide";

type TabId = "chaine" | "pieges" | "gain";

const TABS: readonly { id: TabId; label: string; icon: typeof Layers }[] = [
    { id: "chaine", label: "Comment ça se construit", icon: Layers },
    { id: "pieges", label: "Les pièges expliqués", icon: AlertTriangle },
    { id: "gain", label: "Ce qui n'est pas obligatoire", icon: Timer },
];

export function SylvestreExplainer() {
    const [activeTab, setActiveTab] = useState<TabId>("chaine");

    return (
        <div className="syl-explainer">
            <div className="syl-tabs" role="tablist" aria-label="Comprendre le Dofus Sylvestre">
                {TABS.map((tab) => {
                    const Icon = tab.icon;
                    const selected = activeTab === tab.id;
                    return (
                        <button
                            key={tab.id}
                            type="button"
                            role="tab"
                            id={`syl-tab-${tab.id}`}
                            aria-selected={selected}
                            aria-controls={`syl-panel-${tab.id}`}
                            tabIndex={selected ? 0 : -1}
                            className="syl-tab"
                            data-active={selected}
                            onClick={() => setActiveTab(tab.id)}
                        >
                            <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                            {tab.label}
                        </button>
                    );
                })}
            </div>

            {activeTab === "chaine" && (
                <div
                    key="chaine"
                    id="syl-panel-chaine"
                    role="tabpanel"
                    aria-labelledby="syl-tab-chaine"
                    className="syl-explainer-panel syl-chain"
                >
                    {SYLVESTRE_CHAIN_LAYERS.map((layer) => (
                        <section key={layer.id} className="syl-chain-layer">
                            <header className="syl-chain-head">
                                <span className="syl-chain-step">{layer.step}</span>
                                <h3>{layer.title}</h3>
                                <p>{layer.explanation}</p>
                            </header>
                            <ul className="syl-chain-items">
                                {layer.items.map((item) => (
                                    <li key={item.label} className="syl-chain-item">
                                        {item.iconSrc ? (
                                            <Image
                                                src={item.iconSrc}
                                                alt=""
                                                width={34}
                                                height={34}
                                                className="syl-chain-icon"
                                            />
                                        ) : (
                                            <span className="syl-chain-bullet" aria-hidden="true" />
                                        )}
                                        <div className="min-w-0">
                                            <strong>{item.label}</strong>
                                            <p>{item.detail}</p>
                                        </div>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    ))}
                </div>
            )}

            {activeTab === "pieges" && (
                <div
                    key="pieges"
                    id="syl-panel-pieges"
                    role="tabpanel"
                    aria-labelledby="syl-tab-pieges"
                    className="syl-explainer-panel syl-trap-grid"
                >
                    {SYLVESTRE_TRAPS.map((trap) => (
                        <article key={trap.id} className="syl-trap-card">
                            <div className="syl-trap-head">
                                <span className="syl-card-icon" aria-hidden="true">
                                    <Image src={trap.iconSrc} alt="" width={44} height={44} />
                                </span>
                                <span className="syl-trap-badge">Piège</span>
                            </div>
                            <h3>{trap.title}</h3>
                            <p className="syl-trap-consequence">{trap.consequence}</p>
                            <div className="syl-trap-avoid">
                                <strong>Comment l&apos;éviter</strong>
                                <p>{trap.avoid}</p>
                            </div>
                        </article>
                    ))}
                </div>
            )}

            {activeTab === "gain" && (
                <div
                    key="gain"
                    id="syl-panel-gain"
                    role="tabpanel"
                    aria-labelledby="syl-tab-gain"
                    className="syl-explainer-panel syl-gain-grid"
                >
                    {SYLVESTRE_TIME_SAVERS.map((item) => (
                        <article key={item.id} className="syl-gain-card">
                            <div className="syl-gain-head">
                                <div className="syl-gain-title">
                                    <span className="syl-card-icon" aria-hidden="true">
                                        <Image src={item.iconSrc} alt="" width={44} height={44} />
                                    </span>
                                    <h3>{item.title}</h3>
                                </div>
                                <span className="syl-gain-badge">{item.gain}</span>
                            </div>
                            <div className="syl-gain-row">
                                <span className="syl-gain-label">On croit souvent</span>
                                <p className="syl-gain-myth">{item.myth}</p>
                            </div>
                            <div className="syl-gain-row">
                                <span className="syl-gain-label">En réalité</span>
                                <p className="syl-gain-reality">{item.reality}</p>
                            </div>
                        </article>
                    ))}
                </div>
            )}
        </div>
    );
}
