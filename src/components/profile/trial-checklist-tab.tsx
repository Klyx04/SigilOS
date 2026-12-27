import { CheckCircle2, Circle } from "lucide-react";
import { trialCriterionLabel } from "@/lib/trial-checklist";

export type TrialChecklistDisplayData = {
    templateName: string | null;
    autoValidate: boolean;
    completedAt: string | null;
    validatedAt: string | null;
    progress: {
        total: number;
        required: number;
        checked: number;
        requiredChecked: number;
        allRequiredChecked: boolean;
        percent: number;
    };
    items: {
        id: string;
        kind: string;
        label: string;
        description: string | null;
        required: boolean;
        targetName: string | null;
        targetImageUrl: string | null;
        checked: boolean;
        checkedAt: string | null;
        checkedByName: string | null;
        note: string | null;
    }[];
};

/**
 * Lecture seule du parcours d'essai (profil du membre ou fiche interne).
 * Les notes staff sont déjà retirées côté serveur pour les non-staff.
 */
export function TrialChecklistTab({
    checklist,
    title = "Parcours d'essai",
    emptyLabel = "Aucune checklist d'essai n'est encore affectée.",
}: {
    checklist: TrialChecklistDisplayData | null;
    title?: string;
    emptyLabel?: string;
}) {
    if (!checklist) {
        return (
            <section className="rounded-xl border border-border bg-surface p-6 text-center">
                <h3 className="text-lg font-semibold text-foreground">{title}</h3>
                <p className="mt-2 text-sm text-muted-foreground">{emptyLabel}</p>
            </section>
        );
    }

    const { progress } = checklist;

    return (
        <section className="space-y-4 rounded-xl border border-border bg-surface p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</p>
                    <h3 className="mt-1 text-lg font-semibold text-foreground">
                        {checklist.templateName || "Critères de validation"}
                    </h3>
                    <p className="mt-1 text-xs text-muted-foreground">
                        {progress.requiredChecked}/{progress.required} critère{progress.required > 1 ? "s" : ""} obligatoire{progress.required > 1 ? "s" : ""} validé{progress.requiredChecked > 1 ? "s" : ""} ·{" "}
                        {progress.checked}/{progress.total} coché{progress.checked > 1 ? "s" : ""}
                    </p>
                </div>
                <span className="font-mono text-sm font-semibold text-foreground">{progress.percent} %</span>
            </div>

            <div className="h-2 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
                <div className="h-full rounded-full bg-success transition-[width]" style={{ width: `${progress.percent}%` }} />
            </div>

            {checklist.validatedAt && (
                <p className="inline-flex items-center gap-1.5 rounded-md border border-success/40 px-2.5 py-1.5 text-xs font-semibold text-success">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Essai validé le {new Date(checklist.validatedAt).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" })}
                </p>
            )}

            {checklist.items.length === 0 ? (
                <p className="text-sm text-muted-foreground">Aucun critère dans cette checklist.</p>
            ) : (
                <ul className="space-y-2">
                    {checklist.items.map((item) => (
                        <li key={item.id} className="flex items-start gap-3 rounded-lg border border-border bg-background/40 p-3">
                            <span className="mt-0.5 shrink-0">
                                {item.checked ? (
                                    <CheckCircle2 className="h-4 w-4 text-success" aria-label="Fait" />
                                ) : (
                                    <Circle className="h-4 w-4 text-muted-foreground" aria-label="À faire" />
                                )}
                            </span>
                            {item.targetImageUrl && (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={item.targetImageUrl} alt="" className="h-9 w-9 shrink-0 rounded-md border border-border object-cover" />
                            )}
                            <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                    <p className={item.checked ? "text-sm font-semibold text-success" : "text-sm font-semibold text-foreground"}>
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
                                {item.checked && (item.checkedAt || item.checkedByName) && (
                                    <p className="mt-1 text-caption text-muted-foreground">
                                        Validé
                                        {item.checkedByName ? ` par ${item.checkedByName}` : ""}
                                        {item.checkedAt
                                            ? ` le ${new Date(item.checkedAt).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" })}`
                                            : ""}
                                    </p>
                                )}
                                {item.note && (
                                    <p className="mt-1.5 rounded border border-border bg-surface px-2 py-1 text-xs italic text-muted-foreground">
                                        {item.note}
                                    </p>
                                )}
                            </div>
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
}
