import Link from "next/link";
import { headers } from "next/headers";
import type { Metadata } from "next";
import { ArrowLeft, Search } from "lucide-react";

import { auth } from "@/auth";
import { PublicHeader } from "@/components/layout/public-header";
import { GalacticFooter } from "@/components/layout/galactic-footer";
import { JsonLd } from "@/components/shared/json-ld";
import { getBestiaryHub } from "@/server/actions/game-data-actions";
import { getUserContext } from "@/server/actions/user-actions";
import { getServerI18n } from "@/lib/i18n/server";
import { getAppBaseUrl } from "@/lib/utils";
import { buildBestiaryIndexGroups } from "@/lib/bestiary-index";
import { BestiaryHubClient } from "./_components/bestiary-hub-client";
import { BestiaryFamilyIcon } from "./_components/bestiary-family-icon";
import { PublicBestiaryDirectory } from "@/components/public/PublicBestiaryDirectory";
import { PublicEncyclopedieHero } from "@/components/public/PublicEncyclopedieHero";
import { DaWakfuFilters } from "@/components/da/DaWakfuFilters";
import { GameDataVersionBadge } from "@/components/shared/game-data-version-badge";

/**
 * **Sommaire du bestiaire** (`/bestiaire`) — la page qui *lie* les fiches de monstres.
 */
export const revalidate = 3600; // Cache ISR 1h

export async function generateMetadata(): Promise<Metadata> {
    const { t } = await getServerI18n();
    const hub = await getBestiaryHub();
    const hasContent = hub.success && (hub.data?.documented ?? 0) > 0;
    return {
        title: { absolute: t.bossPage.bestiaryHub.metaTitle },
        description: t.bossPage.bestiaryHub.metaDesc,
        alternates: { canonical: `${getAppBaseUrl()}/bestiaire` },
        robots: hasContent ? { index: true, follow: true } : { index: false, follow: true },
        openGraph: {
            title: t.bossPage.bestiaryHub.metaTitle,
            description: t.bossPage.bestiaryHub.metaDesc,
            url: `${getAppBaseUrl()}/bestiaire`,
        },
    };
}

export default async function BestiaryHubPage() {
    const session = await auth();
    const [userContext, { locale, t }, hubRes] = await Promise.all([
        getUserContext(),
        getServerI18n(),
        getBestiaryHub(),
    ]);
    const fr = locale !== "en";
    const hub = hubRes.success && hubRes.data
        ? hubRes.data
        : { documented: 0, listed: 0, bestiarySize: 0, families: [], truncated: false };

    const headersList = await headers();
    const nonce = headersList.get("x-nonce") ?? "";
    const baseUrl = getAppBaseUrl();
    const hubUrl = `${baseUrl}/bestiaire`;

    // JSON-LD : uniquement des fiches réellement indexables (les noindex ne doivent pas être
    // exposées dans un ItemList public) et visibles dans l'index plus bas.
    const indexableMonsters = hub.families.flatMap((family) =>
        family.monsters.filter((monster) => monster.indexable),
    );
    const listedMonsters = indexableMonsters.slice(0, 100);
    // Le client rend les 16 premières familles (liens pour les indexables) ; le reste des fiches
    // indexables est rendu côté serveur dans un index visible (maillage HTML complet, sans lien caché).
    const INITIAL_RENDERED_FAMILIES = 16;
    const laterIndexableFamilies = hub.families
        .slice(INITIAL_RENDERED_FAMILIES)
        .map((family) => ({
            ...family,
            monsters: family.monsters.filter((monster) => monster.indexable),
        }))
        .filter((family) => family.monsters.length > 0);
    const jsonLdData = [
        {
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: [
                { "@type": "ListItem", position: 1, name: t.bossPage.backHome, item: baseUrl },
                { "@type": "ListItem", position: 2, name: t.bossPage.breadcrumbBoss, item: `${baseUrl}/boss` },
                { "@type": "ListItem", position: 3, name: t.bossPage.bestiaryHub.eyebrow, item: hubUrl },
            ],
        },
        {
            "@context": "https://schema.org",
            "@type": "CollectionPage",
            name: t.bossPage.bestiaryHub.metaTitle,
            description: t.bossPage.bestiaryHub.metaDesc,
            inLanguage: fr ? "fr" : "en",
            url: hubUrl,
            isPartOf: { "@type": "WebSite", name: "SigilOS", url: baseUrl },
            mainEntity: {
                "@type": "ItemList",
                numberOfItems: indexableMonsters.length,
                itemListElement: listedMonsters.map((monster, index) => ({
                    "@type": "ListItem",
                    position: index + 1,
                    name: monster.name,
                    url: `${hubUrl}/${monster.slug}`,
                })),
            },
        },
    ];

    const labels = {
        searchPlaceholder: fr ? "Rechercher un monstre ou une famille..." : "Search monster or family...",
        otherFamily: t.bossPage.bestiaryHub.otherFamily,
        familyFiches: t.bossPage.bestiaryHub.familyFiches,
        levelShort: t.bossPage.levelShort,
        empty: t.bossPage.bestiaryHub.empty,
        noResults: fr ? "Aucun monstre trouvé" : "No monster found",
    };

    const indexLabels = {
        subtitle: t.bossPage.bestiaryHub.indexSubtitle,
        alphabet: t.bossPage.bestiaryHub.indexAlphabet,
        jumpToLetter: t.bossPage.bestiaryHub.indexJumpToLetter,
        families: t.bossPage.bestiaryHub.indexFamilies,
        sheets: t.bossPage.bestiaryHub.indexSheets,
    };
    // Tri alphabétique + regroupement par lettre : toutes les familles et toutes les fiches
    // indexables restent dans le DOM serveur (aucune pagination, aucun lien caché).
    const documentedIndex = buildBestiaryIndexGroups(laterIndexableFamilies, labels.otherFamily);

    return (
        <div
            data-da="wakfu"
            data-block="emeraude"
            className="da-public da-grain da-bestiaire-page registre relative min-h-screen w-full flex flex-col bg-background font-sans selection:bg-warning/30 landing-theme text-foreground"
        >
            <DaWakfuFilters />
            <PublicHeader user={session?.user} activePage="boss" isMember={userContext.isMember} surface="wakfu" />

            <JsonLd id="json-ld-bestiaire-sommaire" nonce={nonce} data={jsonLdData} />

            <main className="boss-detail-shell flex-1 pt-28 pb-20 px-4 sm:px-6 md:px-8 relative z-10 max-w-6xl mx-auto w-full">
                <div className="mb-6 flex items-center justify-between gap-3">
                    <Link
                        href="/boss"
                        className="da-public-back inline-flex items-center gap-2 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors bg-surface/50 border border-border px-3.5 py-1.5"
                    >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        {t.bossPage.breadcrumbBoss}
                    </Link>
                    <div className="flex flex-wrap items-center justify-end gap-2">
                        <GameDataVersionBadge locale={locale} />
                        <Link
                            href="/boss"
                            className="da-btn inline-flex items-center gap-2 text-xs font-semibold text-foreground bg-surface/50 border border-border hover:border-border-strong px-3.5 py-1.5 transition-colors"
                        >
                            <Search className="w-3.5 h-3.5" />
                            {t.bossPage.bestiaryHub.cta}
                        </Link>
                    </div>
                </div>

                <PublicEncyclopedieHero
                    eyebrow={t.bossPage.bestiaryHub.eyebrow}
                    title={t.bossPage.bestiaryHub.title}
                    description={t.bossPage.bestiaryHub.subtitle}
                    sceneSrc="/assets/landing/guides-carte.webp"
                >
                    {hub.listed > 0 ? (
                        <p className="text-xs font-semibold text-foreground/90">
                            {t.bossPage.bestiaryHub.listed
                                .replace("{listed}", String(hub.listed))
                                .replace("{total}", String(hub.bestiarySize))}
                            {hub.documented > 0 ? (
                                <span className="ml-2 font-normal text-muted-foreground">
                                    {t.bossPage.bestiaryHub.documented.replace("{count}", String(hub.documented))}
                                </span>
                            ) : null}
                        </p>
                    ) : null}
                </PublicEncyclopedieHero>

                <PublicBestiaryDirectory active="bestiary" locale={locale} />

                <BestiaryHubClient hub={hub} labels={labels} locale={locale} />

                {laterIndexableFamilies.length > 0 && (
                    <section aria-labelledby="bestiaire-index-documente" className="mt-10 border-t border-border pt-6">
                        <div className="flex flex-wrap items-end justify-between gap-2">
                            <div className="min-w-0">
                                <h2 id="bestiaire-index-documente" className="text-base font-bold text-foreground">
                                    {fr ? "Toutes les fiches documentées" : "All documented sheets"}
                                </h2>
                                <p className="mt-1 text-xs text-muted-foreground">{indexLabels.subtitle}</p>
                            </div>
                            <p className="font-mono text-[11px] text-muted-foreground">
                                {indexLabels.families.replace("{count}", String(documentedIndex.familyCount))}
                                <span className="mx-1.5 opacity-40">·</span>
                                {indexLabels.sheets.replace("{count}", String(documentedIndex.monsterCount))}
                            </p>
                        </div>

                        <nav aria-label={indexLabels.alphabet} className="da-public-index-letters mt-3 flex flex-wrap gap-1">
                            {documentedIndex.groups.map((group) => (
                                <a
                                    key={group.letter}
                                    href={`#${group.id}`}
                                    aria-label={indexLabels.jumpToLetter.replace("{letter}", group.letter)}
                                    className="da-public-index-letter-link inline-flex h-8 w-8 items-center justify-center rounded border border-border bg-surface/40 font-mono text-[11px] font-semibold text-muted-foreground transition-colors hover:border-border-strong hover:text-foreground"
                                >
                                    {group.letter}
                                </a>
                            ))}
                        </nav>

                        <div className="mt-4 space-y-3">
                            {documentedIndex.groups.map((group) => (
                                <section key={group.letter} id={group.id} aria-labelledby={`${group.id}-titre`} className="scroll-mt-28">
                                    <div className="flex items-center gap-2">
                                        <h3
                                            id={`${group.id}-titre`}
                                            className="da-public-index-letter-title inline-flex h-6 w-6 items-center justify-center rounded border border-border bg-surface/50 font-mono text-xs font-bold text-foreground"
                                        >
                                            {group.letter}
                                        </h3>
                                        <span className="font-mono text-[10px] text-muted-foreground">
                                            {indexLabels.sheets.replace("{count}", String(group.monsterCount))}
                                        </span>
                                    </div>
                                    <ul className="mt-1.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                                        {group.families.map((family) => (
                                            <li key={family.raceId} className="da-public-card da-public-index-family min-w-0 p-2">
                                                <div className="flex items-center gap-1.5">
                                                    <BestiaryFamilyIcon
                                                        src={family.spriteUrl}
                                                        className="da-public-index-family-icon h-7 w-7 shrink-0 object-contain"
                                                    />
                                                    <span className="min-w-0 flex-1">
                                                        <span className="block break-words text-[11px] font-semibold leading-tight text-foreground">
                                                            {family.name}
                                                        </span>
                                                        <span className="block font-mono text-[9px] leading-tight text-muted-foreground">
                                                            {labels.familyFiches.replace("{count}", String(family.monsters.length))}
                                                        </span>
                                                    </span>
                                                </div>
                                                <ul className="mt-1 flex flex-wrap gap-1">
                                                    {family.monsters.map((monster) => (
                                                        <li key={monster.slug} className="min-w-0 max-w-full">
                                                            <Link
                                                                href={`/bestiaire/${monster.slug}`}
                                                                className="da-public-index-chip inline-block max-w-full break-words rounded border border-border/80 bg-background/40 px-1.5 py-0.5 text-[11px] font-medium leading-tight text-muted-foreground transition-colors hover:border-border-strong hover:text-foreground"
                                                            >
                                                                {monster.name}
                                                            </Link>
                                                        </li>
                                                    ))}
                                                </ul>
                                            </li>
                                        ))}
                                    </ul>
                                </section>
                            ))}
                        </div>
                    </section>
                )}
            </main>

            <GalacticFooter isMember={userContext.isMember} />
        </div>
    );
}
