/**
 * Période d'essai & embed de bienvenue — règles pures partagées UI/actions.
 *
 * - catalogue des types de critères d'essai ;
 * - progression d'une checklist (obligatoires vs optionnels) ;
 * - snapshot d'un modèle vers la copie d'un membre ;
 * - rendu des placeholders de l'embed de bienvenue et whitelist de ping.
 */

export const TRIAL_CRITERION_KINDS = [
    { id: "DUNGEON", label: "Donjon", hint: "Choisi dans le catalogue local (icône, niveau, boss)." },
    { id: "BOSS", label: "Boss / Titan", hint: "Titan ou boss de donjon à vaincre." },
    { id: "SUCCESS", label: "Succès", hint: "Succès ou défi à valider." },
    { id: "QUEST", label: "Quête / Dofus", hint: "Quête, Dofus ou étape de progression." },
    { id: "PROFILE", label: "Profil complet", hint: "Pseudo, classe, présentation et activités." },
    { id: "AVAILABILITY", label: "Disponibilités", hint: "Semaine type renseignée." },
    { id: "EVENT", label: "Événement / Raid", hint: "Participation à une sortie ou un raid." },
    { id: "VOICE", label: "Vocal / Discord", hint: "Présence sur le Discord / en vocal." },
    { id: "LEVEL", label: "Niveau / Stuff / Métier", hint: "Niveau 200, stuff validé, métier." },
    { id: "CUSTOM", label: "Critère libre", hint: "Titre, description et lien libres." },
    { id: "RULES", label: "Règlement & charte", hint: "Lecture et acceptation du règlement." },
] as const;

export type TrialCriterionKind = (typeof TRIAL_CRITERION_KINDS)[number]["id"];
const KIND_IDS = new Set<string>(TRIAL_CRITERION_KINDS.map((kind) => kind.id));

export function isTrialCriterionKind(value: unknown): value is TrialCriterionKind {
    return typeof value === "string" && KIND_IDS.has(value);
}

export function trialCriterionLabel(kind: string): string {
    return TRIAL_CRITERION_KINDS.find((entry) => entry.id === kind)?.label ?? "Critère";
}

export type TrialTemplateItemSnapshot = {
    order: number;
    kind: TrialCriterionKind;
    label: string;
    description: string | null;
    required: boolean;
    targetId: string | null;
    targetName: string | null;
    targetImageUrl: string | null;
    targetMeta: unknown | null;
};

export type TrialChecklistProgress = {
    total: number;
    required: number;
    checked: number;
    requiredChecked: number;
    allRequiredChecked: boolean;
    percent: number;
};

/** Progression : seuls les critères **obligatoires** conditionnent la validation. */
export function summarizeTrialProgress(
    items: readonly { required: boolean; checked: boolean }[],
): TrialChecklistProgress {
    const total = items.length;
    const required = items.filter((item) => item.required).length;
    const checked = items.filter((item) => item.checked).length;
    const requiredChecked = items.filter((item) => item.required && item.checked).length;
    return {
        total,
        required,
        checked,
        requiredChecked,
        allRequiredChecked: required > 0 && requiredChecked === required,
        percent: total > 0 ? Math.round((checked / total) * 100) : 0,
    };
}

/** Copie d'un modèle de critères pour un membre (snapshot indépendant du modèle). */
export function buildTrialSnapshot(
    items: readonly Omit<TrialTemplateItemSnapshot, "order">[],
): TrialTemplateItemSnapshot[] {
    return items.map((item, index) => ({
        order: index,
        kind: isTrialCriterionKind(item.kind) ? item.kind : "CUSTOM",
        label: item.label.trim().slice(0, 160),
        description: item.description?.trim() ? item.description.trim().slice(0, 600) : null,
        required: item.required !== false,
        targetId: item.targetId?.trim() || null,
        targetName: item.targetName?.trim() || null,
        targetImageUrl: item.targetImageUrl?.trim() || null,
        targetMeta: item.targetMeta ?? null,
    }));
}

export const SUGGESTED_TRIAL_TEMPLATE = {
    name: "Parcours d'intégration (15 jours)",
    description: "Modèle de base : profil, règles, une sortie et un donjon avec la guilde.",
    autoValidate: false,
    items: [
        { kind: "PROFILE" as const, label: "Compléter mon profil de guilde", description: "Pseudo Dofus, classe, présentation et activités.", required: true },
        { kind: "RULES" as const, label: "Lire et comprendre le règlement intérieur", description: null, required: true },
        { kind: "VOICE" as const, label: "Rejoindre le Discord et passer en vocal", description: "Au moins une fois lors d'une sortie.", required: false },
        { kind: "EVENT" as const, label: "Participer à au moins une sortie de guilde", description: "Donjon, quête, farm ou raid.", required: true },
        { kind: "DUNGEON" as const, label: "Faire un donjon avec la guilde", description: null, required: true },
        { kind: "CUSTOM" as const, label: "Avis du parrain / de l'état-major", description: "Intégration et ambiance générale.", required: false },
    ],
};

export type WelcomeTemplateVars = {
    /** Mention Discord complète (`<@id>`) ou pseudo. */
    memberMention: string;
    memberName: string;
    guild: string;
    classe: string;
    niveau: string;
    succes: string;
    serveur: string;
};

/**
 * Remplace les placeholders d'un embed de bienvenue.
 * `{member}` / `{user}` / `{nickname}` → mention ; `{pseudo}` → nom ;
 * `{guild}`, `{serveur}`, `{classe}`, `{niveau}`, `{succes}`.
 * Sortie bornée à 3 000 caractères (limite description Discord 4 096).
 */
export function fillWelcomeTemplate(template: string, vars: WelcomeTemplateVars): string {
    const safe = typeof template === "string" ? template : "";
    const values: Record<string, string> = {
        member: vars.memberMention,
        user: vars.memberMention,
        nickname: vars.memberMention,
        pseudo: vars.memberName,
        guild: vars.guild,
        serveur: vars.serveur,
        classe: vars.classe,
        niveau: vars.niveau,
        succes: vars.succes,
    };
    // Remplacement en une passe avec fonction : aucune ré-expansion d'un placeholder contenu
    // dans un pseudo, et aucun motif `$&`/`$'` interprété par String.replace.
    const replaced = safe.replace(
        /\{(member|user|nickname|pseudo|guild|serveur|classe|niveau|succes)\}/gi,
        (_match, key: string) => values[key.toLowerCase()] ?? "",
    );
    return replaced.slice(0, 3000);
}

/** Ne garde que les rôles explicitement autorisés par la whitelist de la guilde. */
export function filterAllowedPingRoleIds(
    requested: readonly (string | null | undefined)[],
    whitelist: readonly (string | null | undefined)[],
): string[] {
    const allowed = new Set(whitelist.filter((id): id is string => typeof id === "string" && id.trim().length > 0));
    const out: string[] = [];
    for (const id of requested) {
        if (typeof id === "string" && allowed.has(id) && !out.includes(id)) out.push(id);
    }
    return out.slice(0, 10);
}

/** Mention textuelle (hors embed) à partir des rôles whitelistés. */
export function buildWelcomeMentionLine(roleIds: readonly string[]): string {
    return roleIds
        .filter((id) => typeof id === "string" && /^\d{5,25}$/.test(id))
        .map((id) => `<@&${id}>`)
        .join(" ");
}
