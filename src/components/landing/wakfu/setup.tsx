"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { loginWithDiscord } from "@/server/actions/auth-actions";
import { DiscordIcon } from "@/components/shared/icons";
import { AccessRequestModal } from "../AccessRequestModal";
import { useI18n } from "@/lib/i18n/client";

interface LandingSetupProps {
    clientId?: string;
    autoOnboardingOn?: boolean;
}

/**
 * Landing V2 — compte Discord gratuit, mise en route et FAQ. Le feu de camp peint
 * (communauté) porte la promesse du compte ; le kill-switch God `autoOnboardingOn`
 * reste respecté : OFF = aucun bouton ne promet l'ouverture autonome.
 */
export function LandingSetup({ clientId = "", autoOnboardingOn = true }: LandingSetupProps) {
    const { t } = useI18n();
    const account = t.landing.accountSection;
    const [showAccessModal, setShowAccessModal] = useState(false);

    return (
        <section id="compte" className="da-landing-section" aria-labelledby="landing-account-title">
            <div className="da-landing-shell">
                <div className="da-landing-showcase">
                    <Image
                        src="/assets/landing/communaute-camp.webp"
                        alt=""
                        fill
                        sizes="(min-width: 1200px) 1140px, 100vw"
                        className="da-landing-showcase-bg"
                    />
                    <div className="da-landing-showcase-inner">
                        <div className="da-landing-showcase-copy">
                            <p className="da-landing-kicker">{account.eyebrow}</p>
                            <h2 id="landing-account-title" className="da-landing-h2">
                                {account.title}
                            </h2>
                            <p className="da-landing-lead">{account.intro}</p>

                            <ul className="mt-5 space-y-2">
                                {account.benefits.map((benefit) => (
                                    <li key={benefit} className="flex items-start gap-2.5 text-sm leading-relaxed text-foreground">
                                        <span className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[3px] border border-border bg-background font-mono text-[10px] font-bold text-success">
                                            ✓
                                        </span>
                                        <span>{benefit}</span>
                                    </li>
                                ))}
                            </ul>

                            <div className="mt-6">
                                <form action={loginWithDiscord}>
                                    <button type="submit" className="da-btn" data-variant="main">
                                        <DiscordIcon className="h-4 w-4" aria-hidden="true" />
                                        {account.cta}
                                    </button>
                                </form>
                                <p className="mt-3 max-w-[52ch] text-xs leading-relaxed text-muted-foreground">{account.note}</p>
                            </div>
                        </div>

                        <div className="da-landing-panel min-w-0 p-5 sm:p-6">
                            <p className="da-landing-kicker">{t.landing.setupEyebrow}</p>
                            <h3 className="da-landing-h3 mt-2">{account.setupTitle}</h3>
                            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{account.setupDesc}</p>

                            <ol className="mt-5">
                                {t.landing.setupSteps.map((step, index) => (
                                    <li key={step.title} className="da-landing-step">
                                        <span className="da-landing-step-num">{String(index + 1).padStart(2, "0")}</span>
                                        <div className="min-w-0">
                                            <p className="text-sm font-semibold text-foreground">{step.title}</p>
                                            <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">{step.detail}</p>
                                        </div>
                                    </li>
                                ))}
                            </ol>

                            <div className="mt-5 flex flex-wrap items-center gap-3">
                                {autoOnboardingOn && (
                                    <form action={loginWithDiscord}>
                                        <button type="submit" className="da-btn" data-variant="main">
                                            {t.landing.ctaConfigure}
                                        </button>
                                    </form>
                                )}
                                <button
                                    type="button"
                                    onClick={() => setShowAccessModal(true)}
                                    className="da-btn"
                                    data-variant={autoOnboardingOn ? undefined : "main"}
                                >
                                    {t.landing.setupAssisted}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>

                <div className="mt-12 grid gap-8 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
                    <div>
                        <h2 className="da-landing-h2">{t.landing.faqTitle}</h2>
                        <p className="mt-4 text-sm">
                            <Link href="/legal/faq" className="font-semibold da-landing-acc underline-offset-4 hover:underline">
                                {t.landing.faqFullHelp}
                            </Link>
                        </p>
                    </div>

                    <div className="min-w-0 space-y-2">
                        {t.landing.faqItems.map((item, index) => (
                            <details key={item.q} className="da-conseil" open={index === 0}>
                                <summary>{item.q}</summary>
                                <div className="da-conseil-body">
                                    <p>{item.a}</p>
                                </div>
                            </details>
                        ))}
                    </div>
                </div>
            </div>

            <AccessRequestModal
                open={showAccessModal}
                onClose={() => setShowAccessModal(false)}
                autoOnboardingOn={autoOnboardingOn}
                clientId={clientId}
                wakfu
            />
        </section>
    );
}
