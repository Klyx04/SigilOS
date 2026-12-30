"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { CalendarIcon, Palmtree, Bell, Loader2, Plus, Pencil, Trash2, Check, X } from "lucide-react";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { sendVacationNotification } from "@/server/actions/profile-actions";
import {
    MAX_PROFILE_ABSENCES,
    isVacationRangeValid,
} from "@/lib/planning-availability";

export type AbsenceView = {
    id: string;
    startDate: string | Date;
    endDate: string | Date | null;
    reason: string | null;
    visibility?: string | null;
};

export type VacationSavePayload = {
    absenceId?: string;
    start: Date | null;
    end: Date | null;
    notify: boolean;
    noEndDate: boolean;
    reason: string | null;
    visibility?: "GUILD" | "PRIVATE";
    mode?: "add" | "replace";
};

interface VacationModeProps {
    vacationStart?: Date | null;
    vacationEnd?: Date | null;
    vacationNotify?: boolean;
    vacationReason?: string | null;
    /** Liste d'absences multiples (table `ProfileAbsence`). Si fournie, édition multi. */
    absences?: readonly AbsenceView[];
    onSave?: (data: VacationSavePayload) => void | Promise<void>;
    onDelete?: (absenceId: string) => void | Promise<void>;
    readOnly?: boolean;
    guildId?: string;
    pseudo?: string;
    profileId?: string;
    hasAbsenceChannel?: boolean;
}

function toDate(value: string | Date | null | undefined): Date | null {
    if (!value) return null;
    const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
}

function isAbsenceActive(absence: { startDate: string | Date; endDate: string | Date | null }, now: Date): boolean {
    const start = toDate(absence.startDate);
    const end = toDate(absence.endDate);
    if (!start) return false;
    if (start > now) return false;
    if (!end) return true;
    end.setHours(23, 59, 59, 999);
    return end >= now;
}

function formatAbsenceRange(absence: { startDate: string | Date; endDate: string | Date | null }): string {
    const start = toDate(absence.startDate);
    const end = toDate(absence.endDate);
    if (!start) return "Date invalide";
    if (!end) return `Du ${format(start, "d MMM yyyy", { locale: fr })} · sans date de retour`;
    if (format(start, "yyyy-MM-dd") === format(end, "yyyy-MM-dd")) {
        return `Le ${format(start, "d MMM yyyy", { locale: fr })}`;
    }
    return `Du ${format(start, "d MMM yyyy", { locale: fr })} au ${format(end, "d MMM yyyy", { locale: fr })}`;
}

export function VacationMode({
    vacationStart,
    vacationEnd,
    vacationNotify = false,
    vacationReason,
    absences,
    onSave,
    onDelete,
    readOnly = false,
    guildId,
    pseudo,
    profileId,
    hasAbsenceChannel = false,
}: VacationModeProps) {
    const multiMode = Array.isArray(absences);
    const [startDate, setStartDate] = useState<Date | undefined>(vacationStart ?? undefined);
    const [endDate, setEndDate] = useState<Date | undefined>(vacationEnd ?? undefined);
    const [notify, setNotify] = useState(vacationNotify);
    const [reason, setReason] = useState(vacationReason || "");
    const [noEndDate, setNoEndDate] = useState(!vacationEnd && !!vacationStart);
    const [visibility, setVisibility] = useState<"GUILD" | "PRIVATE">("GUILD");
    const [editingId, setEditingId] = useState<string | null>(null);
    const [isSending, setIsSending] = useState(false);
    const [isBusy, setIsBusy] = useState(false);

    const now = new Date();
    const isOnVacation = vacationStart && vacationStart <= now && (!vacationEnd || vacationEnd >= now);

    const resetForm = () => {
        setStartDate(undefined);
        setEndDate(undefined);
        setNoEndDate(false);
        setReason("");
        setVisibility("GUILD");
        setEditingId(null);
    };

    const loadAbsenceForEdit = (absence: AbsenceView) => {
        setEditingId(absence.id);
        setStartDate(toDate(absence.startDate) ?? undefined);
        const end = toDate(absence.endDate);
        setEndDate(end ?? undefined);
        setNoEndDate(!end && !!absence.startDate);
        setReason(absence.reason || "");
        setVisibility(absence.visibility === "PRIVATE" ? "PRIVATE" : "GUILD");
    };

    const handleSave = async () => {
        if (!startDate) {
            if (multiMode) {
                toast.error("Choisissez une date de début");
                return;
            }
            await onSave?.({
                start: null,
                end: null,
                notify: false,
                noEndDate: false,
                reason: null,
            });
            return;
        }
        const effectiveEnd = noEndDate ? null : (endDate ?? null);
        if (!isVacationRangeValid(startDate, effectiveEnd)) {
            toast.error("La date de fin doit être postérieure ou égale au début");
            return;
        }
        setIsBusy(true);
        try {
            await onSave?.({
                absenceId: editingId ?? undefined,
                start: startDate,
                end: effectiveEnd,
                notify,
                noEndDate,
                reason: reason || null,
                visibility,
                mode: multiMode && !editingId ? "add" : undefined,
            });
            if (multiMode) resetForm();
        } catch {
            // Le parent a déjà affiché l'erreur : on conserve la saisie pour réessayer.
        } finally {
            setIsBusy(false);
        }
    };

    const handleDelete = async (id: string) => {
        if (!onDelete) return;
        setIsBusy(true);
        try {
            await onDelete(id);
            if (editingId === id) resetForm();
        } catch {
            // Erreur déjà notifiée par le parent.
        } finally {
            setIsBusy(false);
        }
    };

    const handleClear = () => {
        setStartDate(undefined);
        setEndDate(undefined);
        setNotify(false);
        setNoEndDate(false);
        setReason("");
        setVisibility("GUILD");
        setEditingId(null);
        onSave?.({ start: null, end: null, notify: false, noEndDate: false, reason: null });
    };

    const handleQuickPreset = (days: number) => {
        const start = new Date();
        const end = new Date();
        end.setDate(end.getDate() + days);
        setStartDate(start);
        setEndDate(end);
        setNoEndDate(false);
    };

    const handleSendNotification = async () => {
        if (!guildId || !pseudo || !profileId) return;

        setIsSending(true);
        try {
            const result = await sendVacationNotification({
                guildId,
                pseudo,
                profileId,
                startDate: startDate?.toISOString() ?? null,
                endDate: noEndDate ? null : (endDate?.toISOString() ?? null),
                reason: reason || null,
            });

            if (result.success) {
                toast.success("Notification envoyée sur Discord !");
            } else {
                toast.error(result.error || "Erreur lors de l'envoi");
            }
        } catch {
            toast.error("Erreur de connexion");
        } finally {
            setIsSending(false);
        }
    };

    const renderForm = () => (
        <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
                {/* Start Date */}
                <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Début</Label>
                    <Popover>
                        <PopoverTrigger asChild>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className={cn(
                                    "w-full justify-start text-left font-normal h-8 text-xs",
                                    !startDate && "text-muted-foreground"
                                )}
                            >
                                <CalendarIcon className="mr-2 h-3 w-3" aria-hidden="true" />
                                {startDate ? format(startDate, "P", { locale: fr }) : "Choisir"}
                            </Button>
                        </PopoverTrigger>
                        <PopoverContent className="w-auto p-0" align="start">
                            <Calendar
                                mode="single"
                                selected={startDate}
                                onSelect={setStartDate}
                                locale={fr}
                                disabled={(date) => {
                                    const today = new Date();
                                    today.setHours(0, 0, 0, 0);
                                    return date < today;
                                }}
                            />
                        </PopoverContent>
                    </Popover>
                </div>

                {/* End Date */}
                <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Retour</Label>
                    {noEndDate ? (
                        <div className="h-8 flex items-center text-xs text-muted-foreground italic border border-transparent px-3">
                            Indéterminé
                        </div>
                    ) : (
                        <Popover>
                            <PopoverTrigger asChild>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className={cn(
                                        "w-full justify-start text-left font-normal h-8 text-xs",
                                        !endDate && "text-muted-foreground"
                                    )}
                                >
                                    <CalendarIcon className="mr-2 h-3 w-3" aria-hidden="true" />
                                    {endDate ? format(endDate, "P", { locale: fr }) : "Choisir"}
                                </Button>
                            </PopoverTrigger>
                            <PopoverContent className="w-auto p-0" align="start">
                                <Calendar
                                    mode="single"
                                    selected={endDate}
                                    onSelect={setEndDate}
                                    locale={fr}
                                    disabled={(date) => {
                                        const today = new Date();
                                        today.setHours(0, 0, 0, 0);
                                        if (date < today) return true;
                                        if (startDate && date < startDate) return true;
                                        return false;
                                    }}
                                />
                            </PopoverContent>
                        </Popover>
                    )}
                </div>
            </div>

            {/* No End Date Toggle */}
            <div className="flex items-center space-x-2">
                <Switch
                    id="no-end-date"
                    checked={noEndDate}
                    onCheckedChange={setNoEndDate}
                    className="scale-75 origin-left"
                />
                <Label htmlFor="no-end-date" className="text-xs text-muted-foreground">
                    Durée indéterminée
                </Label>
            </div>

            {/* Quick Presets */}
            <div className="flex items-center gap-1.5 pt-1">
                <Button type="button" variant="outline" size="sm" onClick={() => handleQuickPreset(2)} className="h-6 text-caption px-2 border-border hover:bg-surface">Weekend</Button>
                <Button type="button" variant="outline" size="sm" onClick={() => handleQuickPreset(7)} className="h-6 text-caption px-2 border-border hover:bg-surface">1 Semaine</Button>
                <Button type="button" variant="outline" size="sm" onClick={() => handleQuickPreset(30)} className="h-6 text-caption px-2 border-border hover:bg-surface">1 Mois</Button>
            </div>

            {/* Reason */}
            <div className="space-y-1">
                <Label className="text-xs text-muted-foreground" htmlFor="absence-reason">Motif (Optionnel)</Label>
                <Input
                    id="absence-reason"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    maxLength={100}
                    placeholder="Ex: Déplacement pro, Vacances d'été..."
                    className="h-8 text-xs bg-surface border-border"
                />
            </div>

            {/* Visibility */}
            <div className="space-y-1">
                <Label className="text-xs text-muted-foreground" htmlFor="absence-visibility">Visibilité du motif</Label>
                <select
                    id="absence-visibility"
                    value={visibility}
                    onChange={(e) => setVisibility(e.target.value === "PRIVATE" ? "PRIVATE" : "GUILD")}
                    className="h-8 w-full rounded-lg border border-border bg-surface px-2 text-xs text-foreground"
                >
                    <option value="GUILD">Visible par la guilde</option>
                    <option value="PRIVATE">Privé (seul « Absent » est affiché)</option>
                </select>
            </div>

            {isOnVacation && !multiMode && (
                <div className="pt-2">
                    <Button type="button" onClick={handleClear} size="sm" className="w-full h-8 text-xs bg-success/20 hover:bg-success/40 text-success border border-success/30">
                        Je suis de retour !
                    </Button>
                </div>
            )}

            {/* Actions */}
            <div className="flex gap-2 border-t border-border pt-2">
                <Button
                    type="button"
                    onClick={handleSave}
                    disabled={isBusy}
                    size="sm"
                    className="flex-1 h-7 text-xs bg-info hover:bg-info text-info-foreground font-semibold"
                >
                    {editingId ? "Mettre à jour" : (multiMode ? "Ajouter l'absence" : "Enregistrer")}
                </Button>
                {editingId && multiMode && (
                    <Button type="button" variant="ghost" size="sm" onClick={resetForm} className="h-7 text-xs">
                        Annuler
                    </Button>
                )}
                {!multiMode && (startDate || endDate) && (
                    <Button type="button" variant="ghost" size="sm" onClick={handleClear} className="h-7 text-xs">
                        Effacer
                    </Button>
                )}
            </div>

            {/* Discord Notification Button */}
            {startDate && guildId && profileId && (
                hasAbsenceChannel ? (
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={handleSendNotification}
                        disabled={isSending}
                        className="w-full h-7 text-xs border border-info/20 text-info hover:bg-info/10 hover:text-info"
                    >
                        {isSending ? (
                            <Loader2 className="w-3 h-3 mr-2 animate-spin" aria-hidden="true" />
                        ) : (
                            <Bell className="w-3 h-3 mr-2" aria-hidden="true" />
                        )}
                        Notifier sur Discord
                    </Button>
                ) : (
                    <div className="w-full h-7 flex items-center justify-center text-caption text-muted-foreground italic bg-muted/20 rounded border border-border">
                        Salon Discord non configuré
                    </div>
                )
            )}
        </div>
    );

    if (multiMode && readOnly) {
        const list = absences ?? [];
        return (
            <div className="da-profil-panel p-4">
                <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                        <Palmtree className="w-4 h-4 text-info" aria-hidden="true" />
                        <h3 className="text-sm font-medium text-muted-foreground">Absences</h3>
                    </div>
                </div>
                {list.length === 0 ? (
                    <p className="text-xs text-muted-foreground italic">Pas de vacances prévues</p>
                ) : (
                    <ul className="space-y-2">
                        {list.map((absence) => (
                            <li key={absence.id} className="rounded-lg border border-border bg-background/40 p-2 text-xs">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="font-medium text-foreground">{formatAbsenceRange(absence)}</span>
                                    {isAbsenceActive(absence, now) && (
                                        <Badge variant="outline" className="bg-info/10 text-info border-info/30 px-1.5 py-0 h-5 text-caption">
                                            En cours
                                        </Badge>
                                    )}
                                </div>
                                {absence.reason && absence.visibility !== "PRIVATE" && (
                                    <p className="mt-1 break-words text-muted-foreground">Motif : {absence.reason}</p>
                                )}
                            </li>
                        ))}
                    </ul>
                )}
            </div>
        );
    }

    return (
        <div className="da-profil-panel p-4">
            <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                    <Palmtree className="w-4 h-4 text-info" aria-hidden="true" />
                    <h3 className="text-sm font-medium text-muted-foreground">
                        {multiMode ? "Mes absences" : "Mode Vacances"}
                    </h3>
                </div>
                {!multiMode && isOnVacation && (
                    <Badge variant="outline" className="bg-info/10 text-info border-info/30 px-1.5 py-0 h-5 text-caption">
                        Actif
                    </Badge>
                )}
            </div>

            {multiMode && (
                <div className="mb-3 space-y-2">
                    {(absences ?? []).length === 0 ? (
                        <p className="text-xs text-muted-foreground italic">Aucune absence déclarée.</p>
                    ) : (
                        <ul className="space-y-2" aria-label="Absences déclarées">
                            {(absences ?? []).map((absence) => {
                                const active = isAbsenceActive(absence, now);
                                const editing = editingId === absence.id;
                                return (
                                    <li
                                        key={absence.id}
                                        className={cn(
                                            "rounded-lg border border-border bg-background/40 p-2 text-xs",
                                            editing && "border-info/40",
                                        )}
                                    >
                                        <div className="flex items-start justify-between gap-2">
                                            <div className="min-w-0">
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    <span className="font-medium text-foreground">{formatAbsenceRange(absence)}</span>
                                                    {active && (
                                                        <Badge variant="outline" className="bg-info/10 text-info border-info/30 px-1.5 py-0 h-5 text-caption">
                                                            En cours
                                                        </Badge>
                                                    )}
                                                </div>
                                                {absence.reason && (
                                                    <p className="mt-0.5 break-words text-muted-foreground">
                                                        {absence.visibility === "PRIVATE" ? "Motif privé" : `Motif : ${absence.reason}`}
                                                    </p>
                                                )}
                                            </div>
                                            {!readOnly && (
                                                <div className="flex shrink-0 items-center gap-1">
                                                    <button
                                                        type="button"
                                                        onClick={() => loadAbsenceForEdit(absence)}
                                                        disabled={isBusy}
                                                        aria-label={`Modifier l'absence ${formatAbsenceRange(absence)}`}
                                                        className="rounded-md border border-border bg-background p-1.5 text-muted-foreground transition-colors hover:bg-surface hover:text-foreground"
                                                    >
                                                        <Pencil className="w-3 h-3" aria-hidden="true" />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleDelete(absence.id)}
                                                        disabled={isBusy || !onDelete}
                                                        aria-label={`Supprimer l'absence ${formatAbsenceRange(absence)}`}
                                                        className="rounded-md border border-border bg-background p-1.5 text-muted-foreground transition-colors hover:bg-surface hover:text-danger"
                                                    >
                                                        <Trash2 className="w-3 h-3" aria-hidden="true" />
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                    {!readOnly && (absences ?? []).length >= MAX_PROFILE_ABSENCES && (
                        <p className="text-caption text-muted-foreground">
                            Limite de {MAX_PROFILE_ABSENCES} absences atteinte.
                        </p>
                    )}
                </div>
            )}

            {readOnly ? (
                // Read-only display
                <div className="space-y-1">
                    {isOnVacation ? (
                        <>
                            <p className="text-sm text-foreground flex items-center gap-2">
                                <span className="text-muted-foreground text-xs w-16">Départ :</span>
                                <span className="font-medium">
                                    {format(vacationStart!, "d MMM yyyy", { locale: fr })}
                                </span>
                            </p>
                            {vacationEnd ? (
                                <p className="text-sm text-foreground flex items-center gap-2">
                                    <span className="text-muted-foreground text-xs w-16">Retour :</span>
                                    <span className="font-medium">
                                        {format(vacationEnd, "d MMM yyyy", { locale: fr })}
                                    </span>
                                </p>
                            ) : (
                                <p className="text-xs text-muted-foreground italic">Pas de date de retour prévue</p>
                            )}
                            {vacationReason && (
                                <p className="text-xs text-muted-foreground italic mt-1 break-words bg-muted/20 p-2 rounded border border-border">Motif: {vacationReason}</p>
                            )}
                        </>
                    ) : (
                        <p className="text-xs text-muted-foreground italic">Pas de vacances prévues</p>
                    )}
                </div>
            ) : (
                <>
                    {multiMode && (
                        <div className="mb-2 flex items-center justify-between gap-2">
                            <p className="text-caption text-muted-foreground">
                                {editingId ? "Modification de l'absence" : "Nouvelle absence"}
                            </p>
                            {editingId && (
                                <button
                                    type="button"
                                    onClick={resetForm}
                                    className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-caption text-muted-foreground transition-colors hover:bg-surface hover:text-foreground"
                                >
                                    <X className="w-3 h-3" aria-hidden="true" />
                                    Nouvelle
                                </button>
                            )}
                        </div>
                    )}
                    {!multiMode && (
                        <p className="mb-2 text-caption text-muted-foreground">
                            Période de congé unique (synchronisée avec le planning).
                        </p>
                    )}
                    {renderForm()}
                    {multiMode && !editingId && (
                        <p className="mt-2 inline-flex items-center gap-1 text-caption text-muted-foreground">
                            <Plus className="w-3 h-3" aria-hidden="true" />
                            <Check className="w-3 h-3" aria-hidden="true" />
                            Plusieurs absences possibles (congés, examens…).
                        </p>
                    )}
                </>
            )}
        </div>
    );
}
