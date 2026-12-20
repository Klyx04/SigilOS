"use client";

import Link from "next/link";
import { loginWithDiscord } from "@/server/actions/auth-actions";
import { DiscordIcon } from "@/components/shared/icons";
import { useI18n } from "@/lib/i18n/client";
import { ProductWindow } from "./product-window";

interface LandingHeroProps {
    /** Kill-switch God : OFF = on ne promet pas « configurer » (ouverture autonome). */
    autoOnboardingOn?: boolean;
    clientId?: string;
}

/**
 * Landing — premier écran « Gouache Wakfu » : le QG de guilde d'abord.
 *
 * Deux actions seulement : configurer sa guilde (Discord) ou découvrir les
 * outils ouverts. À droite, une fenêtre produit réelle (pas un film ni une
 * fausse démo) avec trois onglets de lecture.
 */
export function LandingHero({ autoOnboardingOn = true }: LandingHeroProps) {
    const { t } = useI18n();

    return (
        <section id="haut" className="da-landing-section pb-10 pt-10 sm:pt-14 lg:pb-16">
            <div className="da-landing-shell grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-center lg:gap-12">
                <div className="da-landing-enter min-w-0">
                    <p className="da-landing-kicker">
                        <span className="da-landing-dot" aria-hidden="true" />
                        {t.landing.badge}
                    </p>

                    <h1 className="da-landing-title">{t.landing.heroTitle}</h1>

                    <p className="da-landing-lead">{t.landing.heroDesc}</p>

                    <div className="mt-7 flex flex-wrap items-center gap-3">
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

                    <div className="mt-7 space-y-1.5 border-t border-border pt-5 text-xs text-muted-foreground">
                        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px]">
                            <span className="font-semibold text-foreground">{t.landing.setupStepsTitle}</span>
                            <span>{t.landing.setupStep1}</span>
                            <span aria-hidden="true">•</span>
                            <span>{t.landing.setupStep2}</span>
                            <span aria-hidden="true">•</span>
                            <span>{t.landing.setupStep3}</span>
                        </p>
                        <p className="text-[11px]">{t.landing.setupEstimate}</p>
                    </div>
                </div>

                <figure className="da-landing-enter min-w-0">
                    <ProductWindow />
                </figure>
            </div>
        </section>
    );
}
