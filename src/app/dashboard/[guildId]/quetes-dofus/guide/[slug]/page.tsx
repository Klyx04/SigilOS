import { notFound, redirect } from "next/navigation";
export const dynamic = "force-dynamic";
import { Suspense } from "react";
import { auth } from "@/auth";
import { getUserContext } from "@/server/actions/user-actions";
import { logger } from "@/lib/logger";
import { getOptimizedGuideDetail, getGuildOptimizedGuideProgress, listSubGuides, getRushResourceChecks } from "@/server/actions/optimized-guide-actions";
import { getMemberProfile } from "@/server/actions/profile-actions";
import { resolveRushUIConfig } from "@/lib/rush-ui-config";
import { CharacterQuestSelector } from "@/components/dofus-quests/CharacterQuestSelector";
import OptimizedGuideClient from "./OptimizedGuideClient";
import RushTimelineClient from "./RushTimelineClient";
import { resolveRushRoute } from "@/lib/rush-route";
import { DOFUSDEX_COVERAGE_INDEX } from "@/lib/dofusdex-index";
import { resolveDofusClassId } from "@/lib/dofus-assets";
import { toOcrePanelData } from "@/lib/ocre-soul-stones";

type Props = {
    params: Promise<{ guildId: string; slug: string }>;
    searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

export default async function OptimizedGuideUserPage({ params, searchParams }: Props) {
    const { guildId, slug } = await params;
    const resolvedSearchParams = await searchParams;
    const session = await auth();
    if (!session?.user?.id) redirect("/");

    const character = (resolvedSearchParams?.character as string) || "PRINCIPAL";
    const altPseudo = character !== "PRINCIPAL" ? character : undefined;

    // Contexte de navigation croisée (lien vers un sous-guide d'un AUTRE guide) :
    // résolu CÔTÉ SERVEUR → passé en props au client (fiabilité, pas de useSearchParams).
    const fromSlug = (resolvedSearchParams?.from as string) || null;
    const fromTitle = (resolvedSearchParams?.fromTitle as string) || null;

    const user = await getUserContext(guildId);

    let guideContext: Awaited<ReturnType<typeof getOptimizedGuideDetail>>;
    try {
        guideContext = await getOptimizedGuideDetail(slug, guildId, altPseudo);
    } catch (e: any) {
        logger.error("[Guide Page] Error fetching guide", { slug, error: e?.message });
        notFound();
    }

    if (!guideContext.success || !guideContext.guide) {
        notFound();
    }

    const guide = guideContext.guide as any;
    const isTimeline = guide.displayMode === "TIMELINE";

    // Fetch Guild members progress (non-blocking) — Phase I : agrégation serveur.
    // Le serveur renvoie les lignes allégées (shape client inchangée) + les agrégats
    // presenceMap/uniqueGuildMembers (AUDIT-MILITAIRE §2.1).
    let allProgress: any[] = [];
    let serverUniqueGuildMembers: any[] = [];
    let serverPresenceMap: any = {};
    let subGuideIdMap: Record<number, string> = {};
    let subGuideTotals: Record<string, number> = {};
    try {
        const [membersContext, subsRes] = await Promise.all([
            getGuildOptimizedGuideProgress(slug, guildId),
            listSubGuides(),
        ]);
        allProgress = membersContext.allProgress || [];
        serverUniqueGuildMembers = membersContext.uniqueGuildMembers || [];
        serverPresenceMap = membersContext.presenceMap || {};
        if (subsRes.success && Array.isArray(subsRes.subs)) {
            subsRes.subs.forEach((s: any) => {
                if (s.ganymadeId) subGuideIdMap[s.ganymadeId] = s.guideRef;
                if (s.guideRef && s.totalSteps) subGuideTotals[s.guideRef] = s.totalSteps;
            });
        }
    } catch (e) {
        // Non fatal : la page s'affiche sans ces données ⇒ `warn`, jamais `error`
        // (un `logger.error` devient une **Issue Sentry**, cf. `sentry.server.config.ts`).
        logger.warn("[Guide Page] Guild progress fetch failed (non-fatal)", { error: e });
    }

    // Coches MANUELLES de ressources du membre (par personnage : principale ou mule) —
    // non bloquant, même politique que la progression guilde ci-dessus.
    // Les DEUX lectures qui suivent sont INDÉPENDANTES : elles sont lancées ici, en PARALLÈLE
    // (elles s'ajoutaient l'une après l'autre sur le chemin critique de la page — G10 du plan).
    const resourceChecksPromise = getRushResourceChecks(guildId, slug, altPseudo);
    const profilePromise = user.profileId
        ? getMemberProfile(guildId, user.profileId)
        : Promise.resolve(null);

    let resourceChecks: string[] = [];
    try {
        const checks = await resourceChecksPromise;
        resourceChecks = checks.keys || [];
    } catch (e) {
        // Non fatal (voir ci-dessus) ⇒ `warn`.
        logger.warn("[Guide Page] Resource checks fetch failed (non-fatal)", { error: e });
    }

    // Fetch full profile to get alignment, alignmentOrder, alignmentLevel, altPseudos, class & metamob
    let userProfile: { 
        alignment?: string | null; 
        alignmentOrder?: string | null; 
        alignmentLevel?: number; 
        altPseudos?: any[]; 
        dofusClass?: string | null;
        metamobPseudo?: string | null;
        metiers?: any[];
        pseudoDofus?: string | null;
    } = {};
    try {
        const profileRes = await profilePromise;
        if (profileRes?.success && profileRes.data) {
            const p = profileRes.data;
            userProfile = {
                alignment: p.alignment,
                alignmentOrder: p.alignmentOrder,
                alignmentLevel: p.alignmentLevel ?? 0,
                altPseudos: Array.isArray(p.altPseudos) ? p.altPseudos : [],
                dofusClass: p.classe,
                metamobPseudo: p.metamobPseudo,
                metiers: p.metiers,
                pseudoDofus: p.pseudoDofus,
            };
        }
    } catch (e) {
        // Non fatal (voir ci-dessus) ⇒ `warn`.
        logger.warn("[Guide Page] Profile fetch failed (non-fatal)", { error: e });
    }

    // Fetch Ocre progress stats if metamob is linked
    let ocreStats: any = null;
    let capturedOcreMonsterIds: number[] = [];
    let capturedMonsterNames: string[] = [];
    let ocreMonsters: any[] = [];
    if (userProfile.metamobPseudo) {
        try {
            const { getMyOcreProgress } = await import("@/server/actions/ocre-actions");
            const ocreRes = await getMyOcreProgress(guildId);
            if (ocreRes.success && ocreRes.data?.stats) {
                ocreStats = {
                    bosses: ocreRes.data.stats.bosses,
                    archis: ocreRes.data.stats.archis,
                    progressPercent: ocreRes.data.stats.progressPercent,
                    currentStep: ocreRes.data.questInfo?.currentStep ?? 1,
                    serverName: ocreRes.data.questInfo?.serverName || "Dofus Unity",
                    // Copies exigées par la quête (sert au premier « + » de l'overlay).
                    parallelQuests: ocreRes.data.questInfo?.parallelQuests ?? 1,
                };
                // Build lists of captured monster IDs and names for dungeon detection
                const monsters = ocreRes.data.monsters;
                if (Array.isArray(monsters)) {
                    // ⚠️ Le panneau consomme des `OcreMonsterLite` : `toOcrePanelData` est la SEULE
                    // conversion qui pose `imageUrl` (image interne résolue par le serveur). Passer
                    // les monstres bruts laissait `imageUrl` indéfini ⇒ repli `/uploads/…webp` puis
                    // `/assets/dofus/…png` (404 mesurés le 09/11/2026) et picto générique, alors que
                    // `getMyOcreProgress` fournissait déjà la bonne image.
                    ocreMonsters = toOcrePanelData({ monsters }).monsters;
                    const captured = monsters.filter((m: any) => m.owned != null && m.owned > 0);
                    capturedOcreMonsterIds = captured.map((m: any) => m.id);
                    capturedMonsterNames = captured
                        .map((m: any) => m.name?.fr || m.name || "")
                        .filter(Boolean);
                }
            }
        } catch (e) {
            // Non fatal (voir ci-dessus) ⇒ `warn`.
            logger.warn("[Guide Page] Metamob stats fetch error (non-fatal)", { error: e });
        }
    }

    const mules = (user.altPseudos as any[] | undefined) || [];

    // Route d'alignement (lot 5 / L2) : on filtre AVANT la vue, les prérequis et l'agrégation.
    // La cité, l'**Ordre** et la **classe** viennent du personnage SÉLECTIONNÉ (mule incluse),
    // sinon du profil principal. Sans choix renseigné, rien n'est masqué : on ne vide jamais
    // le guide. Sans l'Ordre, les **15** quêtes d'Ordre de la cité restaient visibles au lieu
    // des **5** de son Ordre (défaut 6 mesuré le 02/11/2026).
    // ⚠️ `UserProfile.classe` est un **libellé** (« Féca », « sram ») : on le ramène à l'**id**
    // (`feca`) avant la route, sinon la comparaison stricte masquerait les quêtes de classe.
    const selectedMule = altPseudo
        ? (userProfile.altPseudos as any[] | undefined)?.find((m) => m?.pseudo === altPseudo) ?? null
        : null;
    const routeCamp = selectedMule ? selectedMule.alignment ?? null : userProfile.alignment ?? null;
    const routeOrder = selectedMule ? selectedMule.alignmentOrder ?? null : userProfile.alignmentOrder ?? null;
    const routeClass = resolveDofusClassId(selectedMule ? selectedMule.classe : userProfile.dofusClass);
    const routeMilestones = resolveRushRoute((guide.milestones as any[]) || [], {
        camp: routeCamp,
        order: routeOrder,
        playerClass: routeClass,
    });

    /**
     * Payload compact pour la couverture Dofus : le client n'a besoin que des
     * `questDbIds` et des libellés, pas des `playerProgress`, tips, liens et enfants
     * du guide complet. Sans ce compact, la page envoyait deux fois la trame.
     */
    const coverageMilestones = ((guide.milestones as any[]) || []).map((milestone) => ({
        id: milestone.id,
        title: milestone.title,
        type: milestone.type,
        chapter: milestone.chapter,
        chapterLabel: milestone.chapterLabel,
        order: milestone.order,
        isOptional: milestone.isOptional,
        dofusId: milestone.dofusId ?? null,
        sequences: (milestone.sequences ?? []).map((sequence: any) => ({
            id: sequence.id,
            subGuideRef: sequence.subGuideRef,
            subGuideName: sequence.subGuideName ?? null,
            stepFrom: sequence.stepFrom ?? null,
            stepTo: sequence.stepTo ?? null,
            questDbIds: sequence.questDbIds ?? [],
            isSuccess: sequence.isSuccess ?? false,
            activityTags: sequence.activityTags,
            icon: sequence.icon ?? null,
        })),
    }));

    return (
        <div className="flex flex-col w-full h-full">

            <Suspense fallback={
                <div className="flex items-center justify-center w-full h-full">
                    <div className="animate-spin w-8 h-8 border-4 border-emerald-500 border-t-transparent rounded-full" />
                </div>
            }>
                {isTimeline ? (
                    /* ⚠️ Aucun conteneur de défilement ici : le rail de droite
                       (`RushChapterSidebar`, `position: sticky`) doit se caler sur le
                       VRAI scrolleur de l'application, `<main data-scroll-container>`.
                       Deux `overflow` intermédiaires (`overflow-hidden` + `overflow-y-auto`
                       sur une colonne de hauteur automatique) créaient une boîte de
                       défilement **qui ne défile jamais** : le `sticky` n'avait plus
                       aucune course et le panneau partait avec la page (mesure du
                       22/10/2026 — même règle que le guide public, qui n'a aucun wrapper). */
                    <div className="flex-1" style={{ padding: "0 clamp(20px, 3vw, 48px)" }}>
                        <div style={{ maxWidth: 1360, marginInline: "auto" }}>
                        <RushTimelineClient
                            key={character}
                            guide={{
                                id: guide.id,
                                name: guide.name,
                                slug: guide.slug,
                                description: guide.description,
                                imageUrl: guide.imageUrl,
                                isUnderConstruction: guide.isUnderConstruction ?? false,
                            }}
                            milestones={routeMilestones as any}
                            coverageMilestones={coverageMilestones as any}
                            dofusIndex={DOFUSDEX_COVERAGE_INDEX}
                            guildProgress={allProgress}
                            initialResourceChecks={resourceChecks}
                            canViewSucces={user.canViewSucces}
                            guildId={guildId}
                            selectedCharacter={character}
                            currentProfileId={user.profileId ?? undefined}
                            currentUserId={user.id ?? undefined}
                            mules={mules}
                            rushUIConfig={resolveRushUIConfig((guide as any).rushUIConfig)}
                            currentUserProfile={{
                                alignment: userProfile.alignment,
                                alignmentOrder: userProfile.alignmentOrder,
                                alignmentLevel: userProfile.alignmentLevel,
                                altPseudos: mules,
                                dofusClass: userProfile.dofusClass,
                                metamobPseudo: userProfile.metamobPseudo,
                                metiers: userProfile.metiers,
                                pseudoDofus: userProfile.pseudoDofus,
                            }}
                            ocreStats={ocreStats}
                            capturedOcreMonsterIds={Array.from(capturedOcreMonsterIds)}
                            capturedMonsterNames={capturedMonsterNames}
                            ocreMonsters={ocreMonsters}
                        />
                        </div>
                        </div>
                ) : (
                    <OptimizedGuideClient
                        key={character}
                        guide={guide}
                        milestones={routeMilestones as any}
                        userProgress={guide.milestones.flatMap((m: any) => m.playerProgress || [])}
                        guildProgress={allProgress}
                        serverUniqueGuildMembers={serverUniqueGuildMembers}
                        serverPresenceMap={serverPresenceMap}
                        guildId={guildId}
                        selectedCharacter={character}
                        mainCharacter={{
                            pseudo: user.pseudoDofus || user.name || "Principal",
                            classe: user.classe,
                        }}
                        mules={mules}
                        currentUserProfile={{
                            alignment: userProfile.alignment,
                            alignmentOrder: userProfile.alignmentOrder,
                            alignmentLevel: userProfile.alignmentLevel,
                            altPseudos: mules,
                            dofusClass: userProfile.dofusClass,
                            metamobPseudo: userProfile.metamobPseudo,
                            pseudoDofus: userProfile.pseudoDofus,
                        }}
                        ocreStats={ocreStats}
                        ocreMonsters={ocreMonsters}
                        subGuideIdMap={subGuideIdMap}
                        subGuideTotals={subGuideTotals}
                        fromSlug={fromSlug}
                        fromTitle={fromTitle}
                    />
                )}
            </Suspense>
        </div>
    );
}
