"use client";

import Image from "next/image";
import { useI18n } from "@/lib/i18n/client";

/**
 * Section « Du salon Discord au groupe complet » — la boucle Discord ↔ SigilOS.
 * Visuel statique (pas de fausse démo interactive) : une annonce Discord et la
 * fiche de sortie réelle, côte à côte, puis les 5 étapes de la soirée type.
 */
export function LandingWorkflow() {
    const { t } = useI18n();
    const d = t.landing.discordEmbedMockup;
    const j = t.landing.djPostMockup;

    return (
        <section id="discord" className="da-landing-section da-landing-rule" aria-labelledby="landing-workflow-title">
            <div className="da-landing-shell">
                <div className="max-w-3xl">
                    <p className="da-landing-kicker">{t.landing.workflowEyebrow}</p>
                    <h2 id="landing-workflow-title" className="da-landing-h2">
                        {t.landing.workflowTitle}
                    </h2>
                    <p className="da-landing-lead">{t.landing.workflowSubtitle}</p>
                </div>

                <div className="mt-9 grid gap-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-start lg:gap-10">
                    <div className="da-window da-landing-reveal min-w-0" data-host="page">
                        <div className="da-chrome flex-wrap">
                            <span className="font-mono text-[10px] uppercase tracking-[0.1em]">
                                {t.landing.workflowTabs.discord} ⇄ {t.landing.workflowTabs.web}
                            </span>
                            <span className="inline-flex items-center gap-1.5 text-[10px]">
                                <span className="da-landing-dot" aria-hidden="true" />
                                {j.statusOpen}
                            </span>
                        </div>

                        <div className="grid gap-3 p-3 sm:grid-cols-2 sm:p-4">
                            {/* Côté Discord */}
                            <div className="da-landing-tile flex min-w-0 flex-col gap-2.5">
                                <div className="flex items-center gap-2">
                                    <span className="da-landing-badge-icon">
                                        <Image src="/images/songes-bosses/3835_Vortex.png" alt="" width={28} height={28} />
                                    </span>
                                    <div className="min-w-0">
                                        <p className="truncate text-xs font-semibold text-foreground">{d.threadTitle}</p>
                                        <p className="font-mono text-[9px] uppercase tracking-[0.08em] text-muted-foreground">
                                            {d.lookingForCompanions}
                                        </p>
                                    </div>
                                </div>
                                <dl className="grid grid-cols-2 gap-x-2 gap-y-1.5 text-[11px]">
                                    <div>
                                        <dt className="font-mono text-[9px] uppercase tracking-[0.08em] text-muted-foreground">
                                            {d.labelDungeon}
                                        </dt>
                                        <dd className="font-semibold text-foreground">{d.dungeonName}</dd>
                                    </div>
                                    <div>
                                        <dt className="font-mono text-[9px] uppercase tracking-[0.08em] text-muted-foreground">
                                            {d.labelDate}
                                        </dt>
                                        <dd className="text-foreground">{d.dateTime}</dd>
                                    </div>
                                    <div>
                                        <dt className="font-mono text-[9px] uppercase tracking-[0.08em] text-muted-foreground">
                                            {d.labelAchievements}
                                        </dt>
                                        <dd className="text-foreground">{d.achievementName}</dd>
                                    </div>
                                    <div>
                                        <dt className="font-mono text-[9px] uppercase tracking-[0.08em] text-muted-foreground">
                                            {d.labelMembers}
                                        </dt>
                                        <dd className="da-landing-acc">{d.labelMembersCount}</dd>
                                    </div>
                                </dl>
                                <div className="mt-auto flex flex-wrap gap-1.5 border-t border-border pt-2 text-[10px] font-semibold">
                                    <span className="rounded border border-border bg-background px-2 py-1 text-foreground">
                                        {d.btnRegister}
                                    </span>
                                    <span className="rounded border border-border px-2 py-1 text-muted-foreground">
                                        {d.btnViewSite}
                                    </span>
                                </div>
                            </div>

                            {/* Côté SigilOS */}
                            <div className="da-landing-tile flex min-w-0 flex-col gap-2.5">
                                <div className="flex items-start justify-between gap-2">
                                    <div className="flex min-w-0 items-start gap-2">
                                        <span className="da-landing-badge-icon">
                                            <Image src="/images/songes-bosses/3835_Vortex.png" alt="" width={28} height={28} />
                                        </span>
                                        <div className="min-w-0">
                                            <p className="font-mono text-[9px] uppercase tracking-[0.08em] da-landing-acc">
                                                {j.badgeDungeon} · {j.dungeonLevel}
                                            </p>
                                            <p className="text-sm font-semibold text-foreground">{d.dungeonName}</p>
                                        </div>
                                    </div>
                                    <span className="da-landing-tag" data-tone="acc">{j.statusOpen}</span>
                                </div>
                                <div className="space-y-1.5 text-[11px]">
                                    <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.06em] text-foreground">
                                        {j.dateSchedule}
                                    </p>
                                    <p className="text-muted-foreground">{j.neededClasses}</p>
                                </div>
                                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
                                    <span className="font-mono text-[10px] text-muted-foreground">2 / 4</span>
                                    <span className="rounded border border-border bg-background px-2 py-1 text-[10px] font-semibold text-foreground">
                                        {j.join}
                                    </span>
                                </div>
                            </div>
                        </div>
                    </div>

                    <ol className="min-w-0">
                        {t.landing.workflowSteps.map((step, index) => (
                            <li key={step.title} className="da-landing-step">
                                <span className="da-landing-step-num">{String(index + 1).padStart(2, "0")}</span>
                                <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <h3 className="text-sm font-semibold text-foreground">{step.title}</h3>
                                        <span className="da-landing-tag">{step.surface}</span>
                                    </div>
                                    <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{step.detail}</p>
                                </div>
                            </li>
                        ))}
                    </ol>
                </div>
            </div>
        </section>
    );
}
