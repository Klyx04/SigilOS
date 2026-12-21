"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { Loader2, Users, X } from "lucide-react";
import { ClassIcon } from "@/components/shared/class-icon";
import { cn } from "@/lib/utils";

export type MultiMemberOption = {
  id: string;
  name: string;
  image?: string | null;
  detail?: string | null;
  /** Classes canoniques possédées par le membre (personnage principal + mules). */
  classes?: string[];
};

/**
 * Sélecteur de membres pour les **modales de création** (donjons/quêtes, calendrier,
 * songes) : un menu déroulant (sans recherche par pseudo) ajoute les membres à inscrire
 * d'office dès la publication. Si un membre possède plusieurs classes, la sienne se
 * choisit sur place avec son icône (le serveur revalide contre son roster).
 */
export function MemberMultiPicker({
  loadMembers,
  selectedIds,
  onChange,
  excludedIds = [],
  title = "Inscrire des membres (optionnel)",
  hint = "Ces membres seront inscrits dès la création du post.",
  maxSelected = 20,
}: {
  loadMembers: () => Promise<{
    success: boolean;
    data?: MultiMemberOption[];
    error?: string;
  }>;
  selectedIds: string[];
  onChange: (ids: string[], classes: Record<string, string>) => void;
  excludedIds?: string[];
  title?: string;
  hint?: string;
  maxSelected?: number;
}) {
  const selectId = useId();
  const [members, setMembers] = useState<MultiMemberOption[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pickId, setPickId] = useState("");
  const [classOverrides, setClassOverrides] = useState<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    loadMembers()
      .then((res) => {
        if (cancelled) return;
        if (res.success) {
          const excluded = new Set(excludedIds);
          setMembers((res.data ?? []).filter((member) => !excluded.has(member.id)));
        } else {
          setLoadError(res.error || "Impossible de charger les membres.");
        }
      })
      .catch(() => {
        if (!cancelled) setLoadError("Impossible de charger les membres.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // Chargement unique à l'ouverture de la modale (les exclusions sont figées à cet instant).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const byId = useMemo(
    () => new Map((members ?? []).map((member) => [member.id, member] as const)),
    [members]
  );
  const classesOf = (member: MultiMemberOption): string[] =>
    Array.isArray(member.classes) ? member.classes.filter((cls) => typeof cls === "string" && cls.length > 0) : [];
  const resolveClass = (member: MultiMemberOption, overrides: Record<string, string>): string => {
    const list = classesOf(member);
    const override = overrides[member.id];
    return override && list.includes(override) ? override : (list[0] ?? "");
  };

  const emit = (nextIds: string[], overrides: Record<string, string> = classOverrides) => {
    const nextClasses: Record<string, string> = {};
    for (const id of nextIds) {
      const member = byId.get(id);
      if (!member) continue;
      const classe = resolveClass(member, overrides);
      if (classe) nextClasses[id] = classe;
    }
    onChange(nextIds, nextClasses);
  };

  const addMember = (id: string) => {
    setPickId("");
    if (!id || selectedIds.includes(id) || selectedIds.length >= maxSelected) return;
    if (!byId.has(id)) return;
    emit([...selectedIds, id]);
  };

  const removeMember = (id: string) => {
    const nextIds = selectedIds.filter((selected) => selected !== id);
    const nextOverrides = { ...classOverrides };
    delete nextOverrides[id];
    setClassOverrides(nextOverrides);
    emit(nextIds, nextOverrides);
  };

  const chooseClass = (id: string, classe: string) => {
    const nextOverrides = { ...classOverrides, [id]: classe };
    setClassOverrides(nextOverrides);
    emit(selectedIds, nextOverrides);
  };

  const available = (members ?? []).filter((member) => !selectedIds.includes(member.id));
  const selectedMembers = selectedIds
    .map((id) => byId.get(id))
    .filter((member): member is MultiMemberOption => Boolean(member));
  const atLimit = selectedIds.length >= maxSelected;

  return (
    <div className="w-full min-w-0 space-y-2 rounded-lg border border-border bg-surface/50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="m-0 flex items-center gap-1.5 text-caption font-semibold uppercase tracking-wider text-muted-foreground">
          <Users className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {title}
        </p>
        <span className="shrink-0 rounded border border-border bg-surface px-2 py-0.5 font-mono text-caption text-muted-foreground">
          {selectedIds.length} sélectionné{selectedIds.length > 1 ? "s" : ""}
        </span>
      </div>
      {hint && <p className="m-0 text-caption leading-snug text-muted-foreground">{hint}</p>}

      {loading ? (
        <p className="m-0 flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> Chargement des membres…
        </p>
      ) : loadError ? (
        <p role="alert" className="m-0 text-xs text-danger">
          {loadError}
        </p>
      ) : (
        <>
          <div className="min-w-0 space-y-1.5">
            <label
              htmlFor={selectId}
              className="block text-caption font-semibold uppercase tracking-wider text-muted-foreground"
            >
              Ajouter un membre
            </label>
            <select
              id={selectId}
              value={pickId}
              onChange={(event) => addMember(event.target.value)}
              disabled={atLimit || available.length === 0}
              className="min-h-11 w-full min-w-0 rounded-lg border border-border bg-surface px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <option value="">
                {available.length === 0
                  ? "Aucun membre disponible"
                  : atLimit
                    ? `Maximum ${maxSelected} membres atteint`
                    : "Choisir un membre…"}
              </option>
              {available.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.name}
                  {member.detail ? ` — ${member.detail}` : ""}
                </option>
              ))}
            </select>
          </div>

          {selectedMembers.length > 0 && (
            <ul className="m-0 list-none space-y-2 p-0">
              {selectedMembers.map((member) => {
                const classes = classesOf(member);
                const activeClass = resolveClass(member, classOverrides);
                return (
                  <li
                    key={member.id}
                    className="min-w-0 rounded-lg border border-border bg-surface/70 p-2"
                  >
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      {member.image && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={member.image}
                          alt=""
                          loading="lazy"
                          className="h-6 w-6 shrink-0 rounded-full object-cover"
                        />
                      )}
                      <span className="min-w-0 flex-1 truncate text-xs font-semibold text-foreground">
                        {member.name}
                        {member.detail ? ` — ${member.detail}` : ""}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeMember(member.id)}
                        aria-label={`Retirer ${member.name}`}
                        className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border border-border text-muted-foreground transition-colors hover:bg-elevated hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
                      >
                        <X className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                    {classes.length > 1 ? (
                      <div
                        role="radiogroup"
                        aria-label={`Classe de ${member.name}`}
                        className="mt-1.5 flex flex-wrap gap-1.5"
                      >
                        {classes.map((classe) => {
                          const active = activeClass === classe;
                          return (
                            <button
                              key={classe}
                              type="button"
                              role="radio"
                              aria-checked={active}
                              onClick={() => chooseClass(member.id, classe)}
                              className={cn(
                                "flex min-h-11 min-w-0 items-center gap-1.5 rounded-lg border px-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60",
                                active
                                  ? "border-accent/60 bg-accent/15 text-foreground"
                                  : "border-border bg-surface text-muted-foreground hover:border-border-strong hover:text-foreground"
                              )}
                            >
                              <ClassIcon classId={classe} size={16} />
                              <span className="truncate">{classe}</span>
                            </button>
                          );
                        })}
                      </div>
                    ) : classes.length === 1 ? (
                      <p className="m-0 mt-1.5 flex items-center gap-1.5 text-caption text-muted-foreground">
                        <ClassIcon classId={classes[0]} size={16} />
                        <span>{classes[0]}</span>
                      </p>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
