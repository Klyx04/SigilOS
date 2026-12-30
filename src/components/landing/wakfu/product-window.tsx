"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import Image from "next/image";
import { useI18n } from "@/lib/i18n/client";
import { KRALAMOURE_ICON_PATH } from "@/lib/calendar-event-images";

type MockTab = "dashboard" | "outings" | "dofusdex";

const TAB_IDS: MockTab[] = ["dashboard", "outings", "dofusdex"];

const DOFUS_ITEMS = [
    { key: "dofusSylvestre", img: "/module-dofus/Dofus_Sylvestre.png", pct: 100, done: true },
    { key: "dofusEmeraude", img: "/module-dofus/Dofus_Emeraude.png", pct: 62, done: false },
    { key: "dofusOcre", img: "/module-dofus/Dofus_Ocre.png", pct: 4, done: false },
    { key: "dofusPourpre", img: "/module-dofus/Dofus_Pourpre.png", pct: 31, done: false },
] as const;

/**
 * Fenêtre produit du hero — aperçu fidèle (et sobre) du QG de guilde en Gouache.
 *
 * Ce n'est pas une fausse démo : trois onglets de lecture montrent de vraies
 * surfaces du produit (tableau de bord, sortie DJ, Dofusdex) avec les assets
 * réels du jeu. Aucun bouton de la maquette n'est focusable : seuls les onglets
 * sont interactifs, le reste est un visuel décoratif.
 */
export function ProductWindow() {
    const { t } = useI18n();
    const m = t.landing.productMockup;
    const [tab, setTab] = useState<MockTab>("dashboard");
    const tabRefs = useRef<Record<MockTab, HTMLButtonElement | null>>({
        dashboard: null,
        outings: null,
        dofusdex: null,
    });

    const tabs: { id: MockTab; label: string }[] = [
        { id: "dashboard", label: m.tabDashboard },
        { id: "outings", label: m.tabOutings },
        { id: "dofusdex", label: m.tabDofusdex },
    ];

    function onTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
        if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        let next = index;
        if (event.key === "ArrowRight") next = (index + 1) % TAB_IDS.length;
        if (event.key === "ArrowLeft") next = (index - 1 + TAB_IDS.length) % TAB_IDS.length;
        if (event.key === "Home") next = 0;
        if (event.key === "End") next = TAB_IDS.length - 1;
        const nextId = TAB_IDS[next];
        setTab(nextId);
        tabRefs.current[nextId]?.focus();
    }

    return (
        <div
            className="da-window w-full text-left"
            data-host="page"
            role="group"
            aria-label={`${m.chrome} — ${m.guildName}`}
        >
            <div className="da-chrome flex-wrap">
                <span className="inline-flex min-w-0 items-center gap-2">
                    <Image src="/assets/ui/logo-v2.png" alt="" width={16} height={16} className="h-4 w-4 shrink-0 object-contain" />
                    <span className="truncate">{m.chrome}</span>
                </span>
                <span className="inline-flex items-center gap-1.5 text-[10px]">
                    <span className="da-landing-dot" aria-hidden="true" />
                    {m.inGame}
                </span>
            </div>

            <div className="da-landing-mock min-w-0 flex-1">
                <aside className="da-landing-mock-side" aria-hidden="true">
                    <div className="flex items-center gap-1.5 px-1.5 pb-2">
                        <Image
                            src="/assets/dofus/modules/guild.png"
                            alt=""
                            width={18}
                            height={18}
                            className="h-5 w-5 shrink-0 object-contain"
                        />
                        <div className="min-w-0">
                            <p className="text-[10px] font-semibold uppercase leading-tight tracking-[0.1em] text-muted-foreground">
                                {m.guildName}
                            </p>
                            <p className="font-mono text-[9px] text-muted-foreground">{m.guildServer}</p>
                        </div>
                    </div>
                    {[
                        { num: "01", label: m.sidebarDashboard, active: tab === "dashboard" },
                        { num: "02", label: m.sidebarOutings, active: tab === "outings" },
                        { num: "03", label: m.sidebarDofusdex, active: tab === "dofusdex" },
                        { num: "04", label: m.sidebarMembers, active: false },
                    ].map((item) => (
                        <span key={item.num} className="da-landing-mock-nav" data-active={item.active ? "true" : "false"}>
                            <span className="da-landing-mock-num">{item.num}</span>
                            <span className="truncate">{item.label}</span>
                        </span>
                    ))}
                </aside>

                <div className="da-landing-mock-body min-w-0">
                    <div role="tablist" aria-label={m.chrome} className="flex flex-wrap gap-1 border-b border-border pb-2">
                        {tabs.map((item, index) => (
                            <button
                                key={item.id}
                                ref={(node) => {
                                    tabRefs.current[item.id] = node;
                                }}
                                type="button"
                                role="tab"
                                id={`landing-mock-tab-${item.id}`}
                                aria-selected={tab === item.id}
                                aria-controls="landing-mock-panel"
                                tabIndex={tab === item.id ? 0 : -1}
                                onClick={() => setTab(item.id)}
                                onKeyDown={(event) => onTabKeyDown(event, index)}
                                className="da-landing-mock-tab"
                            >
                                {item.label}
                            </button>
                        ))}
                    </div>

                    <div
                        key={tab}
                        id="landing-mock-panel"
                        role="tabpanel"
                        aria-labelledby={`landing-mock-tab-${tab}`}
                        className="da-landing-panel-enter mt-3 space-y-2.5"
                    >
                        {tab === "dashboard" && (
                            <>
                                <div className="da-landing-tile flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                    <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] da-landing-acc">
                                        {m.today}
                                    </span>
                                    <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground">
                                        <span className="text-foreground">{m.poll}</span>
                                        <span className="font-semibold da-landing-acc">{m.vote}</span>
                                        <span>{m.almanax}</span>
                                    </span>
                                </div>

                                <div className="grid gap-2.5 sm:grid-cols-2">
                                    <div className="da-landing-tile space-y-2">
                                        <div className="flex items-center gap-2">
                                            <span className="da-landing-badge-icon">
                                                <Image src={KRALAMOURE_ICON_PATH} alt="" width={30} height={30} />
                                            </span>
                                            <div className="min-w-0">
                                                <p className="font-mono text-[9px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                                                    {m.nextEvent}
                                                </p>
                                                <p className="text-xs font-semibold text-foreground">{m.eventName}</p>
                                            </div>
                                        </div>
                                        <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                                            <span>{m.eventTime}</span>
                                            <span className="da-landing-tag" data-tone="acc">{m.eventRegistered}</span>
                                        </div>
                                    </div>

                                    <div className="da-landing-tile space-y-2">
                                        <div className="flex items-center justify-between gap-2">
                                            <p className="font-mono text-[9px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                                                {m.groupsTitle}
                                            </p>
                                            <span className="da-landing-tag">{m.sidebarOutings}</span>
                                        </div>
                                        <div className="space-y-1.5 text-[11px]">
                                            <div className="flex items-center justify-between gap-2">
                                                <span className="truncate text-foreground">{m.groupVortex}</span>
                                                <span className="font-mono font-semibold da-landing-acc">{m.groupVortexSlots}</span>
                                            </div>
                                            <div className="flex items-center justify-between gap-2">
                                                <span className="truncate text-muted-foreground">{m.groupWhale}</span>
                                                <span className="font-mono font-semibold text-success">{m.groupWhaleSlots}</span>
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                <div className="da-landing-tile flex items-center justify-between gap-3">
                                    <div className="flex min-w-0 items-center gap-2">
                                        <span className="da-landing-badge-icon">
                                            <Image src="/assets/dofus/modules/dofus.png" alt="" width={26} height={26} />
                                        </span>
                                        <div className="min-w-0">
                                            <p className="font-mono text-[9px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                                                {m.dofusTitle}
                                            </p>
                                            <p className="truncate text-xs font-semibold text-foreground">{m.dofusSubtitle}</p>
                                        </div>
                                    </div>
                                    <div className="hidden shrink-0 items-center gap-1 sm:flex">
                                        {DOFUS_ITEMS.map((item) => (
                                            <Image
                                                key={item.key}
                                                src={item.img}
                                                alt=""
                                                width={24}
                                                height={24}
                                                className="h-6 w-6 object-contain"
                                                aria-hidden="true"
                                            />
                                        ))}
                                    </div>
                                </div>
                            </>
                        )}

                        {tab === "outings" && (
                            <div className="da-landing-tile space-y-2.5">
                                <div className="flex items-start justify-between gap-2">
                                    <div className="flex min-w-0 items-start gap-2.5">
                                        <span className="da-landing-badge-icon">
                                            <Image src="/images/songes-bosses/3835_Vortex.png" alt="" width={30} height={30} />
                                        </span>
                                        <div className="min-w-0">
                                            <p className="font-mono text-[9px] font-semibold uppercase tracking-[0.08em] da-landing-acc">
                                                {m.outingBadge}
                                            </p>
                                            <p className="text-sm font-semibold text-foreground">{m.outingTitle}</p>
                                            <p className="text-[11px] text-muted-foreground">{m.outingMeta}</p>
                                        </div>
                                    </div>
                                    <span className="da-landing-tag" data-tone="acc">{m.groupVortexSlots}</span>
                                </div>
                                <div className="space-y-1 border-t border-border pt-2 text-[11px] text-muted-foreground">
                                    <p>{m.outingDate}</p>
                                    <p className="text-foreground">{m.outingRoles}</p>
                                </div>
                                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
                                    <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
                                        {m.outingSlots} · 3 / 4
                                    </span>
                                    <span className="inline-flex items-center gap-1.5 rounded border border-border bg-background px-2 py-1 text-[10px] font-semibold text-muted-foreground">
                                        <span className="da-landing-dot" aria-hidden="true" />
                                        {m.outingSync}
                                    </span>
                                </div>
                            </div>
                        )}

                        {tab === "dofusdex" && (
                            <div className="space-y-2.5">
                                <div>
                                    <p className="text-sm font-semibold text-foreground">{m.dofusTitle}</p>
                                    <p className="text-[11px] text-muted-foreground">{m.dofusSubtitle}</p>
                                </div>
                                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                                    {DOFUS_ITEMS.map((item) => (
                                        <div key={item.key} className="da-landing-tile flex flex-col items-center gap-1.5 text-center">
                                            <Image src={item.img} alt="" width={44} height={44} className="h-11 w-11 object-contain" />
                                            <p className="text-[11px] font-semibold text-foreground">{m[item.key]}</p>
                                            <div className="da-landing-bar w-full">
                                                <span style={{ width: `${item.pct}%` }} />
                                            </div>
                                            <p className="font-mono text-[9px] text-muted-foreground">
                                                {item.pct}% · {item.done ? m.dofusObtained : m.dofusInProgress}
                                            </p>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}
