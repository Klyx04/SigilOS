import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import { PublicHeader } from "@/components/layout/public-header";
import { GalacticFooter } from "@/components/layout/galactic-footer";
import { auth } from "@/auth";
import { getAppBaseUrl } from "@/lib/utils";
import { getPublishedGuides } from "@/content/guides";
import { headers } from "next/headers";
import { JsonLd } from "@/components/shared/json-ld";
import { getServerI18n } from "@/lib/i18n/server";
import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { DaWakfuFilters } from "@/components/da/DaWakfuFilters";
import { guideThemeFor } from "@/lib/guide-theme";

/**
 * Index des guides — registre.
 * Métadonnées et registre localisés (FR source, EN traduit).
 */

export async function generateMetadata(): Promise<Metadata> {
    const { t } = await getServerI18n();

    return {
        title: t.guidesPage.metaTitle,
        description: t.guidesPage.metaDesc,
        alternates: {
            canonical: `${getAppBaseUrl()}/guides`,
        },
        openGraph: {
            title: t.guidesPage.metaTitle,
            description: t.guidesPage.metaDesc,
            url: `${getAppBaseUrl()}/guides`,
            type: "website",
        },
    };
}

export default async function GuidesPage() {
    const session = await auth();
    const { getUserContext } = await import("@/server/actions/user-actions");
    const userContext = await getUserContext();
    const { t, locale } = await getServerI18n();
    const guides = getPublishedGuides(locale);

    // Carte vedette Rush Sylvestre : fail-closed si absent ou en construction publique.
    let showRushFeatured = false;
    let rushImageUrl = "/module-dofus/Dofus_Sylvestre.png";
    try {
        const rushMeta = await db.optimizedGuide.findUnique({
            where: { slug: "rush-sylvestre" },
            select: { isPublicUnderConstruction: true, imageUrl: true },
        });
        if (rushMeta && !rushMeta.isPublicUnderConstruction) {
            showRushFeatured = true;
            if (rushMeta.imageUrl) rushImageUrl = rushMeta.imageUrl;
        }
    } catch (error) {
        logger.warn("[guides] Lecture état public rush-sylvestre impossible (masqué)", { error: String(error) });
    }

    // [AUDIT 2026] Retrieve nonce for inline scripts
    const headersList = await headers();
    const nonce = headersList.get('x-nonce') ?? '';

    return (
        <div
            data-da="wakfu"
            data-block="emeraude"
            className="da-public da-grain min-h-screen w-full flex flex-col bg-background text-foreground"
        >
            <DaWakfuFilters />
            <PublicHeader user={session?.user} activePage="guides" isMember={userContext.isMember} surface="wakfu" />

            <main className="flex-1">
                <div className="da-landing-shell py-10 lg:py-14">
                    <JsonLd
                        id="json-ld-guides"
                        nonce={nonce}
                        data={{
                            "@context": "https://schema.org",
                            "@type": "BreadcrumbList",
                            "itemListElement": [
                                { "@type": "ListItem", "position": 1, "name": t.guidesPage.breadcrumbHome, "item": getAppBaseUrl() },
                                { "@type": "ListItem", "position": 2, "name": t.guidesPage.breadcrumbGuides, "item": `${getAppBaseUrl()}/guides` },
                            ],
                        }}
                    />

                    <header className="da-landing-panel overflow-hidden grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] items-stretch">
                        <div className="p-6 sm:p-8 flex flex-col justify-center">
                            <p className="da-landing-kicker">{t.guidesPage.eyebrow}</p>
                            <h1 className="mt-2 font-serif text-[clamp(1.7rem,3vw,2.4rem)] font-bold tracking-tight text-foreground leading-[1.08]">
                                {t.guidesPage.title}
                            </h1>
                            <p className="mt-3 max-w-[60ch] text-sm text-muted-foreground leading-relaxed">
                                {t.guidesPage.subtitle}
                            </p>
                        </div>
                        <div className="relative min-h-[170px] md:min-h-[210px] border-t md:border-t-0 md:border-l border-border bg-elevated">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                                src="/assets/landing/guides-carte.webp"
                                alt={locale === "en" ? "Illustrated map of SigilOS Dofus guides" : "Illustration gouache de la carte des guides SigilOS"}
                                className="h-full w-full object-cover"
                                width={640}
                                height={360}
                            />
                        </div>
                    </header>

                    {showRushFeatured && (
                        <div className="mt-8">
                            <Link
                                href="/guides/rush-sylvestre"
                                data-da="wakfu"
                                data-block="emeraude"
                                className="da-landing-panel group flex flex-col sm:flex-row items-start sm:items-center gap-4 p-5 transition-colors hover:border-border-strong"
                            >
                                <div className="h-16 w-16 shrink-0 overflow-hidden rounded-lg border border-border bg-elevated p-1.5 flex items-center justify-center">
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img
                                        src={rushImageUrl}
                                        alt="Dofus Sylvestre"
                                        className="h-full w-full object-contain"
                                        width={56}
                                        height={56}
                                    />
                                </div>
                                <div className="min-w-0 flex-1">
                                    <p className="da-landing-kicker">
                                        {locale === "en" ? "Featured · Interactive Guide + Overlay" : "À la une · Guide interactif + Overlay"}
                                    </p>
                                    <h2 className="mt-1 text-base font-bold text-foreground group-hover:text-[var(--da-acc-ink)]">
                                        {locale === "en"
                                            ? "Sylvan Dofus Rush: Ordered Quests, /travel & In-Game Overlay"
                                            : "Rush Dofus Sylvestre : quêtes ordonnées, /travel et overlay en jeu"}
                                    </h2>
                                    <p className="mt-1 text-sm text-muted-foreground leading-relaxed">
                                        {locale === "en"
                                            ? "All chapters in exact order, copyable coordinates, resource checklists and free always-on-top overlay."
                                            : "Tous les chapitres dans l'ordre exact, coordonnées copiables, ressources à prévoir et fenêtre overlay gratuite."}
                                    </p>
                                </div>
                                <ChevronRight
                                    className="h-5 w-5 shrink-0 text-muted-foreground self-center"
                                    aria-hidden="true"
                                />
                            </Link>
                        </div>
                    )}

                    <div className="mt-8 border-t border-border pt-6">

                        {guides.length === 0 ? (
                            <p className="py-14 text-sm text-muted-foreground">{t.guidesPage.empty}</p>
                        ) : (
                            <ul className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <li>
                                    <Link
                                        href="/guides/obtenir-dofus-sylvestre"
                                        data-da="wakfu"
                                        data-block="emeraude"
                                        className="da-landing-panel group flex h-full items-start gap-4 p-4 transition-colors hover:border-border-strong"
                                    >
                                        <div className="h-14 w-14 shrink-0 overflow-hidden rounded-md border border-border bg-elevated sm:h-16 sm:w-16 flex items-center justify-center">
                                            {/* eslint-disable-next-line @next/next/no-img-element */}
                                            <img
                                                src="/module-dofus/Dofus_Sylvestre.png"
                                                alt=""
                                                className="h-full w-full object-contain p-1"
                                                loading="lazy"
                                                width={64}
                                                height={64}
                                            />
                                        </div>

                                        <div className="min-w-0 flex-1">
                                            <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                                                <span className="da-landing-tag text-[var(--da-acc-ink)]">
                                                    {locale === "en" ? "Dofus Guide" : "Guide Dofus"}
                                                </span>
                                                <span className="font-mono text-xs text-muted-foreground">15 min</span>
                                                <time
                                                    dateTime="2026-12-30T12:00:00.000Z"
                                                    className="font-mono text-xs text-muted-foreground"
                                                >
                                                    {new Date("2026-12-30T12:00:00.000Z").toLocaleDateString(
                                                        locale === "en" ? "en-US" : "fr-FR",
                                                        {
                                                            year: "numeric",
                                                            month: "long",
                                                            day: "numeric",
                                                        },
                                                    )}
                                                </time>
                                            </p>

                                            <h2 className="mt-2 text-sm font-semibold text-foreground group-hover:text-[var(--da-acc-ink)] sm:text-base leading-snug">
                                                {locale === "en"
                                                    ? "Sylvan Dofus: how to get it — the complete guide"
                                                    : "Dofus Sylvestre : comment l'obtenir — le guide complet"}
                                            </h2>

                                            <p className="mt-1 text-sm text-muted-foreground leading-relaxed line-clamp-2">
                                                {locale === "en"
                                                    ? "Prerequisites, 28 explained steps, every Dofus, Bonta/Brâkmar alignment, traps and the 3.8 follow-up with the Source Dofus."
                                                    : "Prérequis, 28 étapes expliquées, tous les Dofus, alignement Bonta/Brâkmar, pièges et suite 3.8 avec le Dofus de la Source."}
                                            </p>
                                        </div>

                                        <ChevronRight
                                            className="mt-1 h-4 w-4 shrink-0 text-muted-foreground"
                                            aria-hidden="true"
                                        />
                                    </Link>
                                </li>
                                {guides.map((guide) => {
                                    const updated = new Date(guide.updatedAt);
                                    const theme = guideThemeFor(guide.slug);
                                    return (
                                        <li key={guide.slug}>
                                            <Link
                                                href={`/guides/${guide.slug}`}
                                                data-da="wakfu"
                                                data-block={theme.block}
                                                className="da-landing-panel group flex h-full items-start gap-4 p-4 transition-colors hover:border-border-strong"
                                            >
                                                {guide.coverImage && (
                                                    <div className="h-14 w-14 shrink-0 overflow-hidden rounded-md border border-border bg-elevated sm:h-16 sm:w-16">
                                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                                        <img
                                                            src={guide.coverImage}
                                                            alt=""
                                                            className="h-full w-full object-cover"
                                                            loading="lazy"
                                                            width={64}
                                                            height={64}
                                                        />
                                                    </div>
                                                )}

                                                <div className="min-w-0 flex-1">
                                                    <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                                                        {guide.category && (
                                                            <span className="da-landing-tag text-[var(--da-acc-ink)]">
                                                                {guide.category}
                                                            </span>
                                                        )}
                                                        {guide.readingTime && (
                                                            <span className="font-mono text-xs text-muted-foreground">
                                                                {guide.readingTime}
                                                            </span>
                                                        )}
                                                        <time
                                                            dateTime={updated.toISOString()}
                                                            className="font-mono text-xs text-muted-foreground"
                                                        >
                                                            {updated.toLocaleDateString(locale === "en" ? "en-US" : "fr-FR", {
                                                                year: "numeric",
                                                                month: "long",
                                                                day: "numeric",
                                                            })}
                                                        </time>
                                                    </p>

                                                    <h2 className="mt-2 text-sm font-semibold text-foreground group-hover:text-[var(--da-acc-ink)] sm:text-base leading-snug">
                                                        {guide.title}
                                                    </h2>

                                                    <p className="mt-1 text-sm text-muted-foreground leading-relaxed line-clamp-2">
                                                        {guide.description}
                                                    </p>
                                                </div>

                                                <ChevronRight
                                                    className="mt-1 h-4 w-4 shrink-0 text-muted-foreground"
                                                    aria-hidden="true"
                                                />
                                            </Link>
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    </div>
                </div>
            </main>

            <GalacticFooter isMember={userContext.isMember} />
        </div>
    );
}
