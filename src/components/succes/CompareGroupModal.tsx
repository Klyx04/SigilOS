"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Loader2, Search, Swords, Users } from "lucide-react";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";
import { getClass } from "@/lib/dofus-assets";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  compareGuildMembersMissingAchievements,
  getSuccesGuildMembers,
  type CompareGroupResult,
  type SuccesMember,
} from "@/server/actions/succes-social-actions";

export function CompareGroupModal({
  guildId,
  open,
  onOpenChange,
}: {
  guildId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [members, setMembers] = useState<SuccesMember[]>([]);
  const [me, setMe] = useState<string | null>(null);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [comparing, setComparing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CompareGroupResult | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoadingMembers(true);
    setError(null);
    setResult(null);
    getSuccesGuildMembers(guildId)
      .then((res) => {
        if (cancelled) return;
        if (!res.success || !res.data) {
          setError(res.error || "Impossible de charger les membres.");
          return;
        }
        setMembers(res.data.members);
        setMe(res.data.me);
        setSelected((prev) => {
          const valid = prev.filter((id) => res.data!.members.some((m) => m.id === id));
          if (valid.length > 0) return valid.slice(0, 4);
          return res.data!.me ? [res.data!.me] : [];
        });
      })
      .catch(() => {
        if (!cancelled) setError("Impossible de charger les membres.");
      })
      .finally(() => {
        if (!cancelled) setLoadingMembers(false);
      });
    return () => {
      cancelled = true;
    };
  }, [guildId, open]);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return members;
    return members.filter((m) => m.name.toLowerCase().includes(term));
  }, [members, query]);

  function toggle(id: string) {
    setSelected((prev) => {
      if (prev.includes(id)) return prev.filter((p) => p !== id);
      if (prev.length >= 4) return prev;
      return [...prev, id];
    });
  }

  async function handleCompare() {
    if (selected.length < 2 || comparing) return;
    setComparing(true);
    setError(null);
    try {
      const res = await compareGuildMembersMissingAchievements(guildId, selected);
      if (!res.success || !res.data) {
        setError(res.error || "Comparaison impossible.");
        setResult(null);
        return;
      }
      setResult(res.data);
    } catch {
      setError("Comparaison impossible.");
    } finally {
      setComparing(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        {...DA_DASHBOARD_SCOPE}
        overlayClassName="da-modal-scrim"
        className="da-modal da-portal flex max-h-[90dvh] w-[min(60rem,calc(100vw-2rem))] max-w-4xl flex-col gap-0 overflow-hidden p-0"
      >
        <div className="da-modal-head shrink-0 pr-12">
          <DialogHeader>
            <DialogTitle className="da-modal-title flex items-center gap-2">
              <Users className="h-5 w-5" aria-hidden="true" />
              Comparer un groupe
            </DialogTitle>
            <DialogDescription className="da-modal-sub normal-case">
              Sélectionne 2 à 4 membres : on affiche les succès manquants en commun, prêts à
              planifier pour une sortie.
            </DialogDescription>
          </DialogHeader>
        </div>

        <div className="da-modal-body min-h-0 flex-1 space-y-4 overflow-y-auto">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Rechercher un membre…"
              aria-label="Rechercher un membre de la guilde"
              className="h-11 w-full rounded-lg border border-border bg-background pl-9 pr-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>
              {selected.length}/4 sélectionné{selected.length > 1 ? "s" : ""} · minimum 2
            </span>
            {selected.length > 0 && (
              <button
                type="button"
                onClick={() => setSelected([])}
                className="rounded-md border border-border px-2 py-1 text-xs hover:bg-elevated"
              >
                Tout désélectionner
              </button>
            )}
          </div>

          {loadingMembers ? (
            <p className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Chargement des membres…
            </p>
          ) : (
            <div className="grid max-h-48 grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
              {filtered.map((member) => {
                const cls = member.classe ? getClass(member.classe) : null;
                const active = selected.includes(member.id);
                const isMe = member.id === me;
                return (
                  <button
                    key={member.id}
                    type="button"
                    onClick={() => toggle(member.id)}
                    aria-pressed={active}
                    className={cn(
                      "flex min-h-11 items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors",
                      active
                        ? "border-warning/60 bg-warning/10 text-foreground"
                        : "border-border bg-background/60 text-muted-foreground hover:bg-elevated hover:text-foreground"
                    )}
                  >
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-background">
                      {member.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={member.imageUrl} alt="" className="h-full w-full object-cover" loading="lazy" />
                      ) : (
                        <Users className="h-3 w-3" aria-hidden="true" />
                      )}
                    </span>
                    <span className="min-w-0 flex-1 truncate font-semibold">{member.name}</span>
                    {isMe && <span className="text-[10px] font-bold text-warning">moi</span>}
                    {cls && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={cls.icon} alt={member.classe || ""} className="h-4 w-4 shrink-0 object-contain" loading="lazy" />
                    )}
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2">
            {error && <p className="mr-auto text-xs text-danger">{error}</p>}
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="h-11 rounded-lg border border-border px-3 text-xs font-semibold text-muted-foreground hover:bg-elevated hover:text-foreground"
            >
              Fermer
            </button>
            <button
              type="button"
              disabled={selected.length < 2 || comparing}
              onClick={handleCompare}
              className="inline-flex h-11 items-center gap-2 rounded-lg border border-border-strong bg-elevated px-4 text-xs font-semibold text-foreground transition-colors hover:bg-surface disabled:cursor-not-allowed disabled:opacity-50"
            >
              {comparing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Swords className="h-4 w-4" />}
              Comparer
            </button>
          </div>

          {result && (
            <div className="space-y-3 border-t border-border pt-4">
              <p className="text-sm font-semibold text-foreground">
                {result.total === 0
                  ? "Aucun succès manquant pour ce groupe : tous les membres ont tout validé."
                  : `${result.total} succès manquant${result.total > 1 ? "s" : ""} pour au moins un membre de ${result.profiles
                      .map((p) => p.name)
                      .join(", ")}`}
              </p>
              {result.groups.length > 0 && (
                <div className="max-h-72 space-y-3 overflow-y-auto pr-1">
                  {result.groups.map((group) => (
                    <section key={group.dungeonId} className="rounded-lg border border-border bg-background/60 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-foreground">{group.dungeonName}</p>
                          <p className="text-xs text-muted-foreground">
                            {group.bossName || "—"}
                            {group.level ? ` · Niv. ${group.level}` : ""}
                          </p>
                        </div>
                        <Link
                          href={`/dashboard/${guildId}/donjons-et-quetes?dungeonId=${encodeURIComponent(group.dungeonId)}`}
                          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border-strong bg-elevated px-3 text-xs font-semibold text-foreground hover:bg-surface"
                        >
                          <Swords className="h-3.5 w-3.5" aria-hidden="true" />
                          Chercher un groupe
                        </Link>
                      </div>
                      <ul className="mt-2 space-y-1">
                        {group.achievements.map((achievement) => (
                          <li key={achievement.achievementId} className="text-xs text-muted-foreground">
                            <span className="font-semibold text-foreground">{achievement.name}</span>
                            {achievement.description ? ` — ${achievement.description}` : ""}
                            {achievement.missingMembers.length > 0 && (
                              <span className="ml-1.5 text-[11px] text-warning">
                                manque à {achievement.missingMembers.map((member) => member.name).join(", ")}
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                    </section>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
