"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { SuccesBossGuide } from "@/components/succes/SuccesBossGuide";
import { SuccesTitanTab } from "@/components/succes/SuccesTitanTab";
import { SuccesMonstresTab } from "@/components/succes/SuccesMonstresTab";
import { SuccesAvisTab } from "@/components/succes/SuccesAvisTab";
import { EncyclopedieTabBar } from "@/components/encyclopedie/EncyclopedieTabBar";
import { resolveEncyclopedieTab, type EncyclopedieTab } from "@/lib/encyclopedie-tabs";

export function EncyclopedieClient({
  guildId,
  canEditOwnSucces,
}: {
  guildId: string;
  canEditOwnSucces: boolean;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const active = resolveEncyclopedieTab(searchParams.get("onglet"));

  function setTab(next: EncyclopedieTab) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("onglet", next);
    // Les paramètres de deep-link d'une autre fiche ne doivent pas fuiter.
    params.delete("titan");
    params.delete("dungeon");
    params.delete("ongletDetail");
    router.replace(`${window.location.pathname}?${params.toString()}`, { scroll: false });
  }

  return (
    <div className="da-encyclo-client space-y-5">
      <EncyclopedieTabBar active={active} onChange={setTab} />

      <div className="da-encyclo-panel min-w-0">
        {active === "boss" && <SuccesBossGuide guildId={guildId} canEdit={canEditOwnSucces} />}
        {active === "anomalies" && <SuccesBossGuide guildId={guildId} scope="anomalie" />}
        {active === "raids" && <SuccesBossGuide guildId={guildId} scope="raid" />}
        {active === "titans" && <SuccesTitanTab guildId={guildId} canEdit={canEditOwnSucces} />}
        {active === "monstres" && <SuccesMonstresTab />}
        {active === "avis" && <SuccesAvisTab guildId={guildId} />}
      </div>
    </div>
  );
}
