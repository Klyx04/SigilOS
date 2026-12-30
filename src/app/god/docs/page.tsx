import { auth } from "@/auth";
import { getAdminDocs } from "@/server/actions/doc-actions";
import { isSuperAdmin, canAccessBrick } from "@/server/actions/super-admin-actions";
import { redirect } from "next/navigation";
import Link from "next/link";
import { Plus, BookOpen } from "lucide-react";
import { DocsLibrary } from "./_components/docs-library";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";

export default async function AdminDocsPage() {
    const session = await auth();
    // P2 — un sous-god avec la brique "docs" accède aussi (sinon super-admin).
    const isAdmin = await isSuperAdmin() || await canAccessBrick("docs");
    if (!isAdmin) redirect("/");

    const docs = await getAdminDocs();

    return (
        <div
            {...DA_DASHBOARD_SCOPE}
            className="da-portal da-docs-god flex flex-1 flex-col overflow-y-auto font-sans selection:bg-accent/30 scrollbar-thin"
        >
            <main className="mx-auto w-full max-w-[1600px] flex-1 space-y-8 px-4 pb-24 pt-8 md:px-10 md:pt-12">
                <header className="da-docs-hero flex flex-col justify-between gap-6 md:flex-row md:items-end">
                    <div className="min-w-0">
                        <p className="da-docs-kicker">
                            <BookOpen className="h-4 w-4" aria-hidden="true" />
                            <span>Bibliothèque documentaire</span>
                        </p>
                        <h1 className="da-docs-title">
                            Documentation <br />
                            <span className="da-docs-accent">Plateforme</span>
                        </h1>
                        <p className="da-docs-lead">
                            Chaque fiche vit en base et s&apos;édite ici — membres comme staff. Recherchez, filtrez par portée, ouvrez, modifiez.
                        </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                        <Link href="/god/docs/new" className="da-docs-btn" data-variant="main">
                            <Plus className="h-4 w-4" aria-hidden="true" />
                            Nouvelle Page
                        </Link>
                    </div>
                </header>

                <DocsLibrary docs={docs} />
            </main>
        </div>
    );
}
