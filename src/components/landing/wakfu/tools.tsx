"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useI18n } from "@/lib/i18n/client";

/**
 * Landing V2 — outils ouverts sans compte : la table du cartographe peinte porte
 * l'entrée « Guides & carte du monde », puis la grille compacte des six outils
 * réels. La progression Rush est locale au navigateur ; le reste est en libre accès.
 */
export function LandingTools() {
    const { t } = useI18n();
    const cards = t.landing.toolsCards;
    const tags = t.landing.openToolsTags;

    const tools = [
        {
            id: "rush",
            name: cards.rushTitle,
            gain: cards.rushGain,
            cta: cards.rushCta,
            href: "/guides/rush-sylvestre",
            icon: "/module-dofus/Dofus_Sylvestre.png",
            tag: tags.quests,
        },
        {
            id: "encyclopedie",
            name: cards.encyclopedieTitle,
            gain: cards.encyclopedieGain,
            cta: cards.encyclopedieCta,
            href: "/boss",
            icon: "/assets/dofus/modules/encyclopedia_2x.png",
            tag: tags.dungeons,
        },
        {
            id: "almanax",
            name: cards.almanaxTitle,
            gain: cards.almanaxGain,
            cta: cards.almanaxCta,
            href: "/almanax",
            icon: "/module-dofus/Dofus_Dolmanax.png",
            tag: tags.ephemeris,
        },
        {
            id: "worldmap",
            name: cards.worldmapTitle,
            gain: cards.worldmapGain,
            cta: cards.worldmapCta,
            href: "/carte-du-monde",
            icon: "/assets/nav/map.png",
            tag: tags.cartography,
        },
        {
            id: "guesser",
            name: cards.guesserTitle,
            gain: cards.guesserGain,
            cta: cards.guesserCta,
            href: "/sigil-guesser",
            icon: "/assets/dofus/game-icons/treasure-map.png",
            tag: tags.game,
        },
        {
            id: "elevage",
            name: cards.elevageTitle,
            gain: cards.elevageGain,
            cta: cards.elevageCta,
            href: "/elevage",
            icon: "/images/guides/elevage/dragodindes.png",
            tag: tags.elevage,
        },
    ];

    return (
        <section id="outils" className="da-landing-section" aria-labelledby="landing-tools-title">
            <div className="da-landing-shell">
                <div className="da-landing-showcase">
                    <Image
                        src="/assets/landing/guides-carte.webp"
                        alt=""
                        fill
                        sizes="(min-width: 1200px) 1140px, 100vw"
                        className="da-landing-showcase-bg"
                    />
                    <div className="da-landing-showcase-inner">
                        <div className="da-landing-showcase-copy">
                            <p className="da-landing-kicker">{t.landing.openToolsBadge}</p>
                            <h2 id="landing-tools-title" className="da-landing-h2">
                                {t.landing.openToolsTitle}
                            </h2>
                            <p className="da-landing-lead">{t.landing.openToolsDesc}</p>
                            <div className="mt-6 flex flex-wrap items-center gap-3">
                                <Link href="/guides" className="da-btn">
                                    {t.landing.openToolsGuidesCta}
                                </Link>
                                <Link href="/carte-du-monde" className="da-btn">
                                    {cards.worldmapCta}
                                </Link>
                            </div>
                        </div>
                    </div>
                </div>

                <ul className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {tools.map((tool) => (
                        <li key={tool.id} className="flex">
                            <Link href={tool.href} className="da-card da-landing-card da-landing-reveal group w-full no-underline">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="da-landing-badge-icon">
                                        <Image src={tool.icon} alt="" width={28} height={28} aria-hidden="true" />
                                    </span>
                                    <span className="da-landing-tag">{tool.tag}</span>
                                </div>
                                <div>
                                    <h3 className="da-landing-h3 text-foreground">{tool.name}</h3>
                                    <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{tool.gain}</p>
                                </div>
                                <div className="mt-auto flex items-center justify-between gap-2 border-t border-border pt-3 text-xs font-semibold text-foreground">
                                    <span>{tool.cta}</span>
                                    <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                                </div>
                            </Link>
                        </li>
                    ))}
                </ul>
            </div>
        </section>
    );
}
