// =============================================================================
// DOFUS GAME DATA - Centralized Assets for Profile Module
// =============================================================================

import { DOFUS_UNITY_SERVERS } from "@/lib/presentation-constants";

// -----------------------------------------------------------------------------
// CLASSES
// -----------------------------------------------------------------------------
export interface DofusClass {
    id: string;
    name: string;
    icon: string;
    color: string;
    /** breedId client (Dofus Unity) — l'icône `/assets/dofus/classes/<breed>.png` le porte déjà. */
    breed: number;
    /**
     * Ordre **Dofusbook** (1-19, Forgelance = 19) : c'est la numérotation des builds
     * (`dofusBookLinks.classId`) et des grimoires (`ClassSpellbook.classId`). Elle diffère
     * du `breed` DofusDB pour Forgelance (20) et Bellaphone (21).
     */
    dofusbookId: number;
    /**
     * Classe déjà servie par DofusDB **bêta** mais pas encore par la prod : elle reste
     * jouable/selectionnable côté SigilOS (demande du 26/11/2026) mais sa source de
     * vérité est la bêta jusqu'à la sortie officielle.
     */
    preview?: boolean;
    /**
     * DofusDB ne sert pas encore les têtes `SmallHead_<breed*10+gender>.png` : la carte
     * tactique retombe sur l'icône de classe au lieu d'une image cassée.
     */
    headFallback?: boolean;
}

export const DOFUS_CLASSES = [
    { id: "cra", name: "Cra", icon: "/assets/dofus/classes/9.png", color: "#4ade80", breed: 9, dofusbookId: 9 },
    { id: "ecaflip", name: "Ecaflip", icon: "/assets/dofus/classes/6.png", color: "#ec4899", breed: 6, dofusbookId: 6 },
    { id: "eliotrope", name: "Eliotrope", icon: "/assets/dofus/classes/16.png", color: "#3b82f6", breed: 16, dofusbookId: 16 },
    { id: "eniripsa", name: "Eniripsa", icon: "/assets/dofus/classes/7.png", color: "#f472b6", breed: 7, dofusbookId: 7 },
    { id: "enutrof", name: "Enutrof", icon: "/assets/dofus/classes/3.png", color: "#f59e0b", breed: 3, dofusbookId: 3 },
    { id: "feca", name: "Féca", icon: "/assets/dofus/classes/1.png", color: "#60a5fa", breed: 1, dofusbookId: 1 },
    { id: "forgelance", name: "Forgelance", icon: "/assets/dofus/classes/20.png", color: "#fcd34d", breed: 20, dofusbookId: 19 },
    { id: "huppermage", name: "Huppermage", icon: "/assets/dofus/classes/17.png", color: "#8b5cf6", breed: 17, dofusbookId: 17 },
    { id: "iop", name: "Iop", icon: "/assets/dofus/classes/8.png", color: "#ef4444", breed: 8, dofusbookId: 8 },
    { id: "osamodas", name: "Osamodas", icon: "/assets/dofus/classes/2.png", color: "#ef4444", breed: 2, dofusbookId: 2 },
    { id: "ouginak", name: "Ouginak", icon: "/assets/dofus/classes/18.png", color: "#f59e0b", breed: 18, dofusbookId: 18 },
    { id: "pandawa", name: "Pandawa", icon: "/assets/dofus/classes/12.png", color: "#16a34a", breed: 12, dofusbookId: 12 },
    { id: "roublard", name: "Roublard", icon: "/assets/dofus/classes/13.png", color: "#f97316", breed: 13, dofusbookId: 13 },
    { id: "sacrieur", name: "Sacrieur", icon: "/assets/dofus/classes/11.png", color: "#dc2626", breed: 11, dofusbookId: 11 },
    { id: "sadida", name: "Sadida", icon: "/assets/dofus/classes/10.png", color: "#22c55e", breed: 10, dofusbookId: 10 },
    { id: "sram", name: "Sram", icon: "/assets/dofus/classes/4.png", color: "#a855f7", breed: 4, dofusbookId: 4 },
    { id: "steamer", name: "Steamer", icon: "/assets/dofus/classes/15.png", color: "#06b6d4", breed: 15, dofusbookId: 15 },
    { id: "xelor", name: "Xélor", icon: "/assets/dofus/classes/5.png", color: "#6366f1", breed: 5, dofusbookId: 5 },
    { id: "zobal", name: "Zobal", icon: "/assets/dofus/classes/14.png", color: "#ef4444", breed: 14, dofusbookId: 14 },
    // ⚠️ Ajoutée EN FIN : `DOFUS_CLASSES[0]` sert de défaut dans `RushConditionsEditor`
    // et `alt-pseudos` (Cra). Une insertion alphabétique changerait ce défaut en silence.
    { id: "bellaphone", name: "Bellaphone", icon: "/assets/dofus/classes/21.png", color: "#2dd4bf", breed: 21, dofusbookId: 20, preview: true, headFallback: true },
] as const;

export type DofusClassId = typeof DOFUS_CLASSES[number]["id"];

export function getClass(id: string) {
    // ⚠️ `UserProfile.classe` porte souvent un **libellé du ladder** (« Feca », « FECA », « Féca »)
    // là où l'affichage attend un id. La comparaison d'origine était insensible à la casse sur le
    // *nom* — qui contient un accent — donc `getClass("Feca")` renvoyait `undefined` : la carte
    // « Identité de combat » déclarait alors « Profil non configuré » alors que pseudo ET classe
    // existaient en base (mesure du 30/10/2026 : `Feca` pour un membre, `FECA` pour un autre).
    // On passe par le résolveur unique (accents + casse + espaces), déjà utilisé par le guide.
    const resolved = resolveDofusClassId(id);
    return resolved ? DOFUS_CLASSES.find((c) => c.id === resolved) : undefined;
}

/** Classe par `breed` DofusDB/Dofus Unity (Forgelance 20, Bellaphone 21). */
export function getDofusClassByBreed(breed: number): (typeof DOFUS_CLASSES)[number] | undefined {
    return DOFUS_CLASSES.find((c) => c.breed === breed);
}

/** Classe par ordre Dofusbook (Forgelance 19, Bellaphone 20) — builds et grimoires. */
export function getDofusClassByDofusbookId(
    dofusbookId: number,
): (typeof DOFUS_CLASSES)[number] | undefined {
    return DOFUS_CLASSES.find((c) => c.dofusbookId === dofusbookId);
}

/** Icône d'une classe depuis son id Dofusbook (null si inconnu). */
export function dofusClassIconForDofusbookId(dofusbookId: number): string | null {
    return getDofusClassByDofusbookId(dofusbookId)?.icon ?? null;
}

/** Genre d'un visuel de classe du jeu : 0 = masculin, 1 = féminin. */
export type DofusClassGender = 0 | 1;

/**
 * Portrait HD réel d'une classe, siphonné du client
 * (`Picto/UI/class_assets_*.bundle` : `Head_<breedId * 10 + gender>.png`).
 * Source unique pour les pions tactiques — jamais d'URL écrite à la main.
 */
export function dofusClassHead(breedId: number, gender: DofusClassGender = 0): string {
    const breed = Number.isFinite(breedId) ? Math.floor(Math.abs(breedId)) : 0;
    // Bellaphone : DofusDB bêta déclare `SmallHead_210/211` mais les sert en 404
    // (mesuré le 26/11/2026). On retombe sur l'icône de classe plutôt qu'une image cassée.
    const cls = getDofusClassByBreed(breed);
    if (cls && "headFallback" in cls && cls.headFallback) return cls.icon;
    const headId = breed * 10 + (gender === 1 ? 1 : 0);
    return `/assets/dofus/classes/heads/Head_${headId}.png`;
}

// -----------------------------------------------------------------------------
// RÈGLES DE CLASSE (pures — partagées serveur ET client)
// -----------------------------------------------------------------------------
// La règle vit ici parce que les composants **clients** (calendrier, inscriptions)
// ne peuvent pas importer un module `src/server/*` : une seule source, donc, pour
// les embeds Discord et l'interface du site.

/** Normalise une classe pour comparaison (« Féca » = « feca » = « FECA »). */
export function normalizeDofusClass(value: string | null | undefined): string {
    return (value || "")
        .trim()
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "");
}

/** Valeur non vide et nettoyée, sinon `null` (jamais une chaîne d'espaces). */
function nonEmptyClass(value: string | null | undefined): string | null {
    return typeof value === "string" && value.trim() ? value.trim() : null;
}

/** Libellé canonique d'une classe (id `cra` ou nom `Cra`), `null` si inconnue. */
export function matchDofusClass(value: string | null | undefined): string | null {
    const n = normalizeDofusClass(value);
    if (!n) return null;
    return DOFUS_CLASSES.find((c) => c.id === n || normalizeDofusClass(c.name) === n)?.name ?? null;
}

/**
 * **Id** de classe à partir d'un id **ou** d'un libellé (`feca`, `Féca`, `FECA`), `null` si
 * inconnue.
 *
 * Pourquoi : `UserProfile.classe` stocke un **libellé** (« Féca », « sram » — mesuré en base
 * le 27/10/2026) alors que `GuideSequence.classReq` et la route du guide comparent des **ids**
 * (`feca`). Comparer les deux tels quels masquerait toutes les quêtes de classe (la route est
 * fail-closed sur une valeur inconnue).
 */
export function resolveDofusClassId(value: string | null | undefined): string | null {
    const n = normalizeDofusClass(value);
    if (!n) return null;
    return DOFUS_CLASSES.find((c) => c.id === n || normalizeDofusClass(c.name) === n)?.id ?? null;
}

/**
 * Classe **effective** d'un inscrit : celle choisie pour l'inscription, sinon celle du
 * profil Dofus du membre, sinon `null` (« Sans classe » au regroupement).
 *
 * Constat beta : les embeds Songes/DJ faisaient déjà ce repli, pas le calendrier — un
 * inscrit sans classe choisie apparaissait « Sans classe » alors que son profil la
 * connaissait. Une valeur inconnue du référentiel est rendue telle quelle (jamais perdue).
 */
export function resolveEffectiveClass(
    stored: string | null | undefined,
    profile: string | null | undefined
): string | null {
    const chosen = matchDofusClass(stored) ?? nonEmptyClass(stored);
    if (chosen) return chosen;
    return matchDofusClass(profile) ?? nonEmptyClass(profile);
}

// -----------------------------------------------------------------------------
// SERVEURS Dofus Unity
// -----------------------------------------------------------------------------
// Vignettes des 13 serveurs officiels (`public/assets/dofus/servers/*.webp`).
// Miroir du pattern classes : jamais d'URL écrite à la main, toujours passer
// par `getDofusServerImage()` (retourne `null` si inconnu → fallback icône).
export const DOFUS_SERVER_IMAGE_BASE = "/assets/dofus/servers";

/** "Hell Mina" → "hell-mina", "Tal Kasha" → "tal-kasha" (noms de fichiers). */
export function dofusServerSlug(name: string): string {
    return name
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[\s_]+/g, "-");
}

/**
 * Résout la vignette d'un serveur Dofus Unity depuis son nom ("Draconiros")
 * ou son id ("295" / 295). Retourne `null` pour un nom inconnu (serveur
 * Metamob non-Unity, Temporis, futur serveur…) : l'appelant affiche alors
 * son fallback (icône `Server`, texte seul).
 */
export function getDofusServerImage(nameOrId: string | number | null | undefined): string | null {
    if (nameOrId === null || nameOrId === undefined) return null;
    const key = String(nameOrId).trim().toLowerCase();
    if (!key) return null;
    let resolvedName: string | null = null;
    for (const group of Object.values(DOFUS_UNITY_SERVERS)) {
        const found = (group as ReadonlyArray<{ name: string; id: number }>).find(
            (s) => String(s.id) === key || s.name.toLowerCase() === key
        );
        if (found) {
            resolvedName = found.name;
            break;
        }
    }
    if (!resolvedName) return null;
    return `${DOFUS_SERVER_IMAGE_BASE}/${dofusServerSlug(resolvedName)}.webp`;
}

export const JOB_CATEGORIES = {
    RECOLTE: "Récolte",
    ARTISANAT: "Artisanat",
    FORGEMAGIE: "Forgemagie",
    ELEVAGE: "Élevage",
} as const;

export const DOFUS_JOBS = {
    [JOB_CATEGORIES.RECOLTE]: [
        { id: "alchimiste", name: "Alchimiste", icon: "/assets/dofus/jobs/alchimiste.png" },
        { id: "bucheron", name: "Bûcheron", icon: "/assets/dofus/jobs/bucheron.png" },
        { id: "chasseur", name: "Chasseur", icon: "/assets/dofus/jobs/chasseur.png" },
        { id: "mineur", name: "Mineur", icon: "/assets/dofus/jobs/mineur.png" },
        { id: "paysan", name: "Paysan", icon: "/assets/dofus/jobs/paysan.png" },
        { id: "pecheur", name: "Pêcheur", icon: "/assets/dofus/jobs/pecheur.png" },
    ],
    [JOB_CATEGORIES.ARTISANAT]: [
        { id: "bijoutier", name: "Bijoutier", icon: "/assets/dofus/jobs/bijoutier.png" },
        { id: "bricoleur", name: "Bricoleur", icon: "/assets/dofus/jobs/bricoleur.png" },
        { id: "cordonnier", name: "Cordonnier", icon: "/assets/dofus/jobs/cordonnier.png" },
        { id: "faconneur", name: "Façonneur", icon: "/assets/dofus/jobs/faconneur.png" },
        { id: "forgeron", name: "Forgeron", icon: "/assets/dofus/jobs/forgeron.png" },
        { id: "sculpteur", name: "Sculpteur", icon: "/assets/dofus/jobs/sculpteur.png" },
        { id: "tailleur", name: "Tailleur", icon: "/assets/dofus/jobs/tailleur.png" },
    ],
    [JOB_CATEGORIES.FORGEMAGIE]: [
        { id: "cordomage", name: "Cordomage", icon: "/assets/dofus/jobs/cordomage.png" },
        { id: "costumage", name: "Costumage", icon: "/assets/dofus/jobs/costumage.png" },
        { id: "forgemage", name: "Forgemage", icon: "/assets/dofus/jobs/forgemage.png" },
        { id: "joaillomage", name: "Joaillomage", icon: "/assets/dofus/jobs/joillomage.png" },
        { id: "sculptemage", name: "Sculptemage", icon: "/assets/dofus/jobs/sculptemage.png" },
        { id: "facomage", name: "Façomage", icon: "/assets/dofus/jobs/facomage.png" },
    ],
    [JOB_CATEGORIES.ELEVAGE]: [
        { id: "eleveur", name: "Éleveur", icon: "/assets/dofus/jobs/eleveur.png" },
    ]
} as const;

// IDs of all Forgemagie jobs for quick checking
export const FM_JOB_IDS: string[] = DOFUS_JOBS[JOB_CATEGORIES.FORGEMAGIE].map(j => j.id);

/** Normalise un libellé de métier : accents retirés, casse et espaces ignorés. */
function normalizeJobLookup(value: string): string {
    return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
}

export function getJob(id: string) {
    const wanted = normalizeJobLookup(id);
    for (const category of Object.values(DOFUS_JOBS)) {
        const job = category.find(
            j => j.id === id || normalizeJobLookup(j.name) === wanted
        );
        if (job) return job;
    }
    return null;
}

export function hasAnyForgemagie(jobs: string[]): boolean {
    return jobs.some(j => FM_JOB_IDS.includes(j));
}

// -----------------------------------------------------------------------------
// AVAILABILITY
// -----------------------------------------------------------------------------

export const DAYS_OF_WEEK = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"] as const;
export const RAW_TIME_SLOTS = ["matin", "midi", "soir", "nuit"] as const;
export const TIME_SLOTS = ["matin", "midi", "soir", "nuit"] as const;

export type DayOfWeek = typeof DAYS_OF_WEEK[number];
export type TimeSlot = typeof TIME_SLOTS[number];

export const TIME_SLOT_CONFIG: Record<TimeSlot, { label: string; shortLabel: string; hours: string; shortHours: string }> = {
    matin: { label: "Matin", shortLabel: "Matin", hours: "06h - 12h", shortHours: "06h-12h" },
    midi: { label: "Après-midi", shortLabel: "Aprem", hours: "12h - 18h", shortHours: "12h-18h" },
    soir: { label: "Soirée", shortLabel: "Soir", hours: "18h - 00h", shortHours: "18h-00h" },
    nuit: { label: "Nuit", shortLabel: "Nuit", hours: "00h - 06h", shortHours: "00h-06h" },
};

export type AvailabilityMap = Partial<Record<DayOfWeek, TimeSlot[]>>;

export type GlobalAvailability = {
    template?: AvailabilityMap;
    weeks?: Record<string, AvailabilityMap>; // Key format: "YYYY-W#"
    [key: string]: any; // Allow legacy properties during migration
};

/**
 * Nombre de créneaux de disponibilité remplis (format GlobalAvailability OU legacy
 * AvailabilityMap direct). Utilisé pour le rappel hebdomadaire « remplis ta semaine ».
 */
export function countAvailabilitySlots(availability: GlobalAvailability | AvailabilityMap | null | undefined): number {
    if (!availability || typeof availability !== "object") return 0;
    const template = (availability as GlobalAvailability).template ?? (availability as AvailabilityMap);
    if (!template || typeof template !== "object") return 0;
    let count = 0;
    for (const day of DAYS_OF_WEEK) {
        const slots = (template as AvailabilityMap)[day];
        if (Array.isArray(slots)) count += slots.length;
    }
    return count;
}

/** La semaine type du joueur est-elle renseignée (au moins un créneau actif) ? */
export function hasFilledAvailability(availability: GlobalAvailability | AvailabilityMap | null | undefined): boolean {
    return countAvailabilitySlots(availability) > 0;
}

// -----------------------------------------------------------------------------
// FORGEMAGIE STATUS
// -----------------------------------------------------------------------------

export const FORGEMAGIE_STATUS = {
    FREE: { id: "FREE", label: "Gratuit Guilde", color: "#22c55e", icon: "🟢" },
    PAID: { id: "PAID", label: "Payant", color: "#eab308", icon: "🟡" },
    UNAVAILABLE: { id: "UNAVAILABLE", label: "Indisponible", color: "#6b7280", icon: "🚫" },
} as const;

export type ForgemagieStatusId = keyof typeof FORGEMAGIE_STATUS;

export function getForgemagieStatus(id: string) {
    return FORGEMAGIE_STATUS[id as ForgemagieStatusId] || FORGEMAGIE_STATUS.UNAVAILABLE;
}

// -----------------------------------------------------------------------------
// ALIGNMENTS & ORDERS
// -----------------------------------------------------------------------------

export const ALIGNMENTS = [
    { id: "neutre", name: "Neutre", icon: "/ordres/neutre.png", color: "#9ca3af" },
    { id: "bontarien", name: "Bontarien", icon: "/ordres/bonta.png", color: "#60a5fa" },
    { id: "brakmarien", name: "Brakmarien", icon: "/ordres/brakmar.png", color: "#ef4444" },
] as const;

export type AlignmentId = typeof ALIGNMENTS[number]["id"];

export const ORDERS = {
    bontarien: [
        { 
            id: "vaillant", 
            name: "Ordre du Cœur Vaillant", 
            icon: "/ordres/bontarien/vaillant.png",
            levels: {
                20: "Disciple de Ménalt",
                40: "Écuyer",
                60: "Chevalier de l'Espoir",
                80: "Champion Merveilleux",
                100: "Héros Légendaire"
            }
        },
        { 
            id: "attentif", 
            name: "Ordre de l'Œil Attentif", 
            icon: "/ordres/bontarien/attentif.png",
            levels: {
                20: "Disciple de Silvosse",
                40: "Espion silencieux",
                60: "Chasseur de Renégats",
                80: "Assassin Suprême",
                100: "Maître des Illusions"
            }
        },
        { 
            id: "salvateur", 
            name: "Ordre de l'Esprit Salvateur", 
            icon: "/ordres/bontarien/salvateur.png",
            levels: {
                20: "Disciple de Jiva",
                40: "Apprenti Éclairé",
                60: "Adepte des Écrits",
                80: "Maître des Parchemins",
                100: "Gardien du Savoir"
            }
        },
    ],
    brakmarien: [
        { 
            id: "saignant", 
            name: "Ordre du Cœur Saignant", 
            icon: "/ordres/brakmarien/saignant.png",
            levels: {
                20: "Disciple de Djaul",
                40: "Surineur",
                60: "Chevalier du Désespoir",
                80: "Champion du Chaos",
                100: "Héros de l'Apocalypse"
            }
        },
        { 
            id: "putride", 
            name: "Ordre de l'Œil Putride", 
            icon: "/ordres/brakmarien/putride.png",
            levels: {
                20: "Disciple de Brumaire",
                40: "Espion Sombre",
                60: "Chasseur d'Âmes",
                80: "Psychopathe",
                100: "Maître des Ombres"
            }
        },
        { 
            id: "malsain", 
            name: "Ordre de l'Esprit Malsain", 
            icon: "/ordres/brakmarien/malsain.png",
            levels: {
                20: "Disciple d'Hécate",
                40: "Apprenti Sombre",
                60: "Adepte des Douleurs",
                80: "Maître des Sévices",
                100: "Gardien des Tortures"
            }
        },
    ]
} as const;

export type OrderId = string;

export function getAlignment(id: string) {
    const key = String(id ?? "").trim().toLowerCase();
    return ALIGNMENTS.find(a => a.id === key);
}

export function getOrder(alignmentId: string, orderId: string) {
    const alignmentKey = String(alignmentId ?? "").trim().toLowerCase();
    const orderKey = String(orderId ?? "").trim().toLowerCase();
    return (ORDERS as any)[alignmentKey]?.find((o: any) => o.id === orderKey);
}

/**
 * Paliers d'alignement (tranches) par pas de 10, de 10 à 100.
 * Le titre n'existe que pour les grades officiels (20/40/60/80/100) ;
 * les paliers intermédiaires (10/30/50/70/90) affichent un label générique.
 */
export function getAlignmentLevelSteps(order: any): Array<{ level: number; title: string }> {
    const steps: Array<{ level: number; title: string }> = [];
    for (let lvl = 10; lvl <= 100; lvl += 10) {
        steps.push({ level: lvl, title: order?.levels?.[lvl] || "" });
    }
    return steps;
}

// -----------------------------------------------------------------------------
// DOFUS WORLDS & DIMENSIONS (Official Dofus / DofusDB worldMap IDs)
// -----------------------------------------------------------------------------
export const DOFUS_WORLDS = [
    { id: 1, name: "Monde des Douze" },
    { id: 2, name: "Incarnam" },
    { id: 3, name: "Souterrain d'Astrub" },
    { id: 4, name: "Labyrinthe du Minotoror" },
    { id: 5, name: "Labyrinthe du Dragon Cochon" },
    { id: 6, name: "Bibliothèque du Maître Corbac" },
    { id: 7, name: "Cavernes des Givrefoux" },
    { id: 8, name: "Canaux Méphitiques" },
    { id: 9, name: "Entrailles de Brâkmar" },
    { id: 10, name: "Village de la Canopée" },
    { id: 11, name: "Duty free" },
    { id: 12, name: "Château de Harebourg" },
    { id: 13, name: "Enutrosor" },
    { id: 14, name: "Srambad" },
    { id: 15, name: "Xélorium" },
    { id: 16, name: "Ecaflipus" },
    { id: 17, name: "Profondeurs de Sufokia" },
    { id: 18, name: "Pyramide Maudite" },
    { id: 20, name: "Épaves Silencieuses" },
    { id: 21, name: "Île de Pwâk" },
    { id: 22, name: "Crocuzko" },
    { id: 24, name: "Blessures de Guerre" },
    { id: 25, name: "Royaume Corrompu" },
    { id: 26, name: "Désert de Misère" },
    { id: 27, name: "Galère de Servitude" },
    { id: 28, name: "Wukin et Wukang" },
    { id: 30, name: "Cauchemar" },
    { id: 31, name: "Galeries d'Ereboria" },
    { id: 32, name: "Caverne des Fungus" },
    { id: 33, name: "Base Abyssale" },
    { id: 34, name: "Osavora" },
    { id: 35, name: "Dimension Obscure" },
    { id: 36, name: "Sanctuaire des Dragoeufs" },
    { id: 37, name: "Gouffre du Gigalodon" },
    { id: 38, name: "Village des Brigandins" },
    { id: 40, name: "Sanctuaire des Jardins éternels" },
    { id: 41, name: "Temple Céleste" },
    { id: 43, name: "Profondeurs Turquoise" },
] as const;

export function getWorldName(worldMapId?: number | null, locale: string = "fr"): string {
    if (!worldMapId || worldMapId === -1 || worldMapId === 1) {
        return locale === "en" ? "World of Twelve" : "Monde des Douze";
    }
    const found = DOFUS_WORLDS.find((w) => w.id === worldMapId);
    return found ? found.name : (locale === "en" ? `World ${worldMapId}` : `Monde ${worldMapId}`);
}
