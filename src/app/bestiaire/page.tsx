import Link from "next/link";
import { headers } from "next/headers";
import type { Metadata } from "next";
import { ArrowLeft, ChevronLeft, ChevronRight, Search } from "lucide-react";

import { auth } from "@/auth";
import { PublicHeader } from "@/components/layout/public-header";
import { GalacticFooter } from "@/components/layout/galactic-footer";
import { JsonLd } from "@/components/shared/json-ld";
import { getBestiaryHub } from "@/server/actions/game-data-actions";
import { getUserContext } from "@/server/actions/user-actions";
import { getServerI18n } from "@/lib/i18n/server";
import { getAppBaseUrl } from "@/lib/utils";
import { buildBestiaryIndexGroups } from "@/lib/bestiary-index";
import {
    BESTIARY_PAGE_SIZE,
    buildBestiaryCatalog,
    buildBestiaryCatalogHref,
    filterBestiaryCreatures,
    filterBestiaryFamilies,
    isFilteredBestiaryCatalogParams,
    paginateBestiary,
    parseBestiaryCatalogSearchParams,
    type BestiaryCatalogPage,
} from "@/lib/bestiary-catalog";
import { BestiaryFilters } from "./_components/bestiary-filters";
import { BestiaryMonsterCard } from "./_components/bestiary-monster-card";
import { BestiaryFamilyIcon } from "./_components/bestiary-family-icon";
import { PublicBestiaryDirectory } from "@/components/public/PublicBestiaryDirectory";
import { PublicEncyclopedieHero } from "@/components/public/PublicEncyclopedieHero";
import { DaWakfuFilters } from "@/components/da/DaWakfuFilters";
import { GameDataVersionBadge } from "@/components/shared/game-data-version-badge";

/**
 * **Sommaire du bestiaire** (`/bestiaire`) — catalogue public V2, rendu **côté serveur** :
 *  · vue **Créatures** : grille plate paginée 60/page, filtres (recherche, famille, niveau,
 *    documentées, tri) dans l'URL, aucune liste de 4 400 entrées envoyée au client ;
 *  · vue **Familles** : grille de familles paginée, clic = filtre Créatures sur la famille ;
 *  · index alphabétique compact des fiches documentées (tous les liens indexables en HTML SSR).
 */
export const revalidate = 3600; // Cache ISR 1h

type BestiarySearchParams = Record<string, string | string[] | undefined>;

interface BestiaryPageProps {
    searchParams?: Promise<BestiarySearchParams>;
}

export async function generateMetadata({
    searchParams,
}: BestiaryPageProps = {}): Promise<Metadata> {
    const { t } = await getServerI18n();
    const hub = await getBestiaryHub();
    const hasContent = hub.success && (hub.data?.documented ?? 0) > 0;
    const resolvedSearchParams = searchParams ? await searchParams : {};
    const params = parseBestiaryCatalogSearchParams(resolvedSearchParams);
    const filtered = isFilteredBestiaryCatalogParams(params);
    return {
        title: { absolute: t.bossPage.bestiaryHub.metaTitle },
        description: t.bossPage.bestiaryHub.metaDesc,
        alternates: { canonical: `${getAppBaseUrl()}/bestiaire` },
        robots: !hasContent || filtered
            ? { index: false, follow: true }
            : { index: true, follow: true },
        openGraph: {
            title: t.bossPage.bestiaryHub.metaTitle,
            description: t.bossPage.bestiaryHub.metaDesc,
            url: `${getAppBaseUrl()}/bestiaire`,
        },
    };
}

export default async function BestiaryHubPage({ searchParams }: BestiaryPageProps = {}) {
    const session = await auth();
    const [userContext, { locale, t }, hubRes, resolvedSearchParams] = await Promise.all([
        getUserContext(),
        getServerI18n(),
        getBestiaryHub(),
        searchParams ?? Promise.resolve({} as BestiarySearchParams),
    ]);
    const fr = locale !== "en";
    const hub = hubRes.success && hubRes.data
        ? hubRes.data
        : { documented: 0, listed: 0, bestiarySize: 0, families: [], truncated: false };
    const params = parseBestiaryCatalogSearchParams(resolvedSearchParams);
    const hubLabels = t.bossPage.bestiaryHub;
    const catalogLabels = hubLabels.catalog;
    const catalog = buildBestiaryCatalog(hub.families, hubLabels.otherFamily);
    const creaturePage = paginateBestiary(
        filterBestiaryCreatures(catalog.monsters, params),
        params.page,
    );
    const familyPage = paginateBestiary(
        filterBestiaryFamilies(catalog.families, params),
        params.page,
    );

    const headersList = await headers();
    const nonce = headersList.get("x-nonce") ?? "";
    const baseUrl = getAppBaseUrl();
    const hubUrl = `${baseUrl}/bestiaire`;

    // Index alphabétique compact : toutes les familles et fiches documentées restent dans le
    // HTML SSR visible (aucune pagination, aucun slice, aucun lien caché pour le SEO).
    const documentedFamilies = hub.families
        .map((family) => ({
            ...family,
            monsters: family.monsters.filter((monster) => monster.indexable),
        }))
        .filter((family) => family.monsters.length > 0);
    const documentedIndex = buildBestiaryIndexGroups(documentedFamilies, hubLabels.otherFamily);
    const indexableMonsters = documentedFamilies.flatMap((family) =>
        family.monsters.filter((monster) => monster.indexable),
    );
    const listedMonsters = indexableMonsters.slice(0, 100);

    const jsonLdData = [
        {
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: [
                { "@type": "ListItem", position: 1, name: t.bossPage.backHome, item: baseUrl },
                { "@type": "ListItem", position: 2, name: t.bossPage.breadcrumbBoss, item: `${baseUrl}/boss` },
                { "@type": "ListItem", position: 3, name: hubLabels.eyebrow, item: hubUrl },
            ],
        },
        {
            "@context": "https://schema.org",
            "@type": "CollectionPage",
            name: hubLabels.metaTitle,
            description: hubLabels.metaDesc,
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

    const indexLabels = {
        subtitle: hubLabels.indexSubtitle,
        alphabet: hubLabels.indexAlphabet,
        jumpToLetter: hubLabels.indexJumpToLetter,
        families: hubLabels.indexFamilies,
        sheets: hubLabels.indexSheets,
    };

    const filterLabels = {
        viewCreatures: catalogLabels.viewCreatures,
        viewFamilies: catalogLabels.viewFamilies,
        searchPlaceholder: catalogLabels.searchPlaceholder,
        sortLabel: catalogLabels.sortLabel,
        sortName: catalogLabels.sortName,
        sortLevelAsc: catalogLabels.sortLevelAsc,
        sortLevelDesc: catalogLabels.sortLevelDesc,
        documentedOnly: catalogLabels.documentedOnly,
        reset: catalogLabels.reset,
        allLevels: t.bossPage.allLevels,
        levelRange: t.bossPage.levelRange,
        familyAria: fr ? "Toutes les familles" : "All families",
        clearSearch: fr ? "Effacer la recherche" : "Clear search",
    };

    const activePage: BestiaryCatalogPage<unknown> = params.vue === "creatures" ? creaturePage : familyPage;
    const firstPosition =
        activePage.total === 0 ? 0 : (activePage.page - 1) * BESTIARY_PAGE_SIZE + 1;
    const lastPosition =
        firstPosition === 0 ? 0 : firstPosition + activePage.items.length - 1;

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
                            {hubLabels.cta}
                        </Link>
                    </div>
                </div>

                <PublicEncyclopedieHero
                    eyebrow={hubLabels.eyebrow}
                    title={hubLabels.title}
                    description={hubLabels.subtitle}
                    sceneSrc="/assets/landing/guides-carte.webp"
                >
                    {hub.listed > 0 ? (
                        <p className="text-xs font-semibold text-foreground/90">
                            {hubLabels.listed
                                .replace("{listed}", String(hub.listed))
                                .replace("{total}", String(hub.bestiarySize))}
                            {hub.documented > 0 ? (
                                <span className="ml-2 font-normal text-muted-foreground">
                                    {hubLabels.documented.replace("{count}", String(hub.documented))}
                                </span>
                            ) : null}
                        </p>
                    ) : null}
                </PublicEncyclopedieHero>

                <PublicBestiaryDirectory active="bestiary" locale={locale} />

                <BestiaryFilters params={params} labels={filterLabels} locale={locale} />

                {/* Compteur + rang de page */}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-muted-foreground">
                    <p>
                        <span className="font-mono text-foreground/90">
                            {(params.vue === "creatures"
                                ? catalogLabels.resultsCreatures
                                : catalogLabels.resultsFamilies
                            ).replace("{count}", String(activePage.total))}
                        </span>
                        <span className="ml-1.5 opacity-80">{catalogLabels.scopeNote}</span>
                    </p>
                    <p className="font-mono">
                        {catalogLabels.range
                            .replace("{from}", String(firstPosition))
                            .replace("{to}", String(lastPosition))
                            .replace("{total}", String(activePage.total))}
                    </p>
                </div>

                {/* Vue Créatures — grille plate paginée 60/page */}
                {params.vue === "creatures" && (
                    creaturePage.items.length === 0 ? (
                        <div className="da-public-empty mt-3 p-8 text-center text-xs text-muted-foreground">
                            {catalogLabels.noResults}
                        </div>
                    ) : (
                        <div className="mt-3 grid grid-cols-2 gap-2.5 md:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5">
                            {creaturePage.items.map((monster) => (
                                <BestiaryMonsterCard
                                    key={monster.slug}
                                    monster={monster}
                                    levelShort={t.bossPage.levelShort}
                                />
                            ))}
                        </div>
                    )
                )}

                {/* Vue Familles — grille paginée, clic = Créatures filtrées sur la famille */}
                {params.vue === "familles" && (
                    familyPage.items.length === 0 ? (
                        <div className="da-public-empty mt-3 p-8 text-center text-xs text-muted-foreground">
                            {catalogLabels.noResults}
                        </div>
                    ) : (
                        <div className="mt-3 grid grid-cols-2 gap-2.5 md:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5">
                            {familyPage.items.map((family) => (
                                <Link
                                    key={family.raceId}
                                    href={buildBestiaryCatalogHref({
                                        ...params,
                                        vue: "creatures",
                                        famille: family.raceId,
                                        page: 1,
                                    })}
                                    className="da-public-card da-bestiaire-family-card group flex min-w-0 items-center gap-2.5 p-2.5"
                                >
                                    <BestiaryFamilyIcon
                                        src={family.spriteUrl}
                                        className="da-bestiaire-card-art h-16 w-16 shrink-0 object-contain"
                                    />
                                    <span className="min-w-0 flex-1">
                                        <span className="da-bestiaire-card-name line-clamp-2 break-words text-[13px] font-semibold text-foreground transition-colors group-hover:text-warning">
                                            {family.name}
                                        </span>
                                        {family.superRaceName ? (
                                            <span className="line-clamp-1 block text-[11px] text-muted-foreground">
                                                {family.superRaceName}
                                            </span>
                                        ) : null}
                                        <span className="mt-1 flex flex-wrap items-center gap-1">
                                            <span className="da-bestiaire-card-level font-mono">
                                                {hubLabels.familyFiches.replace("{count}", String(family.count))}
                                            </span>
                                            {family.documentedCount > 0 ? (
                                                <span className="da-bestiaire-card-level font-mono">
                                                    {catalogLabels.familyDocumented.replace(
                                                        "{count}",
                                                        String(family.documentedCount),
                                                    )}
                                                </span>
                                            ) : null}
                                        </span>
                                    </span>
                                </Link>
                            ))}
                        </div>
                    )
                )}

                {/* Pagination réelle (URL partageable) */}
                {activePage.totalPages > 1 && (
                    <nav
                        className="mt-5 flex flex-wrap items-center justify-center gap-1.5 pt-1"
                        aria-label={catalogLabels.pageLabel}
                    >
                        <Link
                            href={buildBestiaryCatalogHref({
                                ...params,
                                page: Math.max(1, activePage.page - 1),
                            })}
                            aria-label={catalogLabels.previous}
                            aria-disabled={activePage.page <= 1}
                            className="da-bestiaire-page-link inline-flex min-h-10 items-center gap-1 px-2.5 text-xs font-semibold"
                        >
                            <ChevronLeft className="h-3.5 w-3.5" />
                        </Link>
                        {Array.from({ length: activePage.totalPages }, (_, index) => index + 1).map((page) => (
                            <Link
                                key={page}
                                href={buildBestiaryCatalogHref({ ...params, page })}
                                aria-current={page === activePage.page ? "page" : undefined}
                                className="da-bestiaire-page-link inline-flex min-h-10 min-w-10 items-center justify-center px-2.5 font-mono text-xs font-semibold"
                            >
                                {page}
                            </Link>
                        ))}
                        <Link
                            href={buildBestiaryCatalogHref({
                                ...params,
                                page: Math.min(activePage.totalPages, activePage.page + 1),
                            })}
                            aria-label={catalogLabels.next}
                            aria-disabled={activePage.page >= activePage.totalPages}
                            className="da-bestiaire-page-link inline-flex min-h-10 items-center gap-1 px-2.5 text-xs font-semibold"
                        >
                            <ChevronRight className="h-3.5 w-3.5" />
                        </Link>
                    </nav>
                )}
                <p className="mt-2 text-center font-mono text-[11px] text-muted-foreground">
                    {catalogLabels.pageOf
                        .replace("{page}", String(activePage.page))
                        .replace("{total}", String(activePage.totalPages))}
                </p>

                {/* Index alphabétique compact des fiches documentées (maillage complet SSR) */}
                {documentedIndex.groups.length > 0 && (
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

                        <div className="mt-4 space-y-4">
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
                                    <ul className="mt-1.5 grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-2 xl:grid-cols-3">
                                        {group.families.map((family) => (
                                            <li key={family.raceId} className="da-public-index-family min-w-0">
                                                <div className="flex items-center gap-1.5">
                                                    <BestiaryFamilyIcon
                                                        src={family.spriteUrl}
                                                        className="da-public-index-family-icon h-5 w-5 shrink-0 object-contain"
                                                    />
                                                    <span className="da-public-index-family-name min-w-0 flex-1 break-words text-[12px] font-semibold leading-tight text-foreground">
                                                        {family.name}
                                                    </span>
                                                    <span className="shrink-0 font-mono text-[10px] leading-tight text-muted-foreground">
                                                        {hubLabels.familyFiches.replace("{count}", String(family.monsters.length))}
                                                    </span>
                                                </div>
                                                <div className="da-public-index-links mt-0.5 flex flex-wrap gap-x-2 gap-y-0.5 pl-6">
                                                    {family.monsters.map((monster) => (
                                                        <Link
                                                            key={monster.slug}
                                                            href={`/bestiaire/${monster.slug}`}
                                                            className="da-public-index-chip inline-block max-w-full break-words text-[11px] leading-tight"
                                                        >
                                                            {monster.name}
                                                        </Link>
                                                    ))}
                                                </div>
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
