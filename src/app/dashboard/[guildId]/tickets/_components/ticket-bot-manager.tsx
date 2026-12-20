"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
    Ticket,
    Layers,
    Tags,
    Sliders,
    FileText,
    BarChart3,
    Terminal,
    MessageCircle,
    ExternalLink,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { TicketInboxTab } from "./tabs/ticket-inbox-tab";
import { TicketPanelsTab } from "./tabs/ticket-panels-tab";
import { TicketMotifsTab } from "./tabs/ticket-motifs-tab";
import { TicketSettingsTab } from "./tabs/ticket-settings-tab";
import { TicketTranscriptsTab } from "./tabs/ticket-transcripts-tab";
import { TicketAnalyticsTab } from "./tabs/ticket-analytics-tab";
import { TicketCommandsTab } from "./tabs/ticket-commands-tab";
import { readTicketCustomCommands } from "@/lib/tickets/custom-commands";
import { ModuleHelpActions } from "@/components/doc/module-help-actions";
import { DISCORD_INVITE_URL } from "@/lib/discord-invite";

interface TicketBotManagerProps {
    guildId: string;
    config: any;
    /** Anciens motifs v1 (bannière de migration + boîte de réception). */
    categories: any[];
    panels: any[];
    /** Motifs (parcours publiés : l'unité unique du module). */
    journeys: any[];
    /** Questionnaires (reprise des questions d'un motif). */
    forms: any[];
    tickets: any[];
    stats: any;
}

type TicketManagerTabId =
    | "inbox"
    | "motifs"
    | "panels"
    | "commands"
    | "settings"
    | "transcripts"
    | "analytics";

export function TicketBotManager({
    guildId,
    config,
    categories,
    panels,
    journeys,
    forms,
    tickets,
    stats,
}: TicketBotManagerProps) {
    const router = useRouter();
    const [activeTab, setActiveTab] = useState<TicketManagerTabId>("inbox");

    const onRefresh = () => {
        router.refresh();
    };

    const openTicketsCount = tickets.filter(
        (t) => t.status === "OPEN" || t.status === "CLAIMED"
    ).length;

    const customCommands = readTicketCustomCommands(config?.settingsJson);

    // 🎯 Archives effectives : double verrou plateforme (God) **et** guilde.
    const platformTranscriptsEnabled = config?.platformLimits?.transcriptsEnabled === true;
    const transcriptsEnabled = config?.enableTranscripts === true && platformTranscriptsEnabled;
    const retentionArchiveDays = Number(config?.platformLimits?.retentionArchivesDays) || 7;

    interface TabItem {
        id: TicketManagerTabId;
        label: string;
        icon: any;
        badge?: number;
    }

    const tabs: TabItem[] = [
        {
            id: "inbox",
            label: "Boîte de Réception",
            icon: Ticket,
            badge: openTicketsCount > 0 ? openTicketsCount : undefined,
        },
        {
            id: "motifs",
            label: "Types de Demande",
            icon: Tags,
            badge: journeys.length > 0 ? journeys.length : undefined,
        },
        {
            id: "panels",
            label: "Panneaux Discord",
            icon: Layers,
            badge: panels.length > 0 ? panels.length : undefined,
        },
        {
            id: "commands",
            label: "Commandes Slash",
            icon: Terminal,
            badge: customCommands.length > 0 ? customCommands.length : undefined,
        },
        {
            id: "transcripts",
            label: "Archives & Transcripts",
            icon: FileText,
        },
        {
            id: "analytics",
            label: "Avis & Satisfaction",
            icon: BarChart3,
        },
        {
            id: "settings",
            label: "Configuration",
            icon: Sliders,
        },
    ];

    return (
        <div className="space-y-6">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-border/60">
                <div data-tour="tickets-header" className="flex items-center gap-3">
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shadow-sm">
                        <Ticket className="h-6 w-6" />
                    </div>
                    <div>
                        <h1 className="text-xl md:text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
                            Bot Tickets & Support Discord
                            <Badge className="bg-emerald-500/15 text-emerald-400 border-emerald-500/30 text-[10px] px-2 py-0.5 font-semibold">
                                Pro 100% Gratuit
                            </Badge>
                        </h1>
                        <p className="text-xs text-muted-foreground">
                            Gérez les formulaires d'accueil, réclamations staff, notes privées et transcripts de votre guilde.
                        </p>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {/* Point d'entrée d'aide : le membre qui cherche du support humain
                        rejoint le Discord SigilOS (jamais le nom interne du serveur). */}
                    <a
                        href={DISCORD_INVITE_URL}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border bg-surface px-3 text-xs font-semibold text-foreground transition-colors hover:bg-elevated"
                    >
                        <MessageCircle className="h-4 w-4" aria-hidden="true" />
                        Rejoindre le Discord
                        <ExternalLink className="h-3 w-3 opacity-60" aria-hidden="true" />
                    </a>
                    <ModuleHelpActions docSlug="admin-tickets" docTitle="Bot Tickets & Support" tourPhase="tickets" />
                </div>
            </div>

            {/* Navigation Tabs */}
            <div className="flex items-center gap-2 overflow-x-auto pb-2 border-b border-border/40 scrollbar-none">
                {tabs.map((tab) => {
                    const Icon = tab.icon;
                    const isActive = activeTab === tab.id;
                    return (
                        <button
                            key={tab.id}
                            data-tour={`tickets-${tab.id}-tab`}
                            type="button"
                            onClick={() => setActiveTab(tab.id as any)}
                            className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-all ${
                                isActive
                                    ? "bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 shadow-sm"
                                    : "text-muted-foreground hover:text-foreground hover:bg-surface/50 border border-transparent"
                            }`}
                        >
                            <Icon className="h-4 w-4" />
                            <span>{tab.label}</span>
                            {tab.badge !== undefined && (
                                <span
                                    className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                                        isActive
                                            ? "bg-emerald-500/30 text-emerald-300"
                                            : "bg-surface text-muted-foreground"
                                    }`}
                                >
                                    {tab.badge}
                                </span>
                            )}
                        </button>
                    );
                })}
            </div>

            {/* Active Tab Content */}
            <div>
                {activeTab === "inbox" && (
                    <TicketInboxTab
                        guildId={guildId}
                        tickets={tickets}
                        categories={categories}
                        journeys={journeys}
                        onRefresh={onRefresh}
                    />
                )}
                {activeTab === "motifs" && (
                    <TicketMotifsTab
                        guildId={guildId}
                        journeys={journeys}
                        forms={forms}
                        legacyCategories={categories}
                        permissionSettings={config?.settingsJson}
                        enableTranscripts={transcriptsEnabled}
                        onRefresh={onRefresh}
                    />
                )}
                {activeTab === "panels" && (
                    <TicketPanelsTab
                        guildId={guildId}
                        panels={panels}
                        journeys={journeys}
                        legacyCategoryCount={categories.length}
                        onRefresh={onRefresh}
                    />
                )}
                {activeTab === "commands" && (
                    <TicketCommandsTab
                        guildId={guildId}
                        initialCommands={customCommands}
                        staffRoleIds={config?.staffRoleIds || []}
                        journeys={journeys}
                        onRefresh={onRefresh}
                    />
                )}
                {activeTab === "transcripts" && (
                    <TicketTranscriptsTab
                        guildId={guildId}
                        tickets={tickets}
                        transcriptsEnabled={transcriptsEnabled}
                        retentionArchiveDays={retentionArchiveDays}
                    />
                )}
                {activeTab === "analytics" && (
                    <TicketAnalyticsTab stats={stats} tickets={tickets} />
                )}
                {activeTab === "settings" && (
                    <TicketSettingsTab guildId={guildId} config={config} onRefresh={onRefresh} />
                )}
            </div>
        </div>
    );
}
