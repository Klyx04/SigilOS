"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";
import { SuccesBossGuide } from "@/components/succes/SuccesBossGuide";
import { SuccesTitanTab } from "@/components/succes/SuccesTitanTab";
import { SuccesMonstresTab } from "@/components/succes/SuccesMonstresTab";
import { SuccesAvisTab } from "@/components/succes/SuccesAvisTab";

type EncyclopedieTab = "boss" | "avis" | "anomalies" | "titans" | "raids" | "monstres";

const TABS: { id: EncyclopedieTab; label: string; icon: string; sub: string }[] = [
  { id: "boss", label: "Boss", icon: "/assets/dofus/icons/boss.png", sub: "Sorts, statistiques & combat" },
  { id: "avis", label: "Avis de recherche", icon: "/assets/avis/avitons.png", sub: "Chasse & primes" },
  { id: "anomalies", label: "Anomalies", icon: "/assets/missions/ano1.png", sub: "Gardiens des anomalies temporelles" },
  { id: "titans", label: "Titans", icon: "/assets/dofus/icons/titan.png", sub: "Événements Krosmiques" },
  { id: "raids", label: "Raids", icon: "/assets/dofus/icons/crown.png", sub: "Boss & monstres de raid" },
  { id: "monstres", label: "Monstres", icon: "/assets/dofus/icons/archimonster.png", sub: "Bestiaire — monstres normaux" },
];

function resolveTab(raw: string | null): EncyclopedieTab {
  if (!raw) return "boss";
  if (raw === "quetes" || raw === "fiches" || raw === "bounties") {
    return raw === "bounties" ? "avis" : "boss";
  }
  return TABS.some((tab) => tab.id === raw) ? (raw as EncyclopedieTab) : "boss";
}

export function EncyclopedieClient({
  guildId,
  canEditOwnSucces,
}: {
  guildId: string;
  canEditOwnSucces: boolean;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const active = resolveTab(searchParams.get("onglet"));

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
      <div
        role="tablist"
        aria-label="Type de fiche"
        className="da-encyclo-tabs flex flex-wrap items-center gap-1.5 rounded-lg border border-border bg-background/60 p-1.5"
      >
        {TABS.map((tab) => {
          const isActive = active === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              title={tab.sub}
              onClick={() => setTab(tab.id)}
              className={cn(
                "inline-flex min-h-11 items-center gap-2 rounded-md border px-3 text-xs font-bold transition-colors",
                isActive
                  ? "border-warning/60 bg-warning/10 text-foreground"
                  : "border-transparent text-muted-foreground hover:bg-elevated hover:text-foreground"
              )}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={tab.icon}
                alt=""
                aria-hidden
                className="h-5 w-5 shrink-0 object-contain"
                onError={(event) => {
                  event.currentTarget.style.display = "none";
                }}
              />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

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
