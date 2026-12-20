"use client";

import Image from "next/image";
import Link from "next/link";
import { loginWithDiscord } from "@/server/actions/auth-actions";
import { DiscordIcon } from "@/components/shared/icons";
import { useI18n } from "@/lib/i18n/client";

const DOFUS_EGGS = [
    { key: "dofusSylvestre", img: "/module-dofus/Dofus_Sylvestre.png", pct: 100, done: true },
    { key: "dofusEmeraude", img: "/module-dofus/Dofus_Emeraude.png", pct: 62, done: false },
    { key: "dofusOcre", img: "/module-dofus/Dofus_Ocre.png", pct: 4, done: false },
    { key: "dofusPourpre", img: "/module-dofus/Dofus_Pourpre.png", pct: 31, done: false },
    { key: "dofusTurquoise", img: "/module-dofus/Dofus_Turquoise.png", pct: 18, done: false },
] as const;

/**
 * Landing V2 — progression & entraide Dofus : le sanctuaire Ocre peint porte la
 * fenêtre « Dofusdex de guilde » et ses vrais œufs du dépôt (progression partagée).
 */
interface LandingDofusdexProps {
    /** Kill-switch God : OFF = on ne promet pas « configurer » (ouverture autonome). */
    autoOnboardingOn?: boolean;
}

export function LandingDofusdex({ autoOnboardingOn = true }: LandingDofusdexProps) {
    const { t } = useI18n();
    const d = t.landing.dofusdexSection;
    const m = t.landing.productMockup;
    const g = t.landing.guildDofusMockup;
    const obtained = DOFUS_EGGS.filter((egg) => egg.done).length;
    const rate = Math.round(DOFUS_EGGS.reduce((sum, egg) => sum + egg.pct, 0) / DOFUS_EGGS.length);
    const advanced = [...DOFUS_EGGS].filter((egg) => !egg.done).sort((a, b) => b.pct - a.pct)[0] ?? DOFUS_EGGS[0];

    return (
        <section id="dofusdex" className="da-landing-section" aria-labelledby="landing-dofusdex-title">
            <div className="da-landing-shell">
                <div className="da-landing-showcase">
                    <Image
                        src="/assets/landing/dofusdex-sanctuaire.webp"
                        alt=""
                        fill
                        sizes="(min-width: 1200px) 1140px, 100vw"
                        className="da-landing-showcase-bg"
                    />
                    <div className="da-landing-showcase-inner">
                        <div className="da-landing-showcase-copy">
                            <p className="da-landing-kicker">{d.eyebrow}</p>
                            <h2 id="landing-dofusdex-title" className="da-landing-h2">
                                {d.title}
                            </h2>
                            <p className="da-landing-lead">{d.lead}</p>
                            <div className="mt-6">
                                {autoOnboardingOn ? (
                                    <form action={loginWithDiscord}>
                                        <button type="submit" className="da-btn" data-variant="main">
                                            <DiscordIcon className="h-4 w-4" aria-hidden="true" />
                                            {d.cta}
                                        </button>
                                    </form>
                                ) : (
                                    <Link href="#compte" className="da-btn">
                                        {t.landing.setupAssisted}
                                    </Link>
                                )}
                            </div>
                        </div>

                        <div className="da-landing-showcase-visual min-w-0">
                            <div className="da-window da-landing-reveal min-w-0" data-host="page">
                                <div className="da-chrome flex-wrap">
                                    <span className="font-mono text-[10px] uppercase tracking-[0.08em]">{g.title}</span>
                                    <span className="font-mono text-[10px]">{d.windowMeta}</span>
                                </div>

                                <div className="space-y-3 p-3.5 sm:p-4">
                                    <p className="text-xs text-muted-foreground">{d.windowHint}</p>
                                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
                                        {DOFUS_EGGS.map((egg) => (
                                            <div key={egg.key} className="da-landing-tile flex flex-col items-center gap-1.5 text-center">
                                                <Image
                                                    src={egg.img}
                                                    alt=""
                                                    width={40}
                                                    height={40}
                                                    className="h-10 w-10 object-contain"
                                                    aria-hidden="true"
                                                />
                                                <p className="text-[11px] font-semibold text-foreground">{m[egg.key]}</p>
                                                <div className="da-landing-bar w-full">
                                                    <span style={{ width: `${egg.pct}%` }} />
                                                </div>
                                                <p className="font-mono text-[9px] text-muted-foreground">
                                                    {egg.pct}% · {egg.done ? m.dofusObtained : m.dofusInProgress}
                                                </p>
                                            </div>
                                        ))}
                                    </div>

                                    <dl className="grid grid-cols-1 gap-3 border-t border-border pt-3 text-xs sm:grid-cols-3">
                                        <div>
                                            <dt className="font-mono text-[9px] uppercase tracking-[0.08em] text-muted-foreground">
                                                {g.kpiObtained}
                                            </dt>
                                            <dd className="mt-0.5 text-base font-bold tabular-nums text-foreground">
                                                {obtained} / {DOFUS_EGGS.length}
                                            </dd>
                                        </div>
                                        <div>
                                            <dt className="font-mono text-[9px] uppercase tracking-[0.08em] text-muted-foreground">
                                                {g.kpiRate}
                                            </dt>
                                            <dd className="mt-0.5 text-base font-bold tabular-nums da-landing-acc">{rate} %</dd>
                                        </div>
                                        <div>
                                            <dt className="font-mono text-[9px] uppercase tracking-[0.08em] text-muted-foreground">
                                                {g.kpiAdvanced}
                                            </dt>
                                            <dd className="mt-0.5 truncate text-sm font-semibold text-foreground">
                                                {m[advanced.key]} · {advanced.pct} %
                                            </dd>
                                        </div>
                                    </dl>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </section>
    );
}
