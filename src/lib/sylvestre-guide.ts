/**
 * Guide Sylvestre — données éditoriales de la **tranche verticale** (chapitre I).
 *
 * Source de vérité des compteurs et des clés de blocs : la trame Rush
 * (`docs/plans/RUSH-DEVELOPPEMENT-SUITE.md`, audit 22/12/2026 : 29 blocs /
 * 522 séquences ; `src/lib/rush-sylvestre-structure-fix.ts` pour les 6 chapitres).
 * Les chapitres II à VI restent des aperçus tant que le guide complet n'est pas validé.
 *
 * Fichier **PUR** (aucune I/O, aucun React) : partagé par la page, les composants
 * clients et les tests.
 */

export type SylvestreTheme = "emeraude" | "cauchemar" | "ocre";

export interface SylvestreChapterIcon {
    src: string;
    alt: string;
}

export interface SylvestreChapter {
    id: string;
    number: number;
    kicker: string;
    title: string;
    summary: string;
    theme: SylvestreTheme;
    icons: readonly SylvestreChapterIcon[];
    /** `open` = chapitre déroulé dans la tranche ; `next` = aperçu de la suite. */
    state: "open" | "next";
}

export type SylvestreStepStatus = "base" | "obligatoire" | "prerequis" | "alignement";

export interface SylvestreStep {
    id: string;
    /** Clé du bloc dans la trame Rush (aucune divergence de nommage). */
    key: string;
    number: number;
    title: string;
    summary: string;
    status: SylvestreStepStatus;
    statusLabel: string;
    points: readonly string[];
    prepare: readonly string[];
    trap: string;
    rushHref: string;
}

export type SylvestreChecklistGroup = "Compte & stuff" | "Métiers & objets" | "Donjons" | "Confort";

export interface SylvestreChecklistItem {
    id: string;
    group: SylvestreChecklistGroup;
    label: string;
}

export const SYLVESTRE_COUNTS = {
    chapters: 6,
    steps: 29,
    sequences: 522,
} as const;

export const SYLVESTRE_CHAPTERS: readonly SylvestreChapter[] = [
    {
        id: "depart",
        number: 1,
        kicker: "Chapitre I",
        title: "Départ et bases",
        summary: "Incarnam, Astrub, prérequis partagés et premier quart d'alignement.",
        theme: "emeraude",
        icons: [],
        state: "open",
    },
    {
        id: "primordiaux-1",
        number: 2,
        kicker: "Chapitre II",
        title: "Dofus primordiaux — Émeraude, Pourpre, Turquoise",
        summary: "Les trois premiers Dofus et leurs allers-retours mutualisés.",
        theme: "emeraude",
        icons: [
            { src: "/module-dofus/Dofus_Emeraude.png", alt: "Dofus Émeraude" },
            { src: "/module-dofus/Dofus_Pourpre.png", alt: "Dofus Pourpre" },
            { src: "/module-dofus/Dofus_Turquoise.png", alt: "Dofus Turquoise" },
        ],
        state: "next",
    },
    {
        id: "primordiaux-2",
        number: 3,
        kicker: "Chapitre III",
        title: "Dofus primordiaux — Ébène, Ivoire, Ocre",
        summary: "Alignement, Ordres, Ébène, Ivoire et Ocre : le cœur de la route.",
        theme: "ocre",
        icons: [
            { src: "/module-dofus/Dofus_Ebene.png", alt: "Dofus Ébène" },
            { src: "/module-dofus/Dofus_Ivoire.png", alt: "Dofus Ivoire" },
            { src: "/module-dofus/Dofus_Ocre.png", alt: "Dofus Ocre" },
        ],
        state: "next",
    },
    {
        id: "prerequis",
        number: 4,
        kicker: "Chapitre IV",
        title: "Prérequis du Sylvestre & Eliocalypse",
        summary: "Frigost, Pandala, Silvosse et la première moitié de l'Eliocalypse.",
        theme: "ocre",
        icons: [],
        state: "next",
    },
    {
        id: "eliocalypse",
        number: 5,
        kicker: "Chapitre V",
        title: "Eliocalypse & Cauchemar",
        summary: "Ravagés, Valonia, les 4 Cavaliers et la fin du Dofus Cauchemar.",
        theme: "cauchemar",
        icons: [{ src: "/module-dofus/Dofus_Du_Cauchemar.png", alt: "Dofus du Cauchemar" }],
        state: "next",
    },
    {
        id: "sylvestre",
        number: 6,
        kicker: "Chapitre VI",
        title: "Obtention du Dofus Sylvestre",
        summary: "Six sur six, Dom de Pin et les quêtes finales de Silvosse.",
        theme: "emeraude",
        icons: [{ src: "/module-dofus/Dofus_Sylvestre.png", alt: "Dofus Sylvestre" }],
        state: "next",
    },
];

export const SYLVESTRE_CHAPTER_ONE_STEPS: readonly SylvestreStep[] = [
    {
        id: "intro",
        key: "intro",
        number: 1,
        title: "Introduction",
        summary: "Pose le cadre : pas de quête à cocher, mais les bonnes fondations avant de lancer la route.",
        status: "base",
        statusLabel: "Point de départ",
        points: [
            "Comprends l'ordre : 6 chapitres, 29 étapes, 522 séquences.",
            "Choisis ta Cité (Bonta ou Brâkmar) et ta classe : la trame s'adapte ensuite.",
            "Prépare la checklist « Avant de partir » avant de consommer des quêtes clés.",
        ],
        prepare: [
            "Un personnage prêt pour la route, avec un stuff de combat correct.",
            "La checklist des métiers, clefs et consommables parcourue.",
        ],
        trap: "Ne lance pas les quêtes de Dofus au hasard : la trame mutualise les donjons et les allers-retours.",
        rushHref: "/guides/rush-sylvestre",
    },
    {
        id: "incarnam",
        key: "incarnam",
        number: 2,
        title: "Départ Incarnam",
        summary: "Sortie du tutoriel et premières bases : on avance vite, sans sur-optimiser.",
        status: "base",
        statusLabel: "Départ",
        points: [
            "Termine le tutoriel et récupère tes sorts de base.",
            "Garde les ressources utiles et les premiers kamas.",
            "Enchaîne sur Astrub sans t'attarder sur le stuff bas niveau.",
        ],
        prepare: [
            "Les sorts communs de classe débloqués.",
            "Un sac débarrassé des objets de quête inutiles.",
        ],
        trap: "Le stuff d'Incarnam n'est pas un objectif : la route enchaîne vite sur Astrub.",
        rushHref: "/guides/rush-sylvestre",
    },
    {
        id: "astrub",
        key: "astrub",
        number: 3,
        title: "Astrub",
        summary: "Le hub central : quête de classe, premiers métiers et fondations d'alignement.",
        status: "obligatoire",
        statusLabel: "Obligatoire",
        points: [
            "Valide la quête de classe (une variante par classe, Bellaphone incluse).",
            "Lance les métiers de récolte qui serviront plus tard.",
            "Repère les PNJ d'alignement et les quêtes annexes utiles.",
        ],
        prepare: [
            "Métiers de récolte de base lancés.",
            "Un stuff combat suffisant pour les premiers donjons.",
        ],
        trap: "La quête de classe remplace une quête à Astrub : ne cherche pas à faire les 20 variantes.",
        rushHref: "/guides/rush-sylvestre",
    },
    {
        id: "prereq_prim",
        key: "prereq_prim",
        number: 4,
        title: "Prérequis Dofus primordiaux",
        summary: "Les prérequis partagés avant les six Dofus, dont la chaîne 1484–1486.",
        status: "prerequis",
        statusLabel: "Prérequis",
        points: [
            "Débloque la chaîne D'un monde à l'autre (1484–1486).",
            "Prépare les accès et quêtes communes aux six Dofus primordiaux.",
            "Garde le Dofus des Veilleurs hors de la route : il n'est pas requis en entier.",
        ],
        prepare: [
            "Les quêtes de classe et d'alignement en cours.",
            "Les accès aux dimensions et donjons concernés.",
        ],
        trap: "Seule la chaîne 1484–1486 (D'un monde à l'autre) est requise côté Veilleurs, via Dom de Pin.",
        rushHref: "/guides/rush-sylvestre",
    },
    {
        id: "prereq_ivoire_ebene",
        key: "prereq_ivoire_ebene",
        number: 5,
        title: "Prérequis Ivoire & Ébène",
        summary: "Les fondations d'alignement et de quêtes pour préparer Ivoire et Ébène.",
        status: "prerequis",
        statusLabel: "Prérequis",
        points: [
            "Choisis ta Cité : Bonta ou Brâkmar conditionne ta colonne d'alignement.",
            "Monte les paliers d'alignement (20/40/60/80/100) au bon moment.",
            "Les quêtes d'Ordre se débloquent par paliers ; certaines se jouent en guilde.",
        ],
        prepare: [
            "Une guilde ou des coéquipiers pour les quêtes d'Ordre à plusieurs.",
            "De quoi suivre tes paliers d'alignement.",
        ],
        trap: "Cinq quêtes d'Ordre (paliers 80/100) exigent d'autres joueurs : prévois-le avant de bloquer ta progression.",
        rushHref: "/guides/rush-sylvestre",
    },
    {
        id: "align1",
        key: "align1",
        number: 6,
        title: "Alignement — 1/4",
        summary: "Le premier quart d'alignement : entraînement avec Tarche et bases de la Cité.",
        status: "alignement",
        statusLabel: "Alignement",
        points: [
            "Suis la série d'alignement de ta Cité jusqu'au premier palier.",
            "Valide l'entraînement avec Tarche et les quêtes préalables.",
            "Garde tes quêtes de classe en tête : elles débloquent la suite des prérequis.",
        ],
        prepare: [
            "Ta quête de classe validée.",
            "Un stuff suffisant pour les combats d'alignement.",
        ],
        trap: "Un mauvais choix de Cité ou de dialogue d'alignement peut te bloquer : vérifie avant de valider.",
        rushHref: "/guides/rush-sylvestre",
    },
];

export const SYLVESTRE_CHECKLIST: readonly SylvestreChecklistItem[] = [
    { id: "check-stuff", group: "Compte & stuff", label: "Personnage prêt : niveau, stuff combat et pods suffisants" },
    { id: "check-parcho", group: "Compte & stuff", label: "Parchottage 100 stats de base et sorts communs débloqués" },
    { id: "check-metiers", group: "Métiers & objets", label: "Métiers de récolte de base : Pêcheur, Paysan, Mineur, Alchimiste" },
    { id: "check-tablettes", group: "Métiers & objets", label: "Tablettes de Totankama prévues pour le Dofus Pourpre" },
    { id: "check-cartes", group: "Métiers & objets", label: "Cartes des Bandits de Cania et âmes de boss pour l'Émeraude" },
    { id: "check-ressources", group: "Métiers & objets", label: "Ressources HDV regroupées avant de lancer la route" },
    { id: "check-clefs", group: "Donjons", label: "Clefs de donjons en réserve (x2, x4 pour les donjons répétés)" },
    { id: "check-dalles", group: "Donjons", label: "Dalles Henual ouvertes à l'avance pour éviter de bloquer le groupe" },
    { id: "check-portails", group: "Donjons", label: "Portails dimensionnels repérés (Enutrosor, Srambad, Xélorium)" },
    { id: "check-mariage", group: "Confort", label: "Mariage en jeu pour le TP instantané vers ton binôme" },
    { id: "check-monture", group: "Confort", label: "Monture DD équipée pour l'autotravel sans fatigue d'énergie" },
    { id: "check-conso", group: "Confort", label: "Consommables de rush : Dragobons, Shigekax, potions et soins" },
];

export interface SylvestreProgress {
    done: number;
    total: number;
    percent: number;
}

/**
 * Progression locale : ne compte que les identifiants connus, une seule fois.
 * Le total est celui de la trame complète (29 étapes), même si la tranche n'en
 * expose qu'une partie.
 */
export function computeSylvestreProgress(
    doneIds: readonly string[],
    total: number,
    knownIds?: readonly string[],
): SylvestreProgress {
    const safeTotal = Math.max(0, Math.trunc(total));
    const known = new Set(knownIds ?? SYLVESTRE_CHAPTER_ONE_STEPS.map((step) => step.id));
    const unique = new Set(doneIds.filter((id) => known.has(id)));
    const done = Math.min(unique.size, safeTotal);
    const percent = safeTotal === 0 ? 0 : Math.round((done / safeTotal) * 100);
    return { done, total: safeTotal, percent };
}
