/**
 * Prérequis entre quêtes du DofusDex — règle PURE (aucun import serveur).
 *
 * Source : `startCriterion` du client (`Qf=<id>` = quête terminée), résolu en
 * `{ and: [...], or: [[...]] }` dans `DofusQuestEntry.requirements.questPrereqs`.
 *
 * Règles (mêmes invariants que le guide Rush) :
 *  - `and` : chaque prérequis connu doit être validé ;
 *  - `or` : au moins une alternative connue doit être validée ;
 *  - un prérequis inconnu de la base (`entryId` null — quête hors DofusDex ou
 *    non importée) n'est **pas vérifiable** : il ne verrouille jamais à vie ;
 *  - une quête ne se verrouille jamais elle-même.
 */

export interface DofusPrereqRef {
    /** Identifiant client de la quête (`dofusdbId`). */
    questId: number;
    name: string;
    /** Entrée `DofusQuestEntry` locale correspondante, ou `null` si non importée. */
    entryId: string | null;
    /** Fiche DofusPourLesNoobs directe si connue. */
    noobsUrl?: string | null;
    /** Fiche Dofus d'origine si la quête vient d'une autre trame. */
    dofusSlug?: string | null;
    dofusName?: string | null;
}

export interface DofusPrereqRule {
    and: DofusPrereqRef[];
    or: DofusPrereqRef[][];
}

export interface StoredQuestPrereqRef {
    id: number;
    name: string;
}

export interface StoredQuestPrereqs {
    and: StoredQuestPrereqRef[];
    or: StoredQuestPrereqRef[][];
}

/**
 * Lit `requirements.questPrereqs` (JSON stocké en base) sans le résoudre.
 * Tolérant aux données anciennes/malformées (borné, doublons retirés).
 */
export function readStoredQuestPrereqs(requirements: unknown): StoredQuestPrereqs | null {
    if (!requirements || typeof requirements !== "object" || Array.isArray(requirements)) return null;
    const raw = (requirements as Record<string, unknown>).questPrereqs;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const record = raw as Record<string, unknown>;
    const parseGroup = (input: unknown): StoredQuestPrereqRef[] => {
        if (!Array.isArray(input)) return [];
        const out: StoredQuestPrereqRef[] = [];
        const seen = new Set<number>();
        for (const item of input) {
            if (out.length >= 100) break;
            if (!item || typeof item !== "object" || Array.isArray(item)) continue;
            const entry = item as Record<string, unknown>;
            const id = typeof entry.id === "number" && Number.isInteger(entry.id) && entry.id > 0 ? entry.id : null;
            const name = typeof entry.name === "string" ? entry.name.trim() : "";
            if (id === null || !name || seen.has(id)) continue;
            seen.add(id);
            out.push({ id, name });
        }
        return out;
    };
    const and = parseGroup(record.and);
    const or: StoredQuestPrereqRef[][] = [];
    if (Array.isArray(record.or)) {
        for (const group of record.or) {
            if (or.length >= 50) break;
            const refs = parseGroup(group);
            if (refs.length > 0) or.push(refs);
        }
    }
    if (and.length === 0 && or.length === 0) return null;
    return { and, or };
}

/** Résout les références stockées vers les entrées locales (`dofusdbId` → id). */
export function resolveStoredPrereqs(
    stored: StoredQuestPrereqs | null,
    resolveEntryId: (questId: number) => string | null,
): DofusPrereqRule {
    if (!stored) return emptyPrereqRule();
    const toRef = (ref: StoredQuestPrereqRef): DofusPrereqRef => ({
        questId: ref.id,
        name: ref.name,
        entryId: resolveEntryId(ref.id),
    });
    return {
        and: stored.and.map(toRef),
        or: stored.or.map((group) => group.map(toRef)),
    };
}

export interface DofusPrereqEvaluation {
    blocked: boolean;
    /** Prérequis ET encore manquants (connus et non validés). */
    missingAnd: DofusPrereqRef[];
    /** Groupes OU non satisfaits : chaque groupe liste ses alternatives connues. */
    missingOr: DofusPrereqRef[][];
    /** Nombre total de branches manquantes (pour les compteurs). */
    missingCount: number;
}

export function emptyPrereqRule(): DofusPrereqRule {
    return { and: [], or: [] };
}

export function hasBlockingPrereqRule(rule: DofusPrereqRule | null | undefined): boolean {
    if (!rule) return false;
    return (
        rule.and.some((ref) => ref.entryId !== null) ||
        rule.or.some((group) => group.some((ref) => ref.entryId !== null))
    );
}

export function evaluateQuestPrereqs(
    rule: DofusPrereqRule | null | undefined,
    completedEntryIds: ReadonlySet<string>,
    selfEntryId?: string | null,
    completedQuestIds?: ReadonlySet<number>,
): DofusPrereqEvaluation {
    if (!rule) return { blocked: false, missingAnd: [], missingOr: [], missingCount: 0 };

    const isCompleted = (ref: DofusPrereqRef) =>
        (ref.entryId !== null && completedEntryIds.has(ref.entryId)) ||
        (completedQuestIds?.has(ref.questId) ?? false);

    const missingAnd: DofusPrereqRef[] = [];
    for (const ref of rule.and) {
        if (ref.entryId === selfEntryId) continue;
        // Un prérequis inconnu (entryId null) reste non vérifiable : s'il est
        // complété par une autre copie du Dofus (même id client), il est satisfait.
        if (ref.entryId === null && !isCompleted(ref)) continue;
        if (!isCompleted(ref)) missingAnd.push(ref);
    }

    const missingOr: DofusPrereqRef[][] = [];
    for (const group of rule.or) {
        const usable = group.filter((ref) => ref.entryId !== selfEntryId);
        if (usable.some(isCompleted)) continue;
        const known = usable.filter((ref): ref is DofusPrereqRef & { entryId: string } => ref.entryId !== null);
        // Une alternative inconnue (hors DofusDex) rend le groupe non vérifiable :
        // il ne doit jamais verrouiller à vie (même invariant que Rush).
        if (known.length === 0 || known.length < usable.length) continue;
        missingOr.push(known);
    }

    const missingCount = missingAnd.length + missingOr.length;
    return { blocked: missingCount > 0, missingAnd, missingOr, missingCount };
}

/**
 * Dévalide en cascade les quêtes qui deviennent bloquées quand `changedEntryId`
 * quitte l'ensemble des quêtes validées. Retourne les entrées dévalidées (hors
 * `changedEntryId`). Boucle jusqu'à point fixe (graphe cyclique toléré).
 */
export function cascadeBlockedDependents(
    entries: ReadonlyArray<{ entryId: string; prereqs: DofusPrereqRule | null | undefined }>,
    completedEntryIds: ReadonlySet<string>,
    changedEntryId: string,
    inProgressEntryIds?: ReadonlySet<string>,
    questIdByEntryId?: ReadonlyMap<string, number>,
): string[] {
    const remainingCompleted = new Set(completedEntryIds);
    remainingCompleted.delete(changedEntryId);
    const active = new Set<string>([...remainingCompleted, ...(inProgressEntryIds ?? [])]);
    active.delete(changedEntryId);
    const buildCompletedQuestIds = (): ReadonlySet<number> | undefined => {
        if (!questIdByEntryId) return undefined;
        const ids = new Set<number>();
        for (const id of remainingCompleted) {
            const questId = questIdByEntryId.get(id);
            if (typeof questId === "number") ids.add(questId);
        }
        return ids;
    };
    const removed: string[] = [];
    let changed = true;
    let guard = 0;
    while (changed && guard < 64) {
        changed = false;
        guard++;
        for (const entry of entries) {
            if (!active.has(entry.entryId)) continue;
            const evaluation = evaluateQuestPrereqs(
                entry.prereqs,
                remainingCompleted,
                entry.entryId,
                buildCompletedQuestIds(),
            );
            if (evaluation.blocked) {
                active.delete(entry.entryId);
                remainingCompleted.delete(entry.entryId);
                removed.push(entry.entryId);
                changed = true;
            }
        }
    }
    return removed;
}

/**
 * Première quête actionnable (non validée, non verrouillée) dans l'ordre fourni.
 * Sert au bouton « Prochaine quête » / reprise.
 */
export function findNextActionableQuest<T extends { id: string }>(
    orderedQuests: ReadonlyArray<T>,
    completedEntryIds: ReadonlySet<string>,
    ruleByEntryId: ReadonlyMap<string, DofusPrereqRule | null | undefined> | Record<string, DofusPrereqRule | null | undefined>,
    completedQuestIds?: ReadonlySet<number>,
): T | null {
    const getRule = (id: string) => {
        if (ruleByEntryId instanceof Map) return ruleByEntryId.get(id);
        return (ruleByEntryId as Record<string, DofusPrereqRule | null | undefined>)[id];
    };
    for (const quest of orderedQuests) {
        if (completedEntryIds.has(quest.id)) continue;
        if (evaluateQuestPrereqs(getRule(quest.id), completedEntryIds, quest.id, completedQuestIds).blocked) continue;
        return quest;
    }
    return null;
}
