/**
 * Guide « Dofus Sylvestre : comment l'obtenir » — données éditoriales complètes.
 *
 * Guide public destiné à la communauté Dofus : langage de joueur, sans jargon
 * interne. Les faits sont audités dans `docs/plans/MAPPING-RUSH-SYLVESTRE.md` ;
 * les visuels sont les assets officiels déjà versionnés dans `public/`.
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
    /** Question à laquelle la partie répond, pour expliquer plutôt que lister. */
    question: string;
    summary: string;
    theme: SylvestreTheme;
    icons: readonly SylvestreChapterIcon[];
}

export type SylvestreStepStatus =
    | "base"
    | "obligatoire"
    | "prerequis"
    | "alignement"
    | "dofus"
    | "secondaire"
    | "final";

export interface SylvestreStep {
    id: string;
    /** Clé stable (ancres `#etape-*`), sans lien avec le jargon interne. */
    key: string;
    chapterId: string;
    /** Numérotation globale 1..28 du guide. */
    number: number;
    title: string;
    summary: string;
    /** Pourquoi cette étape compte (le cœur du guide explicatif). */
    why: string;
    /** Ce que l'étape débloque pour la suite. */
    unlocks: string;
    status: SylvestreStepStatus;
    statusLabel: string;
    points: readonly string[];
    prepare: readonly string[];
    trap: string;
    /** Lien bonus vers l'outil Rush (liste des quêtes une par une). */
    rushHref: string;
    /** Icône officielle quand l'étape est un Dofus (ou un contenu emblématique). */
    iconSrc?: string;
    /** Visuel officiel du donjon, du boss ou de la zone associée. */
    imageSrc?: string;
    imageAlt?: string;
}

export const SYLVESTRE_COUNTS = {
    chapters: 6,
    steps: 28,
} as const;

export const SYLVESTRE_CHAPTERS: readonly SylvestreChapter[] = [
    {
        id: "depart",
        number: 1,
        kicker: "Partie 1",
        title: "Les bases et les prérequis de départ",
        question: "Par où commencer sans rien bloquer ?",
        summary: "Incarnam, Astrub, la série « D'un monde à l'autre » et le premier quart d'alignement : les fondations avant les Dofus.",
        theme: "emeraude",
        icons: [],
    },
    {
        id: "primordiaux-1",
        number: 2,
        kicker: "Partie 2",
        title: "Émeraude, Pourpre, Turquoise",
        question: "Comment obtenir les trois premiers Dofus primordiaux ?",
        summary: "Trois Dofus, leurs séries de quêtes et les donjons qui resservent aussi pour l'alignement.",
        theme: "emeraude",
        icons: [
            { src: "/module-dofus/Dofus_Emeraude.png", alt: "Dofus Émeraude" },
            { src: "/module-dofus/Dofus_Pourpre.png", alt: "Dofus Pourpre" },
            { src: "/module-dofus/Dofus_Turquoise.png", alt: "Dofus Turquoise" },
        ],
    },
    {
        id: "primordiaux-2",
        number: 3,
        kicker: "Partie 3",
        title: "Ébène, Ivoire, Ocre : la fin des primordiaux",
        question: "Comment décrocher Ébène, Ivoire et Ocre ?",
        summary: "Alignement jusqu'au palier 100, quêtes d'Ordre et les trois derniers Dofus primordiaux.",
        theme: "ocre",
        icons: [
            { src: "/module-dofus/Dofus_Ebene.png", alt: "Dofus Ébène" },
            { src: "/module-dofus/Dofus_Ivoire.png", alt: "Dofus Ivoire" },
            { src: "/module-dofus/Dofus_Ocre.png", alt: "Dofus Ocre" },
        ],
    },
    {
        id: "prerequis",
        number: 4,
        kicker: "Partie 4",
        title: "Les prérequis : Frigost, Pandala, Silvosse, Eliocalypse",
        question: "Quelles séries faut-il obligatoirement finir avant le Sylvestre ?",
        summary: "Frigost, Pandala, la première moitié de Silvosse et le début de l'Eliocalypse.",
        theme: "ocre",
        icons: [
            { src: "/module-dofus/Dofus_Domakuro.png", alt: "Dofus Domakuro" },
            { src: "/module-dofus/Dofus_Dorigami.png", alt: "Dofus Dorigami" },
            { src: "/module-dofus/Dofus_Tachete.png", alt: "Dofus Tacheté" },
        ],
    },
    {
        id: "eliocalypse",
        number: 5,
        kicker: "Partie 5",
        title: "Eliocalypse et Dofus Cauchemar",
        question: "Comment finir l'Eliocalypse et décrocher le Dofus Cauchemar ?",
        summary: "Ravagés, Archipel de Valonia, les quatre Cavaliers et la Zone Guerre.",
        theme: "cauchemar",
        icons: [{ src: "/module-dofus/Dofus_Du_Cauchemar.png", alt: "Dofus Cauchemar" }],
    },
    {
        id: "sylvestre",
        number: 6,
        kicker: "Partie 6",
        title: "Le Dofus Sylvestre : les quêtes finales",
        question: "Comment obtient-on le Dofus Sylvestre ?",
        summary: "Six sur Six, le Dom de Pin, l'Apogée, le Dofus Sylvestre et la suite avec le Dofus de la Source.",
        theme: "emeraude",
        icons: [{ src: "/module-dofus/Dofus_Sylvestre.png", alt: "Dofus Sylvestre" }],
    },
];

export const SYLVESTRE_STEPS: readonly SylvestreStep[] = [
    /* ── Partie 1 : Les bases et les prérequis de départ ───────────────────── */
    {
        id: "intro",
        key: "intro",
        chapterId: "depart",
        number: 1,
        title: "Comprendre le Sylvestre avant de commencer",
        summary: "Le Dofus Sylvestre n'est pas une seule série de quêtes : c'est l'aboutissement de plusieurs prérequis menés en parallèle.",
        why: "Le Dofus Sylvestre se débloque à la toute fin des quêtes de Silvosse, mais ses prérequis remontent loin : les six Dofus primordiaux, le Dofus Cauchemar, l'Eliocalypse, l'alignement et plusieurs séries annexes. Savoir ce qui est obligatoire, recommandé ou totalement facultatif évite de refaire les mêmes donjons et de te bloquer au mauvais moment.",
        unlocks: "Une vue d'ensemble claire des prérequis, pour savoir dans quel ordre attaquer les séries.",
        status: "base",
        statusLabel: "Point de départ",
        points: [
            "Repère les Dofus indispensables : les six primordiaux, le Dofus Cauchemar et le Sylvestre.",
            "Choisis ta Cité (Bonta ou Brâkmar) une bonne fois pour toutes.",
            "Garde les quêtes facultatives (Dofus Argenté, Veilleurs, Vermeils) pour ce qu'elles sont : du bonus.",
        ],
        prepare: [
            "Un personnage de niveau suffisant pour les donjons concernés.",
            "Une guilde ou des amis pour les quêtes qui se jouent à plusieurs.",
        ],
        trap: "Ne lance pas les quêtes de Dofus au hasard : certaines séries se bloquent si elles sont commencées dans le désordre.",
        rushHref: "/guides/rush-sylvestre",
        imageSrc: "/assets/landing/rush-sylvestre.webp",
        imageAlt: "La forêt de Silvosse, au bout du parcours",
    },
    {
        id: "incarnam",
        key: "incarnam",
        chapterId: "depart",
        number: 2,
        title: "Sortir d'Incarnam",
        summary: "Incarnam, c'est le tutoriel : avance vite, rien ici ne conditionne le Dofus Sylvestre.",
        why: "Aucun contenu d'Incarnam n'est requis pour obtenir le Dofus Sylvestre. L'objectif est simple : récupérer tes sorts de base et tes premiers kamas, puis filer à Astrub.",
        unlocks: "L'accès à Astrub et aux premières quêtes de classe.",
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
        trap: "Le stuff d'Incarnam n'est pas un objectif : ne perds pas de temps à le farmer.",
        rushHref: "/guides/rush-sylvestre",
        iconSrc: "/assets/dofus/game-icons/zaap.png",
        imageSrc: "/assets/landing/guides-carte.webp",
        imageAlt: "La carte du monde : cap sur Astrub après Incarnam",
    },
    {
        id: "astrub",
        key: "astrub",
        chapterId: "depart",
        number: 3,
        title: "Astrub et la quête de classe",
        summary: "La quête de classe, les premiers métiers et le point de départ de l'alignement.",
        why: "Astrub est le premier vrai carrefour : la quête de classe (une variante par classe, Bellaphone comprise) est un prérequis récurrent des séries de Dofus, et l'alignement commence à se débloquer ici.",
        unlocks: "La quête de classe validée, les premiers métiers et l'accès aux quêtes d'alignement.",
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
        trap: "La quête de classe n'a qu'une variante par classe : inutile de chercher à faire celles des autres.",
        rushHref: "/guides/rush-sylvestre",
        imageSrc: "/assets/worldmap/astrub-apercu.webp",
        imageAlt: "Astrub et sa banlieue sur la carte du monde",
    },
    {
        id: "prereq_prim",
        key: "prereq_prim",
        chapterId: "depart",
        number: 4,
        title: "Les prérequis communs aux six primordiaux",
        summary: "Les quêtes partagées par plusieurs Dofus, dont la courte série « D'un monde à l'autre » (trois quêtes).",
        why: "Avant de lancer les séries des six Dofus primordiaux, plusieurs prérequis sont communs. Le plus notable est la série « D'un monde à l'autre » (trois quêtes), qui intervient dans le Dom de Pin. Le Dofus des Veilleurs, lui, n'est pas nécessaire en entier.",
        unlocks: "L'accès aux séries de quêtes des six Dofus primordiaux.",
        status: "prerequis",
        statusLabel: "Prérequis",
        points: [
            "Débloque la série « D'un monde à l'autre » (trois quêtes).",
            "Prépare les accès aux dimensions et aux donjons concernés.",
            "Ne perds pas de temps sur le Dofus des Veilleurs : il n'est pas requis en entier.",
        ],
        prepare: [
            "Les quêtes de classe et d'alignement en cours.",
            "Les accès aux dimensions et donjons concernés.",
        ],
        trap: "Côté Veilleurs, seule la série « D'un monde à l'autre » est requise, via le Dom de Pin.",
        rushHref: "/guides/rush-sylvestre",
        iconSrc: "/module-dofus/Dofus_Veilleur.png",
        imageSrc: "/assets/dofus/modules/quest.png",
        imageAlt: "Le carnet de quêtes : la série « D'un monde à l'autre » et les prérequis communs",
    },
    {
        id: "prereq_ivoire_ebene",
        key: "prereq_ivoire_ebene",
        chapterId: "depart",
        number: 5,
        title: "L'alignement et les Ordres, en vue d'Ivoire et d'Ébène",
        summary: "Bonta ou Brâkmar, des paliers tous les 20 points et des quêtes d'Ordre.",
        why: "Le Dofus Ivoire et le Dofus Ébène dépendent fortement de l'alignement. Choisis ta Cité une fois pour toutes, puis monte les paliers : les quêtes d'Ordre se débloquent à 20, 40, 60, 80 et 100.",
        unlocks: "Les paliers d'alignement et les quêtes d'Ordre nécessaires pour attaquer Ivoire et Ébène.",
        status: "prerequis",
        statusLabel: "Prérequis",
        points: [
            "Choisis ta Cité : Bonta ou Brâkmar conditionne toute ta série d'alignement.",
            "Monte les paliers d'alignement (20/40/60/80/100) au bon moment.",
            "Les quêtes d'Ordre se débloquent par paliers ; certaines se jouent en guilde.",
        ],
        prepare: [
            "Une guilde ou des coéquipiers pour les quêtes d'Ordre à plusieurs.",
            "De quoi suivre tes paliers d'alignement.",
        ],
        trap: "Cinq quêtes d'Ordre (paliers 80/100) exigent d'autres joueurs : prévois-le avant de bloquer ta progression.",
        rushHref: "/guides/rush-sylvestre",
        iconSrc: "/assets/dofus/modules/alignment.png",
        imageSrc: "/assets/dofus/modules/alignment.png",
        imageAlt: "La balance de l'alignement : Bonta ou Brâkmar, paliers et Ordres",
    },
    {
        id: "align1",
        key: "align1",
        chapterId: "depart",
        number: 6,
        title: "Alignement : première série de quêtes",
        summary: "L'entraînement avec Tarche et les bases de ta Cité.",
        why: "La première série d'alignement sert de point d'entrée : entraînement avec Tarche, quête de classe et premiers combats de Cité. C'est le moment où ton choix de Cité devient définitif.",
        unlocks: "La suite des quêtes d'alignement et l'accès aux premiers paliers d'Ordre.",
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
        trap: "Un choix de Cité ou de dialogue validé trop vite ne se défait pas : vérifie avant de confirmer.",
        rushHref: "/guides/rush-sylvestre",
        iconSrc: "/assets/dofus/modules/alignment.png",
        imageSrc: "/assets/dofus/modules/alignment.png",
        imageAlt: "L'entraînement avec Tarche et les bases de ta Cité",
    },

    /* ── Partie 2 : Émeraude, Pourpre, Turquoise ──────────────────────────── */
    {
        id: "emeraude",
        key: "emeraude",
        chapterId: "primordiaux-1",
        number: 7,
        title: "Dofus Émeraude",
        summary: "Les Bandits de Cania, des captures de boss et des donjons communs.",
        why: "L'Émeraude est le premier Dofus primordial classique : sa série demande de traquer les Bandits de Cania, de capturer des boss et d'enchaîner des donjons. Ces mêmes donjons resservent pour d'autres prérequis, d'où l'intérêt de les faire une seule fois.",
        unlocks: "Le Dofus Émeraude et les captures de boss utiles pour la suite.",
        status: "dofus",
        statusLabel: "Dofus",
        points: [
            "Assemble ou achète les cartes des Bandits de Cania avant de lancer la série.",
            "Prépare les captures de boss demandées pour valider les étapes.",
            "Enchaîne les donjons utiles sans les refaire plus tard.",
        ],
        prepare: [
            "Les cartes des Bandits de Cania prêtes.",
            "Des pierres d'âmes pour les captures de boss.",
        ],
        trap: "Sans cartes ni captures prêtes, la série se transforme en allers-retours : prépare-les avant.",
        rushHref: "/guides/rush-sylvestre",
        iconSrc: "/module-dofus/Dofus_Emeraude.png",
        imageSrc: "/module-dofus/Dofus_Emeraude.png",
        imageAlt: "Le Dofus Émeraude, premier Dofus primordial",
    },
    {
        id: "pourpre",
        key: "pourpre",
        chapterId: "primordiaux-1",
        number: 8,
        title: "Dofus Pourpre",
        summary: "Les Tablettes de Totankama, le Labyrinthe du Minotoror et le Dragon Cochon.",
        why: "Le Pourpre demande les Tablettes de Totankama et les donjons du Minotoror et du Dragon Cochon. Sa série prépare aussi les quêtes de Silvosse qui suivent.",
        unlocks: "Le Dofus Pourpre et l'ouverture des quêtes de Silvosse.",
        status: "dofus",
        statusLabel: "Dofus",
        points: [
            "Procure-toi les Tablettes de Totankama avant de commencer la série.",
            "Prépare le Labyrinthe du Minotoror et le Dragon Cochon.",
            "Repère les quêtes de Silvosse qui s'enchaînent juste après.",
        ],
        prepare: [
            "Les Tablettes de Totankama (achat ou pré-drop).",
            "Des clefs et un stuff adaptés aux donjons concernés.",
        ],
        trap: "Ne commence pas Silvosse n'importe quand : les donjons du Pourpre et de Silvosse se mutualisent.",
        rushHref: "/guides/rush-sylvestre",
        iconSrc: "/module-dofus/Dofus_Pourpre.png",
        imageSrc: "/game-data/dungeons/centre-du-labyrinthe-du-minotoror.webp",
        imageAlt: "Le Minotoror, boss du Labyrinthe du Minotoror",
    },
    {
        id: "align2",
        key: "align2",
        chapterId: "primordiaux-1",
        number: 9,
        title: "Alignement : deuxième série de quêtes",
        summary: "Les paliers 33–65, entre les premiers Dofus et le Turquoise.",
        why: "La deuxième série d'alignement fait le pont entre les premiers primordiaux et les donjons du Turquoise. Certaines quêtes demandent des métiers ou de l'entraide : anticipe-les.",
        unlocks: "Les paliers 33–65 et les quêtes d'Ordre suivantes.",
        status: "alignement",
        statusLabel: "Alignement",
        points: [
            "Poursuis la série d'alignement de ta Cité jusqu'au palier suivant.",
            "Prépare les métiers et l'entraide demandés par les quêtes de passage.",
            "Garde les donjons mutualisés pour Turquoise et Korriandre.",
        ],
        prepare: [
            "Ta première série d'alignement terminée.",
            "Des coéquipiers ou une guilde pour les étapes qui le demandent.",
        ],
        trap: "Ne change pas de Cité en cours de parcours : toute la série d'alignement et les Ordres en dépendent.",
        rushHref: "/guides/rush-sylvestre",
        iconSrc: "/assets/dofus/modules/alignment.png",
        imageSrc: "/game-data/dungeons/kanigroula.webp",
        imageAlt: "Kanigroula, donjon scoré au programme de la deuxième série d'alignement",
    },
    {
        id: "turquoise",
        key: "turquoise",
        chapterId: "primordiaux-1",
        number: 10,
        title: "Dofus Turquoise",
        summary: "Six idoles, des donjons scorés et des boss, à faire avec l'alignement.",
        why: "Le Turquoise impose de valider des donjons et des boss, souvent au moment des quêtes d'alignement. Astuce : attendre une quête pour tuer Kanigroula ou Korriandre évite de les refaire.",
        unlocks: "Le Dofus Turquoise et la libération des donjons Kanigroula et Korriandre.",
        status: "dofus",
        statusLabel: "Dofus",
        points: [
            "Prépare les six idoles et les boss demandés par la série.",
            "Marque les arrêts Kanigroula et Korriandre : les donjons seront faits avec l'alignement.",
            "Enchaîne les donjons scorés sans les répéter.",
        ],
        prepare: [
            "Les idoles et objets de quête réunis.",
            "Un stuff et des clefs pour les donjons scorés.",
        ],
        trap: "Faire Kanigroula ou Korriandre trop tôt oblige à y retourner : attends la quête correspondante.",
        rushHref: "/guides/rush-sylvestre",
        iconSrc: "/module-dofus/Dofus_Turquoise.png",
        imageSrc: "/game-data/dungeons/kanigroula.webp",
        imageAlt: "Kanigroula, boss du donjon éponyme",
    },
    {
        id: "align3",
        key: "align3",
        chapterId: "primordiaux-1",
        number: 11,
        title: "Alignement : troisième série de quêtes",
        summary: "Les paliers 65–85, « La voyageuse imprudente » et les Ordres 4.",
        why: "La troisième série d'alignement referme les donjons laissés en attente par le Turquoise et débloque les quêtes d'Ordre suivantes. C'est le moment de récupérer Kanigroula et Korriandre pour ne pas multiplier les runs.",
        unlocks: "Les paliers 65–85, les Ordres 4 et les donjons Kanigroula/Korriandre validés.",
        status: "alignement",
        statusLabel: "Alignement",
        points: [
            "Reprends les quêtes d'alignement 65–85 et La voyageuse imprudente.",
            "Valide Kanigroula et Korriandre au bon moment.",
            "Prépare l'Ordre 4 avant de passer à Ébène.",
        ],
        prepare: [
            "La deuxième série d'alignement terminée.",
            "Les accès et clefs de Kanigroula et Korriandre.",
        ],
        trap: "Un donjon lancé sans la quête d'alignement associée est un run à refaire : vérifie avant d'entrer.",
        rushHref: "/guides/rush-sylvestre",
        iconSrc: "/assets/dofus/modules/alignment.png",
        imageSrc: "/game-data/dungeons/antre-du-korriandre.webp",
        imageAlt: "Le Korriandre, à valider avec la troisième série d'alignement",
    },

    /* ── Partie 3 : Ébène, Ivoire, Ocre ───────────────────────────────────── */
    {
        id: "ebene",
        key: "ebene",
        chapterId: "primordiaux-2",
        number: 12,
        title: "Dofus Ébène",
        summary: "Les Songes Infinis, Dazak, Crocobur et les sacrifices.",
        why: "Ébène est l'un des Dofus les plus denses : Songes Infinis, zone Dazak, Crocobur, quêtes Necronyx et sacrifices à récupérer dans les donjons de Frigost 3. Groupe les sacrifices en un seul passage.",
        unlocks: "Le Dofus Ébène et les sacrifices nécessaires à la fin de la série.",
        status: "dofus",
        statusLabel: "Dofus",
        points: [
            "Prépare les Songes Infinis et la série Dazak.",
            "Garde les drops de sacrifices pour les donjons de Frigost 3.",
            "Repère Crocobur et les quêtes Necronyx avant de t'y engager.",
        ],
        prepare: [
            "Un stuff solide pour les Songes Infinis et Dazak.",
            "Les clefs et accès des donjons de Frigost 3 concernés.",
        ],
        trap: "Les sacrifices droppés hors quête ne servent à rien : fais-les quand la quête le demande.",
        rushHref: "/guides/rush-sylvestre",
        iconSrc: "/module-dofus/Dofus_Ebene.png",
        imageSrc: "/game-data/dungeons/brasserie-du-roi-dazak.webp",
        imageAlt: "Le roi Dazak, boss de la brasserie du roi Dazak",
    },
    {
        id: "align4",
        key: "align4",
        chapterId: "primordiaux-2",
        number: 13,
        title: "Alignement : dernière série de quêtes",
        summary: "Les paliers 85–100 et le passage au dernier Ordre.",
        why: "La dernière série d'alignement mène au palier 100, indispensable au Dofus Ivoire, et débloque le dernier palier d'Ordre. Certaines quêtes d'Ordre demandent plusieurs joueurs.",
        unlocks: "Le palier 100, le dernier Ordre et l'accès aux prérequis du Dofus Ivoire.",
        status: "alignement",
        statusLabel: "Alignement",
        points: [
            "Termine la série d'alignement 85–100.",
            "Prépare le passage à l'Ordre final.",
            "Anticipe les quêtes d'Ordre qui demandent plusieurs joueurs.",
        ],
        prepare: [
            "La troisième série d'alignement terminée.",
            "Des coéquipiers pour les quêtes d'Ordre à plusieurs.",
        ],
        trap: "Le palier 100 ne se rattrape pas en un jour : bloque du temps et des coéquipiers.",
        rushHref: "/guides/rush-sylvestre",
        iconSrc: "/assets/dofus/modules/alignment.png",
        imageSrc: "/game-data/dungeons/capitaine-meno.webp",
        imageAlt: "Le capitaine Meno, dernier grand stop avant le palier 100",
    },
    {
        id: "ordres",
        key: "ordres",
        chapterId: "primordiaux-2",
        number: 14,
        title: "Les quêtes d'Ordre",
        summary: "Trois Ordres par Cité, une quête par palier : 20, 40, 60, 80 et 100.",
        why: "Chaque Cité propose trois Ordres (Cœur, Œil, Esprit). Chacun donne une quête à chaque palier d'alignement ; ces quêtes comptent parmi les prérequis d'Ivoire et d'Ébène.",
        unlocks: "Les cinq quêtes de ton Ordre et une partie des prérequis du Dofus Ivoire.",
        status: "alignement",
        statusLabel: "Ordres",
        points: [
            "Choisis ton Ordre dans ta Cité : Cœur, Œil ou Esprit.",
            "Valide une quête à chaque palier : 20, 40, 60, 80 et 100.",
            "Prévois des coéquipiers pour les quêtes d'Ordre à plusieurs.",
        ],
        prepare: [
            "Ton palier d'alignement à jour pour chaque quête d'Ordre.",
            "Une guilde ou des joueurs disponibles aux paliers élevés.",
        ],
        trap: "Cinq quêtes d'Ordre exigent d'autres joueurs : ne les garde pas pour la dernière minute.",
        rushHref: "/guides/rush-sylvestre",
        iconSrc: "/ordres/bontarien/vaillant.png",
        imageSrc: "/ordres/bontarien/vaillant.png",
        imageAlt: "L'emblème du Cœur Vaillant, l'un des trois Ordres bontariens",
    },
    {
        id: "ivoire",
        key: "ivoire",
        chapterId: "primordiaux-2",
        number: 15,
        title: "Dofus Ivoire",
        summary: "Nimotopia, Sufokia, l'alignement 100 et « Une voie de cristal ».",
        why: "Ivoire récompense le travail d'alignement et les quêtes d'Ordre. Bon à savoir : à l'étape « Une voie de cristal », il suffit de parler au Pichon devant le donjon Meno — inutile de refaire le donjon.",
        unlocks: "Le Dofus Ivoire et la validation de l'alignement 100.",
        status: "dofus",
        statusLabel: "Dofus",
        points: [
            "Prépare Nimotopia et Sufokia avant de lancer la série.",
            "Valide l'alignement 100 et le dernier Ordre.",
            "À Une voie de cristal, parle au Pichon devant le donjon Meno.",
        ],
        prepare: [
            "L'alignement 100 et les quêtes d'Ordre validées.",
            "Les accès à Nimotopia et Sufokia profonde.",
        ],
        trap: "Ne refais pas le donjon Meno : le Pichon devant l'entrée suffit.",
        rushHref: "/guides/rush-sylvestre",
        iconSrc: "/module-dofus/Dofus_Ivoire.png",
        imageSrc: "/game-data/dungeons/capitaine-meno.webp",
        imageAlt: "Le capitaine Meno, boss du donjon Meno",
    },
    {
        id: "ocre",
        key: "ocre",
        chapterId: "primordiaux-2",
        number: 16,
        title: "Dofus Ocre",
        summary: "La série Ocre d'Ambre, l'Éternelle Moisson et le Kralamoure géant.",
        why: "L'Ocre s'obtient via la série Ocre d'Ambre et l'Éternelle Moisson. Elle demande des captures de boss et d'archimonstres à l'aide de pierres d'âmes, dont celles du Kralamoure géant.",
        unlocks: "Le Dofus Ocre et l'ensemble des six Dofus primordiaux.",
        status: "dofus",
        statusLabel: "Dofus",
        points: [
            "Prépare les pierres d'âmes de boss et d'archimonstres.",
            "Enchaîne les stops Damadrya et Koumiho avec les quêtes Pandala.",
            "Garde les ressources de la série pour la fin de l'Ocre d'Ambre.",
        ],
        prepare: [
            "Des pierres d'âmes et les captures de boss prêtes.",
            "Les accès aux donjons de Pandala concernés.",
        ],
        trap: "Sans captures préparées, le Kralamoure géant devient un gros blocage : prépare tes pierres d'âmes avant.",
        rushHref: "/guides/rush-sylvestre",
        iconSrc: "/module-dofus/Dofus_Ocre.png",
        imageSrc: "/game-data/dungeons/antre-du-kralamoure-g-ant.webp",
        imageAlt: "Le Kralamoure géant, boss de l'Antre du Kralamoure géant",
    },
    {
        id: "quatre_six",
        key: "quatre_six",
        chapterId: "primordiaux-2",
        number: 17,
        title: "Quatre sur six et la Fratrie des oubliés",
        summary: "Une série charnière avant les prérequis du Sylvestre.",
        why: "« Quatre sur six » et la Fratrie des oubliés font partie des prérequis du Sylvestre. Elles croisent le Fléau de Burin (Volkaragnar), qu'il vaut mieux faire au moment où la quête le demande.",
        unlocks: "Les prérequis de la série Quatre sur Six et l'accès à la suite des prérequis du Sylvestre.",
        status: "secondaire",
        statusLabel: "Série clé",
        points: [
            "Lance la série Quatre sur Six et la Fratrie des oubliés.",
            "Marque le stop devant le Fléau de Burin (Volkaragnar).",
            "Garde les quêtes de cette série pour les prérequis du Sylvestre.",
        ],
        prepare: [
            "Les prérequis d'alignement et de Dofus primordiaux en cours.",
            "Un groupe pour le Fléau de Burin.",
        ],
        trap: "Le Fléau de Burin se fait au bon moment : lancé trop tôt, il faudra y retourner.",
        rushHref: "/guides/rush-sylvestre",
        iconSrc: "/assets/dofus/modules/quest.png",
        imageSrc: "/assets/dofus/modules/quest.png",
        imageAlt: "Le carnet de quêtes : la série Quatre sur six et la Fratrie des oubliés",
    },

    /* ── Partie 4 : Les prérequis ─────────────────────────────────────────── */
    {
        id: "frigost",
        key: "frigost",
        chapterId: "prerequis",
        number: 18,
        title: "Frigost : vaccin, pêche et Mission Solution",
        summary: "Frigost 1, 2 et 3 : plusieurs séries entrecoupées qui conditionnent le Sylvestre.",
        why: "Une partie des prérequis du Dofus Sylvestre passe par Frigost : le vaccin, la pêche, Mission Solution et l'Âme de glace. Certaines quêtes ont des horaires précis.",
        unlocks: "Les prérequis Frigost, l'Âme de glace et Mission Solution.",
        status: "prerequis",
        statusLabel: "Prérequis",
        points: [
            "Prépare le vaccin et les quêtes de pêche de Frigost.",
            "Enchaîne Mission Solution et l'Âme de glace au bon moment.",
            "Surveille les fenêtres horaires demandées par certaines quêtes.",
        ],
        prepare: [
            "Les métiers de pêche et les objets de quête Frigost.",
            "De quoi revenir à Frigost à l'heure demandée.",
        ],
        trap: "Les fenêtres horaires et le vaccin bloquent la série : vérifie l'heure avant de lancer les quêtes.",
        rushHref: "/guides/rush-sylvestre",
        imageSrc: "/game-data/dungeons/donjon-du-comte-harebour.webp",
        imageAlt: "Le donjon du Comte Harebourg, à Frigost",
    },
    {
        id: "pandala",
        key: "pandala",
        chapterId: "prerequis",
        number: 19,
        title: "Pandala : Domakuro, Dorigami et le Dofus Tacheté",
        summary: "Plusieurs séries secondaires indispensables, à croiser avec l'Ocre d'Ambre.",
        why: "Pandala concentre plusieurs Dofus secondaires utiles : Domakuro, Dorigami et le Dofus Tacheté (avec le Moine Pèlerin). Les donjons de Pandala se recoupent avec l'Ocre d'Ambre.",
        unlocks: "Les Dofus Domakuro, Dorigami et Tacheté, et les prérequis Pandala du Sylvestre.",
        status: "secondaire",
        statusLabel: "Pandala",
        points: [
            "Enchaîne Domakuro et Dorigami avec les donjons Pandala.",
            "Prépare le Dofus Tacheté et le Moine Pèlerin.",
            "Attention aux réponses des Sages Wabbits pendant la série.",
        ],
        prepare: [
            "Les accès et clefs des donjons Pandala 1 et 2.",
            "Les objets de quête des séries Domakuro/Dorigami.",
        ],
        trap: "Chez les Sages Wabbits, un mauvais choix de dialogue inflige 30 minutes de blocage : lis bien les réponses.",
        rushHref: "/guides/rush-sylvestre",
        iconSrc: "/module-dofus/Dofus_Domakuro.png",
        imageSrc: "/game-data/dungeons/temple-du-dieu-kao.webp",
        imageAlt: "Le temple du dieu Kao, à Pandala",
    },
    {
        id: "silvosse_debut",
        key: "silvosse_debut",
        chapterId: "prerequis",
        number: 20,
        title: "Silvosse : la première moitié",
        summary: "L'arbre, la forêt et les mystères sylvestres : à commencer tôt, à finir à la fin.",
        why: "Les quêtes de Silvosse commencent tôt, mais ne se terminent qu'au moment du Dofus Sylvestre. Pense à t'arrêter devant le Chêne Mou et à garder les objets de quête.",
        unlocks: "La première moitié des quêtes de Silvosse et l'accès à la série finale.",
        status: "prerequis",
        statusLabel: "Prérequis",
        points: [
            "Lance les quêtes de Silvosse et marque le stop devant le Chêne Mou.",
            "Garde les quêtes de la forêt pour les étapes suivantes.",
            "Note les objets de quête à conserver pour la fin de Silvosse.",
        ],
        prepare: [
            "Les accès à Silvosse et aux donjons concernés.",
            "De quoi conserver les objets de quête utiles plus tard.",
        ],
        trap: "Ne va pas au bout de Silvosse trop tôt : la fin se joue avec Six sur Six.",
        rushHref: "/guides/rush-sylvestre",
        imageSrc: "/game-data/dungeons/clairi-re-du-ch-ne-mou.webp",
        imageAlt: "Le Chêne Mou, boss de la clairière du Chêne Mou à Silvosse",
    },
    {
        id: "elio_resonance",
        key: "elio_resonance",
        chapterId: "prerequis",
        number: 21,
        title: "Eliocalypse : Résonance et L'avenir du futur",
        summary: "Le début de la longue saga Eliocalypse.",
        why: "L'Eliocalypse est indispensable aux prérequis du Sylvestre. « Résonance » et « L'avenir du futur » en posent les bases avant les Ravagés et les quatre Cavaliers.",
        unlocks: "L'accès aux séries Eliocalypse suivantes (Ravagés, Cavaliers, Zone Guerre).",
        status: "secondaire",
        statusLabel: "Eliocalypse",
        points: [
            "Lance Résonance et L'avenir du futur dans l'ordre.",
            "Repère les quêtes qui se poursuivent dans les parties suivantes.",
            "Garde les objets de quête Eliocalypse.",
        ],
        prepare: [
            "Les prérequis de niveau et d'accès à l'Eliocalypse.",
            "De quoi suivre plusieurs séries entrelacées.",
        ],
        trap: "L'Eliocalypse s'étale sur plusieurs séries : ne la commence pas si tu ne peux pas la poursuivre.",
        rushHref: "/guides/rush-sylvestre",
        imageSrc: "/game-data/dungeons/temp-te-de-l-eliocalypse.webp",
        imageAlt: "La tempête de l'Eliocalypse, donjon de la saga Eliocalypse",
    },

    /* ── Partie 5 : Eliocalypse et Dofus Cauchemar ────────────────────────── */
    {
        id: "elio_ravages",
        key: "elio_ravages",
        chapterId: "eliocalypse",
        number: 22,
        title: "Eliocalypse : Ravagés et Dofus Cauchemar",
        summary: "Les séries Ravagés et Ravageurs, et le début du Dofus Cauchemar.",
        why: "Les séries « Ravagés » et « Ravageurs » font le pont entre l'Eliocalypse, le Dofus Cauchemar et le Dom de Pin. Attention aux totems de Maimane : ils font partie du Cauchemar.",
        unlocks: "Le Dofus Cauchemar en cours et les prérequis du Dom de Pin.",
        status: "secondaire",
        statusLabel: "Cauchemar",
        points: [
            "Enchaîne les quêtes Ravageurs et Ravagés.",
            "Lance le Dofus Cauchemar et repère le stop des totems de Maimane.",
            "Conserve les prérequis utiles au Dom de Pin.",
        ],
        prepare: [
            "Les prérequis Eliocalypse (Résonance).",
            "Un groupe et un stuff pour les donjons du Cauchemar.",
        ],
        trap: "Le Cauchemar et le Dom de Pin partagent des prérequis : sauter une série oblige à revenir en arrière.",
        rushHref: "/guides/rush-sylvestre",
        iconSrc: "/module-dofus/Dofus_Du_Cauchemar.png",
        imageSrc: "/game-data/monsters/ravageurs.webp",
        imageAlt: "Les Ravageurs, créatures de l'Eliocalypse",
    },
    {
        id: "archipel",
        key: "archipel",
        chapterId: "eliocalypse",
        number: 23,
        title: "L'Archipel de Valonia",
        summary: "Les Lances de Wukin et Wukang, et la série Ilyzaelle.",
        why: "L'Archipel de Valonia apporte les Lances de Wukin et Wukang ainsi que la série Ilyzaelle. Les drops de lances demandent plusieurs passages : groupe-les.",
        unlocks: "Les prérequis de Valonia et les drops de lances utiles à la suite.",
        status: "secondaire",
        statusLabel: "Valonia",
        points: [
            "Prépare les drops de lances Wukin et Wukang.",
            "Marque le stop Ilyzaelle avant de poursuivre la série.",
            "Garde les objets de quête Valonia jusqu'à la fin.",
        ],
        prepare: [
            "Les accès à l'Archipel de Valonia.",
            "Un stuff et un groupe pour Ilyzaelle.",
        ],
        trap: "Les lances demandent plusieurs drops : prépare-les avant de lancer la série finale.",
        rushHref: "/guides/rush-sylvestre",
        imageSrc: "/game-data/dungeons/belv-d-re-d-ilyzaelle.webp",
        imageAlt: "Le belvédère d'Ilyzaelle, dans l'Archipel de Valonia",
    },
    {
        id: "elio_cavaliers",
        key: "elio_cavaliers",
        chapterId: "eliocalypse",
        number: 24,
        title: "Eliocalypse : les quatre Cavaliers",
        summary: "Servitude, Misère, Corruption et Guerre : 17 quêtes à enchaîner.",
        why: "Les quatre Cavaliers de l'Eliocalypse forment une série dense de 17 quêtes. Les enchaîner d'un bloc évite de multiplier les allers-retours et prépare la Zone Guerre.",
        unlocks: "La Zone Guerre de l'Eliocalypse et la fin du Dofus Cauchemar.",
        status: "secondaire",
        statusLabel: "Eliocalypse",
        points: [
            "Enchaîne les séries Servitude, Misère, Corruption et Guerre.",
            "Prépare les donjons et combats demandés par chaque Cavalier.",
            "Garde les quêtes de la Zone Guerre pour la suite immédiate.",
        ],
        prepare: [
            "Les prérequis Eliocalypse en cours.",
            "Un groupe fiable pour les combats de Cavaliers.",
        ],
        trap: "Les quatre Cavaliers se jouent d'un bloc : les fragmenter multiplie les trajets.",
        rushHref: "/guides/rush-sylvestre",
        imageSrc: "/game-data/legendary/treinte-de-servitude.webp",
        imageAlt: "La Servitude, l'un des quatre Cavaliers de l'Eliocalypse",
    },
    {
        id: "elio_guerre",
        key: "elio_guerre",
        chapterId: "eliocalypse",
        number: 25,
        title: "Eliocalypse : Zone Guerre et fin du Cauchemar",
        summary: "La Zone Guerre referme l'Eliocalypse et le Dofus Cauchemar.",
        why: "La Zone Guerre termine la série des Cavaliers et referme le Dofus Cauchemar. C'est le dernier grand prérequis avant les quêtes finales de Silvosse.",
        unlocks: "Le Dofus Cauchemar validé et l'accès aux derniers prérequis du Sylvestre.",
        status: "secondaire",
        statusLabel: "Cauchemar",
        points: [
            "Termine la Zone Guerre de l'Eliocalypse.",
            "Valide la fin du Dofus Cauchemar.",
            "Vérifie que les prérequis de Six sur Six sont bien réunis.",
        ],
        prepare: [
            "Les quatre Cavaliers et les Ravagés terminés.",
            "Un stuff et un groupe pour les derniers combats.",
        ],
        trap: "Le Pixel Perpétuel peut bloquer : lance « Chaque chose en son temps » dès qu'une anomalie temporelle s'ouvre.",
        rushHref: "/guides/rush-sylvestre",
        iconSrc: "/module-dofus/Dofus_Du_Cauchemar.png",
        imageSrc: "/game-data/dungeons/gardiens-des-anomalies.webp",
        imageAlt: "Les gardiens des anomalies, au cœur de la Zone Guerre",
    },

    /* ── Partie 6 : Le Dofus Sylvestre ────────────────────────────────────── */
    {
        id: "six_six",
        key: "six_six",
        chapterId: "sylvestre",
        number: 26,
        title: "Six sur Six et le Dom de Pin",
        summary: "Les derniers prérequis avant le Sylvestre, dont le Dom de Pin.",
        why: "« Six sur Six » rassemble les derniers prérequis avant le Dofus Sylvestre, Dom de Pin compris. Piège connu : « Le silence est d'Aure » ne doit pas être lancée avant « L'avis de la mort ».",
        unlocks: "Le Dom de Pin et les quêtes finales de Silvosse.",
        status: "prerequis",
        statusLabel: "Prérequis",
        points: [
            "Valide les quêtes Six sur Six et le Dom de Pin.",
            "NE LANCE PAS « Le silence est d'Aure » avant « L'avis de la mort ».",
            "Vérifie que les quêtes finales de Silvosse sont prêtes.",
        ],
        prepare: [
            "Les Dofus et séries demandés par Six sur Six.",
            "La série « D'un monde à l'autre » validée.",
        ],
        trap: "Lancer « Le silence est d'Aure » avant « L'avis de la mort » fait disparaître Rathrosk et bloque la suite.",
        rushHref: "/guides/rush-sylvestre",
        imageSrc: "/module-dofus/Dom_De_Pin.png",
        imageAlt: "Le Dom de Pin, dernier grand prérequis avant le Dofus Sylvestre",
    },
    {
        id: "sylvestre",
        key: "sylvestre",
        chapterId: "sylvestre",
        number: 27,
        title: "Le Dofus Sylvestre : l'Apogée",
        summary: "Les dernières quêtes de Silvosse et la récompense finale.",
        why: "Le Dofus Sylvestre est la récompense de l'Apogée, après Six sur Six et la fin des quêtes de Silvosse. Avant de lancer la fin, vérifie que les six primordiaux, le Cauchemar, le Dom de Pin et un Dofus Argenté en objet sont réunis.",
        unlocks: "Le Dofus Sylvestre rejoint ton inventaire.",
        status: "final",
        statusLabel: "Final",
        points: [
            "Termine les quêtes finales de Silvosse (Le secret des Dofus Prologue).",
            "Vérifie que tu possèdes le Dofus Argenté en objet.",
            "Valide l'Apogée et récupère le Dofus Sylvestre.",
        ],
        prepare: [
            "Les six Dofus primordiaux, le Dofus Cauchemar et le Dom de Pin.",
            "Le Dofus Argenté en objet (pas nécessairement ses quêtes).",
        ],
        trap: "Le Dofus Argenté est requis en objet : inutile de faire ses 58 quêtes si tu peux l'obtenir autrement.",
        rushHref: "/guides/rush-sylvestre",
        iconSrc: "/module-dofus/Dofus_Sylvestre.png",
        imageSrc: "/module-dofus/Dofus_Sylvestre.png",
        imageAlt: "Le Dofus Sylvestre, récompense de l'Apogée",
    },
    {
        id: "apres_sylvestre",
        key: "apres_sylvestre",
        chapterId: "sylvestre",
        number: 28,
        title: "Après le Sylvestre : le Dofus de la Source",
        summary: "La 3.8 « L'Éveil des Bellaphones » ouvre La Source et son Dofus, dont l'évolution annoncée passera par le Sylvestre.",
        why: "Le Dofus Sylvestre n'est pas un cul-de-sac. La mise à jour 3.8 du 8 décembre 2026 a ouvert La Source et le Dofus de la Source : sa première version s'obtient avec le succès « Le héraut des siècles » (9 quêtes, 6 donjons en mode Aventure). Ankama a annoncé qu'une version améliorée arriverait dans une prochaine mise à jour, et qu'il faudrait pour cela avoir terminé les quêtes du Dofus Sylvestre.",
        unlocks: "La première version du Dofus de la Source, et l'accès à son évolution future réservée aux détenteurs du Sylvestre.",
        status: "final",
        statusLabel: "Après",
        points: [
            "Termine « Le héraut des siècles » : 9 quêtes et 6 donjons en mode Aventure.",
            "Équipe le Dofus de la Source (niveau 40) : +5 % d'expérience et 30 % de résistances sous 50 % de vie.",
            "Garde ton Dofus Sylvestre : la version améliorée du Dofus de la Source passera par ses quêtes.",
        ],
        prepare: [
            "Le Dofus Sylvestre obtenu et conservé dans l'inventaire.",
            "Un personnage prêt à explorer La Source : le mode Aventure s'adapte à ton niveau.",
        ],
        trap: "Ne te sépare pas de ton Dofus Sylvestre : la version améliorée du Dofus de la Source, annoncée pour une prochaine mise à jour, exigera d'avoir fini ses quêtes.",
        rushHref: "/guides/rush-sylvestre",
        iconSrc: "/module-dofus/Dofus_Source.png",
        imageSrc: "/module-dofus/Dofus_Source.png",
        imageAlt: "Le Dofus de la Source, la suite du Dofus Sylvestre en 3.8",
    },
];

export function getSylvestreStepsForChapter(chapterId: string): readonly SylvestreStep[] {
    return SYLVESTRE_STEPS.filter((step) => step.chapterId === chapterId);
}

export function getSylvestreChapter(chapterId: string): SylvestreChapter | undefined {
    return SYLVESTRE_CHAPTERS.find((chapter) => chapter.id === chapterId);
}

/* ── Tous les Dofus du guide ────────────────────────────────────────────────── */

export type SylvestreDofusRole = "Primordial" | "Secondaire" | "Objet" | "Final" | "Facultatif";

export interface SylvestreDofusEntry {
    id: string;
    name: string;
    role: SylvestreDofusRole;
    note: string;
    iconSrc: string;
}

export const SYLVESTRE_DOFUS_GALLERY: readonly SylvestreDofusEntry[] = [
    {
        id: "emeraude",
        name: "Dofus Émeraude",
        role: "Primordial",
        note: "Bandits de Cania, captures de boss et donjons communs.",
        iconSrc: "/module-dofus/Dofus_Emeraude.png",
    },
    {
        id: "pourpre",
        name: "Dofus Pourpre",
        role: "Primordial",
        note: "Tablettes de Totankama, Labyrinthe du Minotoror et Dragon Cochon.",
        iconSrc: "/module-dofus/Dofus_Pourpre.png",
    },
    {
        id: "turquoise",
        name: "Dofus Turquoise",
        role: "Primordial",
        note: "Donjons scorés et boss, à mener en parallèle de l'alignement.",
        iconSrc: "/module-dofus/Dofus_Turquoise.png",
    },
    {
        id: "ebene",
        name: "Dofus Ébène",
        role: "Primordial",
        note: "Songes Infinis, Dazak, Crocobur et sacrifices.",
        iconSrc: "/module-dofus/Dofus_Ebene.png",
    },
    {
        id: "ivoire",
        name: "Dofus Ivoire",
        role: "Primordial",
        note: "Alignement 100, quêtes d'Ordre et Pichon devant le donjon Meno.",
        iconSrc: "/module-dofus/Dofus_Ivoire.png",
    },
    {
        id: "ocre",
        name: "Dofus Ocre",
        role: "Primordial",
        note: "Ocre d'Ambre, Éternelle Moisson et Kralamoure géant.",
        iconSrc: "/module-dofus/Dofus_Ocre.png",
    },
    {
        id: "cauchemar",
        name: "Dofus Cauchemar",
        role: "Secondaire",
        note: "Nécessaire au Sylvestre : sa série croise l'Eliocalypse et le Dom de Pin.",
        iconSrc: "/module-dofus/Dofus_Du_Cauchemar.png",
    },
    {
        id: "domakuro",
        name: "Dofus Domakuro",
        role: "Secondaire",
        note: "Pandala : série Domakuro, croisée avec l'Ocre d'Ambre.",
        iconSrc: "/module-dofus/Dofus_Domakuro.png",
    },
    {
        id: "dorigami",
        name: "Dofus Dorigami",
        role: "Secondaire",
        note: "Pandala : série Dorigami, à suivre avec Domakuro.",
        iconSrc: "/module-dofus/Dofus_Dorigami.png",
    },
    {
        id: "tachete",
        name: "Dofus Tacheté",
        role: "Secondaire",
        note: "Pandala : Dofus Tacheté et Moine Pèlerin ; attention aux Sages Wabbits.",
        iconSrc: "/module-dofus/Dofus_Tachete.png",
    },
    {
        id: "argente",
        name: "Dofus Argenté",
        role: "Objet",
        note: "Requis comme objet seulement (échangeable après 124 jours) : ses 58 quêtes sont facultatives.",
        iconSrc: "/module-dofus/Dofus_Argente.png",
    },
    {
        id: "veilleur",
        name: "Dofus des Veilleurs",
        role: "Facultatif",
        note: "Pas nécessaire en entier : seule la série « D'un monde à l'autre » (trois quêtes) sert via le Dom de Pin.",
        iconSrc: "/module-dofus/Dofus_Veilleur.png",
    },
    {
        id: "sylvestre",
        name: "Dofus Sylvestre",
        role: "Final",
        note: "Le but du guide : récompense de l'Apogée après Six sur Six et Silvosse.",
        iconSrc: "/module-dofus/Dofus_Sylvestre.png",
    },
    {
        id: "source",
        name: "Dofus de la Source",
        role: "Final",
        note: "La suite (3.8) : récompense du succès « Le héraut des siècles » ; son évolution passera par le Sylvestre.",
        iconSrc: "/module-dofus/Dofus_Source.png",
    },
];

/* ── Comprendre : 3 niveaux, pièges, gain de temps ─────────────────────────── */

export interface SylvestreChainItem {
    label: string;
    detail: string;
    iconSrc?: string;
}

export interface SylvestreChainLayer {
    id: string;
    step: string;
    title: string;
    explanation: string;
    items: readonly SylvestreChainItem[];
}

export const SYLVESTRE_CHAIN_LAYERS: readonly SylvestreChainLayer[] = [
    {
        id: "primordiaux",
        step: "Niveau 1",
        title: "Les 6 Dofus primordiaux",
        explanation:
            "Ils forment le socle. Chacun a sa série de quêtes et ses donjons ; les mener en parallèle évite de refaire deux fois le même donjon.",
        items: SYLVESTRE_DOFUS_GALLERY.filter((dofus) => dofus.role === "Primordial").map((dofus) => ({
            label: dofus.name,
            detail: dofus.note,
            iconSrc: dofus.iconSrc,
        })),
    },
    {
        id: "verrous",
        step: "Niveau 2",
        title: "Les séries qui conditionnent l'accès au Sylvestre",
        explanation:
            "Entre les primordiaux et le final, plusieurs séries conditionnent l'accès au Dofus Sylvestre. Les oublier, c'est se retrouver bloqué au dernier moment.",
        items: [
            {
                label: "Dom de Pin",
                detail: "Exige la série « D'un monde à l'autre » (trois quêtes) ainsi que les séries Ravageurs et Ravagés.",
                iconSrc: "/module-dofus/Dom_De_Pin.png",
            },
            {
                label: "Dofus Cauchemar",
                detail: "Sa série croise l'Eliocalypse et les prérequis du Dom de Pin.",
                iconSrc: "/module-dofus/Dofus_Du_Cauchemar.png",
            },
            {
                label: "Eliocalypse",
                detail: "Résonance, L'avenir du futur, les Ravagés et les quatre Cavaliers : à suivre dans l'ordre.",
                iconSrc: "/game-data/dungeons/temp-te-de-l-eliocalypse.webp",
            },
            {
                label: "Alignement et Ordres",
                detail: "Bonta ou Brâkmar, paliers 20/40/60/80/100 ; cinq quêtes d'Ordre se jouent à plusieurs.",
                iconSrc: "/assets/dofus/modules/alignment.png",
            },
            {
                label: "Dofus Argenté (objet)",
                detail: "Requis comme objet, pas via ses 58 quêtes ; échangeable après 124 jours.",
                iconSrc: "/module-dofus/Dofus_Argente.png",
            },
        ],
    },
    {
        id: "final",
        step: "Niveau 3",
        title: "Le déclencheur final",
        explanation:
            "Une fois tous les prérequis réunis, les dernières quêtes de Silvosse et Six sur Six mènent à l'Apogée et au Dofus Sylvestre.",
        items: [
            {
                label: "Silvosse et Six sur Six",
                detail: "Les dernières quêtes de Silvosse et le Dom de Pin condensent les ultimes prérequis.",
                iconSrc: "/game-data/dungeons/clairi-re-du-ch-ne-mou.webp",
            },
            {
                label: "Dofus Sylvestre",
                detail: "La récompense de l'Apogée : le point d'arrivée du guide.",
                iconSrc: "/module-dofus/Dofus_Sylvestre.png",
            },
        ],
    },
];

export interface SylvestreTrap {
    id: string;
    title: string;
    consequence: string;
    avoid: string;
    iconSrc: string;
}

export const SYLVESTRE_TRAPS: readonly SylvestreTrap[] = [
    {
        id: "pixel",
        title: "Le Pixel Perpétuel",
        consequence:
            "Une anomalie temporelle ouvre un créneau limité. Sans « Chaque chose en son temps » lancée à temps, le Dofus Cauchemar peut rester bloqué.",
        avoid: "Surveille les ouvertures d'anomalies temporelles et lance la quête dès que possible, sans attendre.",
        iconSrc: "/assets/dofus/modules/hourglass.png",
    },
    {
        id: "silence",
        title: "« Le silence est d'Aure » — le piège de Rathrosk",
        consequence:
            "Si tu lances « Le silence est d'Aure » avant « L'avis de la mort », Rathrosk disparaît et la suite se bloque. La série « Le pays des Vermeils » (25 quêtes) ne sert qu'à cette quête : elle est inutile pour le Sylvestre.",
        avoid: "Ne la lance pas avant « L'avis de la mort » ; pour le Sylvestre, tu peux l'ignorer complètement.",
        iconSrc: "/assets/dofus/game-icons/parchment.png",
    },
    {
        id: "meno",
        title: "Le Pichon devant le donjon Meno",
        consequence:
            "À l'étape « Une voie de cristal » du Dofus Ivoire, refaire le donjon Meno est inutile et te coûte du temps.",
        avoid: "Parle simplement au Pichon posté devant l'entrée du donjon.",
        iconSrc: "/assets/dofus/modules/world_map.png",
    },
    {
        id: "wabbits",
        title: "Le dialogue des Sages Wabbits",
        consequence:
            "À l'étape du Dofus Tacheté, un mauvais choix de dialogue déclenche 30 minutes de blocage forcé.",
        avoid: "Lis chaque réponse avant de valider : la mauvaise option t'immobilise 30 minutes.",
        iconSrc: "/assets/dofus/game-icons/crossed-swords.png",
    },
];

export interface SylvestreTimeSaver {
    id: string;
    title: string;
    myth: string;
    reality: string;
    gain: string;
    iconSrc: string;
}

export const SYLVESTRE_TIME_SAVERS: readonly SylvestreTimeSaver[] = [
    {
        id: "argente",
        title: "Le Dofus Argenté",
        myth: "Il faut faire ses 58 quêtes pour obtenir le Sylvestre.",
        reality:
            "Seul l'objet est requis : il s'échange après 124 jours. Ses quêtes ne sont obligatoires que si tu ne le possèdes pas.",
        gain: "58 quêtes évitées",
        iconSrc: "/module-dofus/Dofus_Argente.png",
    },
    {
        id: "veilleurs",
        title: "Le Dofus des Veilleurs",
        myth: "Il faut refaire tout le Dofus des Veilleurs.",
        reality:
            "Seule la série « D'un monde à l'autre » (trois quêtes) reste requise, via le Dom de Pin.",
        gain: "Le reste est facultatif",
        iconSrc: "/module-dofus/Dofus_Veilleur.png",
    },
    {
        id: "vermeils",
        title: "Le pays des Vermeils",
        myth: "La série « Le pays des Vermeils » (25 quêtes) ferait partie des prérequis.",
        reality:
            "Elle ne sert qu'à « Le silence est d'Aure », qui est inutile pour le Sylvestre. La faire ne fait pas avancer le Dofus.",
        gain: "25 quêtes à ignorer",
        iconSrc: "/assets/dofus/game-icons/parchment.png",
    },
];

/* ── Alignement : Bonta / Brâkmar et les 6 Ordres ───────────────────────────── */

export type SylvestreCityId = "bonta" | "brakmar";

export interface SylvestreOrder {
    id: string;
    name: string;
    city: SylvestreCityId;
    focus: string;
    note: string;
    iconSrc: string;
}

export interface SylvestreAlignmentStage {
    step: string;
    range: string;
    detail: string;
    iconSrc: string;
}

export interface SylvestreAlignmentCity {
    id: SylvestreCityId;
    name: string;
    tagline: string;
    series: string;
    tone: string;
}

export const SYLVESTRE_ALIGNMENT_CITIES: readonly SylvestreAlignmentCity[] = [
    {
        id: "bonta",
        name: "Bonta",
        tagline: "Ordre, loi et protection",
        series: "Série de 100 quêtes d'alignement",
        tone: "La voie de la lumière et de la justice.",
    },
    {
        id: "brakmar",
        name: "Brâkmar",
        tagline: "Puissance, ruse et domination",
        series: "Série de 102 quêtes d'alignement",
        tone: "La voie de l'ombre et de la force.",
    },
];

export const SYLVESTRE_ALIGNMENT_STAGES: readonly SylvestreAlignmentStage[] = [
    {
        step: "1/4",
        range: "Entraînement avec Tarche",
        detail: "Quête de classe et premiers combats de Cité : le point de départ de la série.",
        iconSrc: "/assets/dofus/modules/alignment.png",
    },
    {
        step: "2/4",
        range: "Paliers 33–65",
        detail: "La série s'installe et croise les premiers Dofus primordiaux.",
        iconSrc: "/game-data/dungeons/kanigroula.webp",
    },
    {
        step: "3/4",
        range: "Paliers 65–85",
        detail: "La voyageuse imprudente, les Ordres 4 et les donjons Kanigroula/Korriandre.",
        iconSrc: "/game-data/dungeons/antre-du-korriandre.webp",
    },
    {
        step: "4/4",
        range: "Paliers 85–100",
        detail: "Dernière ligne droite avant Ivoire, l'Ordre 5 et les quêtes à plusieurs.",
        iconSrc: "/game-data/dungeons/capitaine-meno.webp",
    },
];

export const SYLVESTRE_ORDERS: readonly SylvestreOrder[] = [
    {
        id: "coeur-vaillant",
        name: "Cœur Vaillant",
        city: "bonta",
        focus: "Combat et protection",
        note: "5 paliers ; le palier 100 fait partie des quêtes à plusieurs.",
        iconSrc: "/ordres/bontarien/vaillant.png",
    },
    {
        id: "oeil-attentif",
        name: "Œil Attentif",
        city: "bonta",
        focus: "Enquête et observation",
        note: "5 paliers ; le palier 100 fait partie des quêtes à plusieurs.",
        iconSrc: "/ordres/bontarien/attentif.png",
    },
    {
        id: "esprit-salvateur",
        name: "Esprit Salvateur",
        city: "bonta",
        focus: "Soutien et soin",
        note: "5 paliers ; le palier 100 fait partie des quêtes à plusieurs.",
        iconSrc: "/ordres/bontarien/salvateur.png",
    },
    {
        id: "coeur-saignant",
        name: "Cœur Saignant",
        city: "brakmar",
        focus: "Combat et destruction",
        note: "5 paliers ; le palier 100 fait partie des quêtes à plusieurs.",
        iconSrc: "/ordres/brakmarien/saignant.png",
    },
    {
        id: "oeil-putride",
        name: "Œil Putride",
        city: "brakmar",
        focus: "Enquête et corruption",
        note: "5 paliers ; le palier 100 fait partie des quêtes à plusieurs.",
        iconSrc: "/ordres/brakmarien/putride.png",
    },
    {
        id: "esprit-malsain",
        name: "Esprit Malsain",
        city: "brakmar",
        focus: "Soutien et malédiction",
        note: "5 paliers ; pas de quête à plusieurs signalée.",
        iconSrc: "/ordres/brakmarien/malsain.png",
    },
];

export const SYLVESTRE_ALIGNMENT_ORDERS = ["20", "40", "60", "80", "100"] as const;
