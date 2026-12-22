"use client";

/**
 * Guide public — **panneau « Progression par Dofus »**, une seule carte pour deux vues.
 *
 * Pourquoi ce composant : le 11/11/2026, une rangée « Ma progression par Dofus » avait été
 * ajoutée au bandeau, au-dessus du panneau « Progression Communautaire » — deux rangées de
 * 15 Dofus, dont une seule était cliquable. Ici, **une seule carte** :
 *
 *  · vue **Moi** (tout le monde) : les quêtes officielles du Dofus, calculées localement ;
 *  · vue **Communauté** (compte connecté) : la progression des visiteurs consentants du même
 *    serveur, chargée **à la demande** (aucun appel tant que l'onglet n'est pas ouvert) ;
 *  · chaque Dofus est un **bouton** : la fiche s'ouvre au clic, dans les deux vues ;
 *  · pour l'**Ocre**, la fiche montre **deux mesures séparées** (blocs du guide / captures
 *    Metamob) — jamais un pourcentage unique.
 *
 * Depuis H1 (26/11/2026), la carte ne vient plus de `GuideMilestone.dofusId` : elle croise
 * les `questDbIds` avec la trame DofusDex. Un Dofus peut donc traverser Pandala, Valonia ou
 * plusieurs blocs sans être découpé.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { UserRound, Users } from "lucide-react";
import { dofusMetaIndex } from "@/lib/rush-dofus-meta";
import {
    communityDofusStats,
    type CommunityMember,
} from "@/lib/rush-community-progress";
import {
    isQuestDoneBySequenceIds,
    projectRushStepKeys,
    questStatusForMembers,
    rushStepKeysBySequenceId,
} from "@/lib/rush-dofus-progress";
import type {
    DofusCoverageCard,
    DofusCoverageQuestRef,
} from "@/lib/rush-dofus-coverage";
import { resolveRushSeqIcon } from "@/lib/rush-guide-utils";
import type { RushMilestone } from "@/types/rush-guide-types";
import type { PublicOcreSnapshot } from "@/components/dofus-quests/rush/PublicOcreDungeonBridge";
import {
    RushDofusDetailModal,
    type DofusDetailQuest,
} from "@/components/dofus-quests/rush/RushDofusDetailModal";
import { RushDofusTimeline } from "@/components/dofus-quests/rush/RushDofusTimeline";
import { loadCommunityProgress } from "../_actions/public-community";

const DOFUS_META = dofusMetaIndex();
/** Dofus connus — même filtre que l'interne : les ids hors référentiel sont ignorés. */
const KNOWN_DOFUS_IDS = new Set(Object.keys(DOFUS_META));

/** Alias de block historique (`cauchemar`) → carte de couverture (`du_cauchemar`). */
const COMMUNITY_DOFUS_ALIASES: Record<string, string> = {
    cauchemar: "du_cauchemar",
};

function canonicalCommunityDofusId(id: string): string {
    return COMMUNITY_DOFUS_ALIASES[id] ?? id;
}

type PanelState =
    | { status: "idle" }
    | { status: "loading" }
    | { status: "ready"; members: CommunityMember[] }
    | { status: "error"; message: string };

type View = "personal" | "community";

function cardTitle(card: DofusCoverageCard, en: boolean): string {
    const linkedMissing = card.linked.total - card.linked.present;
    const parts = [
        `${en ? "Main quests" : "Quêtes principales"} ${card.core.done}/${card.core.total}`,
        card.linked.present > 0
            ? `${en ? "Linked step" : "Étape liée"} ${card.linked.done}/${card.linked.present}${
                  linkedMissing > 0
                      ? ` (${linkedMissing} ${en ? "outside the guide" : "hors guide"})`
                      : ""
              }`
            : null,
        card.prereq.present > 0
            ? `${en ? "Prereq." : "Prérequis"} ${card.prereq.done}/${card.prereq.present}`
            : null,
        card.obtained ? (en ? "obtained" : "obtenu") : null,
    ].filter((value): value is string => !!value);
    return `${card.label} — ${parts.join(" · ")}`;
}

export function PublicDofusProgressPanel({
    milestones,
    completedSeqIds,
    bookmarkedSeqId,
    cards,
    partial,
    questsByDofus,
    ocreSnapshot,
    canSeeCommunity,
    metamobVerified,
    selfName = null,
    onGoToSequence,
    locale = "fr",
}: {
    milestones: RushMilestone[];
    /** Séquences terminées (ids) — statut « Validée » des quêtes, vue « Moi ». */
    completedSeqIds: ReadonlySet<string>;
    /** Repère « Je suis ici » — statut « En cours » (rendu là). */
    bookmarkedSeqId: string | null;
    /** Cartes principales : cœur entièrement présent dans le guide. */
    cards: DofusCoverageCard[];
    /** Dofus traversés : couverture partielle, dans la frise comme jalons optionnels masquables. */
    partial: DofusCoverageCard[];
    /** Quêtes transversales par Dofus, avec leur rôle (cœur / étape liée / prérequis). */
    questsByDofus: Record<string, DofusCoverageQuestRef[]>;
    ocreSnapshot: PublicOcreSnapshot | null;
    canSeeCommunity: boolean;
    /** Compte lié à Metamob par une clé prouvée : seul cas où une capture est lisible. */
    metamobVerified: boolean;
    /** Nom du personnage actif (badge « toi » dans la fiche Dofus communauté). */
    selfName?: string | null;
    /** Saute vers une quête du guide depuis la fiche Détail d'un Dofus. */
    onGoToSequence?: (sequenceId: string) => void;
    locale?: "fr" | "en";
}) {
    const en = locale === "en";
    const [view, setView] = useState<View>("personal");
    const [openDofusId, setOpenDofusId] = useState<string | null>(null);
    const [community, setCommunity] = useState<PanelState>({ status: "idle" });
    /** Une seule requête communauté par ouverture de page, même si on change d'onglet. */
    const communityRequested = useRef(false);
    const mounted = useRef(true);

    useEffect(() => {
        return () => {
            mounted.current = false;
        };
    }, []);

    // Chargement PARESSEUX : la vue « Moi » ne coûte aucune requête, et un anonyme n'en fait
    // jamais. ⚠️ Ne PAS mettre `community.status` dans les dépendances : passer à `loading`
    // relançait l'effet, dont le nettoyage annulait la requête en vol → « Chargement… » infini.
    useEffect(() => {
        if (!canSeeCommunity || view !== "community" || communityRequested.current) return;
        communityRequested.current = true;
        setCommunity({ status: "loading" });
        void loadCommunityProgress().then((result) => {
            if (!mounted.current) return;
            setCommunity(
                result.success
                    ? { status: "ready", members: result.members }
                    : { status: "error", message: result.error }
            );
        });
    }, [canSeeCommunity, view]);

    const members = useMemo(
        () => (community.status === "ready" ? community.members : []),
        [community]
    );
    /**
     * `PublicRushProgress.completedSteps` stocke des **ids de séquence** ; les règles
     * `questStatusForMembers` / `memberDofusProgress` attendent des clés
     * `<subGuideRef>-<n>`. Sans cette projection, toutes les quêtes communauté
     * s'affichaient « À faire » (mesure de la revue H1).
     */
    const projectedMembers = useMemo(() => {
        const stepKeys = rushStepKeysBySequenceId(milestones);
        return members.map((member) => ({
            ...member,
            isViewer: !!selfName && member.name === selfName,
            completedSteps: projectRushStepKeys(member.completedSteps, stepKeys),
            currentStep: member.currentStep
                ? stepKeys.get(member.currentStep)?.[0] ?? member.currentStep
                : null,
        }));
    }, [members, milestones, selfName]);
    const communityStats =
        community.status === "ready"
            ? communityDofusStats(projectedMembers, milestones, KNOWN_DOFUS_IDS)
            : [];

    const allCards = useMemo(() => [...cards, ...partial], [cards, partial]);
    const resolvedOpenId = openDofusId ? canonicalCommunityDofusId(openDofusId) : null;
    const openCard = resolvedOpenId
        ? allCards.find((card) => card.id === resolvedOpenId) ?? null
        : null;
    const openCommunity = openDofusId
        ? communityStats.find((stat) => stat.id === openDofusId) ?? null
        : null;
    const openMeta = (() => {
        if (openCard) {
            return {
                id: openCard.id,
                label: openCard.label,
                imageUrl: openCard.imageUrl,
                color: openCard.color,
            };
        }
        if (openCommunity) {
            const meta =
                DOFUS_META[openCommunity.id] ??
                (resolvedOpenId ? DOFUS_META[resolvedOpenId] : undefined);
            return meta
                ? {
                      id: meta.id,
                      label: meta.label,
                      imageUrl: meta.imageUrl,
                      color: meta.color,
                  }
                : {
                      id: openCommunity.id,
                      label: openCommunity.id,
                      imageUrl: "",
                      color: "#71717a",
                  };
        }
        return null;
    })();
    const isOcre = resolvedOpenId === "ocre";

    /** Table `sequenceId → séquence` : une seule fois pour les assets de la fiche. */
    const sequenceById = useMemo(() => {
        const map = new Map<string, RushMilestone["sequences"][number]>();
        for (const milestone of milestones) {
            for (const sequence of milestone.sequences) map.set(sequence.id, sequence);
        }
        return map;
    }, [milestones]);

    // Fiche : les **quêtes** du Dofus, pas seulement les blocs. En « Moi », le statut vient
    // des séquences cochées et du repère ; en « Communauté », de la même règle appliquée aux
    // membres (quête validée / en cours chez qui). Le rôle sépare cœur / étape / prérequis.
    const openQuests: DofusDetailQuest[] = useMemo(() => {
        const refs = openCard
            ? questsByDofus[openCard.id] ?? []
            : resolvedOpenId
              ? questsByDofus[resolvedOpenId] ?? []
              : [];
        if (refs.length === 0) return [];
        return refs.map((ref) => {
            const sequence = ref.sequenceId ? sequenceById.get(ref.sequenceId) : undefined;
            const variantSequence = ref.variantSequenceIds
                ?.map((id) => sequenceById.get(id))
                .find(Boolean);
            const iconSequence = variantSequence ?? sequence;
            const asset = iconSequence?.icon ? resolveRushSeqIcon(iconSequence.icon) : null;

            if (view === "community") {
                const status = questStatusForMembers([ref], projectedMembers)[0];
                return { ...status, role: ref.role, asset };
            }

            return {
                id: ref.step,
                ...(ref.sequenceId ? { sequenceId: ref.sequenceId } : {}),
                name: ref.label,
                category: ref.category,
                blockTitle: ref.blockTitle,
                done: isQuestDoneBySequenceIds(ref, completedSeqIds),
                current:
                    ref.sequenceId === bookmarkedSeqId ||
                    (ref.variantSequenceIds?.includes(bookmarkedSeqId ?? "") ?? false),
                variantCount: ref.variantCount,
                role: ref.role,
                asset,
            };
        });
    }, [
        openCard,
        resolvedOpenId,
        questsByDofus,
        sequenceById,
        view,
        projectedMembers,
        completedSeqIds,
        bookmarkedSeqId,
    ]);

    const openMembers =
        view === "community" && openCommunity
            ? openCommunity.members.map((member) => ({
                  name: member.name,
                  dofusClass: member.dofusClass ?? null,
                  ownerName: member.ownerName ?? null,
                  muleOf: member.muleOf ?? null,
                  isViewer: member.isViewer === true,
                  current: typeof member.current === "string" ? member.current : null,
                  done: member.done,
                  total: member.total,
                  pct: member.total > 0 ? Math.round((member.done / member.total) * 100) : 0,
              }))
            : undefined;

    const openSummary = (() => {
        if (view === "community" && openCommunity) {
            return `${openCommunity.completedMilestones}/${openCommunity.totalMilestones} ${
                en ? "blocks validated by at least one member" : "blocs validés par au moins un membre"
            } · ${openCommunity.members.length} ${en ? "engaged member(s)" : "membre(s) engagé(s)"}`;
        }
        if (!openCard) return "";
        if (!openCard.fullCore) {
            return `${openCard.core.done}/${openCard.core.present} ${
                en ? "quests done in the guide" : "quêtes faites dans le guide"
            } · ${en ? "coverage" : "couverture"} ${openCard.core.present}/${openCard.core.total} · ${
                openCard.missingCoreQuestIds.length
            } ${en ? "outside the guide" : "hors guide"}`;
        }
        const parts = [
            `${openCard.core.done}/${openCard.core.total} ${en ? "main quests" : "quêtes principales"}`,
        ];
        if (openCard.linked.present > 0) {
            const missing = openCard.linked.total - openCard.linked.present;
            parts.push(
                `${openCard.linked.done}/${openCard.linked.present} ${en ? "linked step" : "étape liée"}${
                    missing > 0
                        ? ` (${missing} ${en ? "outside the guide" : "hors guide"})`
                        : ""
                }`
            );
        }
        if (openCard.prereq.present > 0) {
            parts.push(
                `${openCard.prereq.done}/${openCard.prereq.present} ${en ? "prereqs" : "prérequis"}`
            );
        }
        if (openCard.obtained) parts.push(en ? "obtained" : "obtenu");
        return parts.join(" · ");
    })();

    const switchView = (next: View) => {
        setOpenDofusId(null);
        setView(next);
    };

    const ocreRowLabel = ocreSnapshot ? `${ocreSnapshot.progress} % capt.` : "capt. —";

    const renderPersonalCard = (card: DofusCoverageCard, partial = false) => {
        const label = card.label;
        const present = card.core.present;
        const officialTotal = card.core.total;
        // Dofus traversé : le compteur et la barre suivent les quêtes **faites** parmi celles
        // présentes dans le guide (le total affiché est `present`, pas la couverture officielle).
        const total = partial ? present : officialTotal;
        const done = card.core.done;
        const pct = total > 0 ? Math.round((done / total) * 100) : 0;
        const isAllDone = !partial && card.obtained;
        const countDone = done;
        const title = partial
            ? `${label} — ${done}/${present} ${en ? "done in the guide" : "quêtes faites dans le guide"} (${en ? "coverage" : "couverture"} ${present}/${officialTotal}, ${en ? "optional" : "optionnel"})`
            : cardTitle(card, en) + (card.id === "ocre" ? ` · ${ocreRowLabel}` : "");
        const aria = partial
            ? `${en ? "See progress on" : "Voir la progression sur"} ${label} — ${done}/${present} ${en ? "quests done in the guide" : "quêtes faites dans le guide"}, ${present}/${officialTotal} ${en ? "covered" : "couvertes"}`
            : `${en ? "See my progress on" : "Voir ma progression sur"} ${label} — ${cardTitle(card, en)}`;

        return (
            <button
                key={card.id}
                type="button"
                onClick={() => setOpenDofusId(card.id)}
                aria-label={aria}
                title={title}
                className={`relative flex h-full w-full min-w-0 cursor-pointer items-center gap-1.5 rounded-[4px] border px-1.5 py-1 text-left transition-colors ${
                    partial
                        ? "border-dashed border-border hover:border-muted-foreground"
                        : "border-transparent hover:border-border"
                }`}
            >
                {card.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                        src={card.imageUrl}
                        alt=""
                        aria-hidden="true"
                        className="h-6 w-6 shrink-0 object-contain"
                    />
                ) : null}
                {isAllDone ? (
                    <span
                        className="absolute right-1 top-1 grid h-3 w-3 place-items-center rounded-full bg-success text-[7px] font-bold text-background"
                        aria-hidden="true"
                    >
                        ✓
                    </span>
                ) : null}
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span
                        className={`flex min-h-[2.5em] w-full items-center break-words text-[10px] leading-tight ${
                            isAllDone ? "text-success" : "text-muted-foreground"
                        }`}
                    >
                        {label}
                    </span>
                    <span className="flex w-full items-center gap-1">
                        <span className="h-1 min-w-0 flex-1 overflow-hidden rounded-[2px] bg-elevated">
                            <span
                                className="block h-full rounded-[2px] transition-all duration-300"
                                style={{
                                    width: `${pct}%`,
                                    background: partial
                                        ? "color-mix(in srgb, var(--muted-foreground) 60%, transparent)"
                                        : isAllDone
                                          ? "var(--success)"
                                          : card.color,
                                }}
                            />
                        </span>
                        <span className="shrink-0 whitespace-nowrap font-mono text-[9px] tabular-nums leading-none text-muted-foreground">
                            {countDone}/{total}
                        </span>
                    </span>
                    {partial ? (
                        <span
                            className="whitespace-nowrap text-[8px] leading-none text-muted-foreground"
                            title={`${present}/${officialTotal} quêtes du guide (couverture)`}
                        >
                            {en ? "traversed" : "traversé"} · {en ? "covered" : "couvert"} {present}/{officialTotal}
                        </span>
                    ) : null}
                    {!partial && card.id === "ocre" ? (
                        <span className="whitespace-nowrap font-mono text-[8px] tabular-nums leading-none text-muted-foreground">
                            {ocreRowLabel}
                        </span>
                    ) : null}
                </span>
            </button>
        );
    };

    return (
        <div className="rounded-[6px] border border-border bg-surface p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="flex items-center gap-2 text-xs font-medium text-foreground">
                        {view === "personal" ? (
                            <UserRound className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                        ) : (
                            <Users className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                        )}
                        {view === "personal"
                            ? en ? "My progress per Dofus" : "Ma progression par Dofus"
                            : "Progression Communautaire"}
                    </span>
                    {view === "personal" ? (
                        <span className="text-[11px] text-muted-foreground">
                            {en
                                ? "main quests (bar) · linked steps and prereqs count toward obtained · counters only on quests present in the guide"
                                : "quêtes principales (barre) · étapes liées et prérequis comptent pour l'obtenu · compteurs sur les quêtes présentes dans le guide"}
                        </span>
                    ) : (
                        <span className="text-[11px] text-muted-foreground">
                            {en ? "block measure" : "mesure par blocs"}
                        </span>
                    )}
                </div>

                <div className="flex items-center gap-2">
                    {canSeeCommunity ? (
                        <div
                            role="tablist"
                            aria-label={en ? "Progress view" : "Vue de progression"}
                            className="inline-flex rounded-[4px] border border-border p-0.5"
                        >
                            {(["personal", "community"] as const).map((value) => (
                                <button
                                    key={value}
                                    type="button"
                                    role="tab"
                                    aria-selected={view === value}
                                    onClick={() => switchView(value)}
                                    className={`rounded-[3px] px-2 py-1 text-[11px] font-semibold transition-colors ${
                                        view === value
                                            ? "bg-elevated text-foreground"
                                            : "text-muted-foreground hover:text-foreground"
                                    }`}
                                >
                                    {value === "personal" ? (en ? "Me" : "Moi") : en ? "Community" : "Communauté"}
                                </button>
                            ))}
                        </div>
                    ) : null}
                    {view === "community" && community.status === "ready" ? (
                        <span className="font-mono text-xs tabular-nums text-muted-foreground">
                            {members.length}{" "}
                            {en ? (members.length > 1 ? "members" : "member") : `membre${members.length > 1 ? "s" : ""}`}
                        </span>
                    ) : null}
                </div>
            </div>

            {view === "community" && community.status === "loading" ? (
                <p className="text-[11px] text-muted-foreground">
                    {en ? "Loading the server's progress…" : "Chargement de la progression du serveur…"}
                </p>
            ) : null}

            {view === "community" && community.status === "error" ? (
                <p role="status" className="text-[11px] text-muted-foreground">
                    {community.message}
                </p>
            ) : null}

            {view === "community" && community.status === "ready" && members.length === 0 ? (
                <p className="text-[11px] text-muted-foreground">
                    {en
                        ? "Nobody shares their progress on your server yet. Each visitor enables it in their visitor settings."
                        : "Personne ne partage encore sa progression sur ton serveur. Chacun l'active dans les réglages de son espace visiteur."}
                </p>
            ) : null}

            {view === "personal" && cards.length === 0 && partial.length === 0 ? (
                <p className="text-[11px] text-muted-foreground">
                    {en ? "No quest of this guide is linked to a Dofus." : "Aucune quête de ce guide n'est rattachée à un Dofus."}
                </p>
            ) : null}

            {view === "personal" && (cards.length > 0 || partial.length > 0) ? (
                <RushDofusTimeline
                    items={[
                        ...cards.map((card) => ({
                            id: card.id,
                            optional: false,
                            node: renderPersonalCard(card),
                            meta: {
                                label: card.label,
                                obtained: card.obtained,
                                done: card.core.done,
                                total: card.core.total,
                                imageUrl: card.imageUrl,
                            },
                        })),
                        ...partial.map((card) => ({
                            id: card.id,
                            optional: true,
                            node: renderPersonalCard(card, true),
                            meta: {
                                label: card.label,
                                obtained: false,
                                done: card.core.done,
                                total: card.core.present,
                                imageUrl: card.imageUrl,
                            },
                        })),
                    ]}
                    onSelect={(id) => setOpenDofusId(id)}
                    detailOpen={!!openDofusId}
                    gridClassName="grid grid-cols-[repeat(auto-fill,minmax(5.25rem,1fr))] gap-1.5"
                    optionalHint={
                        en
                            ? "partial coverage — bar = done among quests present in the guide"
                            : "couverture partielle — barre = quêtes faites parmi celles présentes dans le guide"
                    }
                    en={en}
                />
            ) : null}

            {view === "community" && communityStats.length > 0 ? (
                <div className="grid grid-cols-[repeat(auto-fill,minmax(5.25rem,1fr))] gap-1.5">
                    {communityStats.map((stat) => {
                        const meta = DOFUS_META[stat.id];
                        const label = meta?.label ?? stat.id;
                        const isAllDone =
                            stat.completedMilestones === stat.totalMilestones && stat.totalMilestones > 0;
                        return (
                            <button
                                key={stat.id}
                                type="button"
                                onClick={() => setOpenDofusId(stat.id)}
                                aria-label={`${en ? "See where members are on" : "Voir où en sont les membres sur le Dofus"} ${label} — ${stat.pct} %, ${stat.members.length}`}
                                title={`${label} — ${stat.pct} % — ${en ? "click for the per-member detail" : "cliquer pour le détail par membre"}`}
                                className="relative flex w-full min-w-0 cursor-pointer flex-col items-center gap-1 rounded-[4px] border border-transparent p-1.5 text-center transition-colors hover:border-border"
                            >
                                {meta ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img src={meta.imageUrl} alt="" aria-hidden="true" className="h-7 w-7 object-contain" />
                                ) : null}
                                <span
                                    className={`flex min-h-[2.5em] w-full items-center justify-center break-words text-[11px] leading-tight ${
                                        isAllDone ? "text-success" : "text-muted-foreground"
                                    }`}
                                >
                                    {label}
                                </span>
                                <div className="h-1 w-full overflow-hidden rounded-[2px] bg-elevated">
                                    <div
                                        className="h-full rounded-[2px] transition-all duration-300"
                                        style={{
                                            width: `${stat.pct}%`,
                                            background: isAllDone ? "var(--success)" : meta?.color,
                                        }}
                                    />
                                </div>
                                <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
                                    {stat.pct}%
                                </span>
                            </button>
                        );
                    })}
                </div>
            ) : null}

            <RushDofusDetailModal
                open={!!openMeta}
                onClose={() => setOpenDofusId(null)}
                dofus={openMeta}
                summary={openSummary}
                quests={openQuests}
                members={openMembers}
                ocre={isOcre && ocreSnapshot ? ocreSnapshot : null}
                metamobVerified={metamobVerified}
                showOcreBand={isOcre}
                onOpenQuest={
                    onGoToSequence
                        ? (quest) => {
                              if (!quest.sequenceId) return;
                              setOpenDofusId(null);
                              onGoToSequence(quest.sequenceId);
                          }
                        : undefined
                }
                locale={locale}
            />
        </div>
    );
}
