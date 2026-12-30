import type { Metadata } from "next";
import { getUserContext } from "@/server/actions/user-actions";
import { getChangelogEntries } from "@/server/actions/changelog-actions";
import { getServerLocale } from "@/lib/i18n/server";
import AccessDenied from "@/components/access-denied";
import { UnifiedModuleHeader } from "@/components/layout/unified-module-header";
import { ChangelogContent } from "@/components/changelog/changelog-content";
import { changelogCategoryLabel } from "@/lib/changelog-meta";
import { History, Rocket, Bug, Shield, Zap, BookOpen, CalendarDays } from "lucide-react";
import { format } from "date-fns";
import { fr, enUS } from "date-fns/locale";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";

export const metadata: Metadata = {
    title: "Mises à jour — SigilOS",
    description: "Journal des versions SigilOS : nouveautés, corrections et sécurité.",
};

type Entry = Awaited<ReturnType<typeof getChangelogEntries>>[number];

const CATEGORY_ICONS: Record<string, typeof Rocket> = {
    FEATURE: Rocket,
    BUGFIX: Bug,
    SECURITY: Shield,
    PERFORMANCE: Zap,
    DOCUMENTATION: BookOpen,
};

function monthKey(iso: string, locale: string): string {
    return new Date(iso).toLocaleDateString(locale === "en" ? "en-US" : "fr-FR", {
        month: "long",
        year: "numeric",
    });
}

export default async function GuildChangelogPage({
    params,
}: {
    params: Promise<{ guildId: string }>;
}) {
    const { guildId } = await params;

    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated || !ctx.isMember) {
        return <AccessDenied />;
    }

    const locale = await getServerLocale();
    const dateLocale = locale === "en" ? enUS : fr;
    // Seules les entrées publiques (isInternal = false) : même journal pour toutes les guildes.
    const entries = await getChangelogEntries(undefined, true, locale);

    const months = new Map<string, Entry[]>();
    for (const entry of entries) {
        const key = monthKey(entry.publishedAt, locale);
        const list = months.get(key);
        if (list) list.push(entry);
        else months.set(key, [entry]);
    }

    return (
        <div {...DA_DASHBOARD_SCOPE} className="da-portal da-changelog-page mx-auto max-w-6xl space-y-6 pb-12">
            <UnifiedModuleHeader
                title="Mises à jour"
                description="Le journal des versions SigilOS : ce qui a changé, corrigé ou été sécurisé."
                icon={History}
                backHref={`/dashboard/${guildId}`}
                gouache
                sceneSrc="/assets/landing/communaute-camp.webp"
                className="da-changelog-header"
            />

            {entries.length === 0 ? (
                <section className="da-changelog-entry p-6">
                    <p className="text-[15px] font-semibold text-foreground">Aucune mise à jour pour le moment</p>
                    <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
                        Les nouveautés SigilOS apparaîtront ici dès leur publication.
                    </p>
                </section>
            ) : (
                <div className="mx-auto w-full max-w-3xl space-y-10">
                    {[...months.entries()].map(([month, monthEntries]) => (
                        <section key={month} aria-label={month}>
                            <div className="da-changelog-month mb-4 flex items-center gap-4">
                                <div className="h-px flex-1 bg-border" />
                                <span className="da-mono text-caption font-semibold text-muted-foreground">
                                    {month}
                                </span>
                                <div className="h-px flex-1 bg-border" />
                            </div>
                            <div className="space-y-4">
                                {monthEntries.map((entry) => {
                                    const CatIcon = CATEGORY_ICONS[entry.category] ?? History;
                                    const body = entry.content || entry.summary || "";
                                    return (
                                        <article key={entry.id} id={`entry-${entry.id}`} className="da-changelog-entry p-5 sm:p-6">
                                            <div className="da-changelog-meta flex flex-wrap items-center gap-x-3 gap-y-2">
                                                <span className="da-changelog-version">
                                                    {entry.version}
                                                </span>
                                                <span className="da-changelog-cat">
                                                    <CatIcon className="h-3.5 w-3.5" aria-hidden="true" />
                                                    {changelogCategoryLabel(entry.category)}
                                                </span>
                                                <time
                                                    dateTime={entry.publishedAt}
                                                    className="da-changelog-date ml-auto inline-flex items-center gap-1.5"
                                                >
                                                    <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                                                    {format(new Date(entry.publishedAt), "d MMMM yyyy", { locale: dateLocale })}
                                                </time>
                                            </div>
                                            <h2 className="da-changelog-title">
                                                {entry.title}
                                            </h2>
                                            <div className="da-changelog-body">
                                                <ChangelogContent content={body} />
                                            </div>
                                        </article>
                                    );
                                })}
                            </div>
                        </section>
                    ))}
                </div>
            )}
        </div>
    );
}
