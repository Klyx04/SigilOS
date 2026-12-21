"use client";

import { useId, useState, useTransition, type ReactNode } from "react";
import { Loader2, UserPlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ClassIcon } from "@/components/shared/class-icon";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

export type QuickAddMemberOption = {
  id: string;
  name: string;
  image?: string | null;
  detail?: string | null;
  /** Classes canoniques possédées par le membre (personnage principal + mules). */
  classes?: string[];
};

/**
 * Panneau partagé « Inscrire un membre » (donjons/quêtes, calendrier, songes) :
 * le créateur ou l'admin choisit un membre de la guilde et l'inscrit d'office.
 * Le serveur reste seul juge (RBAC, isolation, capacité/file d'attente) ; ce
 * composant ne fait que présenter le choix et remonter le refus exact.
 */
export function QuickAddMember({
  title = "Inscrire un membre",
  hint,
  loadMembers,
  onAdd,
  extra,
  submitDisabled = false,
  onDone,
}: {
  title?: string;
  hint?: string;
  loadMembers: () => Promise<{
    success: boolean;
    data?: QuickAddMemberOption[];
    error?: string;
  }>;
  onAdd: (member: QuickAddMemberOption, classe: string | null) => Promise<{
    success: boolean;
    error?: string;
    message?: string;
  }>;
  /** Champs supplémentaires dépendant du membre sélectionné (ex. donjons visés). */
  extra?: (selected: QuickAddMemberOption | null) => ReactNode;
  submitDisabled?: boolean;
  onDone?: () => void;
}) {
  const selectId = useId();
  const [open, setOpen] = useState(false);
  const [members, setMembers] = useState<QuickAddMemberOption[] | null>(null);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState("");
  const [selectedClass, setSelectedClass] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const selected = members?.find((member) => member.id === selectedId) ?? null;
  const selectedClasses = selected?.classes ?? [];
  // Une classe déjà choisie qui n'existe plus (ou absente) retombe sur la principale
  // (première du roster) : jamais une classe inventée.
  const chosenClass =
    selectedClass && selectedClasses.includes(selectedClass)
      ? selectedClass
      : (selectedClasses[0] ?? null);
  const busy = loadingMembers || pending;

  const toggleOpen = () => {
    if (open) {
      setOpen(false);
      setError(null);
      return;
    }
    setOpen(true);
    setError(null);
    if (members === null && !loadingMembers) {
      setLoadingMembers(true);
      setLoadError(null);
      void loadMembers()
        .then((res) => {
          if (res.success) {
            setMembers(res.data ?? []);
          } else {
            setMembers([]);
            setLoadError(res.error || "Impossible de charger les membres.");
          }
        })
        .catch(() => {
          setMembers([]);
          setLoadError("Impossible de charger les membres.");
        })
        .finally(() => setLoadingMembers(false));
    }
  };

  const submit = () => {
    if (!selected || submitDisabled || pending) return;
    setError(null);
    startTransition(async () => {
      try {
        const res = await onAdd(selected, chosenClass);
        if (res.success) {
          toast.success(res.message || "Membre inscrit.");
          setSelectedId("");
          setSelectedClass(null);
          setOpen(false);
          onDone?.();
        } else {
          setError(res.error || "Inscription refusée.");
          toast.error(res.error || "Inscription refusée.");
        }
      } catch {
        setError("Erreur réseau.");
        toast.error("Erreur réseau.");
      }
    });
  };

  return (
    <div className="w-full space-y-2">
      <Button
        type="button"
        variant="outline"
        onClick={toggleOpen}
        aria-expanded={open}
        className="min-h-11 w-full justify-center gap-2 border-border bg-surface/70 text-xs font-semibold uppercase tracking-wide text-foreground hover:bg-elevated sm:w-auto"
      >
        {open ? <X className="h-4 w-4" aria-hidden="true" /> : <UserPlus className="h-4 w-4" aria-hidden="true" />}
        {open ? "Fermer" : title}
      </Button>

      {open && (
        <div className="space-y-3 rounded-lg border border-border bg-surface/60 p-3">
          {hint && <p className="m-0 text-caption leading-snug text-muted-foreground">{hint}</p>}

          {loadingMembers ? (
            <p className="m-0 flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> Chargement des membres…
            </p>
          ) : loadError ? (
            <p className="m-0 text-xs text-danger">{loadError}</p>
          ) : members && members.length === 0 ? (
            <p className="m-0 text-xs text-muted-foreground">Aucun membre disponible à inscrire.</p>
          ) : (
            <div className="space-y-1.5">
              <label
                htmlFor={selectId}
                className="block text-caption font-semibold uppercase tracking-wider text-muted-foreground"
              >
                Membre à inscrire
              </label>
              <select
                id={selectId}
                value={selectedId}
                onChange={(event) => {
                  const nextId = event.target.value;
                  const nextMember = members?.find((member) => member.id === nextId) ?? null;
                  setSelectedId(nextId);
                  setSelectedClass(nextMember?.classes?.[0] ?? null);
                  setError(null);
                }}
                disabled={busy}
                className="min-h-11 w-full min-w-0 rounded-lg border border-border bg-surface px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
              >
                <option value="">Choisir un membre…</option>
                {(members ?? []).map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name}
                    {member.detail ? ` — ${member.detail}` : ""}
                  </option>
                ))}
              </select>
            </div>
          )}

          {selected && selectedClasses.length > 1 && (
            <fieldset className="min-w-0 space-y-1.5">
              <legend className="text-caption font-semibold uppercase tracking-wider text-muted-foreground">
                Classe de {selected.name}
              </legend>
              <div
                role="radiogroup"
                aria-label={`Classe de ${selected.name}`}
                className="flex flex-wrap gap-2"
              >
                {selectedClasses.map((classe) => {
                  const active = chosenClass === classe;
                  return (
                    <button
                      key={classe}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      disabled={busy}
                      onClick={() => setSelectedClass(classe)}
                      className={cn(
                        "flex min-h-11 min-w-0 items-center gap-2 rounded-lg border px-2.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60",
                        active
                          ? "border-accent/60 bg-accent/15 text-foreground"
                          : "border-border bg-surface/70 text-muted-foreground hover:border-border-strong hover:text-foreground",
                        busy && "cursor-not-allowed opacity-50"
                      )}
                    >
                      <ClassIcon classId={classe} size={18} />
                      <span className="truncate">{classe}</span>
                    </button>
                  );
                })}
              </div>
            </fieldset>
          )}

          {extra?.(selected)}

          {error && (
            <p role="alert" className="m-0 text-xs text-danger">
              {error}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              onClick={submit}
              disabled={!selected || submitDisabled || busy}
              className={cn(
                "min-h-11 gap-2 bg-success text-success-foreground hover:bg-success/90",
                (!selected || submitDisabled || busy) && "cursor-not-allowed opacity-50"
              )}
            >
              {pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <UserPlus className="h-4 w-4" aria-hidden="true" />}
              {pending ? "Inscription…" : "Inscrire"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setOpen(false);
                setError(null);
              }}
              disabled={pending}
              className="min-h-11 text-xs text-muted-foreground hover:text-foreground"
            >
              Annuler
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
