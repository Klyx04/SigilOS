"use client";

import React, { useRef, useState } from "react";
import dynamic from "next/dynamic";
import type { DofusFicheDungeon } from "@/lib/dofus-fiche";

const DofusBossModal = dynamic(
  () => import("@/components/dofus-quests/DofusBossModal").then((mod) => mod.DofusBossModal),
  { ssr: false }
);

export type RushBossFicheTarget = {
  id?: string | number | null;
  slug?: string | null;
  name?: string | null;
  bossName?: string | null;
  imageUrl?: string | null;
  level?: number | null;
};

export function bossFicheDungeonFromTarget(target: RushBossFicheTarget): DofusFicheDungeon {
  const rawId = target.id == null ? "" : String(target.id).trim();
  const numericId = /^\d+$/.test(rawId) ? Number(rawId) : null;
  const name = target.name?.trim() || target.bossName?.trim() || "Donjon";
  return {
    key: rawId || target.slug || name,
    id: numericId,
    name,
    bossName: target.bossName?.trim() || "",
    imageUrl: target.imageUrl ?? null,
    level: target.level ?? null,
    slug: target.slug ?? null,
    pageId: rawId && numericId === null ? rawId : numericId != null ? String(numericId) : null,
  };
}

/**
 * 🏰 Clic sur un boss / donjon du bandeau : ouvre sa **modale** (fiche boss interne
 * si guide de guilde, fiche boss publique si guide public / externe). La modale est
 * chargée à la demande et rendue dans le document du déclencheur (PiP comprise).
 */
export function RushBossFicheButton({
  dungeon,
  guildId,
  className,
  title,
  ariaLabel,
  children,
}: {
  dungeon: RushBossFicheTarget;
  guildId?: string | null;
  className?: string;
  title?: string;
  ariaLabel?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const target = bossFicheDungeonFromTarget(dungeon);
  const publicSurface = !guildId || guildId === "public";

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          setMounted(true);
          setOpen(true);
        }}
        title={title}
        aria-label={ariaLabel ?? `Ouvrir la fiche de ${dungeon.bossName || dungeon.name || "ce donjon"}`}
        className={className}
      >
        {children}
      </button>
      {mounted ? (
        <DofusBossModal
          open={open}
          dungeons={[target]}
          guildId={publicSurface ? "public" : guildId!}
          portalContainer={buttonRef.current?.ownerDocument?.body ?? null}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}
