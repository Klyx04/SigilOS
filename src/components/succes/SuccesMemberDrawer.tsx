"use client";

import { useEffect, useState } from "react";
import { Loader2, Search, Users } from "lucide-react";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";
import { getClass } from "@/lib/dofus-assets";
import { cn } from "@/lib/utils";
import { SEEK_FILTER_LABELS, type SuccesSeekFilter } from "@/lib/succes-social";
import type { ActionResponse } from "@/server/actions/user-actions";
import type { SuccesMemberPage } from "@/server/actions/succes-social-actions";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const FILTERS: SuccesSeekFilter[] = ["seeking", "missing", "completed"];

export function SuccesMemberDrawer({
  open,
  onOpenChange,
  title,
  subtitle,
  loadPage,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  subtitle?: string;
  loadPage: (
    filter: SuccesSeekFilter,
    query: string,
    page: number
  ) => Promise<ActionResponse<SuccesMemberPage>>;
}) {
  const [filter, setFilter] = useState<SuccesSeekFilter>("seeking");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<SuccesMemberPage | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setFilter("seeking");
    setQuery("");
    setPage(1);
  }, [open, title]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    const timer = setTimeout(() => {
      loadPage(filter, query, page)
        .then((res) => {
          if (cancelled) return;
          if (!res.success || !res.data) {
            setError(res.error || "Impossible de charger les membres.");
            setData(null);
            return;
          }
          setData(res.data);
        })
        .catch(() => {
          if (!cancelled) {
            setError("Impossible de charger les membres.");
            setData(null);
          }
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, query ? 200 : 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // loadPage est recréé par le parent : on ne le met pas en dépendance pour
    // éviter une boucle de requêtes, il capture les mêmes paramètres (guild/dungeon/achievement).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, filter, query, page, title]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        {...DA_DASHBOARD_SCOPE}
        overlayClassName="da-modal-scrim"
        className="da-modal da-portal flex max-h-[85dvh] w-[min(34rem,calc(100vw-2rem))] max-w-lg flex-col gap-0 overflow-hidden p-0"
      >
        <div className="da-modal-head shrink-0 pr-12">
          <DialogHeader>
            <DialogTitle className="da-modal-title">{title}</DialogTitle>
            <DialogDescription className="da-modal-sub normal-case">
              {subtitle || "Membres de la guilde concernés par ce succès."}
            </DialogDescription>
          </DialogHeader>
        </div>
        <div className="da-modal-body min-h-0 flex-1 space-y-3 overflow-y-auto">
          <div className="flex flex-wrap gap-1.5">
            {FILTERS.map((item) => (
              <button
                key={item}
                type="button"
                aria-pressed={filter === item}
                onClick={() => {
                  setFilter(item);
                  setPage(1);
                }}
                className={cn(
                  "min-h-11 rounded-lg border px-3 text-xs font-semibold transition-colors",
                  filter === item
                    ? "border-border-strong bg-elevated text-foreground"
                    : "border-border bg-background/60 text-muted-foreground hover:bg-elevated hover:text-foreground"
                )}
              >
                {SEEK_FILTER_LABELS[item]}
              </button>
            ))}
          </div>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setPage(1);
              }}
              placeholder="Rechercher un pseudo…"
              aria-label="Rechercher un membre"
              className="h-11 w-full rounded-lg border border-border bg-background pl-9 pr-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>

          {error ? (
            <p className="py-6 text-center text-xs text-danger">{error}</p>
          ) : loading && !data ? (
            <p className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Chargement…
            </p>
          ) : data && data.members.length === 0 ? (
            <p className="py-8 text-center text-xs text-muted-foreground">
              {filter === "seeking"
                ? "Personne en recherche active pour le moment."
                : filter === "missing"
                ? "Aucun membre non coché."
                : "Aucun membre ne l'a encore validé."}
            </p>
          ) : data ? (
            <>
              <ul className="space-y-1.5">
                {data.members.map((member) => {
                  const cls = member.classe ? getClass(member.classe) : null;
                  return (
                    <li
                      key={member.id}
                      className="flex min-w-0 items-center gap-2.5 rounded-lg border border-border bg-background/60 px-3 py-2"
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-background">
                        {member.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={member.imageUrl} alt="" className="h-full w-full object-cover" loading="lazy" />
                        ) : (
                          <Users className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                        )}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">
                        {member.name}
                      </span>
                      {cls && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={cls.icon} alt={member.classe || ""} className="h-4 w-4 shrink-0 object-contain" loading="lazy" />
                      )}
                    </li>
                  );
                })}
              </ul>
              {data.pageCount > 1 && (
                <div className="flex items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    disabled={data.page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="min-h-11 rounded-lg border border-border px-3 text-xs font-semibold text-muted-foreground hover:bg-elevated hover:text-foreground disabled:opacity-40"
                  >
                    Précédent
                  </button>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {data.page}/{data.pageCount} · {data.total} membre{data.total > 1 ? "s" : ""}
                  </span>
                  <button
                    type="button"
                    disabled={data.page >= data.pageCount}
                    onClick={() => setPage((p) => p + 1)}
                    className="min-h-11 rounded-lg border border-border px-3 text-xs font-semibold text-muted-foreground hover:bg-elevated hover:text-foreground disabled:opacity-40"
                  >
                    Suivant
                  </button>
                </div>
              )}
            </>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
