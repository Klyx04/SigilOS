"use client";

import { useState, useTransition, useRef } from "react";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import { 
    Settings, 
    Shield, 
    Save, 
    Loader2, 
    Info, 
    Activity, 
    ClipboardList, 
    ShieldCheck, 
    AlertCircle,
    Power,
    MessageSquare,
    Bell,
    Lock,
    Globe,
    Server,
    Heart,
    ShieldAlert,
    ChevronDown,
    Sparkles
} from "lucide-react";
import {
    SEASONAL_PRESETS,
    parseSeasonalTheme,
    type SeasonalIntensity,
    type SeasonalPresetId,
    type SeasonalScope,
    type SeasonalThemeConfig,
} from "@/lib/seasonal-theme";
import { toast } from "sonner";
import { updatePlatformConfig, testStatusPing, testBackupNotification, toggleMaintenanceMode, sendSentryTestEvent } from "@/server/actions/changelog-actions";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { diagnoseDiscordConnectivity } from "@/server/actions/god-discord-actions";
import { 
    Tooltip, 
    TooltipContent, 
    TooltipProvider, 
    TooltipTrigger 
} from "@/components/ui/tooltip";

interface PlatformConfigPanelProps {
    config: {
        id: string;
        hubChannelId: string | null;
        serviceStatusChannelId: string | null;
        godNotifyChannelId: string | null;
        godNotifyRoleId: string | null;
        godNotifyWebEnabled: boolean;
        ticketAutoRoleId: string | null;
        ticketSupportGuildId: string | null;
        statusIsLite: boolean;
        statusMode: string;
        statusMention: string;
        statusFrequency: number;
        kofiChannelId: string | null;
        nsfwFilterEnabled: boolean;
        donationsEnabled: boolean;
        questFeedbackChannelId: string | null;
        maintenanceMode: boolean;
        maintenanceMessage: string | null;
        ladderManualFallback: boolean;
        dofusQuestHeaderIcon: string;
        rbacUsersMappingEnabled: boolean;
        forceDarkMode: boolean;
        autoOnboardingEnabled: boolean;
        /** LG-3 — plafond de guildes par utilisateur (1..10). */
        maxGuildsPerUser: number;
        /** Décors saisonniers globaux (JSON validé Zod). */
        seasonalTheme?: unknown;
    } | null;
    availableGuilds: { id: string, name: string }[];
    availableRoles: { id: string, name: string }[];
}

export function PlatformConfigPanel({ config, availableGuilds, availableRoles }: PlatformConfigPanelProps) {
    const router = useRouter();
    const [isPending, startTransition] = useTransition();
    const [savedSeasonal, setSavedSeasonal] = useState<SeasonalThemeConfig>(() => parseSeasonalTheme(config?.seasonalTheme));
    const reportRef = useRef<HTMLDivElement>(null);
    const [formData, setFormData] = useState({
        hubChannelId: config?.hubChannelId || "",
        serviceStatusChannelId: config?.serviceStatusChannelId || "",
        godNotifyChannelId: config?.godNotifyChannelId || "",
        godNotifyRoleId: config?.godNotifyRoleId || "",
        godNotifyWebEnabled: config?.godNotifyWebEnabled !== undefined ? config?.godNotifyWebEnabled : true,
        ticketAutoRoleId: config?.ticketAutoRoleId || "",
        ticketSupportGuildId: config?.ticketSupportGuildId || "",
        statusIsLite: config?.statusIsLite || false,
        statusMode: config?.statusMode || "living",
        statusMention: config?.statusMention || "none",
        statusFrequency: config?.statusFrequency || 15,
        kofiChannelId: config?.kofiChannelId || "",
        nsfwFilterEnabled: config?.nsfwFilterEnabled !== undefined ? config?.nsfwFilterEnabled : true,
        donationsEnabled: config?.donationsEnabled !== undefined ? config?.donationsEnabled : true,
        questFeedbackChannelId: config?.questFeedbackChannelId || "",
        maintenanceMode: config?.maintenanceMode || false,
        maintenanceMessage: config?.maintenanceMessage || "",
        ladderManualFallback: config?.ladderManualFallback || false,
        dofusQuestHeaderIcon: config?.dofusQuestHeaderIcon || "serie-de-quete",
        rbacUsersMappingEnabled: config?.rbacUsersMappingEnabled ?? true,
        forceDarkMode: config?.forceDarkMode ?? false,
        autoOnboardingEnabled: config?.autoOnboardingEnabled ?? true,
        maxGuildsPerUser: config?.maxGuildsPerUser ?? 2,
        seasonalTheme: parseSeasonalTheme(config?.seasonalTheme)
    });

    const updateSeasonal = (patch: Partial<SeasonalThemeConfig>) => {
        setFormData((prev) => ({
            ...prev,
            seasonalTheme: {
                ...prev.seasonalTheme,
                ...patch,
            },
        }));
    };

    const [diagResults, setDiagResults] = useState<any>(null);
    const [isDiagPending, setIsDiagPending] = useState(false);

    const handleSave = () => {
        startTransition(async () => {
            const res = await updatePlatformConfig(formData);
            if (res.success) {
                setSavedSeasonal(parseSeasonalTheme(formData.seasonalTheme));
                toast.success("Configuration sauvegardée !");
                router.refresh();
            } else {
                toast.error(res.error || "Erreur de sauvegarde");
            }
        });
    };

    const handleSaveSeasonal = () => {
        startTransition(async () => {
            const res = await updatePlatformConfig({ seasonalTheme: formData.seasonalTheme });
            if (res.success) {
                const nextSaved = parseSeasonalTheme(formData.seasonalTheme);
                setSavedSeasonal(nextSaved);
                toast.success(
                    nextSaved.enabled && nextSaved.preset !== "none"
                        ? `Décor saisonnier « ${SEASONAL_PRESETS.find((p) => p.id === nextSaved.preset)?.label ?? nextSaved.preset} » enregistré et activé !`
                        : "Décor saisonnier désactivé et enregistré."
                );
                router.refresh();
            } else {
                toast.error(res.error || "Erreur lors de l'enregistrement du décor");
            }
        });
    };

    const seasonalDirty = JSON.stringify(formData.seasonalTheme) !== JSON.stringify(savedSeasonal);

    const handleTestPing = () => {
        startTransition(async () => {
            toast.promise(testStatusPing(formData.serviceStatusChannelId), {
                loading: "Envoi du ping de service...",
                success: (res: any) => {
                    if (res.success) return `Message de STATUT envoyé avec succès !`;
                    throw new Error(res.error);
                },
                error: (err: any) => `Erreur : ${err.message}`
            });
        });
    };

    const handleTestBackup = () => {
        startTransition(async () => {
            toast.promise(testBackupNotification(formData.godNotifyChannelId), {
                loading: "Envoi de l'alerte ADMIN (Test)...",
                success: (res: any) => {
                    if (res.success) return `Alerte ADMIN envoyée avec succès !`;
                    throw new Error(res.error);
                },
                error: (err: any) => `Erreur : ${err.message}`
            });
        });
    };

    const handleTestSentry = () => {
        startTransition(async () => {
            toast.promise(sendSentryTestEvent(), {
                loading: "Envoi de l'event test vers Sentry...",
                success: (res: any) => {
                    if (res.success) return `Event envoyé ! Vérifie sentry.io → Issues.`;
                    throw new Error(res.error);
                },
                error: (err: any) => `Erreur : ${err.message}`
            });
        });
    };

    const handleToggleMaintenance = () => {
        const newValue = !formData.maintenanceMode;
        startTransition(async () => {
            const res = await toggleMaintenanceMode(newValue, formData.maintenanceMessage);
            if (res.success) {
                setFormData(prev => ({ ...prev, maintenanceMode: newValue }));
                toast.success(`Mode maintenance ${newValue ? "activé" : "désactivé"} !`, {
                    description: newValue ? "Le site est maintenant réservé aux admins." : "Le site est de nouveau public.",
                    icon: newValue ? <Lock className="w-4 h-4 text-destructive" /> : <Globe className="w-4 h-4 text-success" />
                });
            } else {
                toast.error(res.error || "Erreur de mise à jour");
            }
        });
    };

    const handleDiagnose = async () => {
        setIsDiagPending(true);
        try {
            const res = await diagnoseDiscordConnectivity();
            if (res.success) {
                setDiagResults(res.results);
                toast.success("Diagnostic terminé ! Regarde le rapport juste en dessous.");
                // Scroll auto vers le rapport pour que le résultat soit visible immédiatement.
                setTimeout(() => reportRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 100);
            } else {
                toast.error(res.error || "Échec du diagnostic");
            }
        } catch (e: any) {
            toast.error(e.message);
        } finally {
            setIsDiagPending(false);
        }
    };

    const inputClasses = "w-full h-14 px-6 bg-surface border border-border rounded-xl text-sm text-foreground focus:outline-none focus:border-accent focus:ring-4 focus:ring-accent/10 transition-all font-mono shadow-inner placeholder:text-foreground";

    return (
        <div className="space-y-10 animate-in fade-in duration-300 pb-20">
            
            {/* BARRE D'ACTIONS PRO */}
            <div className="bg-background/60 border border-border rounded-xl p-6  flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6 shadow-sm">
                <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-xl bg-accent/10 border border-accent/20 flex items-center justify-center">
                        <Settings className="w-6 h-6 text-accent" />
                    </div>
                    <div>
                        <h3 className="text-lg font-semibold text-foreground uppercase tracking-wider">Infrastructure & Configuration</h3>
                        <p className="text-muted-foreground text-xs font-semibold">Gestion des intégrations Discord, routage des alertes et statut d'accès.</p>
                    </div>
                </div>

                <div className="flex items-center gap-3 w-full sm:w-auto">
                    <button
                        onClick={handleDiagnose}
                        disabled={isDiagPending}
                        className="flex-1 sm:flex-none px-4 py-3 bg-surface hover:bg-elevated border border-border text-foreground text-xs font-bold rounded-xl flex items-center justify-center gap-2 transition-all active:scale-95"
                    >
                        {isDiagPending ? <Loader2 className="w-4 h-4 animate-spin text-accent" /> : <ClipboardList className="w-4 h-4" />}
                        Scan Accès
                    </button>
                    
                    <button
                        onClick={handleSave}
                        disabled={isPending}
                        className="flex-1 sm:flex-none px-6 py-3 bg-accent hover:bg-accent text-accent-foreground text-xs font-semibold uppercase tracking-wider rounded-xl flex items-center justify-center gap-2 transition-all shadow-sm shadow-accent/20 active:scale-95"
                    >
                        {isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                        Sauvegarder
                    </button>
                </div>
            </div>

            {/* RAPPORT DE DIAGNOSTIC DISCORD */}
            {diagResults && (
                <div ref={reportRef} className="bg-accent/10 border border-accent/20 rounded-xl p-6 space-y-4 animate-in slide-in-from-top-4 duration-300">
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 text-xs font-semibold text-accent uppercase tracking-wider">
                            <ShieldCheck className="w-4 h-4" /> Rapport de Diagnostic Discord
                        </div>
                        <button onClick={() => setDiagResults(null)} className="text-caption text-muted-foreground hover:text-foreground font-bold uppercase">Fermer</button>
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-xs font-bold">
                        <div className="p-4 rounded-xl bg-background/80 border border-border space-y-1">
                            <span className="text-caption text-muted-foreground uppercase block">Connexion Bot</span>
                            <span className={cn(diagResults.token.status === "OK" ? "text-success" : "text-destructive")}>{diagResults.token.message}</span>
                        </div>
                        <div className="p-4 rounded-xl bg-background/80 border border-border space-y-1">
                            <span className="text-caption text-muted-foreground uppercase block">Identité Bot</span>
                            <span className="text-foreground font-mono">{diagResults.botIdentity?.username || "N/A"}</span>
                        </div>
                        <div className="p-4 rounded-xl bg-background/80 border border-border space-y-1">
                            <span className="text-caption text-muted-foreground uppercase block">Serveurs</span>
                            <span className="text-foreground">{diagResults.guilds.length} actifs</span>
                        </div>
                        <div className="p-4 rounded-xl bg-background/80 border border-border space-y-1">
                            <span className="text-caption text-muted-foreground uppercase block">Salons accessibles</span>
                            <div className="flex flex-wrap gap-1">
                                {Object.entries(diagResults.channels).map(([k, v]: any) => (
                                    <span key={k} title={v.message} className={cn("text-caption font-mono px-1.5 py-0.5 rounded cursor-help", v.status === "OK" ? "bg-success/20 text-success" : "bg-destructive/20 text-destructive")}>{k}</span>
                                ))}
                            </div>
                            {/* Le POURQUOI d'une pastille rouge : sans ce détail, l'opérateur ne
                                sait pas s'il manque une permission (403) ou si l'ID est faux
                                (404) — la pastille seule ne permet pas d'agir (mesure du
                                26/09/2026 : une soirée entière passée à deviner). */}
                            {Object.entries(diagResults.channels).some(([, v]: any) => v.status !== "OK") && (
                                <div className="pt-1 space-y-0.5">
                                    {Object.entries(diagResults.channels)
                                        .filter(([, v]: any) => v.status !== "OK")
                                        .map(([k, v]: any) => (
                                            <p key={k} className="text-caption text-destructive font-mono leading-tight break-words">
                                                {k} · {v.status} — {v.message}
                                            </p>
                                        ))}
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* CARTE 1: ROUTAGE DES SALONS DISCORD */}
            <div className="p-8 rounded-xl bg-background/40 border border-border space-y-6">
                <div className="border-b border-border pb-4 space-y-1">
                    <h4 className="text-sm font-semibold text-foreground uppercase tracking-wider flex items-center gap-2">
                        <Server className="w-4 h-4 text-accent" />
                        Routage des Salons Discord (Core System)
                    </h4>
                    <p className="text-muted-foreground text-xs font-medium">Définissez les canaux d'émission pour les Changelogs, la surveillance de santé et les alertes d'administration.</p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                    {/* Salon Hub */}
                    <div className="p-5 rounded-xl bg-surface/30 border border-border space-y-4">
                        <div className="space-y-1">
                            <span className="text-xs font-semibold text-foreground uppercase block">1. Salon Hub (Changelog)</span>
                            <p className="text-caption text-muted-foreground leading-normal">Diffusion des mises à jour publiques.</p>
                        </div>
                        <Input
                            type="text"
                            value={formData.hubChannelId}
                            onChange={(e) => setFormData(prev => ({ ...prev, hubChannelId: e.target.value }))}
                            placeholder="ID Discord du salon..."
                            className="bg-surface border-border text-xs font-mono"
                        />
                    </div>

                    {/* Salon Santé */}
                    <div className="p-5 rounded-xl bg-surface/30 border border-border space-y-4">
                        <div className="flex justify-between items-start">
                            <div className="space-y-1">
                                <span className="text-xs font-semibold text-foreground uppercase block">2. Salon Santé (Ping Status)</span>
                                <p className="text-caption text-muted-foreground leading-normal">Surveillance automatique du bot. La fréquence est appliquée en temps réel (garde-fou anti-spam).</p>
                            </div>
                            <Button size="sm" variant="ghost" onClick={handleTestPing} className="text-caption font-semibold uppercase text-success bg-success/10 border border-success/20 hover:bg-success/20">
                                Test Ping
                            </Button>
                        </div>
                        <Input
                            type="text"
                            value={formData.serviceStatusChannelId}
                            onChange={(e) => setFormData(prev => ({ ...prev, serviceStatusChannelId: e.target.value }))}
                            placeholder="ID Discord du salon..."
                            className="bg-surface border-border text-xs font-mono"
                        />
                        <div className="grid grid-cols-2 gap-2">
                            <Select value={String(formData.statusFrequency)} onValueChange={(val) => setFormData(prev => ({ ...prev, statusFrequency: parseInt(val) }))}>
                                <SelectTrigger className="bg-surface border-border text-caption font-bold uppercase"><SelectValue /></SelectTrigger>
                                <SelectContent><SelectItem value="5">Toutes les 5m</SelectItem><SelectItem value="15">Toutes les 15m</SelectItem><SelectItem value="60">Toutes les 1h</SelectItem></SelectContent>
                            </Select>
                            <Select value={formData.statusMention} onValueChange={(val) => setFormData(prev => ({ ...prev, statusMention: val }))}>
                                <SelectTrigger className="bg-surface border-border text-caption font-bold uppercase"><SelectValue /></SelectTrigger>
                                <SelectContent><SelectItem value="none">Sans mention</SelectItem><SelectItem value="@here">@here</SelectItem></SelectContent>
                            </Select>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                            <Select value={formData.statusMode} onValueChange={(val) => setFormData(prev => ({ ...prev, statusMode: val }))}>
                                <SelectTrigger className="bg-surface border-border text-caption font-bold uppercase" title="Living = édite UN SEUL embed en place. Notification = nouveau message à chaque ping."><SelectValue /></SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="living">Living (1 embed édité)</SelectItem>
                                    <SelectItem value="notification">Notification (nouveau msg)</SelectItem>
                                </SelectContent>
                            </Select>
                            <button
                                type="button"
                                onClick={() => setFormData(prev => ({ ...prev, statusIsLite: !prev.statusIsLite }))}
                                title="Version compacte de l'embed (système + uptime + environnement)"
                                className={cn(
                                    "px-3 py-2 rounded-xl border text-caption font-bold uppercase transition-colors",
                                    formData.statusIsLite
                                        ? "bg-success/10 border-success/30 text-success"
                                        : "bg-surface border-border text-muted-foreground hover:border-border-strong"
                                )}
                            >
                                {formData.statusIsLite ? "Lite : ON" : "Lite : OFF"}
                            </button>
                        </div>
                    </div>

                    {/* Salon Alertes God */}
                    <div className="p-5 rounded-xl bg-surface/30 border border-border space-y-4">
                        <div className="flex justify-between items-start">
                            <div className="space-y-1">
                                <span className="text-xs font-semibold text-foreground uppercase block">3. Salon Alertes GOD (Privé)</span>
                                <p className="text-caption text-muted-foreground leading-normal">Rapports d'erreurs critiques & backups.</p>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                                <Button size="sm" variant="ghost" onClick={handleTestSentry} title="Envoie un event test vers Sentry (vérifie le DSN)" className="text-caption font-semibold uppercase text-accent bg-accent/10 border border-accent/20 hover:bg-accent/20">
                                    Test Sentry
                                </Button>
                                <Button size="sm" variant="ghost" onClick={handleTestBackup} className="text-caption font-semibold uppercase text-destructive bg-destructive/10 border border-destructive/20 hover:bg-destructive/20">
                                    Test Alerte
                                </Button>
                            </div>
                        </div>
                        <Input
                            type="text"
                            value={formData.godNotifyChannelId}
                            onChange={(e) => setFormData(prev => ({ ...prev, godNotifyChannelId: e.target.value }))}
                            placeholder="ID Salon alertes..."
                            className="bg-surface border-border text-xs font-mono"
                        />
                        <Input
                            type="text"
                            value={formData.godNotifyRoleId}
                            onChange={(e) => setFormData(prev => ({ ...prev, godNotifyRoleId: e.target.value }))}
                            placeholder="ID Rôle GOD (à ping)..."
                            className="bg-surface border-border text-xs font-mono"
                        />
                    </div>

                    {/* Salon Feedback Dofus */}
                    <div className="p-5 rounded-xl bg-surface/30 border border-border space-y-4">
                        <div className="space-y-1">
                            <span className="text-xs font-semibold text-foreground uppercase block">4. Salon Feedback Dofus</span>
                            <p className="text-caption text-muted-foreground leading-normal">
                                Cible les retours envoyés depuis les pages « Les Dofus Dofus » (Hub, Détail Dofus, Rush Sylvestre).
                                <span className="text-muted-foreground"> Non configuré : repli sur le salon Alertes GOD.</span>
                            </p>
                        </div>
                        <Input
                            type="text"
                            value={formData.questFeedbackChannelId}
                            onChange={(e) => setFormData(prev => ({ ...prev, questFeedbackChannelId: e.target.value }))}
                            placeholder="ID Salon feedbacks..."
                            className="bg-surface border-border text-xs font-mono"
                        />
                    </div>

                    {/* Salon Dons Ko-fi */}
                    <div className="p-5 rounded-xl bg-surface/30 border border-border space-y-4">
                        <div className="space-y-1">
                            <span className="text-xs font-semibold text-foreground uppercase block">5. Salon Dons Ko-fi</span>
                            <p className="text-caption text-muted-foreground leading-normal">
                                Remerciements publics automatiques à chaque don (dons privés exclus via `is_public`).
                                <span className="text-muted-foreground"> Non configuré : alerte God uniquement.</span>
                            </p>
                        </div>
                        <Input
                            type="text"
                            value={formData.kofiChannelId}
                            onChange={(e) => setFormData(prev => ({ ...prev, kofiChannelId: e.target.value }))}
                            placeholder="ID Salon dons-kofi..."
                            className="bg-surface border-border text-xs font-mono"
                        />
                    </div>
                </div>
            </div>

            {/* CARTE 2 & 3: OPTIONS SYSTÈME ET MAINTENANCE EN 2 COLONNES */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                {/* Options de sécurité / Fonctionnalités */}
                <div className="p-8 rounded-xl bg-background/40 border border-border space-y-6">
                    <div className="border-b border-border pb-4 space-y-1">
                        <h4 className="text-sm font-semibold text-foreground uppercase tracking-wider flex items-center gap-2">
                            <ShieldCheck className="w-4 h-4 text-warning" />
                            Modules Plateforme & Sécurité
                        </h4>
                        <p className="text-muted-foreground text-xs font-medium">Interrupteurs d'activation globale des services optionnels.</p>
                    </div>

                    <div className="space-y-3">
                        {[
                            { key: "nsfwFilterEnabled", label: "IA Filtre NSFW", desc: "Inspection automatique des captures pour filtrer le contenu inapproprié." },
                            { key: "godNotifyWebEnabled", label: "Notifications Web Admin", desc: "Affichage des bannières d'alerte en temps réel sur l'interface." },
                            { key: "donationsEnabled", label: "Module Dons Orbes", desc: "Activation du widget de contribution financière sur les guildes." },
                            { key: "ladderManualFallback", label: "Fallback Pseudo Manuel", desc: "Autorise la saisie manuelle du pseudo Dofus si la liaison Ankama est KO (évite de bloquer les nouveaux membres)." },
                            { key: "rbacUsersMappingEnabled", label: "RBAC Membres Spécifiques", desc: "Autorise les permissions individuelles par membre (usersMapping). Désactiver en cas de bug = kill-switch global fail-closed (aucune permission individuelle appliquée)." },
                            { key: "forceDarkMode", label: "Forcer le Mode Sombre", desc: "Chantier #16 — Kill-switch thème : verrouille le site en sombre pour tout le monde (bascule auto même si des users avaient laissé le clair) et masque les boutons clair/sombre. À activer en cas de bug du mode clair." },
                            { key: "autoOnboardingEnabled", label: "Auto-onboarding", desc: "Refonte onboarding — OFF = les nouvelles guildes ne sont plus déployables en autonomie (file God, bloc autonomie masqué). Guildes existantes intouchées." }
                        ].map((opt) => {
                            const active = (formData as any)[opt.key];
                            return (
                                <button
                                    key={opt.key}
                                    onClick={() => setFormData(prev => ({ ...prev, [opt.key]: !active }))}
                                    className={cn(
                                        "w-full p-4 rounded-xl border transition-all text-left flex items-center justify-between gap-4",
                                        active ? "bg-accent/10 border-accent/30 text-foreground" : "bg-surface/30 border-border text-muted-foreground hover:border-border"
                                    )}
                                >
                                    <div className="space-y-0.5 min-w-0">
                                        <span className="text-xs font-bold block">{opt.label}</span>
                                        <span className="text-caption text-muted-foreground block truncate">{opt.desc}</span>
                                    </div>
                                    <span className={cn("text-caption font-semibold uppercase px-2.5 py-1 rounded-lg shrink-0", active ? "bg-success/20 text-success border border-success/30" : "bg-surface text-muted-foreground")}>
                                        {active ? "Actif" : "Inactif"}
                                    </span>
                                </button>
                            );
                        })}
                    </div>

                    {/* LG-3 — plafond de guildes par utilisateur (`docs/ROADMAP.md`).
                        Borné 1..10 côté serveur (Zod) et à la lecture (`resolveGuildLimit`) : jamais 0,
                        qui refuserait même la première guilde et verrouillerait la plateforme. */}
                    <div className="space-y-2.5">
                        <div className="space-y-1">
                            <span className="text-xs font-bold text-foreground uppercase block">Guildes maximum par utilisateur</span>
                            <p className="text-caption text-muted-foreground leading-normal">
                                Appliqué à l&apos;arrivée (premier accès, déploiement, réactivation). Entier de 1 à 10.
                                Valeur par défaut : 2.
                            </p>
                        </div>
                        <input
                            type="number"
                            min={1}
                            max={10}
                            step={1}
                            value={(formData as any).maxGuildsPerUser ?? 2}
                            onChange={(event) =>
                                setFormData((prev) => ({ ...prev, maxGuildsPerUser: Number(event.target.value) }))
                            }
                            className="w-28 rounded-xl border border-border bg-surface/40 px-3 py-2 text-sm font-bold text-foreground outline-none focus:border-accent/40"
                        />
                    </div>

                    {/* Chantier #68 — Choix God de l'icône du bloc d'en-tête des pages quêtes par Dofus */}
                    <div className="space-y-2.5">
                        <div className="space-y-1">
                            <span className="text-xs font-semibold text-foreground uppercase block">Icône du bloc quêtes par Dofus</span>
                            <p className="text-caption text-muted-foreground leading-normal">
                                Icône affichée dans le bloc d'en-tête (à la place de l'image générique) sur chaque page quête par Dofus.
                            </p>
                        </div>
                        <div className="flex items-center gap-3">
                            <Select value={formData.dofusQuestHeaderIcon} onValueChange={(v) => setFormData(prev => ({ ...prev, dofusQuestHeaderIcon: v }))}>
                                <SelectTrigger className="w-full bg-surface border-border text-xs font-medium">
                                    <SelectValue placeholder="Choisir une icône" />
                                </SelectTrigger>
                                <SelectContent className="bg-background border-border">
                                    <SelectItem value="serie-de-quete">Serie de quête (Dofus vert)</SelectItem>
                                    <SelectItem value="icone-succes">Succès</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                    </div>
                </div>

                {/* Mode Maintenance (Killswitch) */}
                <div className="p-8 rounded-xl bg-background/40 border border-border space-y-6 flex flex-col justify-between">
                    <div className="border-b border-border pb-4 space-y-1">
                        <h4 className="text-sm font-semibold text-foreground uppercase tracking-wider flex items-center gap-2">
                            <Power className="w-4 h-4 text-destructive" />
                            Accès Plateforme & Maintenance
                        </h4>
                        <p className="text-muted-foreground text-xs font-medium">Verrouille tout le site (sessions loggées incluses, Gods compris) — seul ce panel God reste accessible pour désactiver.</p>
                    </div>

                    <div className="space-y-4">
                        <Input
                            type="text"
                            value={formData.maintenanceMessage}
                            onChange={(e) => setFormData(prev => ({ ...prev, maintenanceMessage: e.target.value }))}
                            placeholder="Message de maintenance personnalisé..."
                            className="bg-surface border-border text-xs font-medium"
                        />

                        <button
                            onClick={handleToggleMaintenance}
                            className={cn(
                                "w-full h-16 rounded-xl text-xs font-semibold uppercase tracking-wide transition-all border flex items-center justify-center gap-3 shadow-sm active:scale-98",
                                formData.maintenanceMode
                                    ? "bg-destructive hover:bg-destructive text-destructive-foreground border-destructive shadow-destructive/20"
                                    : "bg-surface hover:bg-elevated text-foreground border-border"
                            )}
                        >
                            <Lock className="w-4 h-4" />
                            {formData.maintenanceMode ? "DÉSACTIVER LA MAINTENANCE (Site En Ligne)" : "ACTIVER LA MAINTENANCE (Verrouiller le site)"}
                        </button>
                    </div>
                </div>

                {/* CARTE 4: DÉCORS SAISONNIERS GLOBAUX */}
                <div className="p-8 rounded-xl bg-background/40 border border-border space-y-6 md:col-span-2">
                    <div className="border-b border-border pb-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                        <div className="space-y-1">
                            <h4 className="text-sm font-semibold text-foreground uppercase tracking-wider flex items-center gap-2">
                                <Sparkles className="w-4 h-4 text-accent" />
                                Décors saisonniers
                            </h4>
                            <p className="text-muted-foreground text-xs font-medium">
                                Habillage léger (liseré haut d&apos;écran et particules discrètes) sans casser la DA ni gêner la lecture. Exclu de /god et des overlays en jeu.
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={() => updateSeasonal({ enabled: !formData.seasonalTheme.enabled })}
                            className={cn(
                                "px-3.5 py-2 rounded-lg border text-xs font-semibold uppercase tracking-wide transition-colors shrink-0",
                                formData.seasonalTheme.enabled
                                    ? "bg-success/15 border-success/40 text-success"
                                    : "bg-surface border-border text-muted-foreground hover:text-foreground"
                            )}
                        >
                            {formData.seasonalTheme.enabled ? "Actif" : "Inactif"}
                        </button>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                        {SEASONAL_PRESETS.map((preset) => {
                            const selected = formData.seasonalTheme.preset === preset.id;
                            return (
                                <button
                                    key={preset.id}
                                    type="button"
                                    onClick={() =>
                                        updateSeasonal({
                                            preset: preset.id as SeasonalPresetId,
                                            enabled: preset.id === "none" ? false : formData.seasonalTheme.enabled,
                                        })
                                    }
                                    className={cn(
                                        "p-3 rounded-lg border text-left transition-colors space-y-1",
                                        selected
                                            ? "bg-accent/10 border-accent/50 text-foreground"
                                            : "bg-surface/40 border-border text-muted-foreground hover:text-foreground"
                                    )}
                                >
                                    <span className="text-base leading-none block" aria-hidden="true">{preset.symbol}</span>
                                    <span className="text-xs font-semibold block">{preset.label}</span>
                                </button>
                            );
                        })}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        <div className="space-y-1.5">
                            <span className="text-xs font-semibold text-foreground block">Portée</span>
                            <Select
                                value={formData.seasonalTheme.scope}
                                onValueChange={(v) => updateSeasonal({ scope: v as SeasonalScope })}
                            >
                                <SelectTrigger className="w-full bg-surface border-border text-xs font-medium">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent className="bg-background border-border">
                                    <SelectItem value="both">Landing & Dashboard</SelectItem>
                                    <SelectItem value="landing">Landing publique seule</SelectItem>
                                    <SelectItem value="dashboard">Dashboard guilde seul</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>

                        <div className="space-y-1.5">
                            <span className="text-xs font-semibold text-foreground block">Intensité</span>
                            <Select
                                value={formData.seasonalTheme.intensity}
                                onValueChange={(v) => updateSeasonal({ intensity: v as SeasonalIntensity })}
                            >
                                <SelectTrigger className="w-full bg-surface border-border text-xs font-medium">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent className="bg-background border-border">
                                    <SelectItem value="subtle">Subtile (10 particules)</SelectItem>
                                    <SelectItem value="ambient">Ambiance (18 particules)</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>

                        <div className="space-y-1.5">
                            <span className="text-xs font-semibold text-foreground block">Début (optionnel)</span>
                            <Input
                                type="date"
                                value={formData.seasonalTheme.startDate ?? ""}
                                onChange={(e) => updateSeasonal({ startDate: e.target.value || null })}
                                className="bg-surface border-border text-xs"
                            />
                        </div>

                        <div className="space-y-1.5">
                            <span className="text-xs font-semibold text-foreground block">Fin (optionnel)</span>
                            <Input
                                type="date"
                                value={formData.seasonalTheme.endDate ?? ""}
                                onChange={(e) => updateSeasonal({ endDate: e.target.value || null })}
                                className="bg-surface border-border text-xs"
                            />
                        </div>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-2 border-t border-border/60">
                        <p className="text-caption text-muted-foreground">
                            {SEASONAL_PRESETS.find((p) => p.id === formData.seasonalTheme.preset)?.description}{" "}
                            {seasonalDirty ? (
                                <span className="text-warning font-semibold">Modifications non enregistrées.</span>
                            ) : (
                                <span className="text-success font-semibold">
                                    Enregistré ({savedSeasonal.enabled && savedSeasonal.preset !== "none" ? `actif · ${SEASONAL_PRESETS.find((p) => p.id === savedSeasonal.preset)?.label}` : "inactif"}).
                                </span>
                            )}
                        </p>
                        <Button
                            type="button"
                            size="sm"
                            disabled={isPending}
                            onClick={handleSaveSeasonal}
                            className="bg-accent hover:bg-accent/90 text-accent-foreground text-xs font-semibold shrink-0"
                        >
                            {isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" /> : <Save className="w-3.5 h-3.5 mr-1.5" />}
                            Enregistrer le décor
                        </Button>
                    </div>
                </div>

                {/* CARTE 4: GESTION DES RAPPELS ET POSTS INACTIFS (#107) */}
                <div className="p-8 rounded-xl bg-background/40 border border-border space-y-6 md:col-span-2">
                    <div className="border-b border-border pb-4 space-y-1 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                        <div>
                            <h4 className="text-sm font-semibold text-foreground uppercase tracking-wider flex items-center gap-2">
                                <Bell className="w-4 h-4 text-warning" />
                                Relances & Purge des Posts Inactifs (DJ / Quêtes / Songes)
                            </h4>
                            <p className="text-muted-foreground text-xs font-medium">
                                Calendrier progressif (7 &gt; 15 &gt; 20 &gt; Fini) : rappels automatiques par ping Discord à J+7, J+15, J+20 puis auto-clôture et suppression de l'embed.
                            </p>
                        </div>
                        <Button
                            size="sm"
                            disabled={isPending}
                            onClick={() => {
                                startTransition(async () => {
                                    const { godProcessInactivePosts } = await import("@/server/actions/god-system-actions");
                                    const res = await godProcessInactivePosts();
                                    if (res.success) {
                                        toast.success(
                                            `Balayage terminé : ${res.djRemindersSent} rappels DJ, ${res.djPostsClosed} DJ clos, ${res.songesRemindersSent} rappels Songes, ${res.songesRunsClosed} Songes clos.`
                                        );
                                    } else {
                                        toast.error(res.error || "Erreur lors du balayage");
                                    }
                                });
                            }}
                            className="bg-warning/10 border border-warning/30 text-warning hover:bg-warning/20 text-xs font-bold shrink-0"
                        >
                            {isPending ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Activity className="w-4 h-4 mr-2" />}
                            Lancer le balayage maintenant
                        </Button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                        <div className="p-4 rounded-xl bg-surface/40 border border-border space-y-1">
                            <span className="text-muted-foreground text-caption uppercase font-bold">Calendrier des Relances</span>
                            <p className="text-foreground font-semibold text-sm">J+7 • J+15 • J+20</p>
                            <span className="text-muted-foreground text-caption block">3 rappels progressifs par ping Discord</span>
                        </div>
                        <div className="p-4 rounded-xl bg-surface/40 border border-border space-y-1">
                            <span className="text-muted-foreground text-caption uppercase font-bold">Plafond & Canal</span>
                            <p className="text-foreground font-semibold text-sm">3 appels max</p>
                            <span className="text-muted-foreground text-caption block">Dans le fil / salon du post de guilde</span>
                        </div>
                        <div className="p-4 rounded-xl bg-surface/40 border border-border space-y-1">
                            <span className="text-muted-foreground text-caption uppercase font-bold">Action finale</span>
                            <p className="text-destructive font-semibold text-sm">Clôture & Purge à J+21</p>
                            <span className="text-muted-foreground text-caption block">Fermeture DB + suppression de l'embed</span>
                        </div>
                    </div>
                </div>
                {/* CARTE 5: NETTOYAGE DES DEMANDES DE SERVICE INACTIVES */}
                <div className="p-8 rounded-xl bg-background/40 border border-border space-y-6 md:col-span-2">
                    <div className="border-b border-border pb-4 space-y-1 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                        <div>
                            <h4 className="text-sm font-semibold text-foreground uppercase tracking-wider flex items-center gap-2">
                                <MessageSquare className="w-4 h-4 text-success" />
                                Purge des Demandes de Service sans réponse
                            </h4>
                            <p className="text-muted-foreground text-xs font-medium">
                                Calendrier 7 &gt; 14 &gt; 21 : rappels automatiques par ping Discord au demandeur à J+7 (suppression dans 14 j) puis J+14 (dans 7 j), clôture CANCELLED et suppression de l'embed à J+21.
                            </p>
                        </div>
                        <Button
                            size="sm"
                            disabled={isPending}
                            onClick={() => {
                                startTransition(async () => {
                                    const { godProcessInactiveServiceRequests } = await import("@/server/actions/god-system-actions");
                                    const res = await godProcessInactiveServiceRequests();
                                    if (res.success) {
                                        toast.success(`Balayage terminé : ${res.remindersSent} rappels envoyés, ${res.requestsCancelled} demandes annulées.`);
                                    } else {
                                        toast.error(res.error || "Erreur lors du balayage");
                                    }
                                });
                            }}
                            className="bg-success/10 border border-success/30 text-success hover:bg-success/20 text-xs font-bold shrink-0"
                        >
                            {isPending ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Activity className="w-4 h-4 mr-2" />}
                            Lancer le balayage maintenant
                        </Button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                        <div className="p-4 rounded-xl bg-surface/40 border border-border space-y-1">
                            <span className="text-muted-foreground text-caption uppercase font-bold">Calendrier des Rappels</span>
                            <p className="text-foreground font-semibold text-sm">J+7 • J+14</p>
                            <span className="text-muted-foreground text-caption block">2 rappels progressifs par ping Discord au demandeur</span>
                        </div>
                        <div className="p-4 rounded-xl bg-surface/40 border border-border space-y-1">
                            <span className="text-muted-foreground text-caption uppercase font-bold">Cible</span>
                            <p className="text-foreground font-semibold text-sm">Statut PENDING</p>
                            <span className="text-muted-foreground text-caption block">Demandes sans réponse du passeur ; le demandeur est pingé</span>
                        </div>
                        <div className="p-4 rounded-xl bg-surface/40 border border-border space-y-1">
                            <span className="text-muted-foreground text-caption uppercase font-bold">Action finale</span>
                            <p className="text-destructive font-semibold text-sm">Clôture & Purge à J+21</p>
                            <span className="text-muted-foreground text-caption block">Statut CANCELLED + suppression de l'embed</span>
                        </div>
                    </div>
                </div>

                {/* CARTE 5: RATTRAPAGE DES EMBEDS DE SONDAGES (barres de %) */}
                <div className="p-8 rounded-xl bg-background/40 border border-border space-y-6 md:col-span-2">
                    <div className="border-b border-border pb-4 space-y-1 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                        <div>
                            <h4 className="text-sm font-semibold text-foreground uppercase tracking-wider flex items-center gap-2">
                                <ClipboardList className="w-4 h-4 text-info" />
                                Rattrapage des embeds de sondages
                            </h4>
                            <p className="text-muted-foreground text-xs font-medium">
                                Un embed n'est réécrit que sur un nouveau vote : un sondage lancé avant la refonte reste figé (pas de barres de %, pas de métadonnées à jour) alors que les votes sont déjà en base. Ce balayage relit l'état réel et <strong>modifie le message existant</strong> — même message, même salon, aucun ping, aucun doublon.
                            </p>
                        </div>
                        <Button
                            size="sm"
                            disabled={isPending}
                            onClick={() => {
                                startTransition(async () => {
                                    const { godRefreshPollEmbeds } = await import("@/server/actions/god-system-actions");
                                    const res = await godRefreshPollEmbeds();
                                    if (res.success) {
                                        toast.success(
                                            `Rattrapage terminé : ${res.refreshed} embed(s) réécrit(s), ${res.unresolved} non résolu(s), ${res.failed} en échec.`
                                        );
                                    } else {
                                        toast.error(res.error || "Erreur lors du rattrapage");
                                    }
                                });
                            }}
                            className="bg-info/10 border border-info/30 text-info hover:bg-info/20 text-xs font-bold shrink-0"
                        >
                            {isPending ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Activity className="w-4 h-4 mr-2" />}
                            Lancer le rattrapage maintenant
                        </Button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                        <div className="p-4 rounded-xl bg-surface/40 border border-border space-y-1">
                            <span className="text-muted-foreground text-caption uppercase font-bold">Cible</span>
                            <p className="text-foreground font-semibold text-sm">Sondages en cours</p>
                            <span className="text-muted-foreground text-caption block">Salon + message connus, 200 par balayage</span>
                        </div>
                        <div className="p-4 rounded-xl bg-surface/40 border border-border space-y-1">
                            <span className="text-muted-foreground text-caption uppercase font-bold">Effet</span>
                            <p className="text-info font-semibold text-sm">Barres & % réels</p>
                            <span className="text-muted-foreground text-caption block">Réécriture du message, jamais un nouveau</span>
                        </div>
                        <div className="p-4 rounded-xl bg-surface/40 border border-border space-y-1">
                            <span className="text-muted-foreground text-caption uppercase font-bold">Cas non résolus</span>
                            <p className="text-warning font-semibold text-sm">Comptés à part</p>
                            <span className="text-muted-foreground text-caption block">Identifiant de file perdu (bêta) : republication requise</span>
                        </div>
                    </div>
                </div>

            </div>

        </div>
    );
}
