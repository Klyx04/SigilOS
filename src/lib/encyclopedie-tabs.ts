/**
 * Onglets **Encyclopédie** — source unique partagée par la page interne
 * (`EncyclopedieClient`) et l'overlay PiP (`BossOverlayClient`).
 *
 * Même ordre, mêmes libellés, mêmes icônes, mêmes sous-titres : l'overlay ne peut
 * plus diverger de l'Encyclopédie (constat user 27/12/2026).
 */
export type EncyclopedieTab = "boss" | "avis" | "anomalies" | "titans" | "raids" | "monstres";

export interface EncyclopedieTabDefinition {
    id: EncyclopedieTab;
    label: string;
    labelEn: string;
    icon: string;
    sub: string;
    subEn: string;
}

export const ENCYCLOPEDIE_TABS: readonly EncyclopedieTabDefinition[] = [
    {
        id: "boss",
        label: "Boss",
        labelEn: "Bosses",
        icon: "/assets/dofus/icons/boss.png",
        sub: "Sorts, statistiques & combat",
        subEn: "Spells, stats & combat",
    },
    {
        id: "avis",
        label: "Avis de recherche",
        labelEn: "Wanted bounties",
        icon: "/assets/avis/avitons.png",
        sub: "Chasse & primes",
        subEn: "Hunts & bounties",
    },
    {
        id: "anomalies",
        label: "Anomalies",
        labelEn: "Anomalies",
        icon: "/assets/missions/ano1.png",
        sub: "Gardiens des anomalies temporelles",
        subEn: "Time anomaly guardians",
    },
    {
        id: "titans",
        label: "Titans",
        labelEn: "Titans",
        icon: "/assets/dofus/icons/titan.png",
        sub: "Événements Krosmiques",
        subEn: "Krosmic events",
    },
    {
        id: "raids",
        label: "Raids",
        labelEn: "Raids",
        icon: "/assets/dofus/icons/crown.png",
        sub: "Boss & monstres de raid",
        subEn: "Raid bosses & monsters",
    },
    {
        id: "monstres",
        label: "Monstres",
        labelEn: "Monsters",
        icon: "/assets/dofus/icons/archimonster.png",
        sub: "Bestiaire — monstres normaux",
        subEn: "Bestiary — normal monsters",
    },
] as const;

const TAB_IDS = new Set<string>(ENCYCLOPEDIE_TABS.map((tab) => tab.id));

export function resolveEncyclopedieTab(raw: string | null | undefined): EncyclopedieTab {
    if (!raw) return "boss";
    if (raw === "quetes" || raw === "fiches" || raw === "bounties") {
        return raw === "bounties" ? "avis" : "boss";
    }
    return TAB_IDS.has(raw) ? (raw as EncyclopedieTab) : "boss";
}
