import { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PublicHeader } from "@/components/layout/public-header";
import { GalacticFooter } from "@/components/layout/galactic-footer";
import { JsonLd } from "@/components/shared/json-ld";
import { auth } from "@/auth";
import { getAppBaseUrl } from "@/lib/utils";
import { getBestiaireCatalog } from "@/server/actions/game-data-actions";
import { listSiphonedNormalMonsterSlugs } from "@/server/game/normal-monster-scope";
import {
  BOSS_CATALOG_PAGE_SIZE,
  filterBossCatalog,
  isFilteredBossCatalogParams,
  paginateBossCatalog,
  parseBossCatalogSearchParams,
  toBossCatalogItems,
} from "@/lib/boss-catalog";
import { PublicBossCatalogClient } from "./_components/PublicBossCatalogClient";
import { PublicBestiaryDirectory } from "@/components/public/PublicBestiaryDirectory";
import { PublicEncyclopedieHero } from "@/components/public/PublicEncyclopedieHero";
import { DaWakfuFilters } from "@/components/da/DaWakfuFilters";
import { GameDataVersionBadge } from "@/components/shared/game-data-version-badge";
import { BossOverlayButton } from "@/components/boss-overlay/boss-overlay-button";
import { getUserContext } from "@/server/actions/user-actions";
import { getServerI18n } from "@/lib/i18n/server";

export const revalidate = 3600; // Cache ISR 1h

type BossSearchParams = Record<string, string | string[] | undefined>;

interface PublicBossPageProps {
  searchParams?: Promise<BossSearchParams>;
}

export async function generateMetadata({
  searchParams,
}: PublicBossPageProps = {}): Promise<Metadata> {
  const { getServerI18n } = await import("@/lib/i18n/server");
  const { t, locale } = await getServerI18n();
  const resolvedSearchParams = searchParams ? await searchParams : {};
  const params = parseBossCatalogSearchParams(resolvedSearchParams);
  const filtered = isFilteredBossCatalogParams(params);

  return {
    // `absolute` : ce titre porte déjà la marque — sans lui, le template du layout
    // racine (`%s | SigilOS`) produirait « … | SigilOS | SigilOS » dans Google.
    title: { absolute: t.bossPage.metaTitle },
    description: t.bossPage.metaDesc,
    alternates: {
      canonical: `${getAppBaseUrl()}/boss`,
    },
    robots: filtered ? { index: false, follow: true } : { index: true, follow: true },
    openGraph: {
      title: locale === "en" ? "Dofus Unity Boss & Dungeon Sheets — SigilOS (100% Free)" : "Fiches Boss & Donjons Dofus Unity — SigilOS (100% Gratuit)",
      description: locale === "en"
        ? "Spell range simulation, resistances and tactical sheets for all Dofus Unity dungeons. Free, no account required."
        : "Simulateur de portées de sorts, résistances et fiches tactiques pour tous les donjons Dofus Unity. Gratuit et sans compte requis.",
      url: `${getAppBaseUrl()}/boss`,
    },
  };
}

export default async function PublicBossCatalogPage({
  searchParams,
}: PublicBossPageProps = {}) {
  const session = await auth();
  const [userContext, { t, locale }, resolvedSearchParams] = await Promise.all([
    getUserContext(),
    getServerI18n(),
    searchParams ?? Promise.resolve({} as BossSearchParams),
  ]);

  const params = parseBossCatalogSearchParams(resolvedSearchParams);

  const catalogRes = await getBestiaireCatalog();
  // Périmètre strict `/boss` : boss de donjon, avis, titans, anomalies et raids.
  // Les monstres normaux (`type: "monstre"`) vivent sur `/bestiaire` et ne sont jamais envoyés ici.
  const items = toBossCatalogItems(
    catalogRes.success && catalogRes.data ? catalogRes.data : [],
  );
  const filteredItems = filterBossCatalog(items, params);
  const pagination = paginateBossCatalog(filteredItems, params.page);
  const initialParams = { ...params, page: pagination.page };

  // Combien de fiches de monstres sont **documentées** (butin réel) : c'est le lien vers le
  // sommaire `/bestiaire`, rendu ici en **HTML** — les fiches de monstres n'ont, sinon, aucun
  // lien entrant hors sommaire et sitemap.
  const documentedMonsters = (await listSiphonedNormalMonsterSlugs().catch(() => [])).length;

  const headersList = await headers();
  const nonce = headersList.get("x-nonce") ?? "";
  const baseUrl = getAppBaseUrl();
  const bossUrl = `${baseUrl}/boss`;

  const jsonLdData = [
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: t.bossPage.backHome, item: baseUrl },
        { "@type": "ListItem", position: 2, name: t.bossPage.breadcrumbBoss, item: `${baseUrl}/boss` },
      ],
    },
    {
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: t.bossPage.metaTitle,
      numberOfItems: pagination.total,
      itemListElement: pagination.items.map((boss, index) => ({
        "@type": "ListItem",
        position: (pagination.page - 1) * BOSS_CATALOG_PAGE_SIZE + index + 1,
        name: boss.bossName || boss.name,
        url: `${bossUrl}/${boss.slug ?? boss.id}`,
      })),
    },
  ];

  return (
    <div
      data-da="wakfu"
      data-block="emeraude"
      className="da-public da-grain da-boss-page registre relative min-h-screen w-full flex flex-col bg-background font-sans selection:bg-warning/30 landing-theme text-foreground"
    >
      <DaWakfuFilters />
      <PublicHeader user={session?.user} activePage="boss" isMember={userContext.isMember} surface="wakfu" />

      <JsonLd id="json-ld-boss" nonce={nonce} data={jsonLdData} />

      <main className="flex-1 pt-28 pb-20 px-4 sm:px-6 md:px-8 relative z-10 max-w-6xl mx-auto w-full">
        {/* Navigation retour */}
        <div className="mb-6 flex items-center justify-between">
          <Link
            href="/"
            className="da-public-back inline-flex items-center gap-2 text-xs font-bold text-muted-foreground hover:text-foreground transition-colors bg-surface/60 border border-border px-3.5 py-1.5"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            {t.bossPage.backHome}
          </Link>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <GameDataVersionBadge locale={locale} />
            <span className="da-version-badge inline-flex items-center gap-1.5 border border-border px-3 py-1 text-muted-foreground text-xs font-medium">
              {t.bossPage.freeBadge}
            </span>
            <BossOverlayButton />
          </div>
        </div>

        {/* En-tête de section — scène Gouache originale + voile de lisibilité */}
        <PublicEncyclopedieHero
          eyebrow={t.bossPage.eyebrow}
          title={t.bossPage.title}
          description={t.bossPage.subtitle}
          sceneSrc="/assets/landing/overlays-donjon.webp"
        >
          {documentedMonsters > 0 ? (
            <Link
              href="/bestiaire"
              className="inline-flex items-center gap-2 text-xs font-bold text-foreground underline decoration-border underline-offset-4 hover:decoration-foreground transition-colors"
            >
              {t.bossPage.bestiaryHub.linkFromBoss}
              <span className="font-mono text-[11px] text-muted-foreground">({documentedMonsters})</span>
            </Link>
          ) : null}
        </PublicEncyclopedieHero>

        {/* Bloc unique des surfaces publiques (boss/donjons, bestiaire, carte) */}
        <PublicBestiaryDirectory active="boss" locale={locale} />

        {/* Catalogue Boss & Donjons V2 — filtres URL, pagination, zéro appel serveur par frappe */}
        <PublicBossCatalogClient bosses={items} initialParams={initialParams} />
      </main>

      <GalacticFooter isMember={userContext.isMember} />
    </div>
  );
}
