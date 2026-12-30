"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Input } from "@/components/ui/input";
import { Edit, ExternalLink, Search, Shield, Users, Globe, FileText, FilePlus2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { getDocMeta, CATEGORY_META } from "@/lib/doc-meta";
import { DocMetaIcon } from "@/components/doc/doc-meta-icon";
import { groupDocsByCategory, docScopeOf, missingModuleDocSlugs, type DocListItem } from "@/lib/docs-modules";
import { createMissingModuleDocsAction } from "@/server/actions/doc-actions";
import { DeleteDocButton } from "./delete-button";
import type { DocPageData } from "@/server/actions/doc-actions";

type ScopeFilter = "all" | "user" | "staff";

const SCOPE_TABS: { value: ScopeFilter; label: string }[] = [
    { value: "all", label: "Toutes" },
    { value: "user", label: "Membres" },
    { value: "staff", label: "Staff" },
];

function AccessBadge({ level }: { level: string }) {
    if (level === "ADMIN") {
        return (
            <span className="da-docs-badge" data-tone="staff">
                <Shield className="h-3 w-3" aria-hidden="true" /> Staff
            </span>
        );
    }
    if (level === "PUBLIC") {
        return (
            <span className="da-docs-badge">
                <Globe className="h-3 w-3" aria-hidden="true" /> Public
            </span>
        );
    }
    return (
        <span className="da-docs-badge">
            <Users className="h-3 w-3" aria-hidden="true" /> Membres
        </span>
    );
}

export function DocsLibrary({ docs }: { docs: DocPageData[] }) {
    const router = useRouter();
    const [query, setQuery] = useState("");
    const [scope, setScope] = useState<ScopeFilter>("all");
    const [isCreating, startCreating] = useTransition();

    const stats = useMemo(() => ({
        total: docs.length,
        online: docs.filter((d) => d.isPublished).length,
        drafts: docs.filter((d) => !d.isPublished).length,
    }), [docs]);

    // Couverture « un module = une fiche » : slugs du contrat absents de la base.
    const missing = useMemo(
        () => missingModuleDocSlugs(docs.map((d) => d.slug)),
        [docs]
    );

    const handleCreateMissing = () => {
        startCreating(async () => {
            const res = await createMissingModuleDocsAction();
            if (res.success) {
                const n = res.data?.created.length ?? 0;
                toast.success(n === 0 ? "Couverture complète : rien à créer." : `${n} page${n > 1 ? "s" : ""} de couverture créée${n > 1 ? "s" : ""} — à rédiger.`);
                router.refresh();
            } else {
                toast.error(res.error || "Création impossible");
            }
        });
    };

    const groups = useMemo(() => {
        const q = query.trim().toLowerCase();
        const filtered = docs.filter((doc) => {
            if (scope !== "all" && docScopeOf(doc) !== scope) return false;
            if (!q) return true;
            return (
                doc.title.toLowerCase().includes(q) ||
                doc.slug.toLowerCase().includes(q) ||
                doc.category.toLowerCase().includes(q)
            );
        });
        return groupDocsByCategory(filtered as DocListItem[]);
    }, [docs, query, scope]);

    const matchCount = groups.reduce((n, g) => n + g.docs.length, 0);

    return (
        <div className="space-y-6">
            {/* Compteurs + filtres */}
            <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
                <div className="flex flex-wrap items-center gap-2">
                    <span className="da-docs-badge">
                        {stats.total} fiche{stats.total > 1 ? "s" : ""}
                    </span>
                    <span className="da-docs-badge" data-tone="ok">
                        {stats.online} en ligne
                    </span>
                    {stats.drafts > 0 && (
                        <span className="da-docs-badge" data-tone="warn">
                            {stats.drafts} brouillon{stats.drafts > 1 ? "s" : ""}
                        </span>
                    )}
                </div>
                <div className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-center">
                    {missing.length > 0 && (
                        <button
                            type="button"
                            onClick={handleCreateMissing}
                            disabled={isCreating}
                            className="da-docs-btn"
                            data-variant="warn"
                            title={`Pages sans fiche : ${missing.map((m) => m.slug).join(", ")}`}
                        >
                            {isCreating ? (
                                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                            ) : (
                                <FilePlus2 className="h-4 w-4" aria-hidden="true" />
                            )}
                            {missing.length} page{missing.length > 1 ? "s" : ""} manquante{missing.length > 1 ? "s" : ""}
                        </button>
                    )}
                    <div className="da-docs-tabs" role="group" aria-label="Filtrer par portée">
                        {SCOPE_TABS.map((tab) => (
                            <button
                                key={tab.value}
                                type="button"
                                onClick={() => setScope(tab.value)}
                                className="da-docs-tab"
                                data-active={scope === tab.value ? "true" : "false"}
                                aria-pressed={scope === tab.value}
                            >
                                {tab.label}
                            </button>
                        ))}
                    </div>
                    <div className="relative">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                        <Input
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            placeholder="Titre, slug, catégorie…"
                            aria-label="Rechercher une fiche documentaire"
                            className="da-docs-input da-docs-input-search h-10 w-full sm:w-64"
                        />
                    </div>
                </div>
            </div>

            {/* Groupes par module */}
            {groups.length === 0 && (
                <div className="da-docs-empty">
                    <FileText className="mx-auto mb-4 h-8 w-8" aria-hidden="true" />
                    <p className="font-medium">
                        {docs.length === 0
                            ? "Aucune archive documentaire détectée dans la base."
                            : "Aucune fiche ne correspond à cette recherche."}
                    </p>
                    {docs.length > 0 && (
                        <button
                            type="button"
                            onClick={() => { setQuery(""); setScope("all"); }}
                            className="da-docs-btn mt-4"
                        >
                            Réinitialiser les filtres
                        </button>
                    )}
                </div>
            )}

            {groups.map((group) => {
                const catMeta = CATEGORY_META[group.category] ?? { icon: FileText };
                return (
                    <section key={group.category} className="da-docs-cat">
                        <header className="da-docs-cat-head">
                            <div className="flex min-w-0 items-center gap-3">
                                <div className="da-docs-icon-tile da-docs-icon-tile-sm" aria-hidden="true">
                                    <DocMetaIcon meta={catMeta} className="h-4 w-4" fallback={FileText} />
                                </div>
                                <h2 className="da-docs-cat-title">
                                    {group.category}
                                </h2>
                            </div>
                            <span className="da-docs-count">
                                {group.docs.length} fiche{group.docs.length > 1 ? "s" : ""}
                            </span>
                        </header>
                        <ul>
                            {group.docs.map((doc) => {
                                const docMeta = getDocMeta(doc.slug);
                                return (
                                    <li key={doc.id} className="da-docs-row da-docs-row-stack">
                                        <div className="flex min-w-0 flex-1 items-center gap-3">
                                            <div className="da-docs-icon-tile da-docs-icon-tile-sm" aria-hidden="true">
                                                <DocMetaIcon meta={docMeta} className="h-4 w-4" fallback={FileText} />
                                            </div>
                                            <div className="min-w-0">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <span className="truncate font-bold text-foreground">{doc.title}</span>
                                                    {!doc.isPublished && (
                                                        <span className="da-docs-badge" data-tone="warn">
                                                            Brouillon
                                                        </span>
                                                    )}
                                                </div>
                                                <p className="truncate font-mono text-[11px] text-muted-foreground">/docs/{doc.slug}</p>
                                            </div>
                                        </div>
                                        <div className="flex shrink-0 items-center gap-2 pl-11 md:pl-0">
                                            <AccessBadge level={doc.accessLevel} />
                                            <Link
                                                href={`/docs/${doc.slug}`}
                                                target="_blank"
                                                title="Voir le rendu"
                                                aria-label={`Voir le rendu de ${doc.title}`}
                                                className="da-docs-iconbtn"
                                            >
                                                <ExternalLink className="h-4 w-4" aria-hidden="true" />
                                            </Link>
                                            <Link
                                                href={`/god/docs/${doc.id}`}
                                                title="Modifier"
                                                aria-label={`Modifier ${doc.title}`}
                                                className="da-docs-iconbtn"
                                            >
                                                <Edit className="h-4 w-4" aria-hidden="true" />
                                            </Link>
                                            <DeleteDocButton id={doc.id} />
                                        </div>
                                    </li>
                                );
                            })}
                        </ul>
                    </section>
                );
            })}

            {matchCount > 0 && (
                <p className="da-docs-count text-center">
                    {matchCount} fiche{matchCount > 1 ? "s" : ""} affichée{matchCount > 1 ? "s" : ""}
                </p>
            )}
        </div>
    );
}
