"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { Check, Loader2, Search, Users } from "lucide-react";
import { cn } from "@/lib/utils";

export type MultiMemberOption = {
  id: string;
  name: string;
  image?: string | null;
  detail?: string | null;
};

/**
 * Sélecteur multi-membres pour les **modales de création** (donjons/quêtes, calendrier,
 * songes) : le créateur coche des membres à inscrire d'office dès la publication.
 * Les profils sont résolus côté serveur (RBAC + isolation guilde + capacité/file).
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
  onChange: (ids: string[]) => void;
  excludedIds?: string[];
  title?: string;
  hint?: string;
  maxSelected?: number;
}) {
  const searchId = useId();
  const [members, setMembers] = useState<MultiMemberOption[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState("");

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

  const filtered = useMemo(() => {
    const list = members ?? [];
    const query = search.trim().toLowerCase();
    if (!query) return list;
    return list.filter(
      (member) =>
        member.name.toLowerCase().includes(query) ||
        (member.detail ?? "").toLowerCase().includes(query)
    );
  }, [members, search]);

  const toggle = (id: string) => {
    if (selectedIds.includes(id)) {
      onChange(selectedIds.filter((selected) => selected !== id));
      return;
    }
    if (selectedIds.length >= maxSelected) return;
    onChange([...selectedIds, id]);
  };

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
          <div className="relative">
            <label htmlFor={searchId} className="sr-only">
              Rechercher un membre
            </label>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              id={searchId}
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Rechercher un membre…"
              className="min-h-11 w-full min-w-0 rounded-lg border border-border bg-surface pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
            />
          </div>
          {filtered.length === 0 ? (
            <p className="m-0 py-3 text-center text-xs text-muted-foreground">
              Aucun membre disponible.
            </p>
          ) : (
            <div
              role="group"
              aria-label={title}
              className="max-h-52 space-y-1 overflow-y-auto pr-1 premium-scrollbar"
            >
              {filtered.map((member) => {
                const selected = selectedIds.includes(member.id);
                const atLimit = !selected && selectedIds.length >= maxSelected;
                return (
                  <button
                    key={member.id}
                    type="button"
                    role="checkbox"
                    aria-checked={selected}
                    disabled={atLimit}
                    onClick={() => toggle(member.id)}
                    className={cn(
                      "flex min-h-11 w-full min-w-0 items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60",
                      selected
                        ? "border-success/50 bg-success/15 text-foreground"
                        : "border-border bg-surface/70 text-muted-foreground hover:border-border-strong hover:text-foreground",
                      atLimit && "cursor-not-allowed opacity-50"
                    )}
                  >
                    <span
                      className={cn(
                        "flex h-5 w-5 shrink-0 items-center justify-center rounded border",
                        selected ? "border-success bg-success/20 text-success" : "border-border"
                      )}
                      aria-hidden="true"
                    >
                      {selected && <Check className="h-3 w-3 stroke-[3]" />}
                    </span>
                    {member.image && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={member.image}
                        alt=""
                        loading="lazy"
                        className="h-6 w-6 shrink-0 rounded-full object-cover"
                      />
                    )}
                    <span className="min-w-0 flex-1 truncate">
                      {member.name}
                      {member.detail ? ` — ${member.detail}` : ""}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
