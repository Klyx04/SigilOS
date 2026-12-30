import { PublicHeader } from "@/components/layout/public-header";
import { auth } from "@/auth";
import { GalacticFooter } from "@/components/layout/galactic-footer";
import Link from "next/link";
import { BookOpen, FileText } from "lucide-react";
import { redirect } from "next/navigation";
import { DocsSearch } from "@/components/doc/docs-search";
import { cn } from "@/lib/utils";
import { getDocMeta, CATEGORY_META } from "@/lib/doc-meta";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";
import { DaWakfuFilters } from "@/components/da/DaWakfuFilters";

export default async function DocsLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    const session = await auth();

    // Security: Require Auth
    if (!session?.user?.id) {
        redirect("/api/auth/signin?callbackUrl=/docs");
    }

    // Fetch user's guilds to establish context for documentation
    const { getUserGuilds, getUserContext } = await import("@/server/actions/user-actions");
    const userGuilds = await getUserGuilds();

    // Use first guild as context for the sidebar/navbar
    const guildId = userGuilds[0]?.id;

    const [user, allDocsResult, configRes] = await Promise.all([
        getUserContext(guildId),
        import("@/server/actions/doc-actions").then(mod => mod.getAllDocs(guildId)),
        import("@/server/actions/platform-config-actions").then(mod => mod.getPlatformConfig())
    ]);

    const allDocs = allDocsResult;

    // Check if user is member of at least one guild
    if (!user.isAuthenticated || userGuilds.length === 0) {
        return (
            <div
                data-da="wakfu"
                data-block="emeraude"
                className="da-public da-grain relative min-h-dvh landing-theme bg-background selection:bg-success/30 font-sans flex flex-col"
            >
                <DaWakfuFilters />
                <PublicHeader
                    user={session?.user ? { ...session.user, emailVerified: null } as any : undefined}
                    surface="wakfu"
                />

                {/* État « accès réservé » — un panneau lisible, pas un hero centré. */}
                <main className="reg-shell flex-1 py-14 sm:py-20">
                    <div className="da-docs-panel max-w-2xl p-6 sm:p-8">
                        <p className="da-docs-kicker">Documentation</p>
                        <h1 className="da-docs-title da-docs-title-sm mt-3">Accès réservé</h1>
                        <p className="da-docs-lead mt-3">
                            Le centre de documentation est réservé aux membres des guildes partenaires de SigilOS.
                        </p>
                        <div className="mt-6 flex flex-wrap gap-3">
                            <Link href="/guilds" className="da-docs-btn" data-variant="main">
                                Explorer l&apos;annuaire des guildes
                            </Link>
                            <Link href="/" className="da-docs-btn">
                                Retour à l&apos;accueil
                            </Link>
                        </div>
                    </div>
                </main>

                <GalacticFooter isMember={false} />
            </div>
        );
    }

    // --- DASHBOARD-LIKE WRAPPER FOR DOCS ---
    const { getGuildHeaderData } = await import("@/server/actions/guild-actions");
    const { getGuildModules } = await import("@/server/actions/module-actions");
    const { TopNav } = await import("@/components/layout/top-nav");
    const { AppSidebar } = await import("@/components/layout/app-sidebar");
    const { GalacticFooter: DashboardFooter } = await import("@/components/layout/galactic-footer");

    const [guildData, modules, events] = await Promise.all([
        getGuildHeaderData(guildId!),
        getGuildModules(guildId!),
        import("@/server/actions/event-actions").then(mod => mod.getUpcomingGuildEvents(guildId!))
    ]);

    // Group docs by category for the sidebar
    const groupedDocs: Record<string, typeof allDocs> = {};
    allDocs.forEach(doc => {
        const cat = doc.category || "Autres";
        if (!groupedDocs[cat]) groupedDocs[cat] = [];
        groupedDocs[cat].push(doc);
    });
    const categoryOrder = [
        "Progression & Objectifs",
        "Outils & Services",
        "Communauté & Guilde",
        "Administration & Staff",
        "Spécifications Techniques"
    ];

    const categories = Object.keys(groupedDocs).sort((a, b) => {
        const indexA = categoryOrder.indexOf(a);
        const indexB = categoryOrder.indexOf(b);
        if (indexA !== -1 && indexB !== -1) return indexA - indexB;
        if (indexA !== -1) return -1;
        if (indexB !== -1) return 1;
        return a.localeCompare(b);
    });

    const categoryNav = (
        <nav className="space-y-6" aria-label="Catégories de documentation">
            {categories.map(category => {
                const catMeta = CATEGORY_META[category] || {
                    icon: FileText
                };
                const CategoryIcon = catMeta.icon;

                return (
                    <div key={category} className="da-docs-nav-section">
                        <div className="da-docs-nav-head">
                            <CategoryIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <h4 className="truncate">{category}</h4>
                        </div>

                        <ul className="da-docs-nav-list">
                            {groupedDocs[category].map(doc => {
                                const isSubPage = doc.slug.includes("/");
                                const docMeta = getDocMeta(doc.slug);
                                const DocIcon = docMeta.icon;

                                return (
                                    <li key={doc.id}>
                                        <Link
                                            href={`/docs/${doc.slug}`}
                                            className={cn("da-docs-nav-link", isSubPage && "ml-3")}
                                            title={doc.title}
                                        >
                                            <DocIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                            <span className="min-w-0 leading-snug line-clamp-2">{doc.title}</span>
                                        </Link>
                                    </li>
                                );
                            })}
                        </ul>
                    </div>
                );
            })}
        </nav>
    );

    return (
        <div
            {...DA_DASHBOARD_SCOPE}
            className="da-portal da-grain da-docs-layout flex h-[100dvh] overflow-hidden bg-background font-sans selection:bg-success/30 text-foreground fixed inset-0 landing-theme dashboard-layout"
        >
            {/* 1. DESKTOP SIDEBAR */}
            <div className="hidden md:flex w-[280px] flex-col fixed inset-y-0 z-50">
                <AppSidebar
                    guildId={guildId!}
                    user={user}
                    guildData={guildData}
                    userGuilds={userGuilds}
                    modules={modules}
                    className="h-full border-r border-border"
                />
            </div>

            {/* 2. MAIN CONTENT AREA */}
            <div className="flex-1 flex flex-col md:pl-[280px] transition-all duration-300 ease-in-out h-full overflow-hidden bg-background">
                
                {/* Top Navigation */}
                <div className="flex-shrink-0 z-50">
                    <TopNav
                        userId={user.id || ""}
                        sidebarProps={{ guildId: guildId!, user, guildData, userGuilds, modules }}
                        events={events}
                    />
                </div>

                {/* Scrollable Content */}
                <main className="flex-1 overflow-y-auto overflow-x-hidden no-scrollbar" id="docs-main-scroll">
                    <div className="da-docs-shell w-full max-w-[1750px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 flex flex-col lg:flex-row gap-6 xl:gap-8 relative items-start">

                        {/* Navigation mobile de la documentation (catégories + recherche) */}
                        <details className="da-docs-mobile-nav lg:hidden w-full">
                            <summary>
                                <BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
                                Parcourir la documentation
                            </summary>
                            <div className="da-docs-mobile-body">
                                <div>
                                    <p className="da-docs-sidebar-title">Rechercher</p>
                                    <DocsSearch guildId={guildId} />
                                </div>
                                {categoryNav}
                            </div>
                        </details>

                        {/* Docs Category Sidebar */}
                        <aside className="da-docs-sidebar hidden lg:block w-72 xl:w-80 shrink-0 sticky top-6 max-h-[calc(100dvh-8rem)] overflow-y-auto scrollbar-thin pr-1">
                            <div className="space-y-8">
                                {/* Search Section */}
                                <div>
                                    <p className="da-docs-sidebar-title">Navigation</p>
                                    <DocsSearch guildId={guildId} />
                                </div>

                                {/* Categories Navigation */}
                                {categoryNav}
                            </div>
                        </aside>

                        <div className="da-docs-main flex-1 min-w-0">
                            {children}
                        </div>
                    </div>

                    <div className="mt-12 md:mt-24 pb-32">
                        <DashboardFooter variant="compact" />
                    </div>
                </main>
            </div>
        </div>
    );
}
