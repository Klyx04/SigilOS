/** Icônes des onglets : vrais assets du jeu (aucune illustration IA). */
export const BUILD_TABS = [
    { id: "build", label: "Build", icon: "/assets/dofus/game-icons/crossed-swords.png" },
    { id: "sorts", label: "Sorts", icon: "/assets/dofus-ui/pictos/sort.png" },
    { id: "equipement", label: "Équipement", icon: "/assets/dofus/game-icons/chest.png" },
    { id: "arme", label: "Arme", icon: "/assets/dofus/game-icons/shiny-sword.png" },
] as const;

export type BuildTabId = (typeof BUILD_TABS)[number]["id"];

export const SLOT_LABELS: Record<string, string> = {
    am: "Amulette", ca: "Cape", ch: "Coiffe", ce: "Ceinture", bo: "Bottes",
    a1: "Anneau 1", a2: "Anneau 2", ar: "Arme", fa: "Familier", mo: "Monture",
    br: "Bouclier", d1: "Dofus 1", d2: "Dofus 2", d3: "Dofus 3", d4: "Dofus 4", d5: "Dofus 5", d6: "Dofus 6",
};

/** Disposition Duffus de la miniature : 4 slots à gauche, 4 à droite, sprite au centre, 6 Dofus en bas. */
export const CARD_LEFT_SLOTS = ["ch", "ca", "ce", "bo"] as const;
export const CARD_RIGHT_SLOTS = ["am", "a1", "a2", "br"] as const;
export const CARD_HAND_SLOTS = ["ar", "fa"] as const;
export const CARD_DOFUS_SLOTS = ["d1", "d2", "d3", "d4", "d5", "d6"] as const;
