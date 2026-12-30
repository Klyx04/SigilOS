import { auth } from "@/auth";
import { redirect, notFound } from "next/navigation";
import AccessDenied from "@/components/access-denied";
import { getUserContext } from "@/server/actions/user-actions";
import { isModuleEnabled } from "@/server/actions/module-actions";
import { ArrowLeft, PictureInPicture2 } from "lucide-react";
import Link from "next/link";
import {
    getDofusDetailWithChains,
    updateDolmanaxProgress,
    updateDokilleProgress,
} from "@/server/actions/dofus-quest-actions";
import { DofusDolmanaxTracker } from "@/components/dofus-quests/DofusDolmanaxTracker";
import { DofusDokilleTracker, ALL_KROKILLE_MONSTERS } from "@/components/dofus-quests/DofusDokilleTracker";
import { DofusFicheTrame } from "@/components/dofus-quests/DofusFicheTrame";
import { OpenDofusDexOverlayButton } from "@/components/dofus-quests/OpenDofusDexOverlayButton";
import { CharacterQuestSelector } from "@/components/dofus-quests/CharacterQuestSelector";
import { DofusIcon } from "@/components/dofus-quests/DofusIcon";
import { buildDofusFichePayload } from "@/lib/dofus-fiche";
import { resolveDofusImageUrl } from "@/lib/dofus-image-url";
import { metamobProfileUrl } from "@/lib/ocre-soul-stones";

type Props = {
    params: Promise<{ guildId: string; dofusSlug: string }>;
    searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

export default async function DofusDetailPage({ params, searchParams }: Props) {
    const session = await auth();
    if (!session?.user) redirect("/");

    const { guildId, dofusSlug } = await params;
    const sp = await searchParams;
    const character = (sp?.character as string) || "PRINCIPAL";
    const rawEntry = typeof sp?.entry === "string" ? sp.entry.trim() : "";
    const idFromParam = rawEntry && rawEntry.length <= 128 ? rawEntry : null;
    const rawQid = typeof sp?.qid === "string" ? sp.qid.trim() : "";
    const questDbIdFromParam =
        rawQid && /^\d{1,9}$/.test(rawQid) && Number(rawQid) > 0 ? Number(rawQid) : null;

    const user = await getUserContext(guildId);
    if (!user.canViewQuests) return <AccessDenied />;

    const enabled = await isModuleEnabled(guildId, "quests");
    if (!enabled && !user.isSuperAdmin) return <AccessDenied />;

    const isDolmanax = dofusSlug === "dolmanax";
    const [result, almanaxList] = await Promise.all([
        getDofusDetailWithChains(guildId, dofusSlug, character),
        isDolmanax ? (await import("@/server/actions/resources-actions")).getUpcomingAlmanax() : Promise.resolve([]),
    ]);

    if (!result.success || !result.data) return notFound();

    const { dofus, chains, externalPrereqEntries = [] } = result.data;
    const { chains: ficheChains, externalEntries: externalFicheEntries } = buildDofusFichePayload({
        dofus: { slug: dofus.slug, name: dofus.name },
        chains: chains as any,
        externalPrereqEntries: externalPrereqEntries as any,
    });
    // Résolution du lien profond (`?entry=<id>&qid=<dofusdbId>`) vers l'entrée RÉELLEMENT
    // rendue dans la trame officielle : une quête liée depuis une fiche boss peut venir d'une
    // ancienne chaîne (id local différent) → on retombe sur son id client `dofusdbId`.
    const renderedEntries = [
        ...ficheChains.flatMap((chain) => chain.entries),
        ...externalFicheEntries,
    ];
    const resolvedFocusEntry = idFromParam
        ? renderedEntries.find((entry) => entry.id === idFromParam) ??
          (questDbIdFromParam !== null
              ? renderedEntries.find((entry) => entry.questDbId === questDbIdFromParam)
              : undefined) ??
          renderedEntries.find((entry) => entry.id === `dofus-entry-${idFromParam}`)
        : questDbIdFromParam !== null
          ? renderedEntries.find((entry) => entry.questDbId === questDbIdFromParam)
          : undefined;
    const focusEntryId = resolvedFocusEntry?.id ?? idFromParam;
    const imageSrc = (() => {
        const resolved = resolveDofusImageUrl(dofus.slug, dofus.imageUrl, dofus.nameShort);
        return resolved ? resolved.replace(/^\/public/, "") : null;
    })();

    let initialPages = 0;
    if (dofus.notes && dofus.notes.startsWith("PAGES:")) {
        initialPages = parseInt(dofus.notes.split(":")[1], 10) || 0;
    } else if (dofusSlug === "dolmanax") {
        initialPages = Math.round((dofus.progressPercent * 365) / 100);
    }

    let initialCapturedKrokilles: string[] = [];
    if (dofus.notes && dofus.notes.startsWith("KROKILLES:")) {
        try {
            initialCapturedKrokilles = JSON.parse(dofus.notes.slice("KROKILLES:".length));
        } catch {
            initialCapturedKrokilles = [];
        }
    } else if (dofusSlug === "dokille" && dofus.isObtained) {
        initialCapturedKrokilles = [...ALL_KROKILLE_MONSTERS];
    }

    const backHref = `/dashboard/${guildId}/quetes-dofus?tab=dofus${character !== "PRINCIPAL" ? `&character=${encodeURIComponent(character)}` : ""}`;

    return (
        <div className="relative min-h-[calc(100vh-4rem)] pb-12">
            <div className="relative z-10 max-w-7xl mx-auto">
                <div
                    data-da="wakfu"
                    data-theme="dark"
                    data-block="emeraude"
                    data-quality="high"
                    className="da-hub da-grain flex flex-col gap-5"
                >
                    <div className="da-fiche-head">
                        <Link href={backHref} className="da-fiche-back">
                            <ArrowLeft className="w-4 h-4" />
                            Retour à la liste des Dofus
                        </Link>

                        <div className="da-fiche-title-row">
                            <div className="da-fiche-identity">
                                {imageSrc ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img src={imageSrc} alt={dofus.name} className="da-fiche-icon" />
                                ) : (
                                    <DofusIcon name={dofus.name} size={64} isObtained={dofus.isObtained} />
                                )}
                                <div className="min-w-0">
                                    <p className="da-hub-eyebrow">
                                        Objectif Dofus · {dofus.isPrimordial ? "Primordial" : dofus.rarity}
                                    </p>
                                    <h1 className="da-fiche-name">{dofus.name}</h1>
                                    <div className="da-chips da-fiche-tags">
                                        {(dofus.levelMin || dofus.levelMax) ? (
                                            <span className="da-coord">
                                                Niv. {dofus.levelMin ?? "?"}–{dofus.levelMax ?? "?"}
                                            </span>
                                        ) : dofus.levelRecommended > 0 ? (
                                            <span className="da-coord">Niv. {dofus.levelRecommended}+</span>
                                        ) : null}
                                        {dofus.isSylvestreReq && <span className="da-coord">Requis Sylvestre</span>}
                                        {dofus.isMeta && <span className="da-coord">Méta</span>}
                                        {dofus.isObtained && <span className="da-coord">Obtenu</span>}
                                    </div>
                                    {dofus.successName && (
                                        <p className="da-fiche-desc">
                                            Succès : <strong>{dofus.successName}</strong>
                                        </p>
                                    )}
                                    {dofus.bonusSummary && <p className="da-fiche-desc">{dofus.bonusSummary}</p>}
                                    {dofus.description && <p className="da-fiche-desc">{dofus.description}</p>}
                                </div>
                            </div>

                            <div className="da-fiche-selector flex flex-col items-stretch gap-2">
                                <CharacterQuestSelector
                                    mainCharacter={{
                                        pseudo: user.pseudoDofus || user.name || "Principal",
                                        classe: user.classe,
                                    }}
                                    mules={(user.altPseudos as any) || []}
                                />
                                <OpenDofusDexOverlayButton
                                    guildId={guildId}
                                    dofusSlug={dofusSlug}
                                    character={character}
                                    className="da-btn inline-flex items-center justify-center gap-2"
                                >
                                    <PictureInPicture2 className="h-4 w-4" aria-hidden="true" />
                                    Overlay DofusDex
                                </OpenDofusDexOverlayButton>
                            </div>
                        </div>
                    </div>

                    {dofusSlug === "ocre" && (() => {
                        const metamobUrl = metamobProfileUrl(user.metamobPseudo);
                        return (
                            <div className="da-fiche-extra da-ocre-community">
                                <div className="da-ocre-community-copy">
                                    <p className="da-hub-eyebrow">Quête Ocre · communauté</p>
                                    <p className="da-fiche-desc">
                                        Retrouvez les quêtes officielles de l&apos;Ocre ci-dessous, votre suivi
                                        d&apos;archimonstres et vos échanges de guilde, ou ouvrez votre profil Metamob.
                                    </p>
                                    <div className="da-chips da-fiche-tags">
                                        <span className="da-coord">Avancement Ocre : {dofus.progressPercent}%</span>
                                        {user.metamobPseudo ? (
                                            <span className="da-coord">Metamob : {user.metamobPseudo}</span>
                                        ) : null}
                                    </div>
                                </div>
                                <div className="da-ocre-community-actions">
                                    <Link href={`/dashboard/${guildId}/profile?tab=ocre`} className="da-btn">
                                        Suivi Ocre &amp; échanges
                                    </Link>
                                    {metamobUrl ? (
                                        <a
                                            href={metamobUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="da-btn"
                                        >
                                            {/* eslint-disable-next-line @next/next/no-img-element */}
                                            <img src="/assets/brands/metamob.png" alt="" width={14} height={14} />
                                            Profil Metamob · {user.metamobPseudo}
                                        </a>
                                    ) : (
                                        <Link href={`/dashboard/${guildId}/profile?tab=ocre`} className="da-btn">
                                            Lier mon compte Metamob
                                        </Link>
                                    )}
                                </div>
                            </div>
                        );
                    })()}

                    {dofusSlug === "dolmanax" && (
                        <div className="da-fiche-extra">
                            <DofusDolmanaxTracker
                                guildId={guildId}
                                initialPages={initialPages}
                                upcomingAlmanax={almanaxList}
                                onSave={async (pages) => {
                                    "use server";
                                    await updateDolmanaxProgress(guildId, dofus.id, pages, character);
                                }}
                            />
                        </div>
                    )}

                    {dofusSlug === "dokille" && (
                        <div className="da-fiche-extra">
                            <DofusDokilleTracker
                                guildId={guildId}
                                dofusId={dofus.id}
                                dofusColor={dofus.color || "#b8cf6a"}
                                isObtained={dofus.isObtained}
                                initialCaptured={dofus.isObtained ? ALL_KROKILLE_MONSTERS : initialCapturedKrokilles}
                                onSave={async (monsters) => {
                                    "use server";
                                    return updateDokilleProgress(guildId, dofus.id, monsters, character);
                                }}
                            />
                        </div>
                    )}

                    <DofusFicheTrame
                        key={`${character}:${focusEntryId ?? ""}`}
                        guildId={guildId}
                        character={character}
                        chains={ficheChains}
                        externalEntries={externalFicheEntries}
                        obtainedDofusSlugs={result.data.obtainedDofusSlugs ?? {}}
                        focusEntryId={focusEntryId}
                    />
                </div>
            </div>
        </div>
    );
}
