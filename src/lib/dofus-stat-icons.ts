/**
 * Icônes officielles des statistiques Dofus (assets locaux `public/assets/dofus/stats/`).
 *
 * Source unique pour associer un effet natif (libellé FR résolu ou caractéristique)
 * à son pictogramme, sans requête réseau. Les libellés sont normalisés (sans accents,
 * minuscules) et testés du plus spécifique au plus générique.
 */

export const STAT_ICON_URLS = {
    pv: "/assets/dofus/stats/pv.png",
    pa: "/assets/dofus/stats/pa.png",
    pm: "/assets/dofus/stats/pm.png",
    po: "/assets/dofus/stats/po.png",
    pod: "/assets/dofus/stats/pod.png",
    pp: "/assets/dofus/stats/pp.png",
    puissance: "/assets/dofus/stats/puissance.png",
    sagesse: "/assets/dofus/stats/sagesse.png",
    terre: "/assets/dofus/stats/terre.png",
    feu: "/assets/dofus/stats/feu.png",
    eau: "/assets/dofus/stats/eau.png",
    air: "/assets/dofus/stats/air.png",
    neutre: "/assets/dofus/stats/neutre.png",
    dommages: "/assets/dofus/stats/dommages.png",
    dmgArme: "/assets/dofus/stats/dmgArme.png",
    dmgCritique: "/assets/dofus/stats/dmgCritique.png",
    dmgDistance: "/assets/dofus/stats/dmgDistance.png",
    dmgMelee: "/assets/dofus/stats/dmgMelee.png",
    dmgSort: "/assets/dofus/stats/dmgSort.png",
    doFinaux: "/assets/dofus/stats/doFinaux.png",
    critique: "/assets/dofus/stats/critique.png",
    resCritique: "/assets/dofus/stats/resCritique.png",
    resPoussee: "/assets/dofus/stats/resPoussee.png",
    resTerre: "/assets/dofus/stats/resTerre.png",
    resFeu: "/assets/dofus/stats/resFeu.png",
    resEau: "/assets/dofus/stats/resEau.png",
    resAir: "/assets/dofus/stats/resAir.png",
    resNeutre: "/assets/dofus/stats/resNeutre.png",
    resMelee: "/assets/dofus/stats/resMelee.png",
    resDistance: "/assets/dofus/stats/resDistance.png",
    initiative: "/assets/dofus/stats/initiative.png",
    invocation: "/assets/dofus/stats/invocation.png",
    soin: "/assets/dofus/stats/soin.png",
    fuite: "/assets/dofus/stats/fuite.png",
    tacle: "/assets/dofus/stats/tacle.png",
    esquivePA: "/assets/dofus/stats/esquivePA.png",
    esquivePM: "/assets/dofus/stats/esquivePM.png",
    retraitPA: "/assets/dofus/stats/retraitPA.png",
    retraitPM: "/assets/dofus/stats/retraitPM.png",
    renvoi: "/assets/dofus/stats/renvoi.png",
    erosion: "/assets/dofus/stats/erosion.png",
    bouclier: "/assets/dofus/stats/bouclier.png",
    sablier: "/assets/dofus/stats/sablier.png",
} as const;

export type StatIconKey = keyof typeof STAT_ICON_URLS;

const RULES: { pattern: RegExp; icon: StatIconKey }[] = [
    // Spécifiques avant les génériques
    { pattern: /\bchance critique\b/, icon: "critique" },
    { pattern: /\bdommages? critiques?\b/, icon: "dmgCritique" },
    { pattern: /\bresistances? critiques?\b/, icon: "resCritique" },
    { pattern: /\bdommages? (?:de )?poussee\b/, icon: "dommages" },
    { pattern: /\bresistances? (?:a la )?poussee\b/, icon: "resPoussee" },
    { pattern: /\bdommages? (?:de )?melee\b/, icon: "dmgMelee" },
    { pattern: /\bresistances? (?:au )?melee\b/, icon: "resMelee" },
    { pattern: /\bdommages? (?:de )?distance\b/, icon: "dmgDistance" },
    { pattern: /\bresistances? (?:a la )?distance\b/, icon: "resDistance" },
    { pattern: /\bdommages? (?:de )?sorts?\b/, icon: "dmgSort" },
    { pattern: /\bdommages? (?:de )?arme\b/, icon: "dmgArme" },
    { pattern: /\bdommages? finaux?\b/, icon: "doFinaux" },
    { pattern: /\bdommages? (?:de )?neutres?\b/, icon: "neutre" },
    { pattern: /\bdommages? (?:de )?terre\b/, icon: "terre" },
    { pattern: /\bdommages? (?:de )?feu\b/, icon: "feu" },
    { pattern: /\bdommages? (?:de )?eau\b/, icon: "eau" },
    { pattern: /\bdommages? (?:de )?air\b/, icon: "air" },
    { pattern: /\bvol de vie\b/, icon: "soin" },
    { pattern: /\besquive pa\b/, icon: "esquivePA" },
    { pattern: /\besquive pm\b/, icon: "esquivePM" },
    { pattern: /\bretrait pa\b/, icon: "retraitPA" },
    { pattern: /\bretrait pm\b/, icon: "retraitPM" },
    { pattern: /\bresistances? (?:au |a la |a l')?terre\b/, icon: "resTerre" },
    { pattern: /\bresistances? (?:au |a la |a l')?feu\b/, icon: "resFeu" },
    { pattern: /\bresistances? (?:a l')?eau\b/, icon: "resEau" },
    { pattern: /\bresistances? (?:a l')?air\b/, icon: "resAir" },
    { pattern: /\bresistances? (?:au |a la |a l')?neutres?\b/, icon: "resNeutre" },
    { pattern: /\btacle\b/, icon: "tacle" },
    { pattern: /\bfuite\b/, icon: "fuite" },
    { pattern: /\bprospection\b/, icon: "pp" },
    { pattern: /\bportee\b/, icon: "po" },
    { pattern: /\bpoints? d'?action\b|^pa$/, icon: "pa" },
    { pattern: /\bpoints? de mouvement\b|^pm$/, icon: "pm" },
    { pattern: /\bvitalite\b/, icon: "pv" },
    { pattern: /\bsagesse\b/, icon: "sagesse" },
    { pattern: /\bpuissance\b/, icon: "puissance" },
    { pattern: /\bagilite\b/, icon: "air" },
    { pattern: /\bforce\b/, icon: "terre" },
    { pattern: /\bintelligence\b/, icon: "feu" },
    { pattern: /\bchance\b/, icon: "eau" },
    { pattern: /\binitiative\b/, icon: "initiative" },
    { pattern: /\binvocations?\b/, icon: "invocation" },
    { pattern: /\bpods?\b/, icon: "pod" },
    { pattern: /\bsoins?\b/, icon: "soin" },
    { pattern: /\brenvoi\b/, icon: "renvoi" },
    { pattern: /\berosion\b/, icon: "erosion" },
    { pattern: /\bboucliers?\b/, icon: "bouclier" },
    { pattern: /\bdommages?\b/, icon: "dommages" },
    { pattern: /\bsablier\b|\btour supplementaire\b/, icon: "sablier" },
    { pattern: /\bresistances?\b/, icon: "resNeutre" },
];

/** Identifiants de caractéristiques DofusDB connus (repli quand le libellé manque). */
const CHARACTERISTIC_ICONS: Record<number, StatIconKey> = {
    1: "pa",
    11: "pv",
    125: "pv",
    12: "sagesse",
    13: "eau",
    14: "air",
    15: "feu",
    16: "terre",
    18: "po",
    19: "pp",
    23: "pm",
    25: "puissance",
    26: "soin",
    28: "soin",
    80: "resNeutre",
    83: "resNeutre",
    87: "resCritique",
    412: "resNeutre",
};

export function normalizeStatLabel(label: unknown): string {
    if (typeof label !== "string") return "";
    return label
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[’']/g, "'")
        .replace(/[^a-z0-9' ]+/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

/** URL locale du pictogramme correspondant à un libellé de statistique. */
export function statIconForLabel(label: unknown): string | null {
    const normalized = normalizeStatLabel(label);
    if (!normalized) return null;
    for (const rule of RULES) {
        if (rule.pattern.test(normalized)) return STAT_ICON_URLS[rule.icon];
    }
    return null;
}

/** URL locale du pictogramme d'un effet natif enrichi (`label`, `characteristic`). */
export function statIconForEffect(effect: unknown): string | null {
    if (!effect || typeof effect !== "object") return null;
    const record = effect as Record<string, unknown>;
    const byLabel = statIconForLabel(record.label);
    if (byLabel) return byLabel;
    const characteristic = Number(record.characteristic);
    if (Number.isInteger(characteristic) && CHARACTERISTIC_ICONS[characteristic]) {
        return STAT_ICON_URLS[CHARACTERISTIC_ICONS[characteristic]];
    }
    return null;
}

/**
 * Pictogrammes locaux des caractéristiques DofusDB (`iconKey` `tx_*` du référentiel
 * `/characteristics`), repli sur le libellé FR pour les clés vides.
 */
const CHARACTERISTIC_ICON_KEYS: Record<string, string> = {
    tx_agility: STAT_ICON_URLS.air,
    tx_agilityres: STAT_ICON_URLS.resAir,
    tx_chance: STAT_ICON_URLS.eau,
    tx_chanceres: STAT_ICON_URLS.resEau,
    tx_intelligence: STAT_ICON_URLS.feu,
    tx_intelligenceres: STAT_ICON_URLS.resFeu,
    tx_strength: STAT_ICON_URLS.terre,
    tx_strengthres: STAT_ICON_URLS.resTerre,
    tx_neutral: STAT_ICON_URLS.neutre,
    tx_neutralres: STAT_ICON_URLS.resNeutre,
    tx_vitality: STAT_ICON_URLS.pv,
    tx_wisdom: STAT_ICON_URLS.sagesse,
    tx_crit: STAT_ICON_URLS.critique,
    tx_criticaldamage: STAT_ICON_URLS.dmgCritique,
    tx_criticalreduction: STAT_ICON_URLS.resCritique,
    tx_damage: STAT_ICON_URLS.dommages,
    tx_damagespercent: STAT_ICON_URLS.puissance,
    tx_damagemelee: STAT_ICON_URLS.dmgMelee,
    tx_resmelee: STAT_ICON_URLS.resMelee,
    tx_distance: STAT_ICON_URLS.dmgDistance,
    tx_distanceres: STAT_ICON_URLS.resDistance,
    tx_spells: STAT_ICON_URLS.dmgSort,
    tx_spellsres: STAT_ICON_URLS.bouclier,
    tx_trap: STAT_ICON_URLS.dommages,
    tx_trapp: STAT_ICON_URLS.puissance,
    tx_trapppercent: STAT_ICON_URLS.puissance,
    tx_dodgeap: STAT_ICON_URLS.esquivePA,
    tx_dodgemp: STAT_ICON_URLS.esquivePM,
    tx_attackap: STAT_ICON_URLS.retraitPA,
    tx_attackmp: STAT_ICON_URLS.retraitPM,
    tx_tackle: STAT_ICON_URLS.tacle,
    tx_escape: STAT_ICON_URLS.fuite,
    tx_initiative: STAT_ICON_URLS.initiative,
    tx_summonablecreaturesboost: STAT_ICON_URLS.invocation,
    tx_range: STAT_ICON_URLS.po,
    tx_pods: STAT_ICON_URLS.pod,
    tx_prospecting: STAT_ICON_URLS.pp,
    tx_heal: STAT_ICON_URLS.soin,
    tx_return: STAT_ICON_URLS.renvoi,
    tx_push: STAT_ICON_URLS.resPoussee,
    tx_pushreduction: STAT_ICON_URLS.resPoussee,
    tx_weapon: STAT_ICON_URLS.dmgArme,
    tx_weaponres: STAT_ICON_URLS.bouclier,
    tx_weapondamage: STAT_ICON_URLS.dmgArme,
};

const ELEMENT_NAME_ICONS: Record<string, string> = {
    air: STAT_ICON_URLS.air,
    terre: STAT_ICON_URLS.terre,
    feu: STAT_ICON_URLS.feu,
    eau: STAT_ICON_URLS.eau,
    neutre: STAT_ICON_URLS.neutre,
};

/** URL locale du pictogramme d'une caractéristique (`{ name, keyword, iconKey }`). */
export function statIconForCharacteristic(
    characteristic: { name?: unknown; keyword?: unknown; iconKey?: unknown } | null | undefined,
): string | null {
    if (!characteristic) return null;
    const iconKey = String(characteristic.iconKey ?? "").trim().toLowerCase();
    if (iconKey) {
        const mapped = CHARACTERISTIC_ICON_KEYS[iconKey];
        if (mapped) return mapped;
    }
    const normalizedName = normalizeStatLabel(characteristic.name);
    const keyword = String(characteristic.keyword ?? "").trim().toLowerCase();
    if (normalizedName.includes("alignement") || keyword.startsWith("alignement")) {
        return "/assets/dofus/icons/flag.png";
    }
    if (ELEMENT_NAME_ICONS[normalizedName]) return ELEMENT_NAME_ICONS[normalizedName];
    const byLabel = statIconForLabel(characteristic.name);
    if (byLabel) return byLabel;
    const numericCharacteristic = Number(characteristic.keyword);
    if (Number.isInteger(numericCharacteristic) && CHARACTERISTIC_ICONS[numericCharacteristic]) {
        return STAT_ICON_URLS[CHARACTERISTIC_ICONS[numericCharacteristic]];
    }
    return null;
}
