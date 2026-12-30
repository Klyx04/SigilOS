import { getAppBaseUrl } from "@/lib/utils";
import { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { ArrowRight, BookOpen } from "lucide-react";
import { getDocMeta, CATEGORY_META } from "@/lib/doc-meta";
import { DOC_CATEGORY_ORDER } from "@/lib/docs-modules";
import { JsonLd } from "@/components/shared/json-ld";
import { DocsSearch } from "@/components/doc/docs-search";

export const metadata: Metadata = {
    title: "Centre de Documentation — SigilOS",
    description: "Guides complets, tutoriels pas-à-pas et références pour maîtriser SigilOS et piloter votre guilde Dofus.",
    alternates: {
        canonical: `${getAppBaseUrl()}/docs`,
    },
};

export default async function DocsHubPage() {
    const { getAllDocs } = await import("@/server/actions/doc-actions");
    const { resolveDocsGuildId } = await import("@/server/docs-guild");
    const guildId = await resolveDocsGuildId();
    const allDocs = await getAllDocs(guildId);

    // Group docs by category
    const groupedDocs: Record<string, typeof allDocs> = {};
    allDocs.forEach(doc => {
        const cat = doc.category || "Autres";
        if (!groupedDocs[cat]) groupedDocs[cat] = [];
        groupedDocs[cat].push(doc);
    });

    const categoryOrder: readonly string[] = DOC_CATEGORY_ORDER;

    const sortedCategories = Object.keys(groupedDocs).sort((a, b) => {
        const indexA = categoryOrder.indexOf(a);
        const indexB = categoryOrder.indexOf(b);
        if (indexA !== -1 && indexB !== -1) return indexA - indexB;
        if (indexA !== -1) return -1;
        if (indexB !== -1) return 1;
        return a.localeCompare(b);
    });

    // [AUDIT 2026] Retrieve nonce for inline scripts
    const headersList = await headers();
    const nonce = headersList.get('x-nonce') ?? '';

    return (
        <>
            <JsonLd
                id="json-ld-docs"
                nonce={nonce}
                data={{
                    "@context": "https://schema.org",
                    "@type": "BreadcrumbList",
                    "itemListElement": [
                        { "@type": "ListItem", "position": 1, "name": "Accueil", "item": getAppBaseUrl() },
                        { "@type": "ListItem", "position": 2, "name": "Documentation", "item": `${getAppBaseUrl()}/docs` },
                    ],
                }}
            />
            <div className="da-docs-hub space-y-8">
                {/* En-tête « Centre d'aide » — planche Gouache, sans hero centré. */}
                <header className="da-docs-hero">
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
                        <div className="da-docs-icon-tile" aria-hidden="true">
                            <BookOpen className="h-6 w-6" />
                        </div>
                        <div className="min-w-0 flex-1">
                            <p className="da-docs-kicker">Centre d&apos;aide</p>
                            <h1 className="da-docs-title">Centre de documentation</h1>
                            <p className="da-docs-lead">
                                Guides pratiques, tutoriels pas-à-pas et références de configuration pour piloter votre guilde Dofus avec SigilOS.
                            </p>
                        </div>
                    </div>
                    <div className="mt-5 max-w-md lg:hidden">
                        <p className="da-docs-sidebar-title">Rechercher un guide</p>
                        <DocsSearch guildId={guildId} />
                    </div>
                </header>

                {sortedCategories.length === 0 && (
                    <section className="da-docs-empty">
                        <BookOpen className="mx-auto mb-3 h-6 w-6" aria-hidden="true" />
                        <p className="font-semibold text-foreground">Aucun guide pour le moment</p>
                        <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
                            La documentation est en cours de rédaction.
                        </p>
                    </section>
                )}

                {/* Blocs thématiques */}
                <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                    {sortedCategories.map(category => {
                        const catMeta = CATEGORY_META[category] || {
                            icon: BookOpen
                        };
                        const CategoryIcon = catMeta.icon;
                        const docsList = groupedDocs[category];

                        return (
                            <section key={category} className="da-docs-cat">
                                {/* En-tête de catégorie : picto + libellé + compteur. */}
                                <div className="da-docs-cat-head">
                                    <div className="flex min-w-0 items-center gap-2.5">
                                        <div className="da-docs-icon-tile da-docs-icon-tile-sm" aria-hidden="true">
                                            <CategoryIcon className="h-4 w-4" />
                                        </div>
                                        <h2 className="da-docs-cat-title">{category}</h2>
                                    </div>
                                    <span className="da-docs-count">
                                        {docsList.length} guide{docsList.length > 1 ? "s" : ""}
                                    </span>
                                </div>

                                {/* Liste des guides — une ligne par fiche, séparées par un filet. */}
                                <ul className="flex-1">
                                    {docsList.map(doc => {
                                        const docMeta = getDocMeta(doc.slug);
                                        const DocIcon = docMeta.icon;

                                        return (
                                            <li key={doc.id}>
                                                <Link
                                                    href={`/docs/${doc.slug}`}
                                                    className="da-docs-row"
                                                >
                                                    <DocIcon className="da-docs-row-icon h-4 w-4" aria-hidden="true" />
                                                    <span className="da-docs-row-label">
                                                        {doc.title}
                                                    </span>
                                                    <ArrowRight
                                                        className="da-docs-row-arrow h-3.5 w-3.5"
                                                        aria-hidden="true"
                                                    />
                                                </Link>
                                            </li>
                                        );
                                    })}
                                </ul>
                            </section>
                        );
                    })}
                </div>
            </div>
        </>
    );
}
