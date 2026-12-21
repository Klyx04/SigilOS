"use client";

import React, { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useDaTheme } from "@/components/da/da-theme";
import { daScopeProps } from "@/lib/da-scope";
import { AlignmentChoiceForm } from "./AlignmentChoiceForm";
import { GuildAlignmentPanel, type AlignmentMember } from "./GuildAlignmentPanel";

/**
 * Modale « Alignement de la guilde » (enveloppe dashboard).
 *
 * Agrandie et éditable : le pied reste toujours visible avec « Modifier mon alignement »
 * (personnage actif, mule comprise) qui bascule le formulaire dans la même fenêtre.
 * L'overlay PiP utilise le MÊME panneau avec une enveloppe sans portail.
 */
export function GuildAlignmentModal({
  open,
  onOpenChange,
  members,
  onChangeAlignment,
  guildId,
  mulePseudo,
  selfAlignment,
  selfOrder,
  activeCharacterName,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  members: AlignmentMember[];
  /** Repli sans édition intégrée (compatibilité). */
  onChangeAlignment?: () => void;
  /** Présent ⇒ édition intégrée dans la modale. */
  guildId?: string;
  mulePseudo?: string | null;
  selfAlignment?: string | null;
  selfOrder?: string | null;
  activeCharacterName?: string | null;
}) {
  const daScope = daScopeProps(useDaTheme());
  const [mode, setMode] = useState<"list" | "edit">("list");
  const canEditInline = !!guildId;

  useEffect(() => {
    if (!open) setMode("list");
  }, [open]);

  const close = () => onOpenChange(false);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        {...daScope}
        overlayClassName="da-modal-scrim"
        className="da-modal da-portal flex flex-col overflow-hidden gap-0 p-0 w-[min(760px,calc(100vw-1.5rem))] max-h-[min(88svh,calc(100dvh-1.5rem))]"
      >
        <DialogHeader className="da-modal-head shrink-0">
          <DialogTitle className="da-modal-title">
            {mode === "edit" ? "Mon alignement" : "Alignement de la guilde"}
          </DialogTitle>
          <DialogDescription className="da-modal-sub">
            {mode === "edit"
              ? `Cité et Ordre de ${activeCharacterName || "ton personnage"} — le changement décoche les quêtes de l'ancienne branche.`
              : "Qui est Bontarien, qui est Brâkmarien — et où chaque personnage en est dans sa série d'alignement."}
          </DialogDescription>
        </DialogHeader>

        {mode === "edit" && guildId ? (
          <div className="da-modal-body min-h-0 flex-1">
            <AlignmentChoiceForm
              guildId={guildId}
              mulePseudo={mulePseudo}
              alignment={selfAlignment}
              alignmentOrder={selfOrder}
              onSaved={() => {
                setMode("list");
                onOpenChange(false);
              }}
              onCancel={() => setMode("list")}
            />
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <GuildAlignmentPanel members={members} className="min-h-0 flex-1" />
          </div>
        )}

        <div className="da-modal-foot shrink-0 flex-wrap">
          {mode === "edit" ? null : (
            <>
              <button
                type="button"
                onClick={close}
                className="rounded-[4px] border border-border bg-surface px-3 py-1.5 text-[11px] font-semibold text-muted-foreground transition-colors hover:text-foreground"
              >
                Fermer
              </button>
              {canEditInline ? (
                <button
                  type="button"
                  onClick={() => setMode("edit")}
                  className="inline-flex items-center gap-1.5 rounded-[4px] border border-accent/50 bg-accent/15 px-3 py-1.5 text-[11px] font-semibold text-accent transition-colors hover:bg-accent/25"
                >
                  Modifier mon alignement{activeCharacterName ? ` (${activeCharacterName})` : ""}
                </button>
              ) : onChangeAlignment ? (
                <button
                  type="button"
                  onClick={onChangeAlignment}
                  className="inline-flex items-center gap-1.5 rounded-[4px] border border-accent/50 bg-accent/15 px-3 py-1.5 text-[11px] font-semibold text-accent transition-colors hover:bg-accent/25"
                >
                  Modifier mon alignement
                </button>
              ) : null}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
