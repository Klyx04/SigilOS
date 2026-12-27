"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { CheckCircle2, Circle, Loader2, Plus, Save, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
    assignTrialChecklist,
    getMemberTrialChecklist,
    toggleMemberTrialItem,
    type MemberTrialChecklistView,
} from "@/server/actions/trial-checklist-actions";
import { trialCriterionLabel } from "@/lib/trial-checklist";

export function MemberTrialChecklistPanel({
    guildId,
    subject,
    displayName,
    canManageMembers,
}: {
    guildId: string;
    subject: { profileId?: string | null; discordId?: string | null };
    displayName: string;
    canManageMembers: boolean;
}) {
    const [loading, setLoading] = useState(true);
    const [checklist, setChecklist] = useState<MemberTrialChecklistView | null>(null);
    const [notes, setNotes] = useState<Record<string, string>>({});
    const [pendingItem, setPendingItem] = useState<string | null>(null);
    const [isAssigning, startAssign] = useTransition();
    const [isSavingNote, startNote] = useTransition();

    const load = useCallback(async () => {
        const res = await getMemberTrialChecklist(guildId, subject);
        if (!res.success) {
            toast.error(res.error || "Checklist indisponible");
            setLoading(false);
            return;
        }
        const data = res.data ?? null;
        setChecklist(data);
        if (data) {
            setNotes(Object.fromEntries(data.items.map((item) => [item.id, item.note || ""])));
        }
        setLoading(false);
    }, [guildId, subject]);

    useEffect(() => {
        let active = true;
        (async () => {
            const res = await getMemberTrialChecklist(guildId, subject);
            if (!active) return;
            if (!res.success) {
                toast.error(res.error || "Checklist indisponible");
            } else {
                const data = res.data ?? null;
                setChecklist(data);
                if (data) setNotes(Object.fromEntries(data.items.map((item) => [item.id, item.note || ""])));
            }
            setLoading(false);
        })();
        return () => {
            active = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [guildId, subject.profileId, subject.discordId]);

    function handleAssign() {
        startAssign(async () => {
            const res = await assignTrialChecklist(guildId, subject, null);
            if (!res.success) {
                toast.error(res.error || "Affectation impossible");
                return;
            }
            toast.success(res.alreadyAssigned ? "Checklist déjà affectée" : "Modèle d'essai affecté");
            await load();
        });
    }

    function handleToggle(itemId: string, checked: boolean) {
        setPendingItem(itemId);
        (async () => {
            const res = await toggleMemberTrialItem(guildId, { itemId, checked });
            setPendingItem(null);
            if (!res.success) {
                toast.error(res.error || "Mise à jour impossible");
                return;
            }
            if (res.data?.autoValidated) {
                toast.success("Tous les critères obligatoires sont cochés : essai validé automatiquement.");
            } else if (res.data?.autoValidateBlocked) {
                toast.warning(`Validation automatique bloquée : ${res.data.autoValidateBlocked}`);
            }
            await load();
        })();
    }

    function handleSaveNote(itemId: string) {
        startNote(async () => {
            const res = await toggleMemberTrialItem(guildId, {
                itemId,
                checked: checklist?.items.find((item) => item.id === itemId)?.checked ?? false,
                note: notes[itemId] || null,
            });
            if (!res.success) {
                toast.error(res.error || "Note non enregistrée");
                return;
            }
            toast.success("Note enregistrée");
            await load();
        });
    }

    if (loading) {
        return (
            <div className="flex items-center justify-center py-8">
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
        );
    }

    if (!checklist) {
        return (
            <div className="space-y-3 rounded-lg border border-dashed border-border bg-surface/40 p-5 text-center">
                <Sparkles className="mx-auto h-5 w-5 text-muted-foreground" />
                <div>
                    <p className="text-sm font-semibold text-foreground">Aucune checklist d&apos;essai</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                        Affecte le modèle par défaut à {displayName} pour suivre ses critères de validation.
                    </p>
                </div>
                {canManageMembers && (
                    <Button onClick={handleAssign} disabled={isAssigning} size="sm" className="gap-2">
                        {isAssigning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                        Affecter le modèle par défaut
                    </Button>
                )}
            </div>
        );
    }

    const { progress } = checklist;

    return (
        <div className="space-y-4">
            <div className="rounded-lg border border-border bg-surface p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                        <p className="text-sm font-semibold text-foreground">
                            {checklist.templateName || "Checklist d'essai"}
                        </p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                            {progress.requiredChecked}/{progress.required} obligatoire{progress.required > 1 ? "s" : ""} ·{" "}
                            {progress.checked}/{progress.total} critère{progress.total > 1 ? "s" : ""} coché{progress.checked > 1 ? "s" : ""}
                        </p>
                    </div>
                    <span className="font-mono text-sm font-semibold text-foreground">{progress.percent} %</span>
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
                    <div className="h-full rounded-full bg-success transition-[width]" style={{ width: `${progress.percent}%` }} />
                </div>
                {checklist.validatedAt && (
                    <p className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-success">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Essai validé le {new Date(checklist.validatedAt).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" })}
                    </p>
                )}
                {!checklist.validatedAt && progress.allRequiredChecked && (
                    <p className="mt-2 text-xs font-medium text-success">
                        Tous les critères obligatoires sont cochés.
                        {checklist.autoValidate
                            ? " La validation automatique s'applique si les règles de rôle le permettent."
                            : " Valide l'essai depuis l'onglet Fiche."}
                    </p>
                )}
            </div>

            <ul className="space-y-2">
                {checklist.items.map((item) => (
                    <li key={item.id} className="rounded-lg border border-border bg-surface p-3">
                        <div className="flex items-start gap-3">
                            <Checkbox
                                checked={item.checked}
                                disabled={!canManageMembers || pendingItem === item.id}
                                onCheckedChange={(checked) => handleToggle(item.id, checked === true)}
                                aria-label={`Marquer « ${item.label} » comme ${item.checked ? "non fait" : "fait"}`}
                                className="mt-0.5"
                            />
                            {item.targetImageUrl && (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                    src={item.targetImageUrl}
                                    alt=""
                                    className="h-9 w-9 shrink-0 rounded-md border border-border object-cover"
                                />
                            )}
                            <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                    <p className={item.checked ? "text-sm font-semibold text-success line-through decoration-success/40" : "text-sm font-semibold text-foreground"}>
                                        {item.label}
                                    </p>
                                    <span className="rounded border border-border px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                                        {trialCriterionLabel(item.kind)}
                                    </span>
                                    <span className={item.required ? "text-caption font-semibold text-warning" : "text-caption text-muted-foreground"}>
                                        {item.required ? "Obligatoire" : "Optionnel"}
                                    </span>
                                </div>
                                {item.description && (
                                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{item.description}</p>
                                )}
                                {item.checked && (
                                    <p className="mt-1 inline-flex items-center gap-1 text-caption text-success">
                                        <CheckCircle2 className="h-3 w-3" />
                                        Coché{item.checkedByName ? ` par ${item.checkedByName}` : ""}
                                        {item.checkedAt
                                            ? ` le ${new Date(item.checkedAt).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" })}`
                                            : ""}
                                    </p>
                                )}
                                {!item.checked && !item.checkedAt && null}

                                {canManageMembers && (
                                    <div className="mt-2 flex flex-wrap items-center gap-2">
                                        <label htmlFor={`trial-note-${item.id}`} className="sr-only">
                                            Note staff pour {item.label}
                                        </label>
                                        <Input
                                            id={`trial-note-${item.id}`}
                                            value={notes[item.id] ?? ""}
                                            onChange={(e) => setNotes((prev) => ({ ...prev, [item.id]: e.target.value }))}
                                            maxLength={500}
                                            placeholder="Note staff (optionnelle)"
                                            className="h-8 min-w-0 flex-1 text-xs"
                                        />
                                        <Button
                                            size="sm"
                                            variant="outline"
                                            onClick={() => handleSaveNote(item.id)}
                                            disabled={isSavingNote || pendingItem === item.id}
                                            className="h-8 gap-1.5"
                                        >
                                            <Save className="h-3.5 w-3.5" />
                                            Note
                                        </Button>
                                    </div>
                                )}
                            </div>
                        </div>
                    </li>
                ))}
            </ul>

            {checklist.items.length === 0 && (
                <p className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Circle className="h-3.5 w-3.5" />
                    Checklist vide.
                </p>
            )}
        </div>
    );
}
