"use client";

import React, { useEffect, useState } from "react";
import { Hammer, Loader2, Users } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useDaTheme } from "@/components/da/da-theme";
import { daScopeProps } from "@/lib/da-scope";
import { MemberAvatar } from "@/components/shared/member-avatar";
import { getClass } from "@/lib/dofus-assets";
import { cn } from "@/lib/utils";
import {
  getRushMetierMembers,
  type RushMetierMembersResult,
} from "@/server/actions/rush-metier-actions";

/**
 * 👥 Modale « Qui a ce métier au niveau demandé ? » — ouverte depuis les endroits
 * où le guide Rush demande un métier (rail « Métiers requis », pense-bête, …).
 * Liste les membres de la guilde (ou l'annuaire public) triés : qualifiés d'abord.
 */
export function RushMetierMembersModal({
  open,
  onClose,
  guildId,
  metierName,
  requiredLevel,
}: {
  open: boolean;
  onClose: () => void;
  guildId?: string | null;
  metierName: string;
  requiredLevel?: number | null;
}) {
  const daScope = daScopeProps(useDaTheme());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<RushMetierMembersResult | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setResult(null);
    void getRushMetierMembers({
      guildId: guildId && guildId !== "public" ? guildId : "public",
      metierName,
      requiredLevel: requiredLevel ?? null,
    })
      .then((res) => {
        if (cancelled) return;
        if (!res.success) {
          setError(res.error);
          return;
        }
        setResult(res.data);
      })
      .catch(() => {
        if (!cancelled) setError("Impossible de charger les membres pour ce métier.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, guildId, metierName, requiredLevel]);

  const qualified = result?.members.filter((member) => member.qualified) ?? [];
  const others = result?.members.filter((member) => !member.qualified) ?? [];
  const targetLabel = requiredLevel != null ? `${metierName} — niveau ${requiredLevel}+` : metierName;

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        {...daScope}
        overlayClassName="da-modal-scrim"
        className="da-modal da-portal flex max-h-[min(86svh,calc(100dvh-1.5rem))] w-[min(34rem,calc(100vw-1.5rem))] flex-col gap-0 overflow-hidden p-0"
      >
        <DialogHeader className="da-modal-head shrink-0">
          <DialogTitle className="da-modal-title flex items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element -- icône locale du métier */}
            <img
              src={result?.metierIcon || "/assets/dofus/jobs/paysan.png"}
              alt=""
              className="size-5 shrink-0 object-contain"
            />
            <span className="min-w-0 truncate">{targetLabel}</span>
          </DialogTitle>
          <DialogDescription className="da-modal-sub">
            Membres ayant ce métier — les niveaux suffisants pour la demande sont mis en avant.
          </DialogDescription>
        </DialogHeader>

        <div className="da-modal-body min-h-0 flex-1 overflow-y-auto">
          {loading ? (
            <p className="flex items-center justify-center gap-2 py-10 text-xs text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              Recherche des membres…
            </p>
          ) : error ? (
            <p className="py-8 text-center text-xs text-danger" role="status">
              {error}
            </p>
          ) : result && result.members.length === 0 ? (
            <div className="py-8 text-center text-xs text-muted-foreground">
              <Hammer className="mx-auto mb-2 h-6 w-6 opacity-50" aria-hidden="true" />
              <p className="font-semibold text-foreground">Personne n&apos;a renseigné ce métier.</p>
              <p className="mt-1">Chacun peut l&apos;ajouter depuis son profil SigilOS.</p>
            </div>
          ) : (
            <div className="space-y-3">
              <section>
                <p className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-success">
                  <Users className="h-3.5 w-3.5" aria-hidden="true" />
                  {requiredLevel != null
                    ? `Qualifiés (niveau ${requiredLevel}+) · ${qualified.length}`
                    : `Membres · ${qualified.length}`}
                </p>
                {qualified.length === 0 ? (
                  <p className="rounded-[4px] border border-border bg-surface px-2.5 py-2 text-[11px] text-muted-foreground">
                    Aucun membre n&apos;a encore ce métier au niveau demandé.
                  </p>
                ) : (
                  <ul className="space-y-1">
                    {qualified.map((member) => (
                      <MemberRow key={member.profileId} member={member} />
                    ))}
                  </ul>
                )}
              </section>
              {others.length > 0 && (
                <section>
                  <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Niveau inférieur · {others.length}
                  </p>
                  <ul className="space-y-1">
                    {others.map((member) => (
                      <MemberRow key={member.profileId} member={member} />
                    ))}
                  </ul>
                </section>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function MemberRow({ member }: { member: RushMetierMembersResult["members"][number] }) {
  const klass = member.classe ? getClass(member.classe) : null;
  return (
    <li className="flex min-w-0 items-center gap-2 rounded-[5px] border border-border bg-surface px-2.5 py-1.5">
      <span className="grid h-7 w-7 shrink-0 place-items-center overflow-hidden rounded-full border border-border bg-elevated">
        <MemberAvatar
          src={member.avatar ?? undefined}
          name={member.name}
          className="h-full w-full"
          fallbackClassName="text-[10px] font-semibold text-muted-foreground"
        />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-1.5">
          {klass ? (
            // eslint-disable-next-line @next/next/no-img-element -- icône de classe locale
            <img src={klass.icon} alt="" title={klass.name} className="h-3.5 w-3.5 shrink-0 object-contain" />
          ) : null}
          <span className="truncate text-xs font-semibold text-foreground">{member.name}</span>
        </span>
      </span>
      <span
        className={cn(
          "shrink-0 rounded-[3px] border px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums",
          member.qualified
            ? "border-success/40 bg-success/10 text-success"
            : "border-border bg-elevated text-muted-foreground"
        )}
      >
        niv. {member.level}
      </span>
    </li>
  );
}
