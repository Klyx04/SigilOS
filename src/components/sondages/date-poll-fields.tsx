"use client";

import { useEffect, useState } from "react";
import { CalendarClock, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DateTimePicker } from "@/components/ui/date-time-picker";
import {
    POST_DATE_POLL_DEFAULT_DURATION_HOURS,
    POST_DATE_POLL_DURATION_PRESETS,
    POST_DATE_POLL_MAX_OPTIONS,
    POST_DATE_POLL_MIN_OPTIONS,
    POST_DATE_POLL_OPTION_LABEL_MAX_LENGTH,
} from "@/lib/polls/post-date-poll";

export type DatePollDraftOption = { startsAt: string; label: string };
export type DatePollDraft = {
    enabled: boolean;
    options: DatePollDraftOption[];
    allowMultipleVotes: boolean;
    /** Mentionne tous les inscrits du post sur Discord à la publication du sondage. */
    mentionParticipants: boolean;
    durationHours: number;
};

export function createEmptyDatePollDraft(): DatePollDraft {
    return {
        enabled: false,
        options: [
            { startsAt: "", label: "" },
            { startsAt: "", label: "" },
        ],
        allowMultipleVotes: false,
        mentionParticipants: false,
        durationHours: POST_DATE_POLL_DEFAULT_DURATION_HOURS,
    };
}

export type DatePollSubmission = {
    options: Array<{ startsAt: Date; label: string | null }>;
    allowMultipleVotes: boolean;
    mentionParticipants: boolean;
    durationHours: number;
};

/** Convertit un brouillon de formulaire en payload serveur (ou `null` si désactivé). */
export function buildDatePollSubmission(
    draft: DatePollDraft | null | undefined,
): { ok: true; value: DatePollSubmission | null } | { ok: false; error: string } {
    if (!draft?.enabled) return { ok: true, value: null };
    const filled = draft.options.filter((o) => o.startsAt.trim().length > 0);
    if (filled.length < POST_DATE_POLL_MIN_OPTIONS) {
        return { ok: false, error: `Renseigne au moins ${POST_DATE_POLL_MIN_OPTIONS} dates pour le sondage.` };
    }
    if (filled.length > POST_DATE_POLL_MAX_OPTIONS) {
        return { ok: false, error: `Maximum ${POST_DATE_POLL_MAX_OPTIONS} dates pour le sondage.` };
    }
    const options: DatePollSubmission["options"] = [];
    for (const option of filled) {
        const startsAt = new Date(option.startsAt);
        if (Number.isNaN(startsAt.getTime())) return { ok: false, error: "Une des dates du sondage est invalide." };
        const label = option.label.trim();
        if (label.length > POST_DATE_POLL_OPTION_LABEL_MAX_LENGTH) {
            return { ok: false, error: `Libellé trop long (max ${POST_DATE_POLL_OPTION_LABEL_MAX_LENGTH} caractères).` };
        }
        options.push({ startsAt, label: label || null });
    }
    return {
        ok: true,
        value: {
            options,
            allowMultipleVotes: draft.allowMultipleVotes,
            mentionParticipants: Boolean(draft.mentionParticipants),
            durationHours: draft.durationHours,
        },
    };
}

export function DatePollFields({
    value,
    onChange,
    idPrefix = "datepoll",
    title = "Sondage de dates",
    description = "Propose jusqu'à 6 créneaux : seuls les inscrits au post pourront voter.",
}: {
    value: DatePollDraft;
    onChange: (next: DatePollDraft) => void;
    idPrefix?: string;
    title?: string;
    description?: string;
}) {
    const [timezone, setTimezone] = useState<string | null>(null);
    useEffect(() => {
        try {
            setTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone || null);
        } catch {
            setTimezone(null);
        }
    }, []);

    const updateOption = (index: number, patch: Partial<DatePollDraftOption>) => {
        onChange({
            ...value,
            options: value.options.map((option, i) => (i === index ? { ...option, ...patch } : option)),
        });
    };

    const addOption = () => {
        if (value.options.length >= POST_DATE_POLL_MAX_OPTIONS) return;
        onChange({ ...value, options: [...value.options, { startsAt: "", label: "" }] });
    };

    const removeOption = (index: number) => {
        if (value.options.length <= POST_DATE_POLL_MIN_OPTIONS) return;
        onChange({ ...value, options: value.options.filter((_, i) => i !== index) });
    };

    return (
        <div className="da-sondages-panel rounded-lg border border-border bg-surface p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                        <CalendarClock className="h-4 w-4 shrink-0 text-info" />
                        <span>{title}</span>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">{description}</p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                    <Label htmlFor={`${idPrefix}-enabled`} className="text-xs text-muted-foreground">
                        Activer
                    </Label>
                    <Switch
                        id={`${idPrefix}-enabled`}
                        checked={value.enabled}
                        onCheckedChange={(checked) => onChange({ ...value, enabled: checked })}
                    />
                </div>
            </div>

            {value.enabled && (
                <div className="mt-4 space-y-3">
                    <p className="text-xs text-muted-foreground">
                        Les dates sont saisies dans votre fuseau{timezone ? ` (${timezone})` : ""} et affichées à chaque
                        lecteur dans le sien sur Discord.
                    </p>
                    <div className="space-y-2">
                        {value.options.map((option, index) => (
                            <div
                                key={`${idPrefix}-opt-${index}`}
                                className="grid grid-cols-1 gap-2 rounded-lg border border-border bg-background/60 p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end"
                            >
                                <div className="min-w-0 space-y-1">
                                    <Label className="text-xs text-muted-foreground">Date {index + 1}</Label>
                                    <DateTimePicker
                                        value={option.startsAt}
                                        onChange={(next) => updateOption(index, { startsAt: next })}
                                        minDate={new Date()}
                                        placeholder="Choisir une date et heure"
                                    />
                                </div>
                                <div className="min-w-0 space-y-1">
                                    <Label className="text-xs text-muted-foreground">Libellé (optionnel)</Label>
                                    <Input
                                        value={option.label}
                                        maxLength={POST_DATE_POLL_OPTION_LABEL_MAX_LENGTH}
                                        onChange={(event) => updateOption(index, { label: event.target.value })}
                                        placeholder="Ex : Soirée donjons"
                                        className="da-sondages-input"
                                    />
                                </div>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="icon"
                                    aria-label={`Retirer la date ${index + 1}`}
                                    disabled={value.options.length <= POST_DATE_POLL_MIN_OPTIONS}
                                    onClick={() => removeOption(index)}
                                    className="h-11 w-11 shrink-0"
                                >
                                    <Trash2 className="h-4 w-4" />
                                </Button>
                            </div>
                        ))}
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={addOption}
                            disabled={value.options.length >= POST_DATE_POLL_MAX_OPTIONS}
                            className="min-h-11"
                        >
                            <Plus className="mr-1 h-4 w-4" />
                            Ajouter une date
                        </Button>
                        <span className="text-xs text-muted-foreground">
                            {value.options.length}/{POST_DATE_POLL_MAX_OPTIONS} dates
                        </span>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <div className="min-w-0 space-y-1">
                            <Label className="text-xs text-muted-foreground">Durée du vote</Label>
                            <Select
                                value={String(value.durationHours)}
                                onValueChange={(next) => onChange({ ...value, durationHours: Number(next) })}
                            >
                                <SelectTrigger className="da-sondages-input min-h-11">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {POST_DATE_POLL_DURATION_PRESETS.map((preset) => (
                                        <SelectItem key={preset.hours} value={String(preset.hours)}>
                                            {preset.label}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-border bg-background/60 px-3 py-2">
                            <div className="min-w-0">
                                <Label htmlFor={`${idPrefix}-multiple`} className="text-xs font-medium text-foreground">
                                    Votes multiples
                                </Label>
                                <p className="text-[11px] text-muted-foreground">Plusieurs dates possibles par membre</p>
                            </div>
                            <Switch
                                id={`${idPrefix}-multiple`}
                                checked={value.allowMultipleVotes}
                                onCheckedChange={(checked) => onChange({ ...value, allowMultipleVotes: checked })}
                            />
                        </div>
                        <div className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-border bg-background/60 px-3 py-2">
                            <div className="min-w-0">
                                <Label htmlFor={`${idPrefix}-mention`} className="text-xs font-medium text-foreground">
                                    Mentionner les inscrits
                                </Label>
                                <p className="text-[11px] text-muted-foreground">
                                    Ping Discord de tous les inscrits à la publication
                                </p>
                            </div>
                            <Switch
                                id={`${idPrefix}-mention`}
                                checked={value.mentionParticipants}
                                onCheckedChange={(checked) => onChange({ ...value, mentionParticipants: checked })}
                            />
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
