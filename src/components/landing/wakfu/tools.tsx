"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useI18n } from "@/lib/i18n/client";

/**
 * Outils ouverts sans compte — grille scannable des vrais outils publics.
 * La progression Rush est locale au navigateur ; les autres outils sont en
 * consultation libre. Le lien guides renvoie vers l'index `/guides`.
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
            id: "boss",
            name: cards.bossTitle,
            gain: cards.bossGain,
            cta: cards.bossCta,
            href: "/boss",
            icon: "/assets/worldmap/dungeon-boss.png",
            tag: tags.dungeons,
        },
        {
            id: "bestiaire",
            name: cards.bestiaireTitle,
            gain: cards.bestiaireGain,
            cta: cards.bestiaireCta,
            href: "/bestiaire",
            icon: "/assets/dofus/icons/archimonster.png",
            tag: tags.bestiary,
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
        <section id="outils" className="da-landing-section da-landing-rule" aria-labelledby="landing-tools-title">
            <div className="da-landing-shell">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                    <div className="max-w-3xl">
                        <p className="da-landing-kicker">{t.landing.openToolsBadge}</p>
                        <h2 id="landing-tools-title" className="da-landing-h2">
                            {t.landing.openToolsTitle}
                        </h2>
                        <p className="da-landing-lead">{t.landing.openToolsDesc}</p>
                    </div>
                    <Link
                        href="/guides"
                        className="inline-flex shrink-0 items-center gap-1.5 text-sm font-semibold da-landing-acc underline-offset-4 hover:underline"
                    >
                        {t.landing.openToolsGuidesCta}
                    </Link>
                </div>

                <ul className="mt-9 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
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
