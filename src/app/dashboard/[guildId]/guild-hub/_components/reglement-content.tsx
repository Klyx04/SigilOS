import Link from "next/link";
import { Pencil, ScrollText } from "lucide-react";
import type { GuildPresentation } from "@/server/actions/presentation-actions";
import { isInternalRulesEmpty } from "@/lib/presentation-rules";
import { splitRulesIntoChapters } from "@/lib/presentation-display";
import { DocContent } from "@/components/doc/doc-content";

/**
 * Règlement intérieur — **destination propre** du hub « La Guilde ».
 *
 * Mise en page Gouache en deux colonnes : sommaire ancré à gauche (titres `h2`
 * détectés automatiquement) et chapitres en panneaux à droite. Le contenu reste
 * interne : jamais servi à l'annuaire public (`getGuildPresentation(guildId, true)`
 * renvoie `internalRules: null`).
 */
export default function ReglementContent({
    guild,
    user,
    guildId,
}: {
    guild: GuildPresentation;
    user: { isAdmin?: boolean; canEditPresentation?: boolean };
    guildId: string;
}) {
    const canEdit = !!user.isAdmin || !!user.canEditPresentation;
    const hasRules = !!guild.internalRules && !isInternalRulesEmpty(guild.internalRules);
    const editHref = `/dashboard/${guildId}/admin/presentation`;
    const { introHtml, chapters } = hasRules
        ? splitRulesIntoChapters(guild.internalRules as string)
        : { introHtml: "", chapters: [] };

    return (
        <div className="space-y-5">
            <section aria-labelledby="reglement-titre" className="da-guilde-panel p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <p className="reg-eyebrow">Règlement intérieur</p>
                        <h2 id="reglement-titre" className="da-guilde-heading mt-1">
                            Les règles de la maison
                        </h2>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="da-guilde-chip inline-flex items-center gap-1.5">
                            <ScrollText className="h-3 w-3" aria-hidden="true" />
                            Interne
                        </span>
                        <span className="text-xs text-muted-foreground">Invisible de l&apos;annuaire public.</span>
                    </div>
                </div>

                {hasRules && canEdit && (
                    <p className="mt-3">
                        <Link
                            href={editHref}
                            className="da-guilde-link inline-flex items-center gap-1.5 text-xs"
                        >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            Modifier le règlement
                        </Link>
                    </p>
                )}
            </section>

            {!hasRules ? (
                <section className="da-guilde-panel p-8 text-center">
                    <p className="text-sm text-muted-foreground">
                        Aucune règle écrite pour l&apos;instant. L&apos;état-major peut poser les bases en cinq
                        minutes depuis l&apos;édition.
                    </p>
                    {canEdit && (
                        <Link href={editHref} className="da-guilde-btn da-guilde-btn-main mt-4 inline-flex">
                            <Pencil className="h-4 w-4" aria-hidden="true" />
                            Écrire le règlement
                        </Link>
                    )}
                </section>
            ) : chapters.length === 0 ? (
                <section className="da-guilde-panel p-4 sm:p-6">
                    <DocContent content={introHtml} />
                </section>
            ) : (
                <div className="grid gap-4 lg:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] lg:items-start">
                    <aside className="da-guilde-panel da-guilde-toc p-3 lg:sticky lg:top-20" aria-label="Sommaire du règlement">
                        <p className="reg-eyebrow px-1">Sommaire</p>
                        <nav className="mt-2" aria-label="Chapitres du règlement">
                            <ol className="space-y-1">
                                {chapters.map((chapter, index) => (
                                    <li key={chapter.id}>
                                        <a href={`#${chapter.id}`} className="da-guilde-toc-link">
                                            <span className="reg-mono text-caption text-muted-foreground">
                                                {String(index + 1).padStart(2, "0")}
                                            </span>
                                            <span className="min-w-0 truncate">{chapter.title}</span>
                                        </a>
                                    </li>
                                ))}
                            </ol>
                        </nav>
                    </aside>

                    <div className="min-w-0 space-y-4">
                        {introHtml && (
                            <section className="da-guilde-panel p-4 sm:p-5">
                                <DocContent content={introHtml} />
                            </section>
                        )}
                        {chapters.map((chapter) => (
                            <section key={chapter.id} className="da-guilde-panel da-guilde-chapter p-4 sm:p-5">
                                <DocContent content={chapter.html} />
                            </section>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}
