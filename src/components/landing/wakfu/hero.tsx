"use client";

import Image from "next/image";
import Link from "next/link";
import { loginWithDiscord } from "@/server/actions/auth-actions";
import { DiscordIcon } from "@/components/shared/icons";
import { useI18n } from "@/lib/i18n/client";

interface LandingHeroProps {
    /** Kill-switch God : OFF = on ne promet pas « configurer » (ouverture autonome). */
    autoOnboardingOn?: boolean;
}

/**
 * Landing V2 — hero en **carte unique** : promesse courte, deux actions, puis la
 * grande illustration originale (orage, port, deux voyageurs de dos) avec l'encart
 * Rush Sylvestre posé dessus. Aucun asset Ankama : l'illustration est la nôtre.
 *
 * Le bloc « Mise en route » sort du hero (direction la section compte/FAQ).
 */
export function LandingHero({ autoOnboardingOn = true }: LandingHeroProps) {
    const { t } = useI18n();
    const rush = t.landing.heroRush;

    return (
        <section id="haut" className="da-landing-hero">
            <div className="da-landing-shell">
                <div className="da-landing-hero-card">
                    <div className="da-landing-hero-head">
                        <div className="min-w-0">
                            <p className="da-landing-kicker">
                                <span className="da-landing-dot" aria-hidden="true" />
                                {t.landing.badge}
                            </p>
                            <h1 className="da-landing-title">{t.landing.heroTitle}</h1>
                            <p className="da-landing-lead">{t.landing.heroDesc}</p>
                        </div>

                        <div className="da-landing-hero-actions">
                            <div className="flex flex-wrap items-center gap-3">
                                <form action={loginWithDiscord}>
                                    <button type="submit" className="da-btn" data-variant="main">
                                        <DiscordIcon className="h-4 w-4" aria-hidden="true" />
                                        {autoOnboardingOn ? t.landing.ctaConfigure : t.landing.setupAssisted}
                                    </button>
                                </form>
                                <Link href="#outils" className="da-btn">
                                    {t.landing.ctaTools}
                                </Link>
                            </div>
                            <p className="da-landing-hero-note">{t.landing.heroOpenNote}</p>
                            <ul className="da-landing-hero-quick">
                                {[
                                    {
                                        href: "/guides/rush-sylvestre",
                                        icon: "/module-dofus/Dofus_Sylvestre.png",
                                        label: t.tools.rushTitle,
                                    },
                                    {
                                        href: "/boss",
                                        icon: "/assets/worldmap/dungeon-boss.png",
                                        label: t.tools.bossTitle,
                                    },
                                    {
                                        href: "/bestiaire",
                                        icon: "/assets/dofus/icons/archimonster.png",
                                        label: t.tools.bestiaireTitle,
                                    },
                                    {
                                        href: "/carte-du-monde",
                                        icon: "/assets/nav/map.png",
                                        label: t.tools.worldmapTitle,
                                    },
                                ].map((quick) => (
                                    <li key={quick.href}>
                                        <Link href={quick.href} className="da-landing-quick-link">
                                            <Image
                                                src={quick.icon}
                                                alt=""
                                                width={16}
                                                height={16}
                                                aria-hidden="true"
                                                className="h-4 w-4 shrink-0 object-contain"
                                            />
                                            <span>{quick.label}</span>
                                        </Link>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    </div>

                    <figure className="da-landing-hero-art">
                        <Image
                            src="/assets/landing/hero-orage.webp"
                            alt={t.landing.heroArtAlt}
                            width={1600}
                            height={900}
                            priority
                            sizes="(min-width: 1200px) 1140px, 100vw"
                            className="da-landing-hero-img"
                        />
                        <div className="da-landing-brush" aria-hidden="true">
                            2/12
                        </div>
                        <div
                            className="da-landing-hero-rush"
                            role="group"
                            aria-label={`${rush.title} — ${rush.step}`}
                        >
                            <p className="da-landing-rush-title">{rush.title}</p>
                            <p className="da-landing-rush-step">{rush.step}</p>
                            <div className="da-landing-bar" aria-hidden="true">
                                <span style={{ width: "4%" }} />
                            </div>
                            <div className="da-landing-rush-row">
                                <span>{rush.task}</span>
                                <span className="da-landing-chip">{rush.coords}</span>
                            </div>
                        </div>
                    </figure>
                </div>
            </div>
        </section>
    );
}
