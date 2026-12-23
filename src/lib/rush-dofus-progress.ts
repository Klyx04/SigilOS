/**
 * Progression d'un membre **sur un Dofus** — règle pure (modale « Progression Guilde par Dofus »).
 *
 * Pourquoi ce module : la progression est stockée par **bloc** (`PlayerGuideProgress.milestoneId`)
 * et par **étape** (`completedSteps`, clés `<subGuideRef>-<n>` / `<subGuideRef>-all`, cf.
 * `buildMilestoneStepKeys`), avec une étape courante (`currentStep`). La modale doit répondre à
 * « sur quelle quête en est-il, dans quelle catégorie » — sans requête supplémentaire, donc à
 * partir de ces trois choses.
 *
 * Une quête est **faite** quand **toutes** ses étapes le sont. L'étape courante du joueur est
 * prioritaire ; à défaut on retombe sur la première quête non terminée, et si tout est fait,
 * il n'y a plus de quête courante (on n'invente pas une position).
 */

import { isRushSequenceBannerMarker } from "@/lib/rush-block-types";
import { buildMilestoneStepKeys } from "@/lib/guide-progress-helpers";
import { collapseChoiceGroups } from "@/lib/rush-choice-groups";
import type { RushActivityTag } from "@/types/rush-guide-types";

export type DofusQuestRef = {
    /** Bloc qui porte la quête (catégorie affichée). */
    milestoneId: string;
    /** Catégorie / chapitre du bloc (`chapterLabel` à défaut le titre). */
    category: string;
    /** Titre du bloc porteur (`GuideMilestone.title`) — plus précis que le chapitre. */
    blockTitle?: string;
    /** Nom de la quête (libellé affiché). */
    label: string;
    /** `subGuideRef` : préfixe des clés d'étapes. */
    step: string;
    /** Nombre d'étapes de la quête (1 pour une quête « -all »). */
    steps: number;
    /** Id de la séquence Rush — cible du clic « ouvrir la quête » dans la timeline. */
    sequenceId?: string;
    /**
     * Étape à **choix exclusif** : une seule variante est jouée. `step` est le
     * représentant, `variantSteps` porte toutes les variantes. Une étape compte pour
     * **une** quête (règle 26/11/2026 : la fiche Dofus affichait 17/18 pour 17 quêtes).
     */
    variantSteps?: string[];
    /** Ids de séquence des variantes (surfaces qui lisent des ids, pas des clés). */
    variantSequenceIds?: string[];
    /** Nombre de variantes, pour l'affichage « N variantes » de la fiche. */
    variantCount?: number;
};

export type MemberDofusProgress = {
    done: number;
    total: number;
    pct: number;
    /** Quête en cours, ou `null` si le Dofus est terminé (ou vide). */
    current: DofusQuestRef | null;
    /** Position (1-based) de la quête en cours, 0 si aucune. */
    currentIndex: number;
    /** Dernière quête terminée, `null` si rien n'est fait. */
    lastDone: DofusQuestRef | null;
};

/** Statut d'une **quête** dans la fiche d'un Dofus (interne et public). */
export type DofusQuestMemberStatus = {
    /** Nom affichable (personnage / pseudo du profil), borné par `questStatusForMembers`. */
    name: string;
    avatar?: string | null;
    /** Classe Dofus du personnage (icône à côté du pseudo). */
    dofusClass?: string | null;
    /** Vrai pour le lecteur lui-même — la fiche affiche le badge « Moi ». */
    isViewer?: boolean;
    /** Mule d'un personnage principal : pseudo du principal (étiquette « mule de X »). */
    muleOf?: string | null;
    /** Pseudo du compte propriétaire (regroupement principal + mules). */
    ownerName?: string | null;
    done: boolean;
    /** La personne est sur cette quête (repère « Je suis ici »). */
    current: boolean;
};

/** Statut d'une **quête** dans la fiche d'un Dofus (interne et public). */
export type DofusQuestStatus = {
    id: string;
    /** Id de la séquence Rush (clic vers la timeline), quand il est connu. */
    sequenceId?: string;
    /** Étape à choix : nombre de variantes (affichage « N variantes »). */
    variantCount?: number;
    name: string;
    category: string;
    /** Titre du bloc porteur, quand il est connu. */
    blockTitle?: string;
    /** Au moins une personne (ou le lecteur) a toutes les étapes de la quête. */
    done: boolean;
    /** Quelqu'un est actuellement sur cette quête (« rendu là »). */
    current: boolean;
    /** Communauté : nombre de personnes ayant validé la quête. */
    membersDone?: number;
    /** Communauté : nombre de personnes actuellement sur la quête. */
    membersHere?: number;
    /** Membres qui ont validé la quête ou qui y sont — jamais les « à faire ». */
    members?: DofusQuestMemberStatus[];
};

/** Forme minimale d'une séquence, partagée par le dashboard, le public et la communauté. */
type DofusQuestSequenceLike = {
    id?: string;
    subGuideRef: string;
    subGuideName?: string | null;
    stepFrom?: number | null;
    stepTo?: number | null;
    isSuccess?: boolean;
    activityTags?: unknown;
};

/** Une séquence à variantes exclusives compte pour **une** étape. */
function sequenceStepCount(seq: DofusQuestSequenceLike): number {
    return seq.stepFrom != null && seq.stepTo != null
        ? Math.max(1, seq.stepTo - seq.stepFrom + 1)
        : 1;
}

/**
 * Quêtes d'un **bloc** pour la fiche Dofus, avec les étapes à choix **repliées**.
 *
 * Mesure du 26/11/2026 : la fiche Turquoise comptait les deux variantes de l'étape 66
 * comme deux quêtes (17/18, une « À faire » alors que l'autre était validée). Le bloc,
 * lui, comptait déjà une étape (`stepCounts`). Cette fonction construit la même unité :
 * un ref par quête simple, **un** ref par groupe de choix (variantes listées dans
 * `variantSteps`), et les encarts Conseil/Combat exclus.
 */
export function dofusQuestRefsForMilestone(
    milestone: {
        id: string;
        title: string;
        chapterLabel?: string | null;
        sequences: DofusQuestSequenceLike[];
    },
    options: { excludeSuccesses?: boolean } = {}
): DofusQuestRef[] {
    const category = milestone.chapterLabel ?? milestone.title;
    const normalized = milestone.sequences.map((sequence, index) => ({
        ...sequence,
        id: sequence.id ?? `__seq-${index}-${sequence.subGuideRef}`,
    }));
    const sequences = normalized.filter((sequence) => {
        const tags = Array.isArray(sequence.activityTags)
            ? (sequence.activityTags as RushActivityTag[])
            : [];
        if (tags.some((tag) => isRushSequenceBannerMarker(tag))) return false;
        if (options.excludeSuccesses && sequence.isSuccess) return false;
        return true;
    });

    return collapseChoiceGroups(sequences).map((item) => {
        if (item.kind === "sequence") {
            return {
                milestoneId: milestone.id,
                category,
                blockTitle: milestone.title,
                label: item.seq.subGuideName || item.seq.subGuideRef,
                step: item.seq.subGuideRef,
                steps: sequenceStepCount(item.seq),
                sequenceId: item.seq.id,
            };
        }
        const first = item.sequences[0];
        return {
            milestoneId: milestone.id,
            category,
            blockTitle: milestone.title,
            label: item.label || first.subGuideName || item.group,
            step: first.subGuideRef,
            steps: 1,
            sequenceId: first.id,
            variantSteps: item.sequences.map((sequence) => sequence.subGuideRef),
            variantSequenceIds: item.sequences.map((sequence) => sequence.id),
            variantCount: item.sequences.length,
        };
    });
}

export function questAllStepKeys(
    quest: Pick<DofusQuestRef, "step" | "steps" | "variantSteps">
): string[] {
    const steps = quest.variantSteps?.filter((step): step is string => !!step) ?? [];
    const keys = new Set<string>();
    for (const step of steps.length > 0 ? steps : [quest.step]) {
        for (const key of questStepKeys({ step, steps: quest.steps })) keys.add(key);
    }
    return [...keys];
}

/**
 * Statut de chaque quête d'un Dofus pour un groupe de personnes.
 *
 * Une quête est « validée » quand **toutes ses étapes** le sont (`isQuestDone`) ; elle est
 * « en cours » quand l'étape courante d'une personne appartient à ses clés. Le lecteur
 * (mode personnel) passe par la même règle : il est un groupe d'une personne.
 *
 * `members` ne liste que les personnes **qui ont validé la quête ou qui y sont** : la fiche
 * ne remplit pas une liste avec des « à faire ». Le nom est facultatif — sans nom, la
 * personne compte dans les totaux mais n'est pas inventée à l'écran.
 */
export function questStatusForMembers(
    quests: DofusQuestRef[],
    members: ReadonlyArray<{
        completedSteps?: Iterable<string>;
        currentStep?: string | null;
        name?: string | null;
        avatar?: string | null;
        dofusClass?: string | null;
        isViewer?: boolean;
        /** Mule d'un principal : pseudo du principal. */
        muleOf?: string | null;
        /** Pseudo du compte propriétaire. */
        ownerName?: string | null;
    }>
): DofusQuestStatus[] {
    return quests.map((quest) => {
        const keys = questAllStepKeys(quest);
        let membersDone = 0;
        let membersHere = 0;
        const listed: DofusQuestMemberStatus[] = [];
        for (const member of members) {
            const steps = new Set(member.completedSteps ?? []);
            const done = isQuestDone(quest, steps);
            const current = !done && !!member.currentStep && keys.includes(member.currentStep);
            if (done) {
                membersDone += 1;
            } else if (current) {
                membersHere += 1;
            }
            const name =
                typeof member.name === "string" ? member.name.trim().slice(0, 80) : "";
            if (!name || (!done && !current)) continue;
            listed.push({
                name,
                avatar: member.avatar ?? null,
                dofusClass: member.dofusClass ?? null,
                isViewer: member.isViewer === true,
                ...(member.muleOf ? { muleOf: member.muleOf } : {}),
                ...(member.ownerName ? { ownerName: member.ownerName } : {}),
                done,
                current,
            });
        }
        return {
            id: quest.step,
            ...(quest.sequenceId ? { sequenceId: quest.sequenceId } : {}),
            ...(quest.variantCount ? { variantCount: quest.variantCount } : {}),
            name: quest.label,
            category: quest.category,
            ...(quest.blockTitle ? { blockTitle: quest.blockTitle } : {}),
            done: membersDone > 0,
            current: membersHere > 0,
            membersDone,
            membersHere,
            members: listed,
        };
    });
}

/**
 * Regroupe des **personnages** par **compte** (propriétaire) pour les fiches Dofus.
 *
 * Regroupement par compte : chaque compte est un groupe, et chaque personnage (principal
 * + mules) reste listé avec sa classe et sa progression (composant partagé
 * `RushAccountCharacters`). Le propriétaire est `ownerName`, sinon `muleOf`, sinon `name`.
 * L'ordre de première apparition est conservé ; une mule peut précéder son principal.
 */
export function groupDofusMembersByOwner<
    T extends { name: string; muleOf?: string | null; ownerName?: string | null },
>(members: ReadonlyArray<T>): Array<{ owner: string; members: T[] }> {
    const groups = new Map<string, T[]>();
    for (const member of members) {
        const owner = (member.ownerName?.trim() || member.muleOf?.trim() || member.name).trim();
        if (!owner) continue;
        const list = groups.get(owner) ?? [];
        list.push(member);
        groups.set(owner, list);
    }
    return [...groups.entries()].map(([owner, grouped]) => ({
        owner,
        members: grouped,
    }));
}

/** Clés d'étapes d'une quête (`-all` et `-1` coexistent pour une quête non découpée). */
export function questStepKeys(quest: Pick<DofusQuestRef, "step" | "steps">): string[] {
    if (quest.steps <= 1) return [`${quest.step}-all`, `${quest.step}-1`];
    return Array.from({ length: quest.steps }, (_, index) => `${quest.step}-${index + 1}`);
}

/** Une quête est faite quand toutes ses étapes sont cochées. */
export function isQuestDone(
    quest: Pick<DofusQuestRef, "step" | "steps" | "variantSteps">,
    completedSteps: ReadonlySet<string>
): boolean {
    const variants = quest.variantSteps?.filter((step): step is string => !!step) ?? [];
    const steps = variants.length > 1 ? variants : [quest.step];
    return steps.some((step) => {
        const single = { step, steps: quest.steps };
        return quest.steps <= 1
            ? completedSteps.has(`${step}-all`) || completedSteps.has(`${step}-1`)
            : questStepKeys(single).every((key) => completedSteps.has(key));
    });
}

/**
 * Variante « ids de séquence » de `isQuestDone` pour les surfaces qui ne manipulent
 * que des ids (guide public, progression locale). Une étape à choix est validée dès
 * qu'**une** de ses variantes l'est.
 */
export function isQuestDoneBySequenceIds(
    quest: Pick<DofusQuestRef, "sequenceId" | "variantSequenceIds">,
    completedSequenceIds: ReadonlySet<string>
): boolean {
    const ids =
        quest.variantSequenceIds && quest.variantSequenceIds.length > 0
            ? quest.variantSequenceIds
            : quest.sequenceId
              ? [quest.sequenceId]
              : [];
    return ids.some((id) => completedSequenceIds.has(id));
}

/** Progression d'un membre sur une liste ordonnée de quêtes d'un Dofus. */
export function memberDofusProgress(
    quests: DofusQuestRef[],
    completedSteps: Iterable<string>,
    currentStep: string | null | undefined
): MemberDofusProgress {
    const completed = new Set(completedSteps);
    const total = quests.length;
    const done = quests.filter((quest) => isQuestDone(quest, completed)).length;
    const pct = total > 0 ? Math.round((done / total) * 100) : 0;

    let lastDone: DofusQuestRef | null = null;
    for (const quest of quests) {
        if (isQuestDone(quest, completed)) lastDone = quest;
    }

    // 1. L'étape courante du joueur, si elle appartient à une quête de CE Dofus.
    let current: DofusQuestRef | null = null;
    if (currentStep) {
        current = quests.find((quest) => questAllStepKeys(quest).includes(currentStep)) ?? null;
    }
    // 2. Sinon la première quête non terminée — jamais une quête déjà faite.
    if (!current) current = quests.find((quest) => !isQuestDone(quest, completed)) ?? null;

    const currentIndex = current ? quests.indexOf(current) + 1 : 0;
    return { done, total, pct, current, currentIndex, lastDone };
}

/**
 * Table `sequenceId → clés d'étape` pour un ensemble de blocs Rush.
 *
 * La base stocke `completedSteps` en **ids de séquence** pour le Rush (et en
 * clés `<subGuideRef>-<n>` pour les étapes legacy). Les règles de statut
 * (`questStatusForMembers`, `memberDofusProgress`) raisonnent en **clés** :
 * cette table est la projection unique, partagée par l'interne et le public.
 */
export function rushStepKeysBySequenceId(
    milestones: ReadonlyArray<{
        sequences?: ReadonlyArray<{
            id: string;
            subGuideRef: string;
            stepFrom?: number | null;
            stepTo?: number | null;
        }>;
    }>
): Map<string, string[]> {
    const map = new Map<string, string[]>();
    for (const milestone of milestones) {
        for (const sequence of milestone.sequences ?? []) {
            map.set(sequence.id, buildMilestoneStepKeys([sequence]));
        }
    }
    return map;
}

/**
 * Projette des `completedSteps` Rush (ids de séquence) vers les clés d'étape
 * attendues par `questStatusForMembers`. Une valeur déjà au format clé
 * (legacy) est conservée telle quelle — jamais devinée.
 */
export function projectRushStepKeys(
    completedSteps: Iterable<string>,
    stepKeysBySequenceId: ReadonlyMap<string, readonly string[]>
): string[] {
    const out = new Set<string>();
    for (const raw of completedSteps) {
        const keys = stepKeysBySequenceId.get(raw);
        if (keys) {
            for (const key of keys) out.add(key);
        } else {
            out.add(raw);
        }
    }
    return [...out];
}

/**
 * Périmètre du panneau « Progression Guilde par Dofus » pour le lecteur.
 *
 * **Mesure du 25/11/2026** : le panneau fusionnait silencieusement **tous** les
 * emplacements d'un profil (`characterSlot`). Un joueur seul dans sa guilde, avec une
 * mule à 6 blocs validés, voyait donc les cartes rester à 100 % après avoir remis le
 * personnage principal à zéro — et le changement de personnage ne changeait rien.
 *
 * Règle (même convention que `getRushDungeonStates` : « moi » = l'emplacement
 * sélectionné, « les autres » = la guilde) : les lignes du lecteur sont réduites à son
 * **personnage actif** ; celles des autres membres restent intactes. Un emplacement
 * absent vaut `PRINCIPAL` (même normalisation que `buildGuildProgressRows`).
 * Sans profil lecteur, aucun filtrage : on ne cache jamais les autres membres.
 *
 * **Profils hérités (mesure bêta du 25/11/2026)** : un même compte peut garder un ancien
 * `UserProfile` avec de la progression. Ce n'est pas « un autre membre » : ses lignes sont
 * écartées du panneau (elles resteraient sinon à 100 % après le reset du profil courant).
 * La suppression réelle est faite par `resetGuideProgress` (tous les profils du compte).
 */
export function scopeGuildProgressForViewer<
    T extends { profileId: string; characterSlot?: string | null; userId?: string | null },
>(
    rows: readonly T[],
    viewer: {
        profileId: string | null | undefined;
        userId?: string | null;
        characterSlot: string;
    }
): T[] {
    if (!viewer.profileId) return [...rows];
    const activeSlot = viewer.characterSlot || "PRINCIPAL";
    return rows.filter((row) => {
        if (row.profileId === viewer.profileId) {
            return (row.characterSlot || "PRINCIPAL") === activeSlot;
        }
        if (viewer.userId && row.userId === viewer.userId) return false;
        return true;
    });
}

/**
 * Un **personnage** du guide : un profil + un `characterSlot`. Le panneau « par Dofus »
 * doit voir chaque personnage séparément (principal, mules, autres membres) — jamais
 * fusionner les slots d'un profil.
 */
export type GuildCharacterProgress<T> = {
    key: string;
    profileId: string;
    characterSlot: string;
    /** Nom affiché : pseudo du profil pour le principal, pseudo de la mule sinon. */
    name: string;
    /** Pseudo du personnage principal quand cette entrée est une mule. */
    ownerName?: string | null;
    /** Vrai pour une mule (slot ≠ PRINCIPAL). */
    isMule: boolean;
    avatar?: string | null;
    /** Classe Dofus du personnage (icône à côté du pseudo). */
    dofusClass?: string | null;
    isViewer: boolean;
    rows: T[];
};

/**
 * Groupe des lignes `PlayerGuideProgress` par **personnage** (`profileId::characterSlot`).
 * Mesure du 25/11/2026 : le panneau agrégeait par profil et affichait « 1 membre » alors
 * qu'il fallait voir Wylan, Cubi-Devomi et Chaudsept séparément. Aucune fusion de slots.
 */
export function groupGuildProgressByCharacter<
    T extends {
        profileId: string;
        characterSlot?: string | null;
        userName: string;
        userAvatar?: string | null;
        dofusClass?: string | null;
    },
>(
    rows: readonly T[],
    viewer: { profileId?: string | null; characterSlot?: string | null }
): GuildCharacterProgress<T>[] {
    const map = new Map<string, GuildCharacterProgress<T>>();
    const viewerProfileId = viewer.profileId ?? null;
    const viewerSlot = viewer.characterSlot || "PRINCIPAL";
    for (const row of rows) {
        const slot = row.characterSlot || "PRINCIPAL";
        const key = `${row.profileId}::${slot}`;
        let entry = map.get(key);
        if (!entry) {
            const baseName = slot === "PRINCIPAL" ? row.userName : slot;
            const isMule = slot !== "PRINCIPAL";
            // Un personnage principal et une mule peuvent partager le même pseudo : le
            // slot « PRINCIPAL » garde le nom du profil, la mule est marquée comme telle.
            const name = isMule && baseName === row.userName ? `${baseName} (mule)` : baseName;
            entry = {
                key,
                profileId: row.profileId,
                characterSlot: slot,
                name,
                ownerName: isMule ? row.userName : null,
                isMule,
                avatar: row.userAvatar ?? null,
                dofusClass: row.dofusClass ?? null,
                isViewer: row.profileId === viewerProfileId && slot === viewerSlot,
                rows: [],
            };
            map.set(key, entry);
        }
        entry.rows.push(row);
    }
    return [...map.values()];
}

/**
 * État par **personnage** (compte principal + mules) sur les quêtes d'un guide :
 * quêtes validées (`completedSteps` / bloc `isCompleted`) et repères courants
 * (`currentStep`, normalisé `seq:<id>`). Sert la pastille membres de chaque quête,
 * y compris les quêtes bloquées par un prérequis.
 */
export type RushQuestCharacter = {
    key: string;
    profileId: string;
    characterSlot: string;
    name: string;
    ownerName: string | null;
    isMule: boolean;
    avatar?: string;
    dofusClass?: string | null;
    isViewer: boolean;
    doneSeqIds: Set<string>;
    currentSeqIds: Set<string>;
};

export type RushQuestCharacterRow = {
    profileId: string;
    milestoneId: string;
    characterSlot?: string | null;
    userId?: string | null;
    userName?: string | null;
    userAvatar?: string | null;
    dofusClass?: string | null;
    isCompleted: boolean;
    completedSteps?: readonly string[] | null;
    currentStep?: string | null;
};

export function buildRushQuestCharacters(input: {
    rows: readonly RushQuestCharacterRow[];
    milestones: ReadonlyArray<{
        id: string;
        sequences?: ReadonlyArray<{ id: string }>;
    }>;
    viewerProfileId?: string | null;
    viewerUserId?: string | null;
    activeCharacterSlot?: string | null;
}): RushQuestCharacter[] {
    const seqIdsByMs = new Map<string, string[]>();
    const knownSeqIds = new Set<string>();
    for (const milestone of input.milestones) {
        const ids = (milestone.sequences ?? []).map((sequence) => sequence.id);
        seqIdsByMs.set(milestone.id, ids);
        for (const id of ids) knownSeqIds.add(id);
    }
    const sourceRows = excludeLegacyProfilesForViewer(input.rows, {
        profileId: input.viewerProfileId ?? null,
        userId: input.viewerUserId ?? null,
    });
    const viewerProfileId = input.viewerProfileId ?? null;
    const activeSlot = input.activeCharacterSlot || "PRINCIPAL";
    const byKey = new Map<string, RushQuestCharacter>();
    for (const raw of sourceRows) {
        if (!raw?.profileId || !raw?.milestoneId) continue;
        const slot = String(raw.characterSlot || "PRINCIPAL");
        const key = `${raw.profileId}::${slot}`;
        let entry = byKey.get(key);
        if (!entry) {
            const ownerLabel = raw.userName || "Voyageur";
            const isMule = slot !== "PRINCIPAL";
            const baseName = isMule ? slot : ownerLabel;
            entry = {
                key,
                profileId: String(raw.profileId),
                characterSlot: slot,
                name: isMule && baseName === ownerLabel ? `${baseName} (mule)` : baseName,
                ownerName: isMule ? ownerLabel : null,
                isMule,
                avatar: raw.userAvatar || undefined,
                dofusClass: raw.dofusClass ?? null,
                isViewer: String(raw.profileId) === viewerProfileId && slot === activeSlot,
                doneSeqIds: new Set<string>(),
                currentSeqIds: new Set<string>(),
            };
            byKey.set(key, entry);
        }
        if (raw.isCompleted) {
            for (const id of seqIdsByMs.get(String(raw.milestoneId)) ?? []) {
                entry.doneSeqIds.add(id);
            }
        } else {
            const steps = Array.isArray(raw.completedSteps) ? raw.completedSteps : [];
            for (const step of steps) {
                if (typeof step !== "string") continue;
                const normalized = step.startsWith("seq:") ? step.slice(4) : step;
                if (knownSeqIds.has(normalized)) entry.doneSeqIds.add(normalized);
            }
        }
        const rawCurrent = raw.currentStep ? String(raw.currentStep) : "";
        if (rawCurrent) {
            const normalized = rawCurrent.startsWith("seq:") ? rawCurrent.slice(4) : rawCurrent;
            if (knownSeqIds.has(normalized)) entry.currentSeqIds.add(normalized);
        }
    }
    return [...byKey.values()];
}

export function questCharactersForSequence(
    characters: readonly RushQuestCharacter[],
    seqId: string
): {
    done: RushQuestCharacter[];
    here: RushQuestCharacter[];
    todo: RushQuestCharacter[];
} {
    const done = characters.filter((character) => character.doneSeqIds.has(seqId));
    const here = characters.filter(
        (character) =>
            !character.doneSeqIds.has(seqId) && character.currentSeqIds.has(seqId)
    );
    const todo = characters.filter(
        (character) =>
            !character.doneSeqIds.has(seqId) && !character.currentSeqIds.has(seqId)
    );
    return { done, here, todo };
}

export type RushQuestMemberState = "done" | "here" | "todo";

export type RushQuestOwnerCharacter = {
    character: RushQuestCharacter;
    state: RushQuestMemberState;
};

export type RushQuestOwnerSummary = {
    ownerKey: string;
    ownerLabel: string;
    avatar?: string;
    /** État du compte : validée dès qu'un personnage l'a validée, sinon en cours. */
    state: RushQuestMemberState;
    /** Personnage représentatif de la bulle (principal de préférence). */
    representative: RushQuestCharacter;
    characters: RushQuestOwnerCharacter[];
};

const QUEST_STATE_ORDER: Record<RushQuestMemberState, number> = {
    done: 0,
    here: 1,
    todo: 2,
};

/**
 * Regroupe les personnages d'une quête **par compte** (`profileId`) : une seule
 * entrée par personne pour les bulles, les mules restent dans `characters` pour
 * le détail (modale). Le représentant préfère le personnage principal.
 */
export function questOwnerSummaries(
    characters: readonly RushQuestCharacter[],
    seqId: string
): {
    owners: RushQuestOwnerSummary[];
    done: RushQuestCharacter[];
    here: RushQuestCharacter[];
    todo: RushQuestCharacter[];
} {
    const { done, here, todo } = questCharactersForSequence(characters, seqId);
    const byOwner = new Map<string, RushQuestOwnerSummary>();
    const push = (character: RushQuestCharacter, state: RushQuestMemberState) => {
        const ownerKey = character.profileId;
        let owner = byOwner.get(ownerKey);
        if (!owner) {
            owner = {
                ownerKey,
                ownerLabel: character.ownerName ?? character.name,
                avatar: character.avatar,
                state,
                representative: character,
                characters: [],
            };
            byOwner.set(ownerKey, owner);
        }
        owner.characters.push({ character, state });
        if (QUEST_STATE_ORDER[state] < QUEST_STATE_ORDER[owner.state]) owner.state = state;
        if (state === owner.state) {
            const prefersCandidate =
                (owner.representative.isMule && !character.isMule) ||
                (owner.representative.isMule === character.isMule &&
                    !owner.representative.isViewer &&
                    character.isViewer);
            if (prefersCandidate) owner.representative = character;
        }
    };
    for (const character of done) push(character, "done");
    for (const character of here) push(character, "here");
    for (const character of todo) push(character, "todo");

    const owners = [...byOwner.values()].map((owner) => {
        const sorted = [...owner.characters].sort(
            (a, b) =>
                QUEST_STATE_ORDER[a.state] - QUEST_STATE_ORDER[b.state] ||
                Number(b.character.isMule) - Number(a.character.isMule) ||
                Number(b.character.isViewer) - Number(a.character.isViewer) ||
                a.character.name.localeCompare(b.character.name, "fr")
        );
        const principal =
            owner.characters.find((entry) => !entry.character.isMule && entry.state === owner.state) ??
            owner.characters.find((entry) => !entry.character.isMule) ??
            owner.characters[0];
        const rep = principal?.character ?? owner.representative;
        return {
            ...owner,
            ownerLabel: rep.ownerName ?? rep.name,
            avatar: rep.avatar ?? owner.avatar,
            representative: rep,
            characters: sorted,
        };
    });
    owners.sort(
        (a, b) =>
            QUEST_STATE_ORDER[a.state] - QUEST_STATE_ORDER[b.state] ||
            Number(b.representative.isViewer) - Number(a.representative.isViewer) ||
            a.ownerLabel.localeCompare(b.ownerLabel, "fr")
    );
    return { owners, done, here, todo };
}

/**
 * Écarte seulement les **profils hérités du même compte** (même `userId`, `profileId`
 * différent), sans toucher aux autres slots du profil courant : le panneau doit montrer
 * toutes les mules du lecteur, mais pas un ancien profil dupliqué du même compte.
 */
export function excludeLegacyProfilesForViewer<
    T extends { profileId: string; userId?: string | null },
>(
    rows: readonly T[],
    viewer: { profileId?: string | null; userId?: string | null }
): T[] {
    if (!viewer.profileId || !viewer.userId) return [...rows];
    return rows.filter(
        (row) => row.profileId === viewer.profileId || row.userId !== viewer.userId
    );
}

/**
 * Clés d'étapes d'un membre pour un ensemble de lignes de progression.
 *
 * **Un bloc `isCompleted` vaut toutes ses séquences** : la validation de bloc écrit
 * bien `completedSteps`, mais les données anciennes (ou une ligne réparée) peuvent
 * n'avoir que le drapeau. Sans cette règle, la fiche Dofus affichait « 1/1 bloc »
 * et « 0/8 quêtes » (mesure du 23/11/2026) : les ids de séquence n'étaient pas
 * projetés en clés de quête dans l'agrégat par membre.
 */
export function memberCompletedStepKeys(input: {
    rows: ReadonlyArray<{
        milestoneId: string;
        isCompleted: boolean;
        completedSteps?: readonly string[] | null;
    }>;
    sequenceIdsByMilestone: ReadonlyMap<string, readonly string[]>;
    stepKeysBySequenceId: ReadonlyMap<string, readonly string[]>;
}): string[] {
    const raw = new Set<string>();
    for (const row of input.rows) {
        for (const id of row.completedSteps ?? []) raw.add(id);
        if (!row.isCompleted) continue;
        for (const id of input.sequenceIdsByMilestone.get(row.milestoneId) ?? []) raw.add(id);
    }
    return projectRushStepKeys(raw, input.stepKeysBySequenceId);
}

/**
 * Remplace les lignes du **personnage actif** par l'état local du guide, sans toucher aux
 * autres personnages du profil ni aux autres membres.
 *
 * **Mesure du 26/11/2026** : le panneau « Ma progression par Dofus » ne lisait que la prop
 * serveur. Une rafale de coches ne déclenchait qu'un `router.refresh()` (leading) : le
 * panneau et la fiche restaient sur un état partiel alors que les blocs, eux, étaient à
 * jour en local. Le panneau consomme donc le même état que les blocs pour le personnage
 * actif ; les autres personnages restent alimentés par le serveur.
 */
export function mergeViewerProgressRows<
    T extends {
        profileId: string;
        milestoneId: string;
        characterSlot?: string | null;
    },
>(
    serverRows: readonly T[],
    viewerRows: readonly T[],
    viewer: { profileId: string; characterSlot?: string | null },
    /**
     * Blocs réellement visibles dans la route filtrée. Quand ils sont fournis, les lignes
     * serveur d'un bloc **hors route** (cité / Ordre / classe masqués) sont conservées :
     * sinon un personnage perdait la progression d'un prérequis Dofus caché, alors que la
     * couverture continuait de le compter (revue H1, point 6).
     */
    visibleMilestoneIds?: ReadonlySet<string>
): T[] {
    const slot = viewer.characterSlot || "PRINCIPAL";
    const localMilestoneIds = new Set(viewerRows.map((row) => row.milestoneId));
    const kept = serverRows.filter((row) => {
        const sameViewer =
            row.profileId === viewer.profileId &&
            (row.characterSlot || "PRINCIPAL") === slot;
        if (!sameViewer) return true;
        if (!visibleMilestoneIds) return false;
        return (
            !visibleMilestoneIds.has(row.milestoneId) &&
            !localMilestoneIds.has(row.milestoneId)
        );
    });
    return [...kept, ...viewerRows];
}
