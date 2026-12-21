"use client";
import { useMemo, memo, useState } from "react";
import { Users, ChevronRight } from "lucide-react";
import {
    excludeLegacyProfilesForViewer,
    groupGuildProgressByCharacter,
    memberCompletedStepKeys,
    memberDofusProgress,
    questStatusForMembers,
    scopeGuildProgressForViewer,
    type DofusQuestRef,
} from "@/lib/rush-dofus-progress";
import {
    computeDofusCoverage,
    type DofusCoverageCard,
    type DofusCoveragePrereqRing,
    type DofusCoverageQuestRef,
    type DofusCoverageRing,
} from "@/lib/rush-dofus-coverage";
import type { DofusCoverageIndex } from "@/lib/dofusdex-index";
import { resolveRushSeqIcon } from "@/lib/rush-guide-utils";
import { RushDofusDetailModal, type DofusDetailQuest } from "@/components/dofus-quests/rush/RushDofusDetailModal";

// ─── Types ────────────────────────────────────────────────────────────────────

type Milestone = {
    id: string;
    title: string;
    chapter: number;
    chapterLabel: string;
    accentColor?: string | null;
    dofusId?: string | null;
    order: number;
    sequences: Array<{
        id: string;
        questDbIds?: number[];
        subGuideRef?: string;
        subGuideName?: string | null;
        stepFrom?: number | null;
        stepTo?: number | null;
        isSuccess?: boolean;
        activityTags?: unknown;
        icon?: string | null;
    }>;
};

type GuildMemberProgress = {
    profileId: string;
    milestoneId: string;
    /** Emplacement du personnage (`PRINCIPAL` ou pseudo de mule) — porté par la ligne. */
    characterSlot?: string;
    /** `User.id` interne — détecte les profils hérités du même compte. */
    userId?: string | null;
    isCompleted: boolean;
    userName: string;
    userAvatar?: string;
    /** Clés d'étapes cochées (`<subGuideRef>-<n>` / `-all`) — fournies par `GuideProgressRow`. */
    completedSteps?: string[];
    /** Étape en cours du joueur (même format), s'il en a une. */
    currentStep?: string | null;
};

type CharacterProgress = {
    key: string;
    profileId: string;
    characterSlot: string;
    name: string;
    ownerName?: string | null;
    isMule: boolean;
    avatar?: string | null;
    dofusClass?: string | null;
    isViewer: boolean;
    rows: GuildMemberProgress[];
};

type DofusMemberStat = {
    profileId: string;
    characterSlot: string;
    userName: string;
    userAvatar?: string;
    dofusClass?: string | null;
    ownerName?: string | null;
    isViewer: boolean;
    done: number;
    total: number;
    pct: number;
    current: DofusQuestRef | null;
    currentIndex: number;
    obtained: boolean;
};

type DofusStat = {
    id: string;
    label: string;
    color: string;
    imageUrl: string;
    card: DofusCoverageCard;
    linked: DofusCoverageRing;
    prereq: DofusCoveragePrereqRing;
    done: number;
    total: number;
    pct: number;
    obtained: boolean;
    membersInProgress: DofusMemberStat[];
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

function completedSequenceIds(
    rows: ReadonlyArray<GuildMemberProgress>,
    sequenceIdsByMilestone: ReadonlyMap<string, readonly string[]>,
    sequenceIdByStepKey: ReadonlyMap<string, string>
): Set<string> {
    const completed = new Set<string>();
    for (const row of rows) {
        for (const id of row.completedSteps ?? []) {
            // Lignes legacy Ganymède : `<subGuideRef>-<n>` → id de séquence.
            completed.add(sequenceIdByStepKey.get(id) ?? id);
        }
        if (!row.isCompleted) continue;
        for (const id of sequenceIdsByMilestone.get(row.milestoneId) ?? []) completed.add(id);
    }
    return completed;
}

function byCardId(cards: ReadonlyArray<DofusCoverageCard>): Map<string, DofusCoverageCard> {
    return new Map(cards.map((card) => [card.id, card]));
}

/** Résumé accessible d'une carte : les trois anneaux, jamais seulement le cœur. */
function statTitle(stat: DofusStat): string {
    const parts = [`Quêtes principales ${stat.done}/${stat.total}`];
    if (stat.linked.present > 0) {
        const missing = stat.linked.total - stat.linked.present;
        parts.push(
            `Étape liée ${stat.linked.done}/${stat.linked.present}${missing > 0 ? ` (${missing} hors guide)` : ""}`
        );
    }
    if (stat.prereq.present > 0) {
        parts.push(`Prérequis ${stat.prereq.done}/${stat.prereq.present}`);
    }
    if (stat.obtained) parts.push("Obtenu");
    return `${stat.label} — ${parts.join(" · ")}`;
}

// ─── GuildStatusPanel ─────────────────────────────────────────────────────────

export const GuildStatusPanel = memo(function GuildStatusPanel({
    coverageMilestones,
    dofusIndex,
    coverageCards = [],
    coveragePartial = [],
    questsByDofus,
    guildProgress,
    stepKeysBySequenceId,
    activeFilter,
    onFilterChange,
    onOpenQuest,
    viewerProfileId,
    viewerUserId,
    activeCharacterSlot,
}: {
    /** Blocs **complets** du guide (route brute) : les quêtes d'un Dofus ne changent pas avec la cité. */
    coverageMilestones: Milestone[];
    dofusIndex: DofusCoverageIndex;
    /** Cartes principales (cœur présent dans le guide), calculées sans progression. */
    coverageCards: DofusCoverageCard[];
    /** Dofus traversés : couverture partielle, sur une seconde ligne toujours visible. */
    coveragePartial: DofusCoverageCard[];
    /** Quêtes transversales par Dofus, avec leur rôle (cœur / étape liée / prérequis). */
    questsByDofus: Record<string, DofusCoverageQuestRef[]>;
    guildProgress: GuildMemberProgress[];
    /** Table `sequenceId → clés d'étape` (calculée par le guide, qui porte les séquences). */
    stepKeysBySequenceId: ReadonlyMap<string, readonly string[]>;
    activeFilter: string | null;
    onFilterChange: (id: string | null, milestoneIds?: string[]) => void;
    /** Clic sur une quête de la fiche : la page ferme la fiche et va à la quête. */
    onOpenQuest?: (sequenceId: string) => void;
    /** Profil du lecteur : ses autres emplacements (mules) ne comptent pas dans sa ligne. */
    viewerProfileId?: string | null;
    /** Compte du lecteur : ses profils hérités ne sont pas affichés comme un autre membre. */
    viewerUserId?: string | null;
    /** Emplacement du personnage sélectionné (`PRINCIPAL` ou pseudo de mule). */
    activeCharacterSlot?: string;
}) {
    /** Dofus dont la modale de détail est ouverte (un clic sur un Dofus). */
    const [openDofusId, setOpenDofusId] = useState<string | null>(null);

    /** Vue par défaut : **le personnage actif** (même état que les blocs, mise à jour immédiate).
     *  « Tous les personnages » reste à un clic pour la vue granulaire de la guilde. */
    const [scope, setScope] = useState<"all" | "me">("me");

    /**
     * Toutes les lignes de la guilde, **sauf les profils hérités du même compte** (même
     * `userId`, `profileId` différent) : on garde tous les personnages du profil courant
     * (principal + mules) et tous les autres membres.
     */
    const allRows = useMemo(
        () =>
            excludeLegacyProfilesForViewer(guildProgress, {
                profileId: viewerProfileId ?? null,
                userId: viewerUserId ?? null,
            }),
        [guildProgress, viewerProfileId, viewerUserId]
    );

    /** Lignes du seul personnage actif (vue « Mon personnage »). */
    const viewerRows = useMemo(
        () =>
            scopeGuildProgressForViewer(guildProgress, {
                profileId: viewerProfileId ?? null,
                userId: viewerUserId ?? null,
                characterSlot: activeCharacterSlot ?? "PRINCIPAL",
            }),
        [guildProgress, viewerProfileId, viewerUserId, activeCharacterSlot]
    );

    const panelRows = scope === "me" ? viewerRows : allRows;
    const characters = useMemo(() => {
        const grouped = groupGuildProgressByCharacter(panelRows, {
            profileId: viewerProfileId ?? null,
            characterSlot: activeCharacterSlot ?? "PRINCIPAL",
        }) as CharacterProgress[];
        // Le personnage actif reste visible même à 0 (après un reset) : sans ligne de
        // progression, il disparaîtrait de la liste « Tous les personnages ».
        if (viewerProfileId && !grouped.some((character) => character.isViewer)) {
            const slot = activeCharacterSlot || "PRINCIPAL";
            grouped.push({
                key: `${viewerProfileId}::${slot}`,
                profileId: viewerProfileId,
                characterSlot: slot,
                name: slot === "PRINCIPAL" ? "Mon personnage" : slot,
                ownerName: null,
                isMule: slot !== "PRINCIPAL",
                avatar: null,
                dofusClass: null,
                isViewer: true,
                rows: [],
            });
        }
        return grouped;
    }, [panelRows, viewerProfileId, activeCharacterSlot]);

    const panelCharacters = scope === "me" ? characters.filter((character) => character.isViewer) : characters;
    const characterLabel = characters.find((character) => character.isViewer)?.name ?? "Mon personnage";

    /** Ids de séquence par bloc — un bloc `isCompleted` vaut toutes ses quêtes. */
    const sequenceIdsByMilestone = useMemo(
        () =>
            new Map(
                coverageMilestones.map((milestone) => [
                    milestone.id,
                    (milestone.sequences ?? []).map((sequence) => sequence.id),
                ])
            ),
        [coverageMilestones]
    );

    /** Table inverse `clé d'étape → sequenceId` pour les lignes legacy Ganymède. */
    const sequenceIdByStepKey = useMemo(() => {
        const map = new Map<string, string>();
        for (const [sequenceId, keys] of stepKeysBySequenceId) {
            for (const key of keys) if (!map.has(key)) map.set(key, sequenceId);
        }
        return map;
    }, [stepKeysBySequenceId]);

    /** Table `sequenceId → séquence` : une seule fois pour les assets de la fiche. */
    const sequenceById = useMemo(() => {
        const map = new Map<string, NonNullable<Milestone["sequences"]>[number]>();
        for (const milestone of coverageMilestones) {
            for (const sequence of milestone.sequences ?? []) map.set(sequence.id, sequence);
        }
        return map;
    }, [coverageMilestones]);

    /** Blocs « primaires » par Dofus : pour le filtre timeline, pas les prérequis. */
    const milestoneIdsByDofus = useMemo(() => {
        const out: Record<string, string[]> = {};
        for (const [id, refs] of Object.entries(questsByDofus)) {
            const preferred = refs.filter((ref) => ref.role !== "prerequisite");
            const chosen = preferred.length > 0 ? preferred : refs;
            out[id] = [...new Set(chosen.map((ref) => ref.milestoneId))];
        }
        return out;
    }, [questsByDofus]);

    /** Tous les blocs d'un Dofus, prérequis compris : pour les lignes de progression. */
    const allMilestoneIdsByDofus = useMemo(() => {
        const out: Record<string, string[]> = {};
        for (const [id, refs] of Object.entries(questsByDofus)) {
            out[id] = [...new Set(refs.map((ref) => ref.milestoneId))];
        }
        return out;
    }, [questsByDofus]);

    /** Couverture par personnage (tous slots, jamais fusionnés). */
    const perCharacter = useMemo(() => {
        const map = new Map<string, Map<string, DofusCoverageCard>>();
        for (const character of characters) {
            const completed = completedSequenceIds(
                character.rows,
                sequenceIdsByMilestone,
                sequenceIdByStepKey
            );
            const coverage = computeDofusCoverage(coverageMilestones, completed, dofusIndex);
            map.set(character.key, byCardId([...coverage.cards, ...coverage.partial]));
        }
        return map;
    }, [characters, coverageMilestones, dofusIndex, sequenceIdsByMilestone, sequenceIdByStepKey]);

    /** Union « au moins un personnage » pour la vue Tous les personnages. */
    const unionById = useMemo(() => {
        const completed = new Set<string>();
        for (const character of characters) {
            for (const row of character.rows) {
                for (const id of row.completedSteps ?? []) {
                    completed.add(sequenceIdByStepKey.get(id) ?? id);
                }
                if (!row.isCompleted) continue;
                for (const id of sequenceIdsByMilestone.get(row.milestoneId) ?? []) completed.add(id);
            }
        }
        const coverage = computeDofusCoverage(coverageMilestones, completed, dofusIndex);
        return byCardId([...coverage.cards, ...coverage.partial]);
    }, [characters, coverageMilestones, dofusIndex, sequenceIdsByMilestone, sequenceIdByStepKey]);

    const viewerKey = characters.find((character) => character.isViewer)?.key ?? "";
    const viewerById = useMemo(
        () => perCharacter.get(viewerKey) ?? new Map<string, DofusCoverageCard>(),
        [perCharacter, viewerKey]
    );

    const dofusStats = useMemo<DofusStat[]>(() => {
        return [...coverageCards, ...coveragePartial]
            .map((card) => {
                const personal = viewerById.get(card.id) ?? null;
                const union = unionById.get(card.id) ?? null;
                const source = scope === "me" ? personal : union;
                const linked = source?.linked ?? card.linked;
                const prereq = source?.prereq ?? card.prereq;
                const done = source?.core.done ?? 0;
                const total = source?.core.total ?? card.core.total;
                const pct = total > 0 ? Math.round((done / total) * 100) : 0;
                const obtained =
                    scope === "me"
                        ? personal?.obtained ?? false
                        : characters.some(
                              (character) => perCharacter.get(character.key)?.get(card.id)?.obtained ?? false
                          );

                const membersInProgress: DofusMemberStat[] = [];
                for (const character of panelCharacters) {
                    const cardData = perCharacter.get(character.key)?.get(card.id);
                    const relevant = new Set(allMilestoneIdsByDofus[card.id] ?? []);
                    const rows = character.rows.filter((row) =>
                        relevant.has(row.milestoneId)
                    );
                    // Un personnage sans aucune ligne sur ce Dofus n'est pas « engagé » :
                    // ne pas le lister à 0 % (ancienne règle `if (!rows.length) return null`).
                    if (rows.length === 0) continue;
                    const completedSteps = memberCompletedStepKeys({
                        rows,
                        sequenceIdsByMilestone,
                        stepKeysBySequenceId,
                    });
                    const currentRaw =
                        rows.find((row) => !!row.currentStep)?.currentStep ?? null;
                    const currentStep = currentRaw
                        ? stepKeysBySequenceId.get(currentRaw)?.[0] ?? currentRaw
                        : null;
                    // Le repère « où en est le joueur » peut être une étape liée ou un
                    // prérequis ; la barre, elle, reste le cœur (`cardData.core`).
                    const allRefs = questsByDofus[card.id] ?? [];
                    const progress = memberDofusProgress(allRefs, completedSteps, currentStep);
                    const memberDone = cardData?.core.done ?? 0;
                    const memberTotal = cardData?.core.total ?? card.core.total;
                    membersInProgress.push({
                        profileId: character.profileId,
                        characterSlot: character.characterSlot,
                        userName: character.name,
                        userAvatar: character.avatar ?? undefined,
                        dofusClass: character.dofusClass ?? null,
                        ownerName: character.ownerName ?? null,
                        isViewer: character.isViewer,
                        done: memberDone,
                        total: memberTotal,
                        pct:
                            memberTotal > 0
                                ? Math.round((memberDone / memberTotal) * 100)
                                : 0,
                        current: progress.current,
                        currentIndex: progress.currentIndex,
                        obtained: cardData?.obtained ?? false,
                    });
                }
                membersInProgress.sort(
                    (a, b) => b.pct - a.pct || a.userName.localeCompare(b.userName, "fr")
                );

                return {
                    id: card.id,
                    label: card.label,
                    color: card.color,
                    imageUrl: card.imageUrl,
                    card,
                    linked,
                    prereq,
                    done,
                    total,
                    pct,
                    obtained,
                    membersInProgress,
                } satisfies DofusStat;
            })
            .filter((stat) => stat.total > 0);
    }, [
        coverageCards,
        coveragePartial,
        viewerById,
        unionById,
        scope,
        characters,
        perCharacter,
        panelCharacters,
        allMilestoneIdsByDofus,
        sequenceIdsByMilestone,
        stepKeysBySequenceId,
        questsByDofus,
    ]);

    const mainStats = dofusStats.filter((stat) => stat.card.fullCore);
    const partialStats = dofusStats.filter((stat) => !stat.card.fullCore);
    const totalCharacters = characters.length;
    const selected = openDofusId
        ? dofusStats.find((stat) => stat.id === openDofusId) ?? null
        : null;

    const selectedQuestRows = useMemo<DofusDetailQuest[]>(() => {
        if (!selected) return [];
        const refs = questsByDofus[selected.id] ?? [];
        const relevant = new Set(allMilestoneIdsByDofus[selected.id] ?? []);
        const members = panelCharacters.map((character) => {
            const rows = character.rows.filter((row) => relevant.has(row.milestoneId));
            const completedSteps = memberCompletedStepKeys({
                rows,
                sequenceIdsByMilestone,
                stepKeysBySequenceId,
            });
            const currentRaw = rows.find((row) => !!row.currentStep)?.currentStep ?? null;
            const currentStep = currentRaw
                ? stepKeysBySequenceId.get(currentRaw)?.[0] ?? currentRaw
                : null;
            return {
                completedSteps,
                currentStep,
                name: character.name,
                avatar: character.avatar ?? null,
                dofusClass: character.dofusClass ?? null,
                isViewer: character.isViewer,
                muleOf: character.isMule ? character.ownerName ?? null : null,
                ownerName: character.ownerName ?? null,
            };
        });
        const statuses = questStatusForMembers(refs, members);
        const rows: DofusDetailQuest[] = [];
        refs.forEach((ref, index) => {
            const status = statuses[index];
            if (!status) return;
            const sequence = ref.sequenceId
                ? sequenceById.get(ref.sequenceId)
                : undefined;
            rows.push({
                ...status,
                role: ref.role,
                asset: sequence?.icon ? resolveRushSeqIcon(sequence.icon) : null,
            });
        });
        return rows;
    }, [
        selected,
        questsByDofus,
        allMilestoneIdsByDofus,
        panelCharacters,
        sequenceIdsByMilestone,
        stepKeysBySequenceId,
        sequenceById,
    ]);

    if (dofusStats.length === 0) return null;

    const renderDofusCard = (d: DofusStat, partial = false) => {
        const personal = scope === "me";
        const isActive = activeFilter === d.id;
        const isAllDone = !partial && d.obtained;
        const linkedRemaining = partial
            ? 0
            : Math.max(0, d.linked.present - d.linked.done);
        const prereqRemaining = partial
            ? 0
            : Math.max(0, d.prereq.present - d.prereq.done);
        const present = d.card.core.present;
        const total = d.card.core.total;
        // Dofus traversé : la barre suit les quêtes **faites** parmi celles présentes dans le
        // guide (jamais la couverture statique present/total, qui restait figée).
        const pct = partial
            ? present > 0
                ? Math.round((d.done / present) * 100)
                : 0
            : d.pct;
        const countDone = d.done;
        const countTotal = partial ? present : d.total;
        const title = partial
            ? `${d.label} — ${d.done}/${present} quêtes faites dans le guide (couverture ${present}/${total})`
            : `${statTitle(d)} — cliquer pour le détail par personnage`;
        const aria = partial
            ? `Voir la progression sur ${d.label} — ${d.done}/${present} quêtes faites dans le guide, ${present}/${total} couvertes (couverture partielle)`
            : `Voir le détail du Dofus ${statTitle(d)} — ${d.pct} %, ${
                  personal
                      ? `${d.done}/${d.total} quêtes principales validées par ${characterLabel}`
                      : `${d.done}/${d.total} quêtes principales validées par au moins un personnage`
              }`;

        return (
            <button
                key={d.id}
                type="button"
                onClick={() => setOpenDofusId(d.id)}
                aria-label={aria}
                aria-pressed={isActive}
                className={`relative flex w-full min-w-0 flex-col items-center gap-1 p-1.5 text-center cursor-pointer rounded-[4px] border transition-colors ${
                    partial
                        ? "border-dashed border-border hover:border-muted-foreground"
                        : isActive
                          ? "border-success bg-success/5"
                          : isAllDone
                            ? "border-success/40 bg-success/5 hover:border-success/60"
                            : "border-transparent hover:border-border"
                }`}
                title={title}
            >
                {/* Dofus icon */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={d.imageUrl} alt={d.label} className="w-7 h-7 object-contain" />
                {isAllDone ? (
                    <span
                        className="absolute right-1 top-1 grid h-3.5 w-3.5 place-items-center rounded-full bg-success text-[8px] font-bold text-background"
                        aria-hidden="true"
                    >
                        ✓
                    </span>
                ) : null}

                <span
                    className={`flex min-h-[2.5em] w-full items-center justify-center break-words text-[11px] leading-tight ${
                        isAllDone ? "text-success" : "text-muted-foreground"
                    }`}
                >
                    {d.label}
                </span>

                {partial ? (
                    <span className="text-[9px] leading-none text-muted-foreground">partiel</span>
                ) : null}

                <div className="w-full h-1 bg-elevated rounded-[2px] overflow-hidden">
                    <div
                        className="h-full rounded-[2px] transition-all duration-300"
                        style={{
                            width: `${pct}%`,
                            background: isAllDone ? "var(--success)" : d.color,
                        }}
                    />
                </div>

                <span className="text-[10px] font-mono tabular-nums text-muted-foreground">
                    {countDone}/{countTotal}
                </span>
                {partial ? (
                    <span
                        className="whitespace-nowrap text-[8px] leading-none text-muted-foreground"
                        title={`${present}/${total} quêtes du guide (couverture)`}
                    >
                        couvert {present}/{total}
                    </span>
                ) : null}
                {!partial && d.linked.present > 0 ? (
                    <span
                        className={`whitespace-nowrap text-[9px] leading-tight ${
                            linkedRemaining > 0 ? "text-warning" : "text-muted-foreground"
                        }`}
                        title={
                            linkedRemaining > 0
                                ? `${linkedRemaining} étape(s) liée(s) restante(s)`
                                : undefined
                        }
                    >
                        Étape liée {d.linked.done}/{d.linked.present}
                    </span>
                ) : null}
                {!partial && d.prereq.present > 0 ? (
                    <span
                        className={`whitespace-nowrap text-[9px] leading-tight ${
                            prereqRemaining > 0 ? "text-danger" : "text-muted-foreground"
                        }`}
                        title={
                            prereqRemaining > 0
                                ? `${prereqRemaining} prérequis suivi(s) incomplet(s) — quêtes à faire avant l'obtenu, comptées parmi celles présentes dans le guide`
                                : "Quêtes prérequises présentes dans le guide (à faire avant l'obtenu)"
                        }
                    >
                        Prérequis {d.prereq.done}/{d.prereq.present}
                    </span>
                ) : null}
            </button>
        );
    };

    return (
        <div className="p-4 rounded-[6px] bg-surface border border-border">
            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                    <Users className="w-4 h-4 text-muted-foreground" />
                    <span className="text-xs font-medium text-foreground">
                        {scope === "me" ? "Ma progression par Dofus" : "Progression Guilde par Dofus"}
                    </span>
                    <span className="text-[10px] text-muted-foreground">
                        barre = quêtes principales · étape liée et prérequis pour l'obtenu · compteurs sur les quêtes présentes dans le guide
                    </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <div className="flex gap-1" role="group" aria-label="Périmètre de la progression">
                        <button
                            type="button"
                            onClick={() => setScope("all")}
                            aria-pressed={scope === "all"}
                            className={`rounded-[3px] border px-1.5 py-0.5 text-[10px] font-semibold transition-colors ${scope === "all" ? "border-success/40 bg-success/10 text-success" : "border-border text-muted-foreground hover:text-foreground"}`}
                        >
                            Tous les personnages
                        </button>
                        <button
                            type="button"
                            onClick={() => setScope("me")}
                            aria-pressed={scope === "me"}
                            className={`rounded-[3px] border px-1.5 py-0.5 text-[10px] font-semibold transition-colors ${scope === "me" ? "border-success/40 bg-success/10 text-success" : "border-border text-muted-foreground hover:text-foreground"}`}
                        >
                            Mon personnage
                        </button>
                    </div>
                    <span className="text-xs font-mono tabular-nums text-muted-foreground">
                        {scope === "me" ? characterLabel : `${totalCharacters} personnage${totalCharacters > 1 ? "s" : ""}`}
                    </span>
                </div>
            </div>

            {/* Dofus — un asset du jeu se pose NU : pas de tuile teintée, pas de bordure,
                pas d'échelle au survol. La couleur ne sert qu'à l'état (filtre actif / terminé). */}
            <div className="grid grid-cols-[repeat(auto-fill,minmax(5.25rem,1fr))] gap-2">
                {mainStats.map((d) => renderDofusCard(d))}
            </div>

            {partialStats.length > 0 ? (
                <div className="mt-3 border-t border-border pt-2">
                    <div className="mb-1 flex flex-wrap items-baseline gap-x-2">
                        <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                            Dofus traversés
                        </span>
                        <span className="text-[10px] text-muted-foreground">
                            couverture partielle — barre = quêtes faites parmi celles présentes dans le guide
                        </span>
                    </div>
                    <div className="grid grid-cols-[repeat(auto-fill,minmax(5.25rem,1fr))] gap-2">
                        {partialStats.map((d) => renderDofusCard(d, true))}
                    </div>
                </div>
            ) : null}

            <RushDofusDetailModal
                open={!!selected}
                onClose={() => setOpenDofusId(null)}
                dofus={
                    selected
                        ? {
                              id: selected.id,
                              label: selected.label,
                              imageUrl: selected.imageUrl,
                              color: selected.color,
                          }
                        : null
                }
                summary={
                    selected
                        ? !selected.card.fullCore
                            ? `${selected.done}/${selected.card.core.present} quêtes faites dans le guide · couverture ${selected.card.core.present}/${selected.card.core.total} · ${selected.card.missingCoreQuestIds.length} hors guide`
                            : scope === "me"
                            ? `${selected.done}/${selected.total} quêtes principales${
                                  selected.linked.present > 0
                                      ? ` · ${selected.linked.done}/${selected.linked.present} étape liée${
                                            selected.linked.total > selected.linked.present
                                                ? ` (${selected.linked.total - selected.linked.present} hors guide)`
                                                : ""
                                        }`
                                      : ""
                              }${
                                  selected.prereq.present > 0
                                      ? ` · ${selected.prereq.done}/${selected.prereq.present} prérequis`
                                      : ""
                              }${selected.obtained ? " · obtenu" : ""}`
                            : `${selected.done}/${selected.total} quêtes principales validées par au moins un personnage · ${selected.membersInProgress.length} personnage(s)`
                        : ""
                }
                quests={selectedQuestRows}
                onOpenQuest={
                    onOpenQuest
                        ? (quest) => {
                              setOpenDofusId(null);
                              onOpenQuest(quest.sequenceId ?? quest.id);
                          }
                        : undefined
                }
                members={
                    selected
                        ? selected.membersInProgress.map((member) => ({
                              name: member.userName,
                              avatar: member.userAvatar ?? null,
                              dofusClass: member.dofusClass ?? null,
                              current: member.current ? member.current.label : null,
                              done: member.done,
                              total: member.total,
                              pct: member.pct,
                              muleOf:
                                  member.characterSlot !== "PRINCIPAL"
                                      ? member.ownerName ?? null
                                      : null,
                              ownerName: member.ownerName ?? null,
                              isViewer: member.isViewer,
                          }))
                        : undefined
                }
                footer={
                    selected ? (
                        <button
                            type="button"
                            onClick={() => {
                                onFilterChange(
                                    activeFilter === selected.id ? null : selected.id,
                                    selected.id
                                        ? milestoneIdsByDofus[selected.id] ?? []
                                        : undefined
                                );
                                setOpenDofusId(null);
                            }}
                            className="inline-flex items-center gap-1.5 rounded-[4px] border border-border px-2.5 py-1.5 text-caption font-semibold text-foreground transition-colors hover:bg-elevated"
                        >
                            {activeFilter === selected.id ? "Retirer le filtre" : "Filtrer les quêtes sur ce Dofus"}
                            <ChevronRight className="h-3 w-3" />
                        </button>
                    ) : undefined
                }
            />
        </div>
    );
});
