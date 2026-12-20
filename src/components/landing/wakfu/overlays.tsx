"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useI18n } from "@/lib/i18n/client";

/** Trois portes d'entrée réelles des overlays (dans l'ordre des cartes `landing.overlays`). */
const OVERLAY_HREFS = ["/guides/rush-sylvestre", "/boss", "/overlay/worldmap"] as const;

/**
 * Landing V2 — section « Overlays en jeu » : la fenêtre PiP Gouache flotte sur la
 * scène peinte du donjon Cauchemar, puis trois cartes courtes (Rush, Boss, Carte)
 * mènent aux vraies pages. Aucune image Ankama, aucune fausse démo.
 */
export function LandingOverlays() {
    const { t } = useI18n();
    const p = t.landing.overlayPip;

    return (
        <section id="overlays" className="da-landing-section" aria-labelledby="landing-overlays-title">
            <div className="da-landing-shell">
                <div className="da-landing-showcase da-landing-showcase-overlay">
                    <Image
                        src="/assets/landing/overlays-donjon.webp"
                        alt=""
                        fill
                        sizes="(min-width: 1200px) 1140px, 100vw"
                        className="da-landing-showcase-bg"
                    />
                    <div className="da-landing-showcase-inner">
                        <div className="da-landing-showcase-copy">
                            <p className="da-landing-kicker">{t.landing.guideEyebrow}</p>
                            <h2 id="landing-overlays-title" className="da-landing-h2">
                                {t.landing.guideTitle}
                            </h2>
                            <p className="da-landing-lead">{t.landing.guideSubtitle}</p>
                        </div>

                        <div className="da-landing-showcase-visual flex justify-end">
                            <div className="da-window da-landing-pip min-w-0" data-host="pip" role="group" aria-label={p.chrome}>
                                <div className="da-chrome flex-wrap">
                                    <span className="truncate font-mono text-[10px] uppercase tracking-[0.08em]">{p.chrome}</span>
                                    <span className="inline-flex items-center gap-1.5 text-[10px]">
                                        <span className="da-landing-dot" aria-hidden="true" />
                                        {p.status}
                                    </span>
                                </div>
                                <div className="space-y-3 p-3.5 sm:p-4">
                                    <div className="flex items-center gap-3">
                                        <span className="da-landing-badge-icon h-14 w-14 shrink-0">
                                            <Image
                                                src="/images/songes-bosses/3835_Vortex.png"
                                                alt=""
                                                width={52}
                                                height={52}
                                                aria-hidden="true"
                                            />
                                        </span>
                                        <div className="min-w-0">
                                            <p className="text-base font-semibold text-foreground">{p.title}</p>
                                            <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
                                                {p.subtitle}
                                            </p>
                                        </div>
                                    </div>
                                    <ul className="space-y-1.5 border-t border-border pt-3 text-xs text-foreground">
                                        {p.tips.map((tip) => (
                                            <li key={tip} className="flex items-start gap-2">
                                                <span className="da-landing-dot mt-1.5 shrink-0" aria-hidden="true" />
                                                <span>{tip}</span>
                                            </li>
                                        ))}
                                    </ul>
                                    <div className="da-landing-bar" aria-hidden="true">
                                        <span style={{ width: "38%" }} />
                                    </div>
                                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                                        <span className="da-landing-chip">{p.travel}</span>
                                        <Link
                                            href="/boss"
                                            className="text-xs font-semibold da-landing-acc underline-offset-4 hover:underline"
                                        >
                                            {p.open}
                                        </Link>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                <ul className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-3">
                    {t.landing.overlays.map((overlay, index) => (
                        <li key={overlay.index} className="flex">
                            <article className="da-landing-panel flex w-full flex-col gap-2.5 p-5">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="da-landing-step-num">{overlay.index}</span>
                                    <span className="da-landing-tag">{overlay.scope}</span>
                                </div>
                                <h3 className="da-landing-h3">{overlay.title}</h3>
                                <p className="text-sm leading-relaxed text-muted-foreground">{overlay.detail}</p>
                                <div className="mt-auto pt-2">
                                    <Link
                                        href={OVERLAY_HREFS[index] ?? OVERLAY_HREFS[0]}
                                        className="inline-flex items-center gap-1.5 text-sm font-semibold da-landing-acc underline-offset-4 hover:underline"
                                    >
                                        {overlay.cta}
                                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                                    </Link>
                                </div>
                            </article>
                        </li>
                    ))}
                </ul>
            </div>
        </section>
    );
}
