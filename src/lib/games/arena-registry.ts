/**
 * Registre unique des jeux de l'Arène des Sigils.
 * Ajouter un mini-jeu (Skull King) = une entrée ici + son deck de tutoriel,
 * les cartes, onglets du Panthéon et boutons « Comment jouer ? » suivent.
 */

export type ArenaGameId = "guesser" | "bomb" | "atelier" | "skullking";

export type ArenaIconName = "target" | "bomb" | "hammer" | "plus" | "compass" | "crown";

export type ArenaAction =
    | {
          kind: "create-guesser-room";
          label: string;
          icon: ArenaIconName;
      }
    | {
          kind: "solo-guesser";
          label: string;
          icon: ArenaIconName;
      }
    | {
          kind: "link";
          label: string;
          icon: ArenaIconName;
          buildHref: (guildId: string) => string;
      };

export type ArenaGameDef = {
    id: ArenaGameId;
    title: string;
    badge: string;
    icon: ArenaIconName;
    tagline: string;
    description: string;
    maintenanceFallback: string;
    ladderLabel: string;
    ladderRole: string;
    ladderEmptyMessage?: string;
    /** `false` : jeu amical sans Panthéon DB pour l'instant (onglet classement masqué). */
    hasLadder?: boolean;
    tutorialGameId: ArenaGameId;
    actions: ArenaAction[];
};

export const ARENA_HELP_LABEL = "Comment jouer ?";
export const ARENA_UNAVAILABLE_LABEL = "Indisponible";

export const ARENA_GAMES: readonly ArenaGameDef[] = [
    {
        id: "guesser",
        title: "Sigil-Guesser",
        badge: "Exploration",
        icon: "target",
        tagline: "« Où suis-je ? Le Zaap est cassé ! »",
        description:
            "Un mystérieux incident de Zaap vous a projeté dans l'inconnu. Saurez-vous identifier ce fragment du Monde des Douze pour retrouver votre chemin ?",
        maintenanceFallback: "Sigil-Guesser est momentanément indisponible.",
        ladderLabel: "Guesser",
        ladderRole: "Explorateur",
        tutorialGameId: "guesser",
        actions: [
            { kind: "create-guesser-room", label: "Créer un Salon", icon: "plus" },
            { kind: "solo-guesser", label: "Jouer Solo", icon: "compass" },
        ],
    },
    {
        id: "bomb",
        title: "Sigil-Bomb",
        badge: "Action",
        icon: "bomb",
        tagline: "« L'art explosif des Roublards »",
        description:
            "Trouvez les mots imposés par la Reine avant que sa bombe n'explose. Un duel de vocabulaire explosif dans la Dimension Sram !",
        maintenanceFallback: "Sigil-Bomb est momentanément indisponible.",
        ladderLabel: "Bomb",
        ladderRole: "Artificier",
        tutorialGameId: "bomb",
        actions: [
            {
                kind: "link",
                label: "Créer un Salon",
                icon: "plus",
                buildHref: (guildId) => `/dashboard/${guildId}/mini-jeux/sigil-bomb`,
            },
        ],
    },
    {
        id: "skullking",
        title: "Le Chouque",
        badge: "Stratégie",
        icon: "crown",
        tagline: "« Annonce tes plis, défie le Chouque »",
        description:
            "Le jeu de plis à contrat exact de la guilde : mise sur le nombre exact de plis que tu remporteras, retourne la table avec la Tortue Colossale de Moon, la Baleine de Moon ou l'Œuf de Kokoko et deviens flibustier de l'Île de Moon.",
        maintenanceFallback: "Le Chouque est momentanément indisponible.",
        ladderLabel: "Chouque",
        ladderRole: "Flibustier",
        ladderEmptyMessage:
            "Les parties amicales du Chouque ne sont pas encore classées (bientôt au Panthéon)...",
        hasLadder: false,
        tutorialGameId: "skullking",
        actions: [
            {
                kind: "link",
                label: "Créer un Salon",
                icon: "crown",
                buildHref: (guildId) => `/dashboard/${guildId}/mini-jeux/skull-king`,
            },
        ],
    },
    {
        id: "atelier",
        title: "L'Atelier de Kerubim",
        badge: "Artisanat",
        icon: "hammer",
        tagline: "« La recette mystère de Kerubim »",
        description:
            "Reconstituez une recette légendaire en retrouvant l'ingrédient masqué. Un défi d'observation et de mémoire pour toute la guilde.",
        maintenanceFallback: "L'Atelier de Kerubim est momentanément indisponible.",
        ladderLabel: "Atelier",
        ladderRole: "Artisan",
        ladderEmptyMessage:
            "L'Atelier attend sa première partie classée (2 joueurs ou plus)...",
        tutorialGameId: "atelier",
        actions: [
            {
                kind: "link",
                label: "Ouvrir l'Atelier",
                icon: "hammer",
                buildHref: (guildId) => `/dashboard/${guildId}/mini-jeux/atelier-kerubim`,
            },
        ],
    },
] as const;

export const ARENA_GAME_IDS = ARENA_GAMES.map((game) => game.id);

export function getArenaGame(id: ArenaGameId): ArenaGameDef | undefined {
    return ARENA_GAMES.find((game) => game.id === id);
}
