import type { DefiGroupSizeTone } from "@/lib/defi-criteria";

/** Tons visuels des tailles de groupe (source unique pour la liste, le détail et l'éditeur). */
export const GROUP_SIZE_TONE_CLASS: Record<DefiGroupSizeTone, string> = {
    solo: "border-border-strong bg-elevated text-foreground",
    duo: "border-info/40 bg-info/10 text-info",
    small: "border-success/40 bg-success/10 text-success",
    group: "border-warning/40 bg-warning/10 text-warning",
    raid: "border-danger/40 bg-danger/10 text-danger",
};

/** Ton d'un badge textuel de critère (taille de groupe ou mot-clé). */
export function badgeToneClass(badge: string, groupTone: DefiGroupSizeTone): string {
    if (badge.startsWith("Butin")) return GROUP_SIZE_TONE_CLASS[groupTone];
    if (badge.includes("succès")) return "border-warning/40 bg-warning/10 text-warning";
    if (badge === "Mono-classe") return "border-info/40 bg-info/10 text-info";
    if (badge.startsWith("Classes requises")) return "border-success/40 bg-success/10 text-success";
    if (badge.startsWith("Classes interdites")) return "border-danger/40 bg-danger/10 text-danger";
    if (badge.includes("tour")) return "border-warning/40 bg-warning/10 text-warning";
    return "border-border bg-background text-muted-foreground";
}
