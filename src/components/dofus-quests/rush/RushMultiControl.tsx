"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Check, Loader2, Users } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useDaTheme } from "@/components/da/da-theme";
import { daScopeProps } from "@/lib/da-scope";
import { getClass } from "@/lib/dofus-assets";
import { cn } from "@/lib/utils";
import {
  RUSH_MULTI_MAX,
  RUSH_MULTI_MIN,
  type RushMultiDeclaredCharacter,
  type RushMultiState,
} from "@/lib/rush-multi";

export type RushMultiActionResult = { success: boolean; error?: string; rushMulti?: RushMultiState | null };

function ClassIcon({ classe }: { classe: string | null | undefined }) {
  const klass = classe ? getClass(classe) : null;
  return klass ? (
    // eslint-disable-next-line @next/next/no-img-element -- icône de classe locale (asset Dofus)
    <img src={klass.icon} alt="" title={klass.name} className="h-5 w-5 shrink-0 object-contain" />
  ) : (
    <Users className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
  );
}

/**
 * Lancement / pilotage du **rush multi-compte** (2 à 8 personnages déclarés avec classe).
 * Source unique pour le dashboard et le guide public connecté : barre de personnages du
 * multi + modale de sélection. Le changement de personnage actif est délégué au parent
 * (navigation dashboard / personnage local public).
 */
export function RushMultiControl({
  declared,
  state,
  activeSlot,
  onSave,
  onSwitch,
  onClear,
  profileHref,
  locale = "fr",
}: {
  declared: readonly RushMultiDeclaredCharacter[];
  state: RushMultiState | null;
  activeSlot?: string | null;
  onSave: (characterSlots: string[]) => Promise<RushMultiActionResult>;
  onSwitch: (slot: string) => Promise<RushMultiActionResult | void> | void;
  onClear?: () => Promise<RushMultiActionResult | void> | void;
  profileHref?: string | null;
  locale?: "fr" | "en";
}) {
  const en = locale === "en";
  const daScope = daScopeProps(useDaTheme());
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [switching, setSwitching] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setSelected(state?.characterSlots ?? []);
    setError(null);
  }, [open, state?.characterSlots]);

  const bySlot = useMemo(
    () => new Map(declared.map((entry) => [entry.slot, entry])),
    [declared]
  );
  const active = activeSlot ?? state?.activeSlot ?? "PRINCIPAL";

  const toggle = (slot: string) => {
    setError(null);
    setSelected((prev) => {
      if (prev.includes(slot)) return prev.filter((entry) => entry !== slot);
      if (prev.length >= RUSH_MULTI_MAX) return prev;
      return [...prev, slot];
    });
  };

  const save = async () => {
    if (selected.length < RUSH_MULTI_MIN || selected.length > RUSH_MULTI_MAX) {
      setError(
        en
          ? `Choose between ${RUSH_MULTI_MIN} and ${RUSH_MULTI_MAX} characters.`
          : `Choisis entre ${RUSH_MULTI_MIN} et ${RUSH_MULTI_MAX} personnages.`
      );
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await onSave(selected);
      if (!result.success) {
        setError(result.error ?? (en ? "Could not save." : "Enregistrement impossible."));
        return;
      }
      setOpen(false);
    } finally {
      setBusy(false);
    }
  };

  const clear = async () => {
    if (!onClear) return;
    setBusy(true);
    try {
      await onClear();
      setOpen(false);
    } finally {
      setBusy(false);
    }
  };

  const switchTo = async (slot: string) => {
    if (slot === active || switching) return;
    setSwitching(slot);
    try {
      const result = await onSwitch(slot);
      if (result && !result.success) {
        toast.error(
          result.error ??
            (en ? "Could not switch character." : "Changement de personnage impossible.")
        );
      }
    } finally {
      setSwitching(null);
    }
  };

  if (state && state.characterSlots.length >= RUSH_MULTI_MIN) {
    return (
      <div className="flex min-w-0 flex-wrap items-center gap-2 rounded-[6px] border border-accent/35 bg-accent/[0.06] px-2.5 py-1.5">
        <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-accent">
          <Users className="h-3.5 w-3.5" aria-hidden="true" />
          {en ? "Multi" : "Multi"} {state.characterSlots.length}/{RUSH_MULTI_MAX}
        </span>
        <div className="flex min-w-0 flex-wrap items-center gap-1" role="group" aria-label={en ? "Multi characters" : "Personnages du multi"}>
          {state.characterSlots.map((slot) => {
            const character = bySlot.get(slot);
            const isActive = slot === active;
            return (
              <button
                key={slot}
                type="button"
                onClick={() => void switchTo(slot)}
                disabled={!!switching}
                aria-pressed={isActive}
                title={
                  character
                    ? `${character.name}${character.isMain ? (en ? " · main" : " · principal") : " · mule"}`
                    : slot
                }
                className={cn(
                  "inline-flex min-h-8 items-center gap-1 rounded-[4px] border px-1.5 py-1 text-[10px] font-semibold transition-colors",
                  isActive
                    ? "border-accent/60 bg-accent/15 text-foreground"
                    : "border-border bg-surface text-muted-foreground hover:border-foreground/25 hover:text-foreground"
                )}
              >
                {switching === slot ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <ClassIcon classe={character?.classe} />
                )}
                <span className="max-w-[8rem] truncate">{character?.name ?? slot}</span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="ml-auto shrink-0 rounded-[4px] border border-border bg-surface px-2 py-1 text-[10px] font-semibold text-muted-foreground transition-colors hover:text-foreground"
        >
          {en ? "Edit" : "Modifier"}
        </button>
        <RushMultiDialog
          open={open}
          onOpenChange={setOpen}
          daScope={daScope}
          declared={declared}
          selected={selected}
          toggle={toggle}
          selectedCount={selected.length}
          busy={busy}
          error={error}
          onSave={save}
          onClear={onClear ? clear : undefined}
          profileHref={profileHref}
          locale={locale}
          state={state}
        />
      </div>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex min-h-8 items-center gap-1.5 rounded-[4px] border border-border bg-surface px-2.5 py-1.5 text-[11px] font-semibold text-muted-foreground transition-colors hover:border-accent/40 hover:text-foreground"
        title={en ? "Launch a multi-account rush (2 to 8 characters)" : "Lancer un rush multi-compte (2 à 8 personnages)"}
      >
        <Users className="h-3.5 w-3.5" aria-hidden="true" />
        {en ? "Multi-account rush" : "Rush multi-compte"}
      </button>
      <RushMultiDialog
        open={open}
        onOpenChange={setOpen}
        daScope={daScope}
        declared={declared}
        selected={selected}
        toggle={toggle}
        selectedCount={selected.length}
        busy={busy}
        error={error}
        onSave={save}
        onClear={onClear ? clear : undefined}
        profileHref={profileHref}
        locale={locale}
        state={state}
      />
    </>
  );
}

function RushMultiDialog({
  open,
  onOpenChange,
  daScope,
  declared,
  selected,
  toggle,
  selectedCount,
  busy,
  error,
  onSave,
  onClear,
  profileHref,
  locale,
  state,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  daScope: ReturnType<typeof daScopeProps>;
  declared: readonly RushMultiDeclaredCharacter[];
  selected: string[];
  toggle: (slot: string) => void;
  selectedCount: number;
  busy: boolean;
  error: string | null;
  onSave: () => void;
  onClear?: () => void;
  profileHref?: string | null;
  locale: "fr" | "en";
  state: RushMultiState | null;
}) {
  const en = locale === "en";
  const enough = declared.length >= RUSH_MULTI_MIN;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        {...daScope}
        overlayClassName="da-modal-scrim"
        className="da-modal da-portal flex w-[min(560px,calc(100vw-1.5rem))] max-h-[min(88svh,calc(100dvh-1.5rem))] flex-col gap-0 overflow-hidden p-0"
      >
        <DialogHeader className="da-modal-head shrink-0">
          <DialogTitle className="da-modal-title">
            {en ? "Multi-account rush" : "Rush multi-compte"}
          </DialogTitle>
          <DialogDescription className="da-modal-sub">
            {en
              ? `Pick 2 to ${RUSH_MULTI_MAX} declared characters (class required). Each keeps its own progress; resources are summed per character.`
              : `Choisis 2 à ${RUSH_MULTI_MAX} personnages déclarés (classe obligatoire). Chacun garde sa progression ; les ressources sont additionnées par personnage.`}
          </DialogDescription>
        </DialogHeader>
        <div className="da-modal-body min-h-0 flex-1 space-y-2 overflow-y-auto">
          {!enough ? (
            <div className="rounded-[6px] border border-warning/40 bg-warning/10 p-3 text-[11px] leading-relaxed text-warning">
              {en
                ? "You need at least 2 declared characters with a class to launch a multi rush."
                : "Il faut au moins 2 personnages déclarés avec une classe (personnage principal et mules) pour lancer un rush multi."}
              {profileHref ? (
                <a
                  href={profileHref}
                  className="ml-1 font-semibold underline underline-offset-2"
                >
                  {en ? "Complete my profile" : "Compléter mon profil"}
                </a>
              ) : null}
            </div>
          ) : (
            <ul className="space-y-1.5">
              {declared.map((character) => {
                const isSelected = selected.includes(character.slot);
                const capReached = !isSelected && selectedCount >= RUSH_MULTI_MAX;
                return (
                  <li key={character.slot}>
                    <button
                      type="button"
                      onClick={() => toggle(character.slot)}
                      aria-pressed={isSelected}
                      disabled={capReached}
                      className={cn(
                        "flex w-full items-center gap-2.5 rounded-[5px] border px-3 py-2 text-left transition-colors",
                        isSelected
                          ? "border-accent/60 bg-accent/10"
                          : "border-border bg-surface hover:border-foreground/25",
                        capReached && "cursor-not-allowed opacity-50"
                      )}
                    >
                      <ClassIcon classe={character.classe} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-semibold text-foreground">
                          {character.name}
                        </span>
                        <span className="block text-[10px] text-muted-foreground">
                          {character.isMain
                            ? en ? "Main character" : "Personnage principal"
                            : en ? "Mule" : "Mule"}
                        </span>
                      </span>
                      {isSelected ? (
                        <Check className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {declared.length > RUSH_MULTI_MAX ? (
            <p className="text-[10px] text-muted-foreground">
              {en
                ? `Maximum ${RUSH_MULTI_MAX} characters selected (${declared.length} declared).`
                : `${RUSH_MULTI_MAX} personnages maximum dans un multi (${declared.length} déclarés).`}
            </p>
          ) : null}
          {error ? <p role="alert" className="text-[11px] text-danger">{error}</p> : null}
        </div>
        <div className="da-modal-foot shrink-0 flex-wrap">
          {state && onClear ? (
            <button
              type="button"
              onClick={onClear}
              disabled={busy}
              className="mr-auto rounded-[4px] border border-danger/40 px-3 py-2 text-[11px] font-semibold text-danger transition-colors hover:bg-danger/10 disabled:opacity-50"
            >
              {en ? "Stop multi" : "Arrêter le multi"}
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            disabled={busy}
            className="rounded-[4px] border border-border bg-surface px-3 py-2 text-[11px] font-semibold text-muted-foreground transition-colors hover:text-foreground"
          >
            {en ? "Cancel" : "Annuler"}
          </button>
          <button
            type="button"
            onClick={onSave}
            disabled={busy || !enough || selectedCount < RUSH_MULTI_MIN || selectedCount > RUSH_MULTI_MAX}
            className="inline-flex items-center gap-1.5 rounded-[4px] border border-accent/50 bg-accent/15 px-3 py-2 text-[11px] font-semibold text-accent transition-colors hover:bg-accent/25 disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}
            {en ? "Launch / save" : "Lancer / enregistrer"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
