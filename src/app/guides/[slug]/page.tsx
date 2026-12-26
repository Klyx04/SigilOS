import { notFound } from "next/navigation";
import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { JsonLd } from "@/components/shared/json-ld";
import { PublicHeader } from "@/components/layout/public-header";
import { GalacticFooter } from "@/components/layout/galactic-footer";
import { auth } from "@/auth";
import { getAppBaseUrl } from "@/lib/utils";
import { getGuideBySlug, getGuideContent, getPublishedGuides } from "@/content/guides";
import { DocContent } from "@/components/doc/doc-content";
import { getServerI18n } from "@/lib/i18n/server";
import { RaidOverlayLaunchBanner } from "@/components/raid-overlay/RaidOverlayLaunchBanner";
import { GuideTocSidebar } from "@/components/guides/GuideTocSidebar";
import { DaWakfuFilters } from "@/components/da/DaWakfuFilters";
import { PwrTableTool } from "@/components/guides/tools/PwrTableTool";
import { BrisageTools } from "@/components/guides/tools/BrisageTools";
import { extractFaqFromHtml, guideThemeFor } from "@/lib/guide-theme";

/** Slugs qui ont un overlay Raid disponible */
const RAID_OVERLAY_CONFIG: Record<string, { raidSlug: "gigalodon" | "jardin-eternel"; raidName: string; themeColor: string }> = {
  "raid-gigalodon-dofus-guide": {
    raidSlug: "gigalodon",
    raidName: "Gouffre du Gigalodon",
    themeColor: "#06b6d4",
  },
  "raid-sanctuaire-jardins-eternels-dofus-guide": {
    raidSlug: "jardin-eternel",
    raidName: "Sanctuaire des Jardins Éternels",
    themeColor: "#10b981",
  },
};

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
    const { slug } = await params;
    const { t, locale } = await getServerI18n();
    const guide = getGuideBySlug(slug, locale);

    if (!guide) {
        return {
            title: t.guidesPage.notFoundTitle,
            robots: { index: false, follow: false },
        };
    }

    const ogImageUrl = `${getAppBaseUrl()}/api/og?title=${encodeURIComponent(guide.title)}&subtitle=Guide%20Officiel%20SigilOS`;

    return {
        title: guide.title,
        description: guide.description,
        alternates: {
            canonical: `${getAppBaseUrl()}/guides/${guide.slug}`,
        },
        openGraph: {
            type: "article",
            title: guide.title,
            description: guide.description,
            url: `${getAppBaseUrl()}/guides/${guide.slug}`,
            images: [
                {
                    url: ogImageUrl,
                    width: 1200,
                    height: 630,
                    alt: guide.title,
                    type: "image/png",
                },
            ],
        },
        twitter: {
            card: "summary_large_image",
            title: guide.title,
            description: guide.description,
            images: [ogImageUrl],
        },
        robots: guide.draft
            ? { index: false, follow: false, googleBot: { index: false, follow: false } }
            : { index: true, follow: true },
    };
}

export default async function GuidePage({ params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params;
    const { t, locale } = await getServerI18n();
    const meta = getGuideBySlug(slug, locale);
    const content = await getGuideContent(slug, locale);

    if (!meta || !content || meta.draft) {
        notFound();
    }

    const dateLocale = locale === "en" ? "en-US" : "fr-FR";
    const session = await auth();
    const { getUserContext } = await import("@/server/actions/user-actions");
    const userContext = await getUserContext();
    const headersList = await headers();
    const nonce = headersList.get("x-nonce") ?? "";

    const raidConfig = RAID_OVERLAY_CONFIG[slug];
    const theme = guideThemeFor(slug);
    const faqItems = extractFaqFromHtml(content.body);
    const allPublished = getPublishedGuides(locale);
    const sameCategory = allPublished.filter((g) => g.slug !== slug && g.category === meta.category);
    const otherGuides = allPublished.filter((g) => g.slug !== slug && g.category !== meta.category);
    const relatedGuides = [...sameCategory, ...otherGuides].slice(0, 3);

    return (
        <div
            data-da="wakfu"
            data-block={theme.block}
            className="da-public da-grain min-h-screen w-full flex flex-col bg-background text-foreground"
        >
            <DaWakfuFilters />
            <PublicHeader user={session?.user} activePage="guides" isMember={userContext.isMember} surface="wakfu" />

            <JsonLd
                id="json-ld-guide-article"
                nonce={nonce}
                data={[
                    {
                        "@context": "https://schema.org",
                        "@type": "BreadcrumbList",
                        "itemListElement": [
                            { "@type": "ListItem", "position": 1, "name": t.guidesPage.breadcrumbHome, "item": getAppBaseUrl() },
                            { "@type": "ListItem", "position": 2, "name": t.guidesPage.breadcrumbGuides, "item": `${getAppBaseUrl()}/guides` },
                            { "@type": "ListItem", "position": 3, "name": meta.title, "item": `${getAppBaseUrl()}/guides/${meta.slug}` },
                        ],
                    },
                    {
                        "@context": "https://schema.org",
                        "@type": "Article",
                        "headline": meta.title,
                        "description": meta.description,
                        "datePublished": new Date(meta.publishedAt).toISOString(),
                        "dateModified": new Date(meta.updatedAt).toISOString(),
                        "image": meta.coverImage ? `${getAppBaseUrl()}${meta.coverImage}` : undefined,
                        "author": { "@type": "Organization", "name": "SigilOS", "url": getAppBaseUrl() },
                        "publisher": { "@type": "Organization", "name": "SigilOS", "url": getAppBaseUrl() },
                        "inLanguage": locale === "en" ? "en-US" : "fr-FR",
                    },
                    ...(faqItems.length > 0
                        ? [
                              {
                                  "@context": "https://schema.org",
                                  "@type": "FAQPage",
                                  "mainEntity": faqItems.map((item) => ({
                                      "@type": "Question",
                                      "name": item.question,
                                      "acceptedAnswer": {
                                          "@type": "Answer",
                                          "text": item.answer,
                                      },
                                  })),
                              },
                          ]
                        : []),
                ]}
            />

            <main className="flex-1">
                {/* ── HERO ARTICLE DA GOUACHE : carte peinte à droite, texte plat lisible ─── */}
                <div className="border-b border-border bg-[color-mix(in_srgb,var(--da-tint)_26%,var(--da-bg))]">
                    <div className="da-landing-shell !max-w-6xl py-8 lg:py-12">
                        <div className="da-landing-panel overflow-hidden grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] items-stretch">
                            <div className="p-6 sm:p-8 flex flex-col justify-center">
                                {/* Breadcrumb */}
                                <nav aria-label={locale === "en" ? "Breadcrumb" : "Fil d'Ariane"} className="mb-4 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                                    <Link href="/" className="hover:text-foreground transition-colors">SigilOS</Link>
                                    <span className="opacity-40">/</span>
                                    <Link href="/guides" className="hover:text-foreground transition-colors">{t.guidesPage.breadcrumbGuides}</Link>
                                    <span className="opacity-40">/</span>
                                    <span className="text-foreground truncate max-w-[200px]">{meta.category}</span>
                                </nav>

                                {/* Badge catégorie */}
                                <span className="da-landing-tag w-fit text-[var(--da-acc-ink)] mb-3">
                                    {meta.category ?? "Guide"}
                                </span>

                                {/* Titre */}
                                <h1 className="font-serif text-[clamp(1.6rem,3.4vw,2.45rem)] font-bold leading-[1.08] tracking-tight text-foreground max-w-3xl">
                                    {meta.title}
                                </h1>

                                {/* Description */}
                                {meta.description && (
                                    <p className="mt-3 max-w-2xl text-sm sm:text-base text-muted-foreground leading-relaxed">
                                        {meta.description}
                                    </p>
                                )}

                                {/* Méta barre */}
                                <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground font-mono border-t border-border pt-4">
                                    {meta.readingTime && (
                                        <span>{meta.readingTime} {t.guidesPage.readingTimeSuffix}</span>
                                    )}
                                    <span className="opacity-40">·</span>
                                    <span>
                                        {t.guidesPage.updatedAt}{" "}
                                        {new Date(meta.updatedAt).toLocaleDateString(dateLocale, {
                                            year: "numeric", month: "long", day: "numeric",
                                        })}
                                    </span>
                                    <span className="opacity-40">·</span>
                                    <span className="text-foreground/80">SigilOS</span>
                                </div>
                            </div>

                            <div className="relative min-h-[160px] md:min-h-[220px] border-t md:border-t-0 md:border-l border-border bg-elevated">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                    src={theme.banner}
                                    alt={theme.bannerAlt[locale === "en" ? "en" : "fr"]}
                                    className="h-44 w-full object-cover sm:h-52 md:h-full"
                                    style={theme.bannerPosition ? { objectPosition: theme.bannerPosition } : undefined}
                                    width={theme.bannerWidth ?? 640}
                                    height={theme.bannerHeight ?? 360}
                                    decoding="async"
                                />
                            </div>
                        </div>
                    </div>
                </div>

                {/* ── LAYOUT 2 COLONNES : ARTICLE + SIDEBAR ─────────────────── */}
                <div className="da-landing-shell !max-w-6xl py-10 lg:py-14">
                    <div className="flex gap-10 xl:gap-14 items-start">

                        {/* ── CONTENU PRINCIPAL ─────────────────────────────── */}
                        <div className="min-w-0 flex-1">
                            <div id="guide-content">
                                {slug === "poids-runes-forgemagie-dofus" && <PwrTableTool locale={locale} />}
                                {slug === "guide-brisage-rentabilite-runes" && <BrisageTools locale={locale} />}
                                <DocContent content={content.body} />
                            </div>
                        </div>

                        {/* ── SIDEBAR STICKY ────────────────────────────────── */}
                        <aside className="hidden lg:block w-64 xl:w-72 shrink-0 self-start sticky top-20 max-h-[calc(100vh-6rem)] overflow-y-auto custom-scrollbar space-y-6 pr-1">
                            {/* CTA Overlay Raid — visible uniquement pour les guides raid */}
                            {raidConfig && (
                                <RaidOverlayLaunchBanner
                                    raidSlug={raidConfig.raidSlug}
                                    raidName={locale === "en"
                                        ? (raidConfig.raidSlug === "jardin-eternel" ? "Eternal Gardens Sanctuary" : "The Gigalodon Abyss")
                                        : raidConfig.raidName}
                                    themeColor={raidConfig.themeColor}
                                    compact
                                />
                            )}

                            {/* Table des matières */}
                            <div className="da-landing-panel p-4">
                                <GuideTocSidebar contentId="guide-content" title={t.guidesPage.onThisPage} />
                            </div>
                        </aside>
                    </div>

                    {/* CTA Overlay Raid — version mobile (sous le contenu) */}
                    {raidConfig && (
                        <div className="lg:hidden mt-10">
                            <RaidOverlayLaunchBanner
                                raidSlug={raidConfig.raidSlug}
                                raidName={locale === "en"
                                    ? (raidConfig.raidSlug === "jardin-eternel" ? "Eternal Gardens Sanctuary" : "The Gigalodon Abyss")
                                    : raidConfig.raidName}
                                themeColor={raidConfig.themeColor}
                            />
                        </div>
                    )}

                    {/* ── GUIDES LIÉS (MAILLAGE INTERNE) ────────────────── */}
                    {relatedGuides.length > 0 && (
                        <section
                            aria-labelledby="related-guides-heading"
                            className="mt-14 pt-10 border-t border-border"
                        >
                            <h2
                                id="related-guides-heading"
                                className="font-serif text-lg font-bold tracking-tight text-foreground mb-5"
                            >
                                {locale === "en" ? "Related guides" : "Guides liés"}
                            </h2>
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                                {relatedGuides.map((related) => {
                                    const relatedTheme = guideThemeFor(related.slug);
                                    return (
                                        <Link
                                            key={related.slug}
                                            href={`/guides/${related.slug}`}
                                            data-da="wakfu"
                                            data-block={relatedTheme.block}
                                            className="da-landing-panel p-4 flex flex-col gap-2 hover:border-border-strong transition-colors"
                                        >
                                            <span className="da-landing-tag w-fit text-[var(--da-acc-ink)]">
                                                {related.category ?? "Guide"}
                                            </span>
                                            <span className="text-sm font-semibold text-foreground leading-snug">
                                                {related.title}
                                            </span>
                                            <span className="text-xs text-muted-foreground line-clamp-2">
                                                {related.description}
                                            </span>
                                        </Link>
                                    );
                                })}
                            </div>
                        </section>
                    )}
                </div>
            </main>

            <GalacticFooter isMember={userContext.isMember} />
        </div>
    );
}