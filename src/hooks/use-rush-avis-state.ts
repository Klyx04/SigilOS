"use client";

/**
 * État partagé de la modale « Avis de recherche ≤ 120 » (dashboard, guide public,
 * overlay interne et public). Le hook ne connaît aucun serveur : chaque surface fournit
 * `load` et `toggle` (action guilde, visiteur ou stockage local invité).
 */

import { useCallback, useState } from "react";
import { toast } from "sonner";
import type { RushAvisBounty, RushAvisDoneBy } from "@/lib/rush-avis";

export type RushAvisLoadResult = {
  success: boolean;
  error?: string;
  bounties?: RushAvisBounty[];
  checkedIds?: string[];
  doneBy?: RushAvisDoneBy;
};

export function useRushAvisState({
  load,
  toggle,
}: {
  load: () => Promise<RushAvisLoadResult>;
  toggle: (bountyId: string) => Promise<{ success: boolean; error?: string }>;
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [bounties, setBounties] = useState<RushAvisBounty[]>([]);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(() => new Set());
  const [doneBy, setDoneBy] = useState<RushAvisDoneBy>({});

  const refresh = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!options?.silent) setLoading(true);
      try {
        const result = await load();
        if (!result.success) {
          setError(result.error ?? "Avis de recherche indisponible pour l'instant.");
          return;
        }
        setError(null);
        setBounties(result.bounties ?? []);
        setCheckedIds(new Set(result.checkedIds ?? []));
        setDoneBy(result.doneBy ?? {});
      } catch {
        setError("Avis de recherche indisponible pour l'instant.");
      } finally {
        if (!options?.silent) setLoading(false);
      }
    },
    [load]
  );

  const openModal = useCallback(() => {
    setOpen(true);
    void refresh();
  }, [refresh]);

  const closeModal = useCallback(() => {
    setOpen(false);
  }, []);

  const toggleBounty = useCallback(
    async (bountyId: string) => {
      if (pendingId) return;
      const wasChecked = checkedIds.has(bountyId);
      setPendingId(bountyId);
      setError(null);
      setCheckedIds((current) => {
        const next = new Set(current);
        if (wasChecked) next.delete(bountyId);
        else next.add(bountyId);
        return next;
      });
      const rollback = () => {
        setCheckedIds((current) => {
          const next = new Set(current);
          if (wasChecked) next.add(bountyId);
          else next.delete(bountyId);
          return next;
        });
      };
      try {
        const result = await toggle(bountyId);
        if (!result.success) {
          rollback();
          const message = result.error ?? "Impossible d'enregistrer cet avis.";
          setError(message);
          toast.error(message);
          return;
        }
        void refresh({ silent: true });
      } catch {
        rollback();
        setError("Impossible d'enregistrer cet avis.");
        toast.error("Impossible d'enregistrer cet avis.");
      } finally {
        setPendingId(null);
      }
    },
    [checkedIds, pendingId, refresh, toggle]
  );

  return {
    open,
    openModal,
    closeModal,
    loading,
    error,
    pendingId,
    bounties,
    checkedIds,
    doneBy,
    toggleBounty,
    refresh: () => refresh(),
  };
}
