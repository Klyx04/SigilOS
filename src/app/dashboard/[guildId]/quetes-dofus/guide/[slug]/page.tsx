import { notFound, redirect } from "next/navigation";
export const dynamic = "force-dynamic";
import { Suspense } from "react";
import { auth } from "@/auth";
import { getUserContext } from "@/server/actions/user-actions";
import { logger } from "@/lib/logger";
import { getOptimizedGuideDetail, getGuildOptimizedGuideProgress, getRushResourceChecks } from "@/server/actions/optimized-guide-actions";
import { getMemberProfile } from "@/server/actions/profile-actions";
import { resolveRushUIConfig } from "@/lib/rush-ui-config";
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
    // Seul le guide Rush Sylvestre (TIMELINE) est servi : les guides Ganymède/archives ne sont plus rendus.
    if (guide.displayMode !== "TIMELINE") notFound();

    let allProgress: any[] = [];
    try {
        const membersContext = await getGuildOptimizedGuideProgress(slug, guildId);
        allProgress = membersContext.allProgress || [];
    } catch (e) {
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
        rushMulti?: unknown;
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
                rushMulti: p.rushMulti ?? null,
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
            order: sequence.order ?? 0,
            questDbIds: sequence.questDbIds ?? [],
            isSuccess: sequence.isSuccess ?? false,
            activityTags: sequence.activityTags,
            icon: sequence.icon ?? null,
            alignReq: sequence.alignReq ?? null,
            alignOrderCode: sequence.alignOrderCode ?? null,
            alignLevelReq: sequence.alignLevelReq ?? null,
            classReq: sequence.classReq ?? null,
        })),
    }));

    return (
        <div className="flex flex-col w-full h-full">

            <Suspense fallback={
                <div className="flex items-center justify-center w-full h-full">
                    <div className="animate-spin w-8 h-8 border-4 border-emerald-500 border-t-transparent rounded-full" />
                </div>
            }>
                {/* ⚠️ Aucun conteneur de défilement ici : le rail de droite
                    (`RushChapterSidebar`, `position: sticky`) doit se caler sur le
                    VRAI scrolleur de l'application, `<main data-scroll-container>`. */}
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
                            rushMulti: userProfile.rushMulti ?? null,
                        }}
                        ocreStats={ocreStats}
                        capturedOcreMonsterIds={Array.from(capturedOcreMonsterIds)}
                        capturedMonsterNames={capturedMonsterNames}
                        ocreMonsters={ocreMonsters}
                    />
                    </div>
                    </div>
            </Suspense>
        </div>
    );
}
