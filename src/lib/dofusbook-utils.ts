import { DOFUS_CLASSES, getDofusClassByDofusbookId } from "@/lib/dofus-assets";
import { resolveDofusStatTheme } from "@/lib/dofus-stats-theme";
import { activeTierCount } from "@/lib/dofus-set-bonuses";

export type DofusbookItemEffect = {
    code: string;
    min: number;
    max: number;
    /** Meilleur jet (max des bornes, comme pour les stats). */
    value: number;
    /**
     * Type d'effet Dofusbook : `D` = ligne de dégâts d'arme (`dn/dt/df/de/da…`),
     * `E` = statistique. Absent des anciens payloads / fixtures.
     */
    type?: string;
};

/**
 * Métadonnées d'arme du payload Dofusbook (`items[].weapon`), mesurées le 30/12/2026 :
 * `cc_bonus` = % de CC de l'arme, `cc_hits` = bonus de dégâts en critique, `po_max` = portée.
 */
export type DofusbookWeapon = {
    critChance?: number;
    critBonus?: number;
    rangeMin?: number;
    rangeMax?: number;
    apCost?: number;
    hitsCount?: number;
};

export type DofusbookItem = {
    /**
     * Id **interne Dofusbook** (ex. 1621 = « Anneau Poli »).
     * ⚠️ Ce n'est PAS un id de jeu : ne jamais le passer à `dofusbookItemIconUrl()`
     * (voir `dofusbookItemIconId()`).
     */
    id: number;
    name: string;
    /** Id d'icône DofusDB (`iconId`, ex. 9143 = « Anneau Poli ») → `/img/items/{picture}.png`. */
    picture: number;
    /** Id Ankama / DofusDB de l'item (ex. 8879 = « Anneau Poli ») → `/items/{official}`.
     *  ⚠️ Ne pas l'utiliser pour une icône (voir `dofusbookItemIconId()`). */
    official: number;
    /** Niveau et type quand Dofusbook les expose (repli : 0 / ""). */
    level?: number;
    typeName?: string;
    /** Effets au meilleur jet (pour la modale interne, sans appel réseau). */
    /**
     * **Conditions d'équipement** fournies par Dofusbook (`items[].constraints.value`) :
     * ex. Heaume Oplate → `PA < 12` **ou** `PM < 6`. Affichées dans la fiche d'item
     * (jamais inventées : structure brute conservée).
     */
    constraints?: Array<{ name: string; sign: string; value: string }>;
    /** Arbre de **conditions** structuré (DofusDude) — évalué à la sélection d'une variante. */
    conditions?: unknown;
    /** Arme à deux mains (incompatible avec un bouclier). */
    twoHanded?: boolean;
    /** Métadonnées propres à une arme (CC, portée, coût PA, coups par tour). */
    weapon?: DofusbookWeapon;
    /** Panoplie (id DofusDB) — sert au calcul des panoplies actives. */
    itemSetId?: number | null;
    effects?: DofusbookItemEffect[];
    /**
     * Icône **locale** de l'objet (asset `/uploads/…` du catalogue) — utilisée en priorité par
     * `ItemIcon`. Indispensable aux objets **variantes** : Dofusbook n'en fournit pas l'`iconId`
     * (namespace d'icônes distinct), et utiliser l'id Ankama affichait l'icône d'un AUTRE objet
     * (constat user du 23/10/2026 : « Prycipithon Iridescente » rendue avec une baguette).
     */
    iconUrl?: string;
};

/**
 * Icône d'item 100 % interne : proxy auto-siphon (jamais de hotlink Dofusbook/DofusDB côté client).
 *
 * ⚠️ `iconId` doit être l'id d'icône DofusDB (`item.picture`), pas un id d'item :
 * `/img/items/{id}.png` est un **namespace d'icônes** (un id d'item peut y répondre 200
 * avec l'image d'un AUTRE objet) — voir `dofusbookItemIconId()`.
 */
/**
 * Codes courts des **bonus de panoplie / effets d'items Dofusbook** → libellé FR compact.
 *
 * 📌 Source de vérité : `cloths[].effects[].name` du payload brut Dofusbook. Les codes
 * réellement observés en production (builds de la galerie) sont :
 * `ag cc ch daf dc def dff dnf dtf epa epm fo fu in ii pa pm po pu rap rc rep rfp rtp ta vi`.
 * Les libellés des codes ambigus sont ancrés sur le référentiel officiel DofusDB
 * (`/characteristics`, lu le 18/09/2026) :
 *   · `78` Fuite, `79` Tacle, `27`/`28` Esquive PA/PM, `82`/`83` Retrait PA/PM,
 *   · `85` Poussée (fixe) → `rp`, `87` Critiques (fixe) → `rc` (dégâts critiques subis).
 *
 * ⚠️ Un code inconnu reste affiché tel quel (jamais un libellé inventé) ; l'icône, elle,
 * est résolue séparément par `resolveDofusStatTheme()`.
 */
export const DOFUSBOOK_STAT_LABELS: Record<string, string> = {
    pa: "PA", pm: "PM", po: "PO", vi: "Vitalité", vit: "Vitalité",
    fo: "Force", in: "Intelligence", ch: "Chance", ag: "Agilité",
    sa: "Sagesse", pu: "Puissance", rnp: "% Ré Neutre", rtp: "% Ré Terre",
    rfp: "% Ré Feu", rep: "% Ré Eau", rap: "% Ré Air", ini: "Initiative", ii: "Initiative",
    cc: "% Critique", pp: "Prospection", invo: "Invocation", ic: "Invocation", so: "Soin",
    dnf: "Do Neutre", dtf: "Do Terre", dff: "Do Feu", def: "Do Eau",
    daf: "Do Air", dmg: "Dommages", dc: "Do Crit.", dp: "Do Pouss.",
    // Lignes de dégâts de BASE d'une arme (Dofusbook `type: "D"`), mesurées le 30/12/2026.
    dn: "Dégâts Neutre (arme)", dt: "Dégâts Terre (arme)", df: "Dégâts Feu (arme)",
    de: "Dégâts Eau (arme)", da: "Dégâts Air (arme)",
    dw: "% Do Armes", ds: "% Do Sorts", dm: "% Do Mêlée", di: "% Do Dist.", dd: "% Do Dist.",
    // Résistances « fixes » (les variantes `%` sont ci-dessus)
    rn: "Ré Neutre", rt: "Ré Terre", rf: "Ré Feu", re: "Ré Eau", ra: "Ré Air",
    // Utilitaires de combat
    fu: "Fuite", ta: "Tacle", epa: "Esquive PA", epm: "Esquive PM",
    rpa: "Retrait PA", rpm: "Retrait PM", pod: "Pods",
    // Réductions de dégâts subis (référentiel 85 / 87)
    rp: "Ré Pouss.", rc: "Ré Crit.",
    // Mesuré le 25/10/2026 (build `22329554`, page Dofusbook rendue) :
    //   · `rv` = **Renvoi Dmg** (15 affiché), pas « Ré Armes » ;
    //   · `rm` / `rd` = % Ré Mêlée / % Ré Dist ; `deg` = **% Do Finaux** (FM « 20% Final »).
    rv: "Renvoi Dmg", rm: "% Ré Mêlée", rd: "% Ré Dist.", deg: "% Do Finaux",
};

/**
 * Codes d'effet **Dofusbook qui ne sont pas des statistiques**.
 *
 * 🧨 Constat du 26/10/2026 (capture user, carte de build d'un **Dofus Ocre** : « **at** +185 ») :
 * le payload Dofusbook liste aussi des effets **non numériques**, et l'ancien rendu imprimait le
 * code brut (`statLabelMapping[fx.code] || fx.code`). Mesure sur la fiche DofusDB du Dofus Ocre
 * (`7754`) : `effectId 10` = « **Attitude #3** », `hideValueInTooltip: true`, `category 7` — la
 * valeur (`185`) est un **id d'attitude/émote**, pas un montant.
 *
 *   · `at` → « Attitude » (émote) : jamais une ligne chiffrée ;
 *   · `sp` → sort passif : rendu dans le bloc « Pouvoir Passif », jamais dans la liste.
 *
 * ⚠️ Cette liste ne concerne que les **codes Dofusbook** ; les effets natifs DofusDB ont la leur
 * (`NON_STAT_EFFECT_IDS` dans `src/lib/dofus-stat-lines.ts`).
 */
export const DOFUSBOOK_NON_STAT_CODES: readonly string[] = ["at", "sp"];

const DOFUSBOOK_NON_STAT_SET = new Set<string>(DOFUSBOOK_NON_STAT_CODES);

/** Le code Dofusbook est-il une **métadonnée** (attitude, sort passif) plutôt qu'une stat ? */
export function isDofusbookNonStatCode(code: unknown): boolean {
    if (typeof code !== "string") return false;
    return DOFUSBOOK_NON_STAT_SET.has(code.trim().toLowerCase());
}

/**
 * Version de la clé d'URL des icônes d'items (voir `dofusbookItemIconUrl`).
 *
 * 🐛 Historique (symptôme : panneau d'équipement avec des slots « vides » en forme d'épée) :
 * le proxy renvoyait un placeholder SVG avec `Cache-Control: max-age=86400` → un échec de
 * siphonnage TRANSITOIRE restait figé jusqu'à 24 h dans le cache du navigateur, alors que le
 * serveur servait ensuite le vrai WebP. Le placeholder est désormais `no-store`, mais une
 * réponse DÉJÀ en cache ne se répare pas toute seule : incrémenter cette version change la
 * clé d'URL et contourne les entrées figées (un seul rechargement, puis cache 1 an à nouveau).
 */
export const DOFUSBOOK_ITEM_ICON_URL_VERSION = 2;

export function dofusbookItemIconUrl(iconId: number): string {
    // `icon=1` = marqueur EXPLICITE d espace d icone : le nombre est un `iconId` DofusDB
    // (namespace d images), jamais un id d objet — le proxy lit alors `img/items/{n}.png`
    // SANS passer par l API des objets (un id d objet peut y repondre avec une AUTRE image).
    return `/api/assets-dofus/items/${iconId}?icon=1&v=${DOFUSBOOK_ITEM_ICON_URL_VERSION}`;
}

/**
 * IconId DofusDB (`item.picture`) à passer à `dofusbookItemIconUrl()` pour l'icône d'un item.
 *
 * 🐛 Bug corrigé (galerie / fiche perso « affichent de mauvais items ») : le code utilisait
 * `item.id`, l'id **interne Dofusbook** (ex. 1621 = « Anneau Poli »), absent de DofusDB →
 * 404 sur `/img/items/1621.png`, puis l'auto-healing du proxy retombait sur `/items/1621` =
 * **« Bottes de Maîtrise »** ⇒ icônes d'autres objets (hache, bottes, « Purée pique-fêle »…).
 *
 * ⚠️ Ne PAS utiliser `official` (id Ankama) non plus : `/img/items/{official}.png` répond
 * 200 dans ~1/3 des cas avec l'icône d'un **autre** item (collision de namespace, invisible
 * côté proxy). Seul `picture` = `iconId` DofusDB cible exactement la bonne image (vérifié
 * 30/30 sur les builds réels, cf. `item.img` renvoyé par DofusDB = `/img/items/{picture}.png`).
 *
 * Retourne `null` si `picture` est absent (vieux cache / schéma changé) → pas d'icône plutôt
 * qu'une fausse icône.
 */
export function dofusbookItemIconId(item?: Pick<DofusbookItem, "picture"> | null): number | null {
    const iconId = Number(item?.picture ?? 0);
    return Number.isInteger(iconId) && iconId > 0 ? iconId : null;
}

/**
 * Message unique (UI + serveur) quand Dofusbook refuse les appels **serveur**
 * (challenge anti-bot Cloudflare) — cf. `isDofusbookBlockResponse()`.
 */
export const DOFUSBOOK_BLOCKED_MESSAGE =
    "Dofusbook bloque les requêtes serveur (challenge Cloudflare) — les dernières données connues sont conservées.";

/**
 * Détecte une réponse de **blocage anti-bot** Dofusbook / Cloudflare renvoyée à la place
 * du JSON de build (page « Attention Required! », 403/429, ou 5xx type 520).
 *
 * Sert à : (1) arrêter immédiatement les tentatives (et ne PAS retomber sur un appel
 * direct depuis le VPS — on protège son IP de tout flag) ; (2) afficher un message clair ;
 * (3) ouvrir un disjoncteur Redis pour ne plus marteler Dofusbook.
 *
 * NB : 404 (build inexistant, JSON `stuff/not-found`) et 401 (mauvais secret côté worker)
 * ne sont PAS des blocages.
 */
/**
 * Id **numérique** d'un build dans une URL Dofusbook, sinon `null`.
 *
 * Tolérant aux variantes d'interface (l'app « desktop » de Dofusbook ajoute des
 * segments d'app et un suffixe d'onglet — `desktop/fr/equipement/<id>-slug/objets`) :
 *   · `…/fr/equipement/16582897-feca-multi-low-cost-pvm-200`
 *   · `…/desktop/fr/equipement/16582897-…/objets`
 *   · `…/fr/equipement/private/16582901-…` · `…/equipement/perso/16582901-…`
 *
 * Partagé par le formulaire (client) et `getDofusbookId()` (serveur) : une seule
 * vérité, ils ne peuvent plus diverger.
 */
export function extractDofusbookBuildId(url: string): string | null {
    const match = String(url).match(/(?:equipement|dofus)\/(?:[a-z0-9-]+\/)*(\d+)/i);
    return match ? match[1] : null;
}

/** `hostname` appartient-il au domaine (lui-même ou un de ses sous-domaines) ? */
export function hostMatches(hostname: string, domain: string): boolean {
    const host = String(hostname).toLowerCase();
    const base = String(domain).toLowerCase();
    return host === base || host.endsWith(`.${base}`);
}

/**
 * Ce lien est-il un **build Dofusbook** exploitable ?
 *
 * Accepte les deux formes légitimes, quel que soit le chemin d'interface :
 *   · lien complet `https://(www.)?dofusbook.net/<…>/equipement/<id>-slug[…/objets]` ;
 *   · lien court officiel `https://(www.)?d-bk.net/<…>/<code>` (id résolu côté serveur).
 *
 * ⚠️ Sert de **source unique** à la validation : formulaire `AddBuildModal` (client) **et**
 * schéma Zod `updateDofusBookLinks` (serveur). Les deux refusaient le format « desktop »
 * (bug du 18/09/2026 : « FORMAT DE LIEN INVALIDE » sur `…/desktop/fr/equipement/…/objets`).
 */
export function isDofusbookBuildUrl(raw: string): boolean {
    let parsed: URL;
    try {
        parsed = new URL(String(raw).trim());
    } catch {
        return false;
    }
    if (parsed.protocol !== "https:") return false;

    const host = parsed.hostname.toLowerCase();
    if (hostMatches(host, "d-bk.net")) {
        // Lien court : au moins 2 segments (`/fr/d/17Zy9`).
        return parsed.pathname.split("/").filter(Boolean).length >= 2;
    }
    if (hostMatches(host, "dofusbook.net")) {
        // Lien complet : un id de build doit être extractible (les pages « liste » sont refusées).
        return extractDofusbookBuildId(parsed.pathname) !== null;
    }
    return false;
}

/**
 * Lien **DofusRoom** historique (`/buildroom/build/show/123` ou `/b-123`).
 * L'intégration DofusRoom a été retirée, mais le schéma de sauvegarde continue de
 * l'accepter pour ne pas casser les profils existants (les liens sont ensuite filtrés).
 */
export function isDofusRoomBuildUrl(raw: string): boolean {
    let parsed: URL;
    try {
        parsed = new URL(String(raw).trim());
    } catch {
        return false;
    }
    if (parsed.protocol !== "https:" || !hostMatches(parsed.hostname.toLowerCase(), "dofusroom.com")) {
        return false;
    }
    return /^\/(?:buildroom\/build\/show\/\d+|b-\d+)\/?$/.test(parsed.pathname);
}

export function isDofusbookBlockResponse(status: number, contentType?: string | null, body?: string | null): boolean {
    if (status === 401 || status === 404) return false;
    if (status === 403 || status === 429) return true;
    if (status >= 500) return true;
    // 200/3xx avec une page HTML de challenge (au lieu du JSON attendu)
    const isHtml = (contentType || "").toLowerCase().includes("text/html");
    const looksLikeChallenge = !!body && /Attention Required|Just a moment|cf-mitigated|Enable JavaScript and cookies/i.test(body);
    return isHtml && looksLikeChallenge;
}

/** Taille maximale acceptée pour un payload brut de build fourni par un client (~2 Mo). */
export const DOFUSBOOK_RAW_MAX_CHARS = 2 * 1024 * 1024;

/**
 * Valide (forme + taille) un payload brut Dofusbook **fourni par le client** (bake
 * navigateur) avant de le parser avec `processDofusbookRawData` et de le stocker :
 * le navigateur est une entrée NON fiable.
 */
export function isUsableDofusbookRawPayload(raw: unknown): boolean {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
    const stuff = (raw as { stuff?: unknown }).stuff;
    if (!stuff || typeof stuff !== "object" || Array.isArray(stuff)) return false;
    const slots = (stuff as { stuffItem?: unknown }).stuffItem;
    if (!slots || typeof slots !== "object" || Array.isArray(slots)) return false;
    const items = (raw as { items?: unknown }).items;
    if (items !== undefined && !Array.isArray(items)) return false;
    try {
        return JSON.stringify(raw).length <= DOFUSBOOK_RAW_MAX_CHARS;
    } catch {
        return false;
    }
}

/** Meilleur jet d'un effet Dofusbook (`min`/`max`/`value`), comme `sumEffect`. */
export function dofusbookBestRoll(e: any): number {
    const minVal = e?.min !== undefined && e?.min !== null ? Number(e.min) : undefined;
    const maxVal = e?.max !== undefined && e?.max !== null ? Number(e.max) : undefined;
    let val = Number(e?.value) || 0;
    if (minVal !== undefined && maxVal !== undefined) val = Math.max(minVal, maxVal);
    else if (maxVal !== undefined) val = maxVal;
    else if (minVal !== undefined) val = minVal;
    return val;
}

function toDofusbookItemEffects(raw: any): DofusbookItemEffect[] | undefined {
    const list = raw?.effects || raw?.stats;
    if (!Array.isArray(list) || list.length === 0) return undefined;
    const out: DofusbookItemEffect[] = [];
    for (const e of list) {
        const code = String(e?.name || "").toLowerCase();
        if (!code) continue;
        const min = Number(e?.min ?? e?.value ?? 0) || 0;
        const max = Number(e?.max ?? e?.value ?? min) || 0;
        const type = typeof e?.type === "string" && e.type.length > 0 ? e.type : undefined;
        out.push({ code, min, max, value: dofusbookBestRoll(e), ...(type ? { type } : {}) });
    }
    return out.length > 0 ? out : undefined;
}

function toDofusbookWeapon(raw: any): DofusbookWeapon | undefined {
    if (!raw || typeof raw !== "object") return undefined;
    const readNum = (value: unknown): number | undefined => {
        if (value === null || value === undefined || value === "") return undefined;
        const n = Number(value);
        return Number.isFinite(n) ? n : undefined;
    };
    const critChance = readNum(raw.cc_bonus);
    const critBonus = readNum(raw.cc_hits);
    const rangeMin = readNum(raw.po_min);
    const rangeMax = readNum(raw.po_max);
    const apCost = readNum(raw.pa_cost);
    const hitsCount = readNum(raw.hits_count);
    const weapon: DofusbookWeapon = {
        ...(critChance !== undefined ? { critChance } : {}),
        ...(critBonus !== undefined ? { critBonus } : {}),
        ...(rangeMin !== undefined ? { rangeMin } : {}),
        ...(rangeMax !== undefined ? { rangeMax } : {}),
        ...(apCost !== undefined ? { apCost } : {}),
        ...(hitsCount !== undefined ? { hitsCount } : {}),
    };
    return Object.keys(weapon).length > 0 ? weapon : undefined;
}

function toDofusbookItem(raw: any): DofusbookItem | null {
    if (!raw || raw.id == null) return null;
    const rawConstraints = Array.isArray(raw.constraints?.value) ? raw.constraints.value : [];
    const constraints = rawConstraints
        .map((entry: any) => ({
            name: String(entry?.name ?? "").trim(),
            sign: String(entry?.sign ?? "").trim(),
            value: String(entry?.value ?? "").trim(),
        }))
        .filter((entry: { name: string }) => entry.name.length > 0);
    const weapon = toDofusbookWeapon(raw.weapon);

    return {
        id: Number(raw.id),
        name: String(raw.name || "Équipement"),
        picture: Number(raw.picture ?? 0),
        official: Number(raw.official ?? 0),
        level: Number(raw.level ?? raw.item_level ?? 0) || undefined,
        typeName: typeof raw.type === "string" ? raw.type : typeof raw.typeName === "string" ? raw.typeName : undefined,
        ...(weapon ? { weapon } : {}),
        ...(constraints.length > 0 ? { constraints } : {}),
        effects: toDofusbookItemEffects(raw),
    };
}

export type DofusbookPreviewData = {
    /** Version de forme des données (2 = items avec effets/niveau/type pour la modale interne). */
    v: number;
    id: number;
    name: string;
    level: number;
    className: string;
    classId: number;
    stats: {
        pa: number;
        pm: number;
        po: number;
        vit: number;
        ini: number;
        pp: number;
        cc: number;
        invo: number;
        so: number;
        retpa?: number;
        retpm?: number;
        /** Esquive PA / PM (socle `floor(Sagesse / 10)` + items + panoplies). */
        epa?: number;
        epm?: number;
        tacle?: number;
        fuite?: number;
        /** Pods apportés par l'**équipement** (items + panoplies) — capacité : `src/lib/dofus-pods.ts`. */
        pod?: number;
    };
    /** Character real stats = items + capital + scrolls */
    elements: {
        fo: number;   // Force
        in: number;   // Intelligence
        ch: number;   // Chance
        ag: number;   // Agilité
        sa: number;   // Sagesse
        pu: number;   // Puissance
    };
    resists: {
        neutre: number;
        terre: number;
        feu: number;
        eau: number;
        air: number;
        /** Résistances secondaires : Ré Critique / Ré Poussée (% ou fixe selon la stat). */
        critique?: number;
        poussee?: number;
        /** % Ré Mêlée / % Ré Dist. */
        melee?: number;
        distance?: number;
        /** Renvoi de dommages (`rv`). */
        renvoi?: number;
    };
    damages?: {
        neutre: number;
        terre: number;
        feu: number;
        eau: number;
        air: number;
        general: number;
        critique: number;
        poussee: number;
        armes: number;
        sorts: number;
        melee: number;
        distance: number;
        /** `% Dommages finaux` (code Dofusbook `deg`), appliqué en dernier. */
        finaux?: number;
    };
    items?: Record<string, DofusbookItem | null>;
    cloths?: {
        name: string;
        count: number;
        total: number;
        clothItems?: DofusbookItem[]; // items belonging to this set (equipped ones)
        bonuses?: Record<string, number>;
    }[];
    thumbnail?: string;
    smithmagic?: any;
    /**
     * PV donnés par le **niveau** (`50 + 5 × niveau`, soit 1050 au niveau 200).
     *
     * ⚠️ Ils sont **inclus** dans `stats.vit` (total de PV du personnage) mais **exclus**
     * de `characteristics.vi.total` : Dofusbook présente la Vitalité *caractéristique*
     * (équipement + capital + parchotage), sans le socle de niveau (relevé du 18/09/2026 :
     * 3150 affiché alors que le personnage a 4200 PV).
     */
    levelHp?: number;
    /**
     * Détail par caractéristique primaire (`vi sa fo in ch ag pu`), tel que Dofusbook
     * le présente dans son panneau `+` / `Base` / `Parcho`.
     */
    characteristics?: Partial<Record<DofusbookCharacteristicKey, DofusbookCharacteristic>>;
};

/** Caractéristiques primaires capitalisables/parchotables — ordre d'affichage Dofusbook. */
export const DOFUSBOOK_CHARACTERISTIC_CODES = ["vi", "sa", "fo", "in", "ch", "ag", "pu"] as const;

export type DofusbookCharacteristicKey = (typeof DOFUSBOOK_CHARACTERISTIC_CODES)[number];

/**
 * Répartition d'une caractéristique primaire, telle que Dofusbook la détaille :
 *   · `total`  = caractéristique affichée = `items + base + scroll` ;
 *   · `items`  = apport de l'**équipement** (items, bonus de panoplie, forgemagie) ;
 *   · `base`   = points investis **à la main** (payload `base_*`) ;
 *   · `scroll` = **parchotage** (payload `scroll_*`) ;
 *   · `power`  = `total + Puissance`, la valeur **effective** au calcul des dommages
 *                (colonne ⚡ de Dofusbook). Calculée par `dofusbookCharacteristicRows()`,
 *                donc **absente** de la donnée brute et pour Vitalité/Sagesse/Puissance.
 */
export type DofusbookCharacteristic = {
    total: number;
    items: number;
    base: number;
    scroll: number;
    power?: number;
};

/** Ligne prête à l'affichage : libellé/icône officiels résolus + texte de détail. */
export type DofusbookCharacteristicRow = DofusbookCharacteristic & {
    key: DofusbookCharacteristicKey;
    label: string;
    asset: string;
    color: string;
    /** Détail lisible au survol, ex. « Force : 365 (équipement) + 95 (base) + 100 (parcho) = 560 ». */
    breakdown: string;
};

/** Éléments sur lesquels la Puissance se cumule (colonne ⚡ de Dofusbook). */
const DOFUSBOOK_POWERED_CHARACTERISTICS: readonly DofusbookCharacteristicKey[] = ["fo", "in", "ch", "ag"];

const formatSigned = (value: number) => (value < 0 ? `− ${Math.abs(value)}` : `+ ${value}`);

/**
 * Lignes « caractéristiques primaires » de la modale (Total / ⚡ / Base / Parcho),
 * dans l'ordre Dofusbook, avec les icônes officielles.
 *
 * Renvoie `[]` quand la donnée n'existe pas (préview en cache au format antérieur) :
 * l'appelant n'affiche rien plutôt que des zéros inventés — un clic sur
 * « Actualiser » régénère le détail depuis le payload brut.
 */
export function dofusbookCharacteristicRows(
    data: DofusbookPreviewData | null | undefined
): DofusbookCharacteristicRow[] {
    const values = data?.characteristics;
    if (!values) return [];

    const power = Number(values.pu?.total) || 0;
    const levelHp = Number(data?.levelHp) || 0;

    return DOFUSBOOK_CHARACTERISTIC_CODES.flatMap((key) => {
        const value = values[key];
        if (!value) return [];

        // Les 7 codes sont cartographiés dans `dofus-stats-theme` (garde-fou : jamais
        // d'icône cassée, on saute la ligne si un thème venait à disparaître).
        const theme = resolveDofusStatTheme(null, null, key);
        if (!theme) return [];

        const isPowered = DOFUSBOOK_POWERED_CHARACTERISTICS.includes(key);
        const effective = isPowered && power !== 0 ? value.total + power : undefined;
        const isVitality = key === "vi";

        const breakdown = [
            `${theme.label} : ${value.items} (équipement) + ${value.base} (base) + ${value.scroll} (parcho) = ${value.total}`,
            effective != null ? `${value.total} + ${power} Puissance ⇒ ${effective}` : null,
            isVitality && levelHp !== 0
                ? `socle de niveau ${formatSigned(levelHp)} PV ⇒ ${value.total + levelHp} PV`
                : null,
        ]
            .filter((part): part is string => !!part)
            .join(" · ");

        return [{
            key,
            label: theme.label,
            asset: theme.asset,
            color: theme.color,
            breakdown,
            ...value,
            ...(effective != null ? { power: effective } : {}),
        }];
    });
}

export function getClassName(id: number): string {
    return getDofusClassByDofusbookId(id)?.name ?? "Inconnu";
}

/** Normalisation insensible aux accents/casse pour comparer des noms de classe. */
function stripAccents(s: string): string {
    return String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

/**
 * Nature d'un identifiant de classe numérique.
 *
 * Deux numérotations coexistent : **Dofusbook** (`character_class`, builds,
 * `ClassSpellbook.classId`) compte Forgelance = 19, Bellaphone = 20 ; **DofusDB/Dofus
 * Unity** (`breed`) compte Forgelance = 20, Bellaphone = 21. Le nombre `20` est donc
 * ambigu : c'est Forgelance en breed, Bellaphone en Dofusbook. L'appelant doit dire
 * laquelle il manipule — jamais deviner.
 */
export type ClassIdKind = "dofusbook" | "breed";

/**
 * Canonise un identifiant de classe vers la numérotation **Dofusbook** (1-20).
 * Accepte un nombre, un slug (`cra`, `bellaphone`) ou un libellé (`Féca`,
 * `Forgelance`). `kind` lève l'ambiguïté du nombre 20. Retourne 0 si inconnu.
 */
export function canonicalClassId(value: unknown, kind: ClassIdKind = "dofusbook"): number {
    if (typeof value === "number" && Number.isInteger(value)) {
        if (kind === "breed") {
            return DOFUS_CLASSES.find((c) => c.breed === value)?.dofusbookId ?? 0;
        }
        return getDofusClassByDofusbookId(value)?.dofusbookId ?? 0;
    }
    if (typeof value === "string") {
        const t = value.trim();
        if (/^\d+$/.test(t)) return canonicalClassId(Number(t), kind);
        const norm = stripAccents(t).toLowerCase();
        const cls = DOFUS_CLASSES.find(
            (c) => stripAccents(c.name).toLowerCase() === norm || c.id === norm,
        );
        return cls?.dofusbookId ?? 0;
    }
    return 0;
}

export function processDofusbookRawData(id: string, raw: any): DofusbookPreviewData {
    const level = raw.stuff?.character_level || 200;

    // ⚔️ 1. Base Stats
    let pa = level >= 100 ? 7 : 6;
    let pm = 3;
    let po = 0;
    // Base life: 1050 at level 200 (Dofus 2 formula: 50 + level*5)
    // Conservé à part : le socle de PV du niveau n'appartient à aucune des trois colonnes
    // Dofusbook (`équipement` / `base` / `parcho`) — voir `characteristics` plus bas.
    const levelHp = 50 + (level * 5);
    let vit = levelHp;
    /**
     * Initiative = **somme des quatre caractéristiques élémentaires** (Force + Agilité +
     * Chance + Intelligence), plus les bonus `ii`/`ini` explicites (items, panoplies, FM).
     *
     * ⚠️ Corrigé le 25/10/2026 : le code utilisait `level × 5` (1000 au niveau 200) ⇒ tout
     * build affichait 1000. Mesure (build `22329554`, page Dofusbook rendue) :
     * 190 + 185 + 185 + 1323 = **1883** = initiative affichée. Le socle est donc recalculé
     * **après** capital/parcho/FM, une fois les éléments connus.
     */
    let iniBonus = 0;
    let pp = 100;
    let cc = 0;
    let invo = 1;
    let so = 0;
    /**
     * Pods apportés par l'équipement (caractéristique DofusDB `40` → code `pod`), items **et**
     * panoplies. La **capacité** se calcule dans `src/lib/dofus-pods.ts` (`1000 + 5 × Force`) :
     * on ne stocke ici que l'apport de l'équipement.
     */
    let pod = 0;
    let retpa = 0, retpm = 0, epa = 0, epm = 0, tacle = 0, fuite = 0;
    let resN = 0, resT = 0, resF = 0, resE = 0, resA = 0;
    // Résistances secondaires / renvoi (mesurées le 25/10/2026 sur le build `22329554` :
    // rc −16+35 = 19 « Ré Crit. », rp −40+8+40 = 8 « Ré Pouss. », rm 7, rd 4, rv 15 « Renvoi »).
    let resCrit = 0, resPouss = 0, resMelee = 0, resDist = 0, renvoi = 0;

    // Damages
    let dn = 0, dt = 0, df = 0, de = 0, da = 0, dom = 0;
    let dc = 0, dp = 0, do_armes = 0, do_sorts = 0, do_melee = 0, do_dist = 0, do_finaux = 0;

    // Element stats from items only (capital/scroll added later)
    let el_fo = 0, el_in = 0, el_ch = 0, el_ag = 0, el_sa = 0, el_pu = 0;

    const stuffItemsSlots = raw.stuff?.stuffItem || {};
    const itemsList: any[] = raw.items || [];
    const itemsMap: Record<string, DofusbookItem | null> = {};
    const stuffFmItem = raw.stuff?.stuffFmItem || raw.stuffFmItem || {};

    // Sums item effects into our running stats
    const sumEffect = (e: any) => {
        // Ligne de dégâts de base d'une arme (`type: "D"`, ex. `df`/`da`) : ce n'est PAS une stat
        // du build (mesuré le 30/12/2026 : `dw` = % Do Armes, `dmg` = Dommages, `deg` = finaux).
        if (e?.type === "D") return;
        const name = (e.name || "").toLowerCase();
        // Dofusbook items feature both min and max property bounds.
        // Selecting the best roll means selecting Math.max(min, max).
        // This naturally accommodates penalties (e.g., -5 to -4% means the best roll is -4%).
        const minVal = e.min !== undefined && e.min !== null ? Number(e.min) : undefined;
        const maxVal = e.max !== undefined && e.max !== null ? Number(e.max) : undefined;
        
        let val = Number(e.value) || 0;
        if (minVal !== undefined && maxVal !== undefined) {
            val = Math.max(minVal, maxVal);
        } else if (maxVal !== undefined) {
            val = maxVal;
        } else if (minVal !== undefined) {
            val = minVal;
        }

        if (val === 0 && name !== 'invo' && name !== 'po') return;

        switch (name) {
            // Action / movement
            case 'pa':  pa  += val; break;
            case 'pm':  pm  += val; break;
            case 'po':  po  += val; break;
            // Life
            case 'vi':
            case 'vit': vit += val; break;
            // Element stats (items contribution — for real-stats panel)
            case 'fo':  el_fo += val; break;
            case 'in':
                if (name === 'in') el_in += val; // 'in' is intel
                break;
            case 'ch':  el_ch += val; break;
            case 'ag':  el_ag += val; break;
            case 'sa':  el_sa += val; break;
            case 'pu':  el_pu += val; break;
            // Resistances % (actual Dofusbook API stat names)
            case 'rnp': resN += val; break;  // résistance neutre %
            case 'rtp': resT += val; break;  // résistance terre %
            case 'rfp': resF += val; break;  // résistance feu %
            case 'rep': resE += val; break;  // résistance eau %
            case 'rap': resA += val; break;  // résistance air %
            // Résistances secondaires / renvoi (codes mesurés dans les payloads réels)
            case 'rc': resCrit += val; break;   // Ré Critique
            case 'rp': resPouss += val; break;  // Ré Poussée
            case 'rm': resMelee += val; break;  // % Ré Mêlée
            case 'rd': resDist += val; break;   // % Ré Dist.
            case 'rv': renvoi += val; break;    // Renvoi de dommages
            // Damages
            case 'dnf': dn += val; break;
            case 'dtf': dt += val; break;
            case 'dff': df += val; break;
            case 'def': de += val; break;
            case 'daf': da += val; break;
            case 'df':
            case 'dmg': dom += val; break;
            case 'dc':  dc += val; break;
            case 'dp':  dp += val; break;
            // % Damages (`dw` mesuré ; `da` conservé pour les anciens payloads sans `type`)
            case 'da':
            case 'dw':  do_armes += val; break;
            case 'deg': do_finaux += val; break;
            case 'ds':  do_sorts += val; break;
            case 'dm':  do_melee += val; break;
            case 'di':  do_dist += val; break;
            case 'dd':  do_dist += val; break;  // DofusBook uses 'dd' for % Do Dist.
            // Secondaires — ⚠️ Dofusbook utilise **deux codes** par statistique : l'ancien
            // (`ini`, `invo`) et l'actuel (`ii`, `ic`). Les panoplies portent aussi `ii`/`ic`
            // (mesuré le 25/10/2026 sur le build `1awml` : `Panoplie de Danathor` = `ii+500`,
            // `Panoplie de la Fosse` = `ic+1`).
            case 'ini':
            case 'ii': iniBonus += val; break;
            case 'cc': cc += val; break;
            case 'pp': pp += val; break;
            case 'invo':
            case 'ic': invo += val; break;
            case 'so': so += val; break;
            // Pods (capacité d'inventaire) — la formule vit dans `src/lib/dofus-pods.ts`.
            case 'pod': pod += val; break;
            // Retrait / esquive / tacle / fuite (Dofusbook: rpa, rpm, epa, epm, ta, fu)
            case 'rpa': retpa += val; break;
            case 'rpm': retpm += val; break;
            case 'epa': epa += val; break;
            case 'epm': epm += val; break;
            case 'ta': tacle += val; break;
            case 'fu': fuite += val; break;
        }
    };

    // 🔍 2. Sum effects from all equipped items
    Object.entries(stuffItemsSlots).forEach(([slot, itemId]) => {
        const item = itemsList.find(i => Number(i.id) === Number(itemId));
        if (item) {
            itemsMap[slot] = toDofusbookItem(item);
            // Mod: Only add base effect if that stat hasn't been FM'd (overridden in stuffFmItem)
            const fmItemOverrides = (stuffFmItem && typeof stuffFmItem === 'object') ? (stuffFmItem as any)[slot] : null;

            const effects = item.effects || item.stats || [];
            if (Array.isArray(effects)) {
                effects.forEach(e => {
                    const name = (e.name || "").toLowerCase();
                    if (fmItemOverrides && fmItemOverrides[name] !== undefined) {
                        return; // Ignore this base stat, it's overwritten by FM
                    }
                    sumEffect(e);
                });
            }
        } else {
            itemsMap[slot] = null;
        }
    });

    // 🔗 3. Panoplie Bonuses
    const activeCloths: { name: string; count: number; total: number; clothItems?: DofusbookItem[]; bonuses?: Record<string, number> }[] = [];
    if (Array.isArray(raw.cloths)) {
        raw.cloths.forEach((cloth: any) => {
            const clothItemIds = new Set((cloth.items || []).map((i: any) => Number(i.id)));
            // 🧮 Pièces **distinctes** : un même anneau équipé en `a1` ET `a2` ne compte qu'une
            // seule pièce de panoplie (règle du jeu — doc « Comprendre les interactions
            // d'équipement dans DOFUS », § Bonus de panoplie).
            const equippedClothIds = new Set(
                Object.values(stuffItemsSlots)
                    .map((id) => Number(id))
                    .filter((id) => clothItemIds.has(id)),
            );
            const equippedCount = equippedClothIds.size;

            const total = cloth.count_item || cloth.items?.length || 0;
            const clothName = cloth.name || "Panoplie inconnue";

            /**
             * ⚠️ **Un palier remplace le précédent** — les lignes de paliers ne s'additionnent
             * pas (Dofus 3.7, doc « Comprendre les interactions d'équipement » § Bonus).
             *
             * La décision (plus haut palier atteint, panoplie active dès 2 pièces) vient de
             * `activeTierCount()` (`src/lib/dofus-set-bonuses.ts`) : c'est **la même règle**
             * que celle appliquée au recalcul d'une variante. Ne pas la réécrire ici.
             */
            const clothEffects: any[] = Array.isArray(cloth.effects) ? cloth.effects : [];
            const activeTier = activeTierCount(
                clothEffects.map((e: any) => ({ count: Number(e.count) || 0 })),
                equippedCount,
            );
            const bonuses = activeTier > 0
                ? clothEffects.filter((e: any) => (Number(e.count) || 0) === activeTier)
                : [];

            const clothBonuses: Record<string, number> = {};
            bonuses.forEach((e: any) => {
                sumEffect(e);
                const name = (e.name || "").toLowerCase();
                const val = Number(e.value) || Math.max(Number(e.min) || 0, Number(e.max) || 0);
                if (val !== 0 && name !== 'invo' && name !== 'po') {
                    clothBonuses[name] = (clothBonuses[name] || 0) + val;
                } else if (val !== 0) {
                    clothBonuses[name] = (clothBonuses[name] || 0) + val;
                }
            });

            if (equippedCount > 1) {
                // Collect the actually-equipped items from this cloth
                // (repli sur la donnée brute de la panoplie si l'item n'est pas dans `items`).
                const equippedClothItems: DofusbookItem[] = (cloth.items || [])
                    .filter((ci: any) => Object.values(stuffItemsSlots).some(id => Number(id) === Number(ci.id)))
                    .map((ci: any) => toDofusbookItem(itemsList.find((i: any) => Number(i.id) === Number(ci.id)) ?? ci))
                    .filter((v: DofusbookItem | null): v is DofusbookItem => !!v);

                activeCloths.push({ name: clothName, count: equippedCount, total, clothItems: equippedClothItems, bonuses: clothBonuses });
            }
        });
    }

    // 👤 4. Character Capital + Scroll (parchos/capitaux)
    // These are stored in raw.stuffStats or raw.stuff.stuffCarac
    const carac = raw.stuffStats || raw.stuff?.stuffCarac;
    // Capital/points à la main et parchotage, conservés **séparément** des totaux :
    // ce sont les colonnes `Base` et `Parcho` du détail affiché dans la modale.
    const capital: Record<DofusbookCharacteristicKey, number> = { vi: 0, sa: 0, fo: 0, in: 0, ch: 0, ag: 0, pu: 0 };
    const scrollPoints: Record<DofusbookCharacteristicKey, number> = { vi: 0, sa: 0, fo: 0, in: 0, ch: 0, ag: 0, pu: 0 };
    if (carac && !Array.isArray(carac)) {
        const base   = (k: string) => Number(carac[`base_${k}`])   || 0;
        const scroll = (k: string) => Number(carac[`scroll_${k}`]) || 0;

        DOFUSBOOK_CHARACTERISTIC_CODES.forEach((key) => {
            capital[key] = base(key);
            scrollPoints[key] = scroll(key);
        });

        vit   += capital.vi + scrollPoints.vi;
        el_fo += capital.fo + scrollPoints.fo;
        el_in += capital.in + scrollPoints.in;
        el_ch += capital.ch + scrollPoints.ch;
        el_ag += capital.ag + scrollPoints.ag;
        el_sa += capital.sa + scrollPoints.sa;
        el_pu += capital.pu + scrollPoints.pu;
        iniBonus += base('ini') + scroll('ini');
    }
    
    // Add Chance / 10 to Prospection
    pp += Math.floor(el_ch / 10);

    // 🔧 5. Forgemagie — two possible sources:
    //   A. stuffFm.fm  = global FM applied to character stats (shown as "+1 PA" next to stat)
    //   B. stuffFmItem = per-item exo FM (shown in "Exo / Over des items" section)
    //      Structure: { "itemId": { pa: 1, pm: 1, ... } } or flat { pa: 1, pm: 1 }

    // A. Global FM
    const fmGlobal = raw.stuff?.stuffFm?.fm || raw.stuffFm?.fm || {};
    pa    += Number(fmGlobal.pa)  || 0;
    pm    += Number(fmGlobal.pm)  || 0;
    po    += Number(fmGlobal.po)  || 0;
    vit   += Number(fmGlobal.vi)  || Number(fmGlobal.vit) || 0;
    el_fo += Number(fmGlobal.fo)  || 0;
    el_in += Number(fmGlobal.in)  || 0;
    el_ch += Number(fmGlobal.ch)  || 0;
    el_ag += Number(fmGlobal.ag)  || 0;
    el_pu += Number(fmGlobal.pu)  || 0;
    iniBonus += Number(fmGlobal.ini) || 0;
    cc    += Number(fmGlobal.cc)  || 0;
    pp    += Number(fmGlobal.pp)  || 0;
    invo  += Number(fmGlobal.invo)|| 0;
    so    += Number(fmGlobal.so)  || 0;
    retpa += Number(fmGlobal.rpa) || 0;
    retpm += Number(fmGlobal.rpm) || 0;
    epa   += Number(fmGlobal.epa) || 0;
    epm   += Number(fmGlobal.epm) || 0;
    tacle += Number(fmGlobal.ta)  || 0;
    fuite += Number(fmGlobal.fu)  || 0;
    dn    += Number(fmGlobal.dnf) || 0;
    dt    += Number(fmGlobal.dtf) || 0;
    df    += Number(fmGlobal.dff) || 0;
    de    += Number(fmGlobal.def) || 0;
    da    += Number(fmGlobal.daf) || 0;
    dom   += Number(fmGlobal.df)  || 0;
    dc    += Number(fmGlobal.dc)  || 0;
    dp    += Number(fmGlobal.dp)  || 0;
    do_armes += Number(fmGlobal.da) || 0;
    do_sorts += Number(fmGlobal.ds) || 0;
    do_melee += Number(fmGlobal.dm) || 0;
    do_dist  += Number(fmGlobal.di) || Number(fmGlobal.dd) || 0;
    resCrit  += Number(fmGlobal.rc) || 0;
    resPouss += Number(fmGlobal.rp) || 0;
    resMelee += Number(fmGlobal.rm) || 0;
    resDist  += Number(fmGlobal.rd) || 0;
    renvoi   += Number(fmGlobal.rv) || 0;

    // B. Per-item exo FM — path: raw.stuff.stuffFmItem (NOT raw.stuff.stuffFm.fmItem!)
    // We already skipped the base values in sumEffect, so now we just blindly ADD every fm value 
    // exactly as they are defined on the FM item object.
    if (stuffFmItem && typeof stuffFmItem === 'object') {
        Object.values(stuffFmItem).forEach((fmStats: any) => {
            if (!fmStats || typeof fmStats !== 'object') return;
            pa    += Number(fmStats.pa)  || 0;
            pm    += Number(fmStats.pm)  || 0;
            po    += Number(fmStats.po)  || 0;
            vit   += Number(fmStats.vi)  || Number(fmStats.vit) || 0;
            el_fo += Number(fmStats.fo)  || 0;
            el_in += Number(fmStats.in)  || 0;
            el_ch += Number(fmStats.ch)  || 0;
            el_ag += Number(fmStats.ag)  || 0;
            el_pu += Number(fmStats.pu)  || 0;
            resN  += Number(fmStats.rnp) || 0;
            resT  += Number(fmStats.rtp) || 0;
            resF  += Number(fmStats.rfp) || 0;
            resE  += Number(fmStats.rep) || 0;
            resA  += Number(fmStats.rap) || 0;
            iniBonus += Number(fmStats.ini) || 0;
            cc    += Number(fmStats.cc)  || 0;
            pp    += Number(fmStats.pp)  || 0;
            invo  += Number(fmStats.invo)|| 0;
            so    += Number(fmStats.so)  || 0;
            retpa += Number(fmStats.rpa) || 0;
            retpm += Number(fmStats.rpm) || 0;
            epa   += Number(fmStats.epa) || 0;
            epm   += Number(fmStats.epm) || 0;
            tacle += Number(fmStats.ta)  || 0;
            fuite += Number(fmStats.fu)  || 0;
            dn    += Number(fmStats.dnf) || 0;
            dt    += Number(fmStats.dtf) || 0;
            df    += Number(fmStats.dff) || 0;
            de    += Number(fmStats.def) || 0;
            da    += Number(fmStats.daf) || 0;
            dom   += Number(fmStats.df)  || 0;
            dc    += Number(fmStats.dc)  || 0;
            dp    += Number(fmStats.dp)  || 0;
            do_armes += Number(fmStats.da) || 0;
            do_sorts += Number(fmStats.ds) || 0;
            do_melee += Number(fmStats.dm) || 0;
            do_dist  += Number(fmStats.di) || Number(fmStats.dd) || 0;
            resCrit  += Number(fmStats.rc) || 0;
            resPouss += Number(fmStats.rp) || 0;
            resMelee += Number(fmStats.rm) || 0;
            resDist  += Number(fmStats.rd) || 0;
            renvoi   += Number(fmStats.rv) || 0;
        });
    }

    // 🧮 5bis. Socles « secondaires » — mesurés le 25/10/2026 sur le build `22329554`
    // (page Dofusbook rendue, valeurs exactes ; le payload ne contient que les items/panoplies) :
    //   · Esquive PA/PM **et** Retrait PA/PM = floor(Sagesse / 10)  (405 → 40)
    //   · Tacle **et** Fuite                 = floor(Agilité / 10)  (185 → 18)
    // Sans ces socles : Retrait 0/28 au lieu de 40/68, Esquive 0/46 au lieu de 40/86,
    // Tacle 40 au lieu de 58, Fuite 15 au lieu de 33.
    const sagesseBase = Math.floor(el_sa / 10);
    const agiliteBase = Math.floor(el_ag / 10);
    retpa += sagesseBase;
    retpm += sagesseBase;
    epa += sagesseBase;
    epm += sagesseBase;
    tacle += agiliteBase;
    fuite += agiliteBase;

    // 🧮 5ter. Initiative = somme des quatre éléments + bonus `ii`/`ini` explicites
    // (1883 = 190 Force + 185 Agilité + 185 Chance + 1323 Intelligence sur le build mesuré).
    const ini = el_fo + el_in + el_ch + el_ag + iniBonus;

    // 🔧 6. Extract true Exo/Over for the FM Panel
    // We compare stuffFmItem (full modified stats) with the base item effects
    const computedSmithmagic: Record<string, Record<string, number>> = {};
    if (stuffFmItem && typeof stuffFmItem === 'object') {
        Object.entries(stuffFmItem).forEach(([slot, fmStats]: [string, any]) => {
            if (!fmStats || typeof fmStats !== 'object') return;
            const itemId = stuffItemsSlots[slot];
            const item = itemsList.find(i => Number(i.id) === Number(itemId));
            
            const diff: Record<string, number> = {};
            const baseStats: Record<string, number> = {};
            
            // Gather max base stats
            if (item && Array.isArray(item.effects)) {
                item.effects.forEach((e: any) => {
                    const name = (e.name || "").toLowerCase();
                    const minVal = e.min !== undefined && e.min !== null ? Number(e.min) : undefined;
                    const maxVal = e.max !== undefined && e.max !== null ? Number(e.max) : undefined;
                    let val = Number(e.value) || 0;
                    if (minVal !== undefined && maxVal !== undefined) val = Math.max(minVal, maxVal);
                    else if (maxVal !== undefined) val = maxVal;
                    else if (minVal !== undefined) val = minVal;
                    
                    baseStats[name] = (baseStats[name] || 0) + val;
                });
            }

            // Compare FM stats to base stats
            for (const [stat, val] of Object.entries(fmStats)) {
                const fmVal = Number(val) || 0;
                const baseVal = baseStats[stat.toLowerCase()] || 0;
                const exo = fmVal - baseVal;
                if (exo !== 0) {
                    diff[stat.toLowerCase()] = exo;
                }
            }

            if (Object.keys(diff).length > 0) {
                computedSmithmagic[slot] = diff;
            }
        });
    }

    const numericIdMatch = id?.match(/^(\d+)/);
    const numericId = numericIdMatch ? numericIdMatch[1] : id;
    
    const thumbnail = numericId 
        ? `https://static.dofusbook.net/equipement/render/${numericId}.png`
        : undefined;

    // Robust class resolution: Dofusbook may omit or return an out-of-range
    // `character_class` (shared builds, partial responses). Never let it produce a
    // misleading "Inconnu" label — expose a validated classId (or 0) and let the
    // caller fall back to the selected class / name-based guess.
    const rawClassId = Number(raw.stuff?.character_class);
    const validClassId = Number.isFinite(rawClassId) && getDofusClassByDofusbookId(rawClassId)
        ? rawClassId
        : null;

    /**
     * 📊 Détail « équipement / base / parchotage » par caractéristique primaire
     * (colonnes `+` / `Base` / `Parcho` du panneau Dofusbook).
     *
     * `items` est obtenu par **soustraction** (`total − capital − parchotage`) : c'est
     * exactement ce que Dofusbook agrège dans sa colonne « + » (items, bonus de panoplie,
     * forgemagie globale et exo), sans avoir à tracer une seconde somme.
     * ⚠️ Vitalité : `total` est la **caractéristique** — le socle de PV de niveau
     * (`levelHp`, inclus dans `stats.vit`) n'est pas une des trois colonnes.
     */
    const characteristicTotals: Record<DofusbookCharacteristicKey, number> = {
        vi: vit - levelHp,
        sa: el_sa,
        fo: el_fo,
        in: el_in,
        ch: el_ch,
        ag: el_ag,
        pu: el_pu,
    };
    const characteristics = DOFUSBOOK_CHARACTERISTIC_CODES.reduce(
        (acc, key) => {
            const total = characteristicTotals[key];
            acc[key] = {
                total,
                items: total - capital[key] - scrollPoints[key],
                base: capital[key],
                scroll: scrollPoints[key],
            };
            return acc;
        },
        {} as Record<DofusbookCharacteristicKey, DofusbookCharacteristic>
    );

    return {
        v: 2,
        id: parseInt(id) || 0,
        name: raw.stuff?.name || "Sans nom",
        level,
        classId: validClassId ?? 0,
        className: validClassId ? getClassName(validClassId) : "",
        stats: { pa, pm, po, vit, ini, pp, cc, invo, so, retpa, retpm, epa, epm, tacle, fuite, pod },
        elements: { fo: el_fo, in: el_in, ch: el_ch, ag: el_ag, sa: el_sa, pu: el_pu },
        resists: { neutre: resN, terre: resT, feu: resF, eau: resE, air: resA, critique: resCrit, poussee: resPouss, melee: resMelee, distance: resDist, renvoi },
        damages: {
            neutre: dn, terre: dt, feu: df, eau: de, air: da, general: dom, critique: dc, poussee: dp,
            armes: do_armes, sorts: do_sorts, melee: do_melee, distance: do_dist,
            ...(do_finaux !== 0 ? { finaux: do_finaux } : {}),
        },
        items: itemsMap,
        cloths: activeCloths,
        thumbnail,
        smithmagic: computedSmithmagic,
        levelHp,
        characteristics
    };
}
