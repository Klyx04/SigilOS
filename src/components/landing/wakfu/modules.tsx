"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useI18n } from "@/lib/i18n/client";
import { ProductWindow } from "./product-window";

const MODULE_ICONS = [
    "/assets/dofus/modules/quest.png",
    "/assets/dofus/modules/calendar.png",
    "/assets/dofus/modules/songes_run.png",
    "/assets/dofus/modules/dofus.png",
    "/assets/dofus/modules/character.png",
    "/assets/dofus/modules/social.png",
    "/assets/dofus/modules/kamas.png",
    "/assets/dofus/modules/timeline.png",
    "/assets/dofus/modules/guide.png",
] as const;

/**
 * Landing V2 — le QG complet : une grande scène peinte (salle de guerre) porte la
 * fenêtre produit dense (onglets accessibles), suivie d'une grille compacte des
 * modules réels (icône + titre + une ligne, sans cartes bordées épaisses).
 * Le catalogue complet reste sur `/modules` (hors barre de navigation).
 */
export function LandingModules() {
    const { t } = useI18n();
    const section = t.landing.modulesSection;

    return (
        <section id="modules" className="da-landing-section" aria-labelledby="landing-modules-title">
            <div className="da-landing-shell">
                <div className="da-landing-showcase">
                    <Image
                        src="/assets/landing/modules-qg.webp"
                        alt=""
                        fill
                        sizes="(min-width: 1200px) 1140px, 100vw"
                        className="da-landing-showcase-bg"
                    />
                    <div className="da-landing-showcase-inner">
                        <div className="da-landing-showcase-copy">
                            <p className="da-landing-kicker">{section.eyebrow}</p>
                            <h2 id="landing-modules-title" className="da-landing-h2">
                                {section.title}
                            </h2>
                            <p className="da-landing-lead">{section.subtitle}</p>
                            <div className="mt-6">
                                <Link href="/modules" className="da-btn">
                                    {section.cta}
                                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                                </Link>
                            </div>
                        </div>
                        <div className="da-landing-showcase-visual min-w-0">
                            <ProductWindow />
                        </div>
                    </div>
                </div>

                <ul className="da-landing-modules-grid mt-8">
                    {section.items.map((item, index) => (
                        <li key={item.title} className="da-landing-module">
                            <span className="da-landing-badge-icon">
                                <Image
                                    src={MODULE_ICONS[index] ?? MODULE_ICONS[0]}
                                    alt=""
                                    width={28}
                                    height={28}
                                    aria-hidden="true"
                                />
                            </span>
                            <div className="min-w-0">
                                <h3 className="da-landing-mod-title">{item.title}</h3>
                                <p className="da-landing-mod-desc">{item.desc}</p>
                            </div>
                        </li>
                    ))}
                </ul>
            </div>
        </section>
    );
}
