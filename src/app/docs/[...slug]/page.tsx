import { getDocBySlug } from "@/server/actions/doc-actions";
import { resolveDocsGuildId } from "@/server/docs-guild";
import { notFound } from "next/navigation";
import { Metadata } from "next";
import { DocViewer } from "./_components/doc-viewer";
import { getAppBaseUrl } from "@/lib/utils";

type Props = {
    params: Promise<{ slug: string[] }>
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
    const { slug } = await params;
    const docSlug = slug.join("/");
    const guildId = await resolveDocsGuildId();
    const doc = await getDocBySlug(docSlug, guildId);

    if (!doc) return { title: "404 - Document non trouvé" };

    return {
        title: `${doc.title} — Guide SigilOS`,
        description: `${doc.title} — Guide et documentation SigilOS pour les guildes Dofus. Tutoriels, configurations et bonnes pratiques.`,
        alternates: {
            canonical: `${getAppBaseUrl()}/docs/${docSlug}`,
        },
    };
}

export default async function DocPage({ params }: Props) {
    const { slug } = await params;
    const docSlug = slug.join("/");

    const { getUserContext } = await import("@/server/actions/user-actions");
    const { getAllDocs, getDocBySlug } = await import("@/server/actions/doc-actions");
    const guildId = await resolveDocsGuildId();

    const [doc, allDocs, ctx] = await Promise.all([
        getDocBySlug(docSlug, guildId),
        getAllDocs(guildId),
        getUserContext(guildId)
    ]);

    if (!doc) {
        notFound();
    }

    // Calculate Pagination (Sequential Navigation)
    const currentIndex = allDocs.findIndex(d => d.slug === docSlug);
    const prevDoc = currentIndex > 0 ? allDocs[currentIndex - 1] : null;
    const nextDoc = currentIndex < allDocs.length - 1 ? allDocs[currentIndex + 1] : null;

    // Generate Breadcrumbs (Hierarchy: Docs > Category > Title)
    const breadcrumbs = [
        { label: doc.category, href: `/docs` }, // Categories point to docs home for now
        { label: doc.title, href: `/docs/${doc.slug}` }
    ];

    return <DocViewer
        content={doc.content}
        title={doc.title}
        lastUpdate={doc.updatedAt}
        prev={prevDoc}
        next={nextDoc}
        breadcrumbs={breadcrumbs}
        guildId={ctx.guildId}
        slug={doc.slug}
        accessLevel={doc.accessLevel}
    />;
}

// Client Component for Rendering

