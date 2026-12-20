"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import {
    Sliders,
    Save,
    Shield,
    Bell,
    FileText,
    Star,
    Hash,
    Layers,
    AlertTriangle,
} from "lucide-react";
import { updateTicketGuildConfigAction, saveTicketGuildPermissionsAction } from "@/server/actions/ticket-bot-actions";
import { DiscordChannelPicker } from "@/components/shared/DiscordChannelPicker";
import { TicketRolesPicker } from "../ticket-discord-pickers";
import { readTicketPermissionSettings, readTicketMessagingSettings, readTicketNamingSettings, type TicketCsatDestination } from "@/lib/tickets/category-permissions";
import {
    DEFAULT_CLOSED_CHANNEL_PATTERN,
    DEFAULT_STANDBY_CHANNEL_PATTERN,
    formatClosedTicketChannelName,
    formatStandbyTicketChannelName,
} from "@/lib/tickets/embeds";
import {
    TICKET_CHANNEL_GROUPS,
    TICKET_CHANNEL_GROUP_LABELS,
    TICKET_CHANNEL_PERMS,
    TICKET_CHANNEL_PERM_META,
    TICKET_CHANNEL_STATES,
    TICKET_CHANNEL_STATE_LABELS,
    readChannelPermissions,
    type TicketChannelGroup,
    type TicketChannelMatrix,
    type TicketChannelPerm,
    type TicketChannelState,
} from "@/lib/tickets/channel-permissions";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import {
    TICKET_BUTTON_ACCESS,
    TICKET_BUTTON_ACCESS_LABELS,
    TICKET_BUTTON_ADMIN_HINTS,
    TICKET_BUTTON_ADMIN_LABELS,
    TICKET_BUTTON_EMOJI_MAX,
    TICKET_BUTTON_KEYS,
    TICKET_BUTTON_LABEL_MAX,
    readTicketButtonSettings,
    resolveTicketButton,
    type TicketButtonAccess,
    type TicketButtonKey,
    type TicketButtonSettings,
} from "@/lib/tickets/button-config";

interface TicketSettingsTabProps {
    guildId: string;
    config: any;
    onRefresh: () => void;
}

export function TicketSettingsTab({ guildId, config, onRefresh }: TicketSettingsTabProps) {
    const [isPending, startTransition] = useTransition();

    const [isEnabled, setIsEnabled] = useState<boolean>(config?.isEnabled ?? true);
    const [logChannelId, setLogChannelId] = useState<string>(config?.logChannelId || "");
    const [transcriptsChannelId, setTranscriptsChannelId] = useState<string>(config?.transcriptsChannelId || "");
    const [staffRoleIds, setStaffRoleIds] = useState<string[]>(config?.staffRoleIds || []);
    const [maxActiveTicketsPerUser, setMaxActiveTicketsPerUser] = useState<number>(
        config?.maxActiveTicketsPerUser ?? 1
    );
    const [maxTicketsTotalGuild, setMaxTicketsTotalGuild] = useState<number>(
        config?.maxTicketsTotalGuild ?? 50
    );
    const [enableCsat, setEnableCsat] = useState<boolean>(config?.enableCsat ?? true);
    const [enableTranscripts, setEnableTranscripts] = useState<boolean>(config?.enableTranscripts ?? false);
    const [enableDmNotifications, setEnableDmNotifications] = useState<boolean>(
        config?.enableDmNotifications ?? true
    );
    // 🆕 Plateforme (God) : transcripts, durées et plafonds — lecture seule ici.
    const platformLimits = config?.platformLimits as
        | {
              transcriptsEnabled?: boolean;
              retentionArchivesDays?: number;
              retentionNotesDays?: number;
              retentionAuditDays?: number;
              maxPerUserCap?: number;
              maxGuildCap?: number;
          }
        | undefined;
    // 🔒 Verrou plateforme (God) : les archives sont coupées pour tout le monde.
    const platformTranscriptsLocked = platformLimits?.transcriptsEnabled !== true;

    // 🆕 Permissions globales (sans migration : `settingsJson`).
    const initialPermissions = readTicketPermissionSettings(config?.settingsJson);
    const initialMessaging = readTicketMessagingSettings(config?.settingsJson);
    const [allowUserClose, setAllowUserClose] = useState<boolean>(initialPermissions.allowUserClose);
    const [requireCloseConfirm, setRequireCloseConfirm] = useState<boolean>(
        initialPermissions.requireCloseConfirm
    );
    const [channelPositionInCategory, setChannelPositionInCategory] = useState<"TOP" | "BOTTOM">(
        initialPermissions.channelPositionInCategory ?? "BOTTOM"
    );
    const [blacklistRoleIds, setBlacklistRoleIds] = useState<string[]>(
        initialPermissions.blacklistRoleIds
    );
    const [csatDestination, setCsatDestination] = useState<TicketCsatDestination>(initialMessaging.csatDestination);
    const [csatTitle, setCsatTitle] = useState<string>(initialMessaging.csatTitle ?? "");
    const [csatDescription, setCsatDescription] = useState<string>(initialMessaging.csatDescription ?? "");
    // 🆕 Boutons du salon : nom affiché, icône et droit (RBAC) de chacun.
    const [buttonSettings, setButtonSettings] = useState<TicketButtonSettings>(
        readTicketButtonSettings(config?.settingsJson)
    );
    const patchButton = (key: TicketButtonKey, patch: Partial<NonNullable<TicketButtonSettings[TicketButtonKey]>>) =>
        setButtonSettings((previous) => ({ ...previous, [key]: { ...previous[key], ...patch } }));
    const [ticketLanguage, setTicketLanguage] = useState<"fr" | "en">(initialMessaging.ticketLanguage);
    // 🏷️ Nom du salon une fois le ticket fermé (réglage du staff, `ticket-clos` par défaut).
    const [closedChannelPattern, setClosedChannelPattern] = useState<string>(
        readTicketNamingSettings(config?.settingsJson).closedChannelPattern
    );
    const closedChannelPreview = formatClosedTicketChannelName(closedChannelPattern, {
        number: 42,
        user: "membre",
        journey: "Support",
    });
    // ⏸️ Nom du salon pendant la mise en stand-by (emoji de tête conservé).
    const [standbyChannelPattern, setStandbyChannelPattern] = useState<string>(
        readTicketNamingSettings(config?.settingsJson).standbyChannelPattern
    );
    const standbyChannelPreview = formatStandbyTicketChannelName(standbyChannelPattern, {
        number: 42,
        user: "membre",
        journey: "Support",
    });

    // 🆕 Matrice Ouvert/Fermé (4 groupes × 2 états × 8 permissions, sans migration).
    const [matrix, setMatrix] = useState<TicketChannelMatrix>(() =>
        readChannelPermissions(config?.settingsJson)
    );

    const toggleMatrix = (group: TicketChannelGroup, state: TicketChannelState, perm: TicketChannelPerm) => {
        setMatrix((previous) => ({
            ...previous,
            [group]: {
                ...previous[group],
                [state]: { ...previous[group][state], [perm]: !previous[group][state][perm] },
            },
        }));
    };

    const handleSave = () => {
        startTransition(async () => {
            const res = await updateTicketGuildConfigAction(guildId, {
                isEnabled,
                logChannelId: logChannelId.trim() || undefined,
                transcriptsChannelId: transcriptsChannelId.trim() || undefined,
                staffRoleIds,
                maxActiveTicketsPerUser,
                maxTicketsTotalGuild: 50,
                enableCsat,
                enableTranscripts: platformTranscriptsLocked ? false : enableTranscripts,
                enableDmNotifications: config?.enableDmNotifications ?? true,
            });

            if (!res.success) {
                toast.error(res.error || "Erreur de mise à jour");
                return;
            }

            const permRes = await saveTicketGuildPermissionsAction(guildId, {
                allowUserClose,
                requireCloseConfirm,
                channelPositionInCategory,
                blacklistRoleIds,
                channelPermissions: matrix,
                csatDestination,
                ticketLanguage,
                csatTitle,
                csatDescription,
                buttons: buttonSettings,
                closedChannelPattern,
                standbyChannelPattern,
            });

            if (!permRes.success) {
                toast.error(permRes.error || "Réglages sauvés, permissions non enregistrées");
                return;
            }

            if (res.data?.clamped) {
                toast.warning("Paramètres enregistrés (certaines valeurs ont été plafonnées par les limites globales de la plateforme).");
            } else {
                toast.success("Paramètres enregistrés !");
            }
            onRefresh();
        });
    };

    return (
        <div className="max-w-4xl space-y-6">
            <div className="flex items-center justify-between">
                <div>
                    <h2 className="text-lg font-bold text-foreground flex items-center gap-2">
                        <Sliders className="h-5 w-5 text-emerald-400" /> Paramètres du Système de Support
                    </h2>
                    <p className="text-xs text-muted-foreground">
                        Règles globales de modération, quotas par membre et alertes automatisées.
                    </p>
                </div>

                <Button onClick={handleSave} disabled={isPending} size="sm" className="bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold">
                    <Save className="h-3.5 w-3.5 mr-1" /> Sauvegarder
                </Button>
            </div>

            <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
                <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                    <Hash className="h-4 w-4 text-emerald-400" /> Nom du salon à la clôture
                </h3>
                <p className="text-xs text-muted-foreground">
                    Le salon est renommé à la fermeture, puis reprend son nom d&apos;ouverture si le ticket est
                    rouvert. Placeholders : <code className="font-mono">{"{num}"}</code>,{" "}
                    <code className="font-mono">{"{user}"}</code>,{" "}
                    <code className="font-mono">{"{journey}"}</code>.
                </p>
                <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                    <Input
                        value={closedChannelPattern}
                        onChange={(event) => setClosedChannelPattern(event.target.value)}
                        placeholder={DEFAULT_CLOSED_CHANNEL_PATTERN}
                        className="text-xs h-9 font-mono bg-background max-w-xs"
                    />
                    <span className="text-[11px] text-emerald-400 font-mono">→ {closedChannelPreview}</span>
                </div>
            </div>

            <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
                <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                    <Hash className="h-4 w-4 text-emerald-400" /> Nom du salon en stand-by
                </h3>
                <p className="text-xs text-muted-foreground">
                    Le salon est renommé pendant la pause, puis reprend son nom d&apos;ouverture à la reprise.
                    Un <strong>emoji de tête</strong> est conservé (ex. <code className="font-mono">⏸️</code>) ;
                    le reste est assaini. Placeholders : <code className="font-mono">{"{num}"}</code>,{" "}
                    <code className="font-mono">{"{user}"}</code>,{" "}
                    <code className="font-mono">{"{journey}"}</code>.
                </p>
                <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                    <Input
                        value={standbyChannelPattern}
                        onChange={(event) => setStandbyChannelPattern(event.target.value)}
                        placeholder={DEFAULT_STANDBY_CHANNEL_PATTERN}
                        className="text-xs h-9 font-mono bg-background max-w-xs"
                    />
                    <span className="text-[11px] text-emerald-400 font-mono">→ {standbyChannelPreview}</span>
                </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {/* General Toggles */}
                <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
                    <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                        <Shield className="h-4 w-4 text-emerald-400" /> Options & Notifications
                    </h3>

                    <div className="space-y-3 divide-y divide-border/40 text-xs">
                        <div className="flex items-center justify-between pt-2">
                            <div>
                                <div className="font-semibold text-foreground">Activer le module Ticket</div>
                                <div className="text-muted-foreground">Autorise l'ouverture de tickets par les membres.</div>
                            </div>
                            <Switch checked={isEnabled} onCheckedChange={setIsEnabled} />
                        </div>

                        <div className="pt-3 space-y-2">
                            <div className="flex items-center justify-between">
                                <div>
                                    <div className="font-semibold text-foreground">Avis & Satisfaction des membres</div>
                                    <div className="text-muted-foreground">Propose une note de 1 à 5 étoiles après clôture (vote réservé au demandeur).</div>
                                </div>
                                <Switch checked={enableCsat} onCheckedChange={setEnableCsat} />
                            </div>

                            {enableCsat && (
                                <div className="space-y-3 pl-3 border-l-2 border-emerald-500/30 pt-1">
                                    <div className="space-y-1.5">
                                        <label className="font-semibold text-foreground text-[11px]">Envoi de l&apos;enquête</label>
                                        <select
                                            value={csatDestination}
                                            onChange={(e) => setCsatDestination(e.target.value as TicketCsatDestination)}
                                            className="w-full h-8 px-2 text-xs rounded-lg border border-border bg-background text-foreground"
                                        >
                                            <option value="TICKET">Dans le salon du ticket fermé (recommandé)</option>
                                            <option value="DM">En message privé Discord (DM)</option>
                                        </select>
                                    </div>

                                    {/* Personnalisation du texte de l'embed CSAT */}
                                    <div className="space-y-2.5 pt-1">
                                        <div className="space-y-1">
                                            <label className="font-semibold text-foreground text-[11px] flex items-center justify-between">
                                                <span>Titre de l&apos;encadré (Embed)</span>
                                                <span className="text-[10px] text-muted-foreground font-normal">Défaut si vide</span>
                                            </label>
                                            <Input
                                                value={csatTitle}
                                                onChange={(e) => setCsatTitle(e.target.value)}
                                                placeholder="⭐ Votre avis sur le Ticket #{numero}"
                                                maxLength={256}
                                                className="text-xs h-8"
                                            />
                                        </div>

                                        <div className="space-y-1">
                                            <label className="font-semibold text-foreground text-[11px] flex items-center justify-between">
                                                <span>Texte & Question de satisfaction</span>
                                                <span className="text-[10px] text-muted-foreground font-normal">Défaut si vide</span>
                                            </label>
                                            <Textarea
                                                value={csatDescription}
                                                onChange={(e) => setCsatDescription(e.target.value)}
                                                placeholder={"Votre ticket concernant **{motif}** sur **{serveur}** vient d'être clôturé.\n\nComment évaluez-vous la prise en charge de votre demande ?"}
                                                rows={3}
                                                maxLength={2048}
                                                className="text-xs resize-y"
                                            />
                                            <p className="text-[10px] text-muted-foreground">
                                                Balises disponibles : <code className="text-emerald-400 font-mono text-[10px]">{`{numero}`}</code>, <code className="text-emerald-400 font-mono text-[10px]">{`{motif}`}</code>, <code className="text-emerald-400 font-mono text-[10px]">{`{serveur}`}</code>, <code className="text-emerald-400 font-mono text-[10px]">{`{demandeur}`}</code>.
                                            </p>
                                        </div>

                                        {/* Aperçu Discord réaliste CSAT */}
                                        <div className="mt-2 rounded-xl bg-[#2b2d31] p-3 text-xs border-l-4 border-[#5865F2] space-y-2">
                                            <div className="font-bold text-sm text-white break-words">
                                                {csatTitle.trim()
                                                    ? csatTitle.replace(/\{numero\}/gi, "#0042").replace(/\{motif\}/gi, "Recrutement").replace(/\{serveur\}/gi, "Guilde SigilOS")
                                                    : "⭐ Votre avis sur le Ticket #0042"}
                                            </div>
                                            <div className="text-[#dbdee1] text-xs whitespace-pre-line break-words">
                                                {csatDescription.trim()
                                                    ? csatDescription.replace(/\{numero\}/gi, "#0042").replace(/\{motif\}/gi, "Recrutement").replace(/\{serveur\}/gi, "Guilde SigilOS").replace(/\{demandeur\}/gi, "@Demandeur")
                                                    : "Votre ticket concernant **Recrutement** sur **Guilde SigilOS** vient d'être clôturé.\n\nComment évaluez-vous la prise en charge de votre demande ?"}
                                            </div>
                                            <div className="flex flex-wrap gap-1.5 pt-1">
                                                {[1, 2, 3, 4, 5].map((star) => (
                                                    <span key={star} className="px-2 py-1 bg-[#4e5058]/40 hover:bg-[#4e5058]/60 text-amber-300 font-bold rounded text-[11px] select-none cursor-default border border-[#4e5058]/40">
                                                        {"⭐".repeat(star)}
                                                    </span>
                                                ))}
                                            </div>
                                            <div className="text-[10px] text-[#949ba4] pt-1 border-t border-[#3f4147]">
                                                SigilOS Feedback
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>

                        <div className="flex items-center justify-between pt-3">
                            <div>
                                <div className="font-semibold text-foreground">Archivage des transcripts</div>
                                <div className="text-muted-foreground">
                                    {platformTranscriptsLocked
                                        ? "Désactivé par la plateforme (God) : aucune archive ne sera créée, même si ce réglage est activé."
                                        : "Enregistre l'historique complet des messages à la clôture (désactivé par défaut)."}
                                </div>
                            </div>
                            <Switch
                                checked={platformTranscriptsLocked ? false : enableTranscripts}
                                onCheckedChange={setEnableTranscripts}
                                disabled={platformTranscriptsLocked}
                            />
                        </div>

                        <div className="pt-3 space-y-1.5">
                            <label className="font-semibold text-foreground text-xs">Langue des interactions Discord</label>
                            <select
                                value={ticketLanguage}
                                onChange={(e) => setTicketLanguage(e.target.value as "fr" | "en")}
                                className="w-full h-8 px-2 text-xs rounded-lg border border-border bg-background text-foreground"
                            >
                                <option value="fr">🇫🇷 Français (boutons & messages en français)</option>
                                <option value="en">🇬🇧 English (buttons & messages in English)</option>
                            </select>
                            <p className="text-[11px] text-muted-foreground">Une seule langue active : aucun doublage de texte bilingue.</p>
                        </div>

                        <div className="pt-3 text-[11px] text-muted-foreground">
                            Copies des messages : {platformTranscriptsLocked ? "désactivées" : "activées"} par
                            la plateforme · conservation archives {platformLimits?.retentionArchivesDays ?? 7} j,
                            notes {platformLimits?.retentionNotesDays ?? 7} j, audit {platformLimits?.retentionAuditDays ?? 90} j.
                        </div>
                    </div>
                </div>

                {/* Quotas & Roles */}
                <div className="rounded-2xl border border-border bg-card p-5 space-y-4 text-xs">
                    <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                        <Layers className="h-4 w-4 text-emerald-400" /> Quotas & Canaux Discord
                    </h3>
                    <div className="space-y-3">
                        <div className="space-y-1">
                            <label className="font-semibold text-foreground">Rôles Staff globaux</label>
                            <TicketRolesPicker
                                guildId={guildId}
                                value={staffRoleIds}
                                onChange={setStaffRoleIds}
                                description="Ces rôles ont accès à tous les tickets ouverts, quel que soit le motif."
                            />
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                            <div className="space-y-1">
                                <label className="font-semibold text-foreground">Max tickets par membre</label>
                                <select
                                    value={maxActiveTicketsPerUser}
                                    onChange={(e) => setMaxActiveTicketsPerUser(Number(e.target.value))}
                                    className="w-full h-8 px-2 text-xs rounded-lg border border-border bg-background text-foreground"
                                >
                                    {[1, 2, 3, 4, 5].map((num) => (
                                        <option key={num} value={num}>
                                            {num} ticket{num > 1 ? "s" : ""} simultané{num > 1 ? "s" : ""}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div className="space-y-1">
                                <label className="font-semibold text-foreground">Quota guilde (fixe)</label>
                                <Input
                                    type="number"
                                    value={50}
                                    disabled
                                    className="text-xs h-8 opacity-70 cursor-not-allowed bg-surface"
                                />
                            </div>
                        </div>

                        <p className="text-[11px] text-muted-foreground">
                            Plafonds de protection : maximum 5 par membre, capé à 50 tickets ouverts en simultané par guilde.
                        </p>
                    </div>
                </div>
            </div>

            {/* 🆕 Permissions globales : qui ferme, confirmation, blacklist. */}
            <div className="rounded-2xl border border-border bg-card p-5 space-y-4 text-xs">
                <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                    <Shield className="h-4 w-4 text-emerald-400" /> Permissions des tickets
                </h3>

                <div className="space-y-3 divide-y divide-border/40">
                    <div className="flex items-center justify-between pt-2">
                        <div>
                            <div className="font-semibold text-foreground">Les demandeurs peuvent fermer</div>
                            <div className="text-muted-foreground">
                                Sinon, seule l'équipe ferme. Réglable individuellement dans l'onglet Types de Demande.
                            </div>
                        </div>
                        <Switch checked={allowUserClose} onCheckedChange={setAllowUserClose} />
                    </div>

                    <div className="flex items-center justify-between pt-3">
                        <div>
                            <div className="font-semibold text-foreground">Confirmation avant fermeture</div>
                            <div className="text-muted-foreground">
                                « Oui, fermer / Annuler » avant toute clôture. La suppression demande toujours confirmation.
                            </div>
                        </div>
                        <Switch checked={requireCloseConfirm} onCheckedChange={setRequireCloseConfirm} />
                    </div>

                    <div className="space-y-1.5 pt-3">
                        <label className="font-semibold text-foreground">Position des salons dans la catégorie Discord</label>
                        <select
                            value={channelPositionInCategory}
                            onChange={(e) => setChannelPositionInCategory(e.target.value as "TOP" | "BOTTOM")}
                            className="w-full h-8 px-2 text-xs rounded-lg border border-border bg-background text-foreground"
                        >
                            <option value="BOTTOM">En bas de catégorie (défaut Discord — nouveaux salons en fin)</option>
                            <option value="TOP">Tout en haut de catégorie (visible en premier au-dessus)</option>
                        </select>
                        <p className="text-[11px] text-muted-foreground">
                            Emplacement où sont créés les salons dans leur catégorie Discord. Surchargeable par type de demande.
                        </p>
                    </div>

                    <div className="space-y-1 pt-3">
                        <label className="font-semibold text-foreground">Rôles bloqués (blacklist)</label>
                        <TicketRolesPicker
                            guildId={guildId}
                            value={blacklistRoleIds}
                            onChange={setBlacklistRoleIds}
                            title="Rôles bloqués"
                            triggerPlaceholder="Sélectionner les rôles à bloquer..."
                            emptyTitle="Aucun rôle bloqué"
                            description="Ces rôles ne peuvent pas ouvrir de ticket et ne peuvent pas agir sur un ticket (fail-closed : un rôle absent de cette liste n'est pas bloqué)."
                        />
                        <p className="text-[11px] text-muted-foreground pt-1">
                            ℹ️ Ici on <strong>bloque</strong>. Pour choisir <strong>qui a le droit d&apos;ouvrir</strong>,
                            c&apos;est par type de demande : onglet <strong>« Types de Demande »</strong>, bouton crayon du
                            type, champ <strong>« Qui peut ouvrir ce type de demande ? »</strong>.
                        </p>
                    </div>
                </div>
            </div>

            {/* 🆕 Matrice des permissions de salon : 4 groupes × Ouvert/Fermé. */}
            <div className="rounded-2xl border border-border bg-card p-5 space-y-4 text-xs">
                <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                    <Shield className="h-4 w-4 text-emerald-400" /> Permissions des salons de ticket
                </h3>
                <p className="text-[11px] text-muted-foreground">
                    Qui peut voir et agir dans le salon (ouvert puis fermé). Les <strong>rôles invités</strong> (ex: observateurs, experts métier ou référents ponctuels) sont assignés individuellement par type de demande dans l'onglet <strong>Types de Demande</strong>.
                </p>

                {matrix.everyone.open.view && (
                    <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-[11px] text-destructive">
                        ⚠️ « Tout le monde » peut voir les salons ouverts : tes tickets sont publics.
                        Décoche « Voir le salon » pour les rendre privés à nouveau.
                    </div>
                )}

                <div className="overflow-x-auto">
                    <table className="w-full text-xs border-collapse">
                        <thead>
                            <tr className="text-muted-foreground">
                                <th className="text-left font-semibold p-2">Permission</th>
                                {TICKET_CHANNEL_GROUPS.map((group) => (
                                    <th key={group} colSpan={2} className="font-semibold p-2 text-center border-l border-border/40">
                                        {TICKET_CHANNEL_GROUP_LABELS[group]}
                                    </th>
                                ))}
                            </tr>
                            <tr className="text-muted-foreground">
                                <th className="p-1" />
                                {TICKET_CHANNEL_GROUPS.map((group) =>
                                    TICKET_CHANNEL_STATES.map((state) => (
                                        <th
                                            key={`${group}-${state}`}
                                            className="p-1 text-center text-[11px] font-medium border-l border-border/40"
                                        >
                                            {TICKET_CHANNEL_STATE_LABELS[state]}
                                        </th>
                                    ))
                                )}
                            </tr>
                        </thead>
                        <tbody>
                            {TICKET_CHANNEL_PERMS.map((perm) => (
                                <tr key={perm} className="border-t border-border/40">
                                    <td className="p-2 text-muted-foreground">
                                        {TICKET_CHANNEL_PERM_META[perm].label}
                                    </td>
                                    {TICKET_CHANNEL_GROUPS.map((group) =>
                                        TICKET_CHANNEL_STATES.map((state) => (
                                            <td key={`${group}-${state}-${perm}`} className="p-2 text-center border-l border-border/40">
                                                <Switch
                                                    checked={matrix[group][state][perm]}
                                                    onCheckedChange={() => toggleMatrix(group, state, perm)}
                                                    aria-label={`${TICKET_CHANNEL_GROUP_LABELS[group]} ${TICKET_CHANNEL_STATE_LABELS[state]} ${TICKET_CHANNEL_PERM_META[perm].label}`}
                                                />
                                            </td>
                                        ))
                                    )}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>

            {/* 🆕 Boutons du salon : nom, icône et droit (RBAC) — demande user du 16/10/2026. */}
            <div className="rounded-2xl border border-border bg-card p-5 space-y-4 text-xs">
                <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                    <Shield className="h-4 w-4 text-emerald-400" /> Boutons du salon de ticket
                </h3>
                <p className="text-[11px] text-muted-foreground leading-relaxed">
                    Le salon affiche <strong>Prendre en charge</strong> et <strong>Fermer le ticket</strong> ; une fois
                    le ticket fermé, il révèle <strong>Rouvrir</strong>, <strong>Transcript</strong> et{" "}
                    <strong>Supprimer le salon</strong>. Discord sert les mêmes boutons à tout le monde : le droit est
                    vérifié <strong>au clic</strong> — et « Désactivé » retire réellement le bouton du message.
                </p>

                <div className="overflow-x-auto">
                    <table className="w-full text-xs border-collapse">
                        <thead>
                            <tr className="text-muted-foreground">
                                <th className="text-left font-semibold p-2">Bouton</th>
                                <th className="text-left font-semibold p-2">Nom affiché sur Discord</th>
                                <th className="text-left font-semibold p-2">Icône</th>
                                <th className="text-left font-semibold p-2">Qui peut le cliquer</th>
                            </tr>
                        </thead>
                        <tbody>
                            {TICKET_BUTTON_KEYS.map((key) => {
                                const resolved = resolveTicketButton(key, buttonSettings, ticketLanguage);
                                return (
                                    <tr key={key} className="border-t border-border/40">
                                        <td className="p-2 align-top">
                                            <div className="font-semibold text-foreground">
                                                {TICKET_BUTTON_ADMIN_LABELS[key]}
                                            </div>
                                            <div className="text-[10px] text-muted-foreground">
                                                {TICKET_BUTTON_ADMIN_HINTS[key]}
                                            </div>
                                        </td>
                                        <td className="p-2 align-top">
                                            <Input
                                                value={resolved.label}
                                                maxLength={TICKET_BUTTON_LABEL_MAX}
                                                onChange={(event) => patchButton(key, { label: event.target.value })}
                                                className="h-8 text-xs"
                                                aria-label={`Nom du bouton ${TICKET_BUTTON_ADMIN_LABELS[key]}`}
                                            />
                                        </td>
                                        <td className="p-2 align-top">
                                            <Input
                                                value={resolved.emoji}
                                                maxLength={TICKET_BUTTON_EMOJI_MAX}
                                                onChange={(event) => patchButton(key, { emoji: event.target.value })}
                                                className="h-8 text-xs w-20"
                                                aria-label={`Icône du bouton ${TICKET_BUTTON_ADMIN_LABELS[key]}`}
                                            />
                                        </td>
                                        <td className="p-2 align-top">
                                            <select
                                                value={resolved.access}
                                                onChange={(event) =>
                                                    patchButton(key, {
                                                        access: event.target.value as TicketButtonAccess,
                                                    })
                                                }
                                                className="w-full h-8 px-2 text-xs rounded-lg border border-border bg-background text-foreground"
                                                aria-label={`Droit du bouton ${TICKET_BUTTON_ADMIN_LABELS[key]}`}
                                            >
                                                {TICKET_BUTTON_ACCESS.map((access) => (
                                                    <option key={access} value={access}>
                                                        {TICKET_BUTTON_ACCESS_LABELS[access]}
                                                    </option>
                                                ))}
                                            </select>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    );
}
