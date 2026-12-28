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

export function formatTrialCheckedCount(checked: number, total: number): string {
    const noun = checked > 1 ? "critères cochés" : "critère coché";
    return `${checked}/${total} ${noun}`;
}

export function reorderTrialItems<T>(
    items: readonly T[],
    index: number,
    direction: "up" | "down",
): T[] {
    const next = [...items];
    const targetIndex = direction === "up" ? index - 1 : index + 1;
    if (index < 0 || index >= next.length || targetIndex < 0 || targetIndex >= next.length) {
        return next;
    }
    const [moved] = next.splice(index, 1);
    next.splice(targetIndex, 0, moved);
    return next;
}

export type TrialTemplatePreset = {
    id: "chill" | "pvm" | "pvp" | "rp";
    label: string;
    name: string;
    description: string;
    durationDays: number;
    autoValidate: boolean;
    items: readonly {
        kind: TrialCriterionKind;
        label: string;
        description: string | null;
        required: boolean;
    }[];
};

export const TRIAL_TEMPLATE_PRESETS: readonly TrialTemplatePreset[] = [
    {
        id: "chill",
        label: "Chill / Familiale",
        name: "Essai Chill (14 jours)",
        description: "Pour une guilde conviviale : charte, présence Discord et feeling général.",
        durationDays: 14,
        autoValidate: false,
        items: [
            { kind: "RULES", label: "Lire la charte de la guilde", description: null, required: true },
            { kind: "PROFILE", label: "Compléter son profil (pseudo, classe)", description: null, required: true },
            { kind: "VOICE", label: "Se présenter sur le Discord", description: "Écrit ou vocal, selon l'aisance.", required: false },
        ],
    },
    {
        id: "pvm",
        label: "PvM / DJ Test",
        name: "Essai PvM (14 jours)",
        description: "Validation par 2 donjons test, disponibilité et avis des officiers.",
        durationDays: 14,
        autoValidate: false,
        items: [
            { kind: "DUNGEON", label: "1er DJ Test validé", description: "Choisir un donjon de référence ci-dessous.", required: true },
            { kind: "DUNGEON", label: "2nd DJ Test validé", description: "Choisir un donjon de référence ci-dessous.", required: true },
            { kind: "AVAILABILITY", label: "Disponibilités renseignées", description: null, required: false },
            { kind: "CUSTOM", label: "Avis de l'état-major", description: "Esprit d'équipe et intégration.", required: false },
        ],
    },
    {
        id: "pvp",
        label: "PvP / AvA",
        name: "Essai PvP / AvA (21 jours)",
        description: "Présence vocal, défense perco et vérification de l'équipement.",
        durationDays: 21,
        autoValidate: false,
        items: [
            { kind: "RULES", label: "Lire les règles PvP / AvA", description: null, required: true },
            { kind: "VOICE", label: "Vocal opérationnel", description: "Micro / écoute fonctionnels en sortie.", required: true },
            { kind: "EVENT", label: "Participer à une défense perco ou AvA", description: null, required: true },
            { kind: "LEVEL", label: "Stuff vérifié par un officier", description: null, required: false },
        ],
    },
    {
        id: "rp",
        label: "RP / Communautaire",
        name: "Essai RP (30 jours)",
        description: "Fiche de personnage, scène d'introduction et intégration narrative.",
        durationDays: 30,
        autoValidate: false,
        items: [
            { kind: "RULES", label: "Lire la charte RP et les règles du serveur", description: null, required: true },
            { kind: "PROFILE", label: "Présentation / fiche personnage publiée", description: null, required: true },
            { kind: "EVENT", label: "Participer à une scène ou animation RP", description: null, required: true },
            { kind: "CUSTOM", label: "Rencontre avec un parrain / mentor", description: null, required: false },
        ],
    },
];

export const SUGGESTED_TRIAL_TEMPLATE = {
    name: "Parcours d'intégration (15 jours)",
    description: "Modèle de base : profil, règles, une sortie et un donjon avec la guilde.",
    durationDays: 15,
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
 * Champs dynamiques proposés en **choix direct** dans le composeur de bienvenue
 * (bouton libellé + icône qui insère le jeton au curseur — plus de bloc de balises
 * brutes à recopier à la main).
 */
export const WELCOME_TEMPLATE_FIELDS = [
    { token: "{member}", label: "Membre", hint: "Mention Discord", icon: "party.png" },
    { token: "{pseudo}", label: "Pseudo", hint: "Pseudo Dofus", icon: "parchment.png" },
    { token: "{guild}", label: "Guilde", hint: "Nom de la guilde", icon: "guilde-et-mules.png" },
    { token: "{classe}", label: "Classe", hint: "Classe Dofus", icon: "shiny-sword.png" },
    { token: "{niveau}", label: "Niveau", hint: "Niveau du personnage", icon: "experience.png" },
    { token: "{succes}", label: "Succès", hint: "Nombre de succès", icon: "trophy-1.png" },
    { token: "{serveur}", label: "Serveur", hint: "Serveur Dofus", icon: "zaap.png" },
] as const;

/** Insère un champ dynamique au curseur borné dans le texte courant. */
export function insertWelcomeTemplateField(
    value: string,
    token: string,
    selectionStart?: number | null,
    selectionEnd?: number | null,
    maxLength = 2000,
): { value: string; cursor: number } {
    const safe = typeof value === "string" ? value : "";
    const start = Math.max(0, Math.min(safe.length, selectionStart ?? safe.length));
    const end = Math.max(start, Math.min(safe.length, selectionEnd ?? start));
    const candidate = `${safe.slice(0, start)}${token}${safe.slice(end)}`;
    // Refus propre plutôt qu'une troncature qui couperait le jeton (`{serveur` → `{serv`).
    if (candidate.length > maxLength) return { value: safe, cursor: start };
    return { value: candidate, cursor: start + token.length };
}

/** Champs remis à zéro quand on retire une cible de donjon/titan (libellé auto compris). */
export function clearTrialTargetFields(): {
    targetId: null;
    targetName: null;
    targetImageUrl: null;
    label: "";
    description: "";
} {
    return { targetId: null, targetName: null, targetImageUrl: null, label: "", description: "" };
}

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

export type WelcomePreviewPart = { kind: "text"; text: string } | { kind: "mention"; text: string };

/**
 * Transforme les mentions Discord brutes (`<@id>` ou `<@!id>`) en segments lisibles
 * pour l'aperçu UI (jamais de snowflake brut à l'écran).
 */
export function splitWelcomePreviewParts(template: string, displayName: string): WelcomePreviewPart[] {
    const safe = typeof template === "string" ? template : "";
    const label = displayName.trim() ? `@${displayName.trim()}` : "@Membre";
    const parts: WelcomePreviewPart[] = [];
    const regex = /<@!?\d{5,25}>/g;
    let lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(safe)) !== null) {
        if (match.index > lastIndex) {
            parts.push({ kind: "text", text: safe.slice(lastIndex, match.index) });
        }
        parts.push({ kind: "mention", text: label });
        lastIndex = regex.lastIndex;
    }
    if (lastIndex < safe.length) {
        parts.push({ kind: "text", text: safe.slice(lastIndex) });
    }
    return parts.length > 0 ? parts : [{ kind: "text", text: safe }];
}

/** Ajoute un mot personnel du staff à la description d'embed sans modifier le modèle. */
export function appendWelcomePersonalNote(description: string, personalNote?: string | null): string {
    const note = typeof personalNote === "string" ? personalNote.trim().slice(0, 400) : "";
    if (!note) return description.slice(0, 3400);
    const separator = description.trim().length > 0 ? "\n\n" : "";
    return `${description}${separator}💬 ${note}`.slice(0, 3400);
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
