"use client";

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { RushResumeModal } from "@/components/dofus-quests/rush/RushResumeModal";
import type { RushResumeChoice } from "@/lib/rush-resume";

export type { RushResumeChoice };

/**
 * Enveloppe PiP de la modale « Reprendre où ? » : le contenu est le composant partagé
 * `RushResumeModal` (mêmes détails sur les trois surfaces), porté dans le document du
 * nœud (`ownerDocument`) pour rester visible dans la fenêtre Picture-in-Picture.
 */
export function RushOverlayResumeModal({
  choices,
  onGoTo,
  onClose,
}: {
  choices: RushResumeChoice[];
  onGoTo: (choice: RushResumeChoice) => void;
  onClose: () => void;
}) {
  const anchorRef = useRef<HTMLSpanElement>(null);
  const [doc, setDoc] = useState<Document | null>(null);

  useEffect(() => {
    const owner = anchorRef.current?.ownerDocument ?? (typeof document !== "undefined" ? document : null);
    setDoc(owner);
  }, []);

  return (
    <>
      <span ref={anchorRef} className="hidden" aria-hidden="true" />
      {doc &&
        createPortal(
          <RushResumeModal
            choices={choices}
            onResume={onGoTo}
            onClose={onClose}
            compact
          />,
          doc.body
        )}
    </>
  );
}
