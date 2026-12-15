import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { isSuperAdmin, canAccessBrick } from "@/server/actions/super-admin-actions";
import { Database, Tag, BookOpenCheck } from "lucide-react";
import { DofusTagManager } from "@/components/admin/DofusTagManager";
import DofusDexManager from "@/components/admin/DofusDexManager";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export const metadata = {
    title: "GOD | Quêtes Dofus — Gestionnaire de Données",
    description: "Interface super-admin pour gérer la trame DofusDex officielle et les réglages éditoriaux",
};

export default async function QuestsDofusGodPage() {
    const session = await auth();
    if (!session?.user?.id) redirect("/");
    const isAdmin = await isSuperAdmin() || await canAccessBrick("game-data-quetes");
    if (!isAdmin) redirect("/");

    return (
        <div className="h-full overflow-y-auto custom-scrollbar p-8 md:p-12 md:pt-16 space-y-12">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-8 border-b border-border pb-10">
                <div className="space-y-4">
                    <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-accent/10 border border-accent/20 text-xs font-semibold text-accent uppercase tracking-wide">
                        <Database className="w-4 h-4" />
                        <span>Base de Quêtes</span>
                    </div>
                    <h1 className="text-display-xl md:text-[32px] font-bold text-foreground font-heading tracking-tight leading-tight">
                        Quêtes Dofus — Gestionnaire de Données
                    </h1>
                    <p className="text-sm md:text-base text-muted-foreground max-w-2xl leading-relaxed">
                        Une seule source pour le contenu : <strong className="text-foreground">DofusDex ISO</strong> (client du jeu).
                        Les réglages éditoriaux ne changent pas les quêtes ; ils pilotent seulement les tags et l&apos;affichage.
                    </p>
                </div>
            </div>

            <Tabs defaultValue="dofusdex" className="w-full">
                <TabsList className="flex flex-wrap gap-2 w-full bg-transparent mb-8">
                    <TabsTrigger value="dofusdex" className="data-[state=active]:bg-success data-[state=active]:text-success-foreground bg-surface/50 text-muted-foreground border border-border rounded-lg px-5 py-2.5 font-medium text-sm transition-colors">
                        <BookOpenCheck className="w-4 h-4 mr-2" />
                        DofusDex ISO
                    </TabsTrigger>
                    <TabsTrigger value="tags" className="data-[state=active]:bg-warning data-[state=active]:text-warning-foreground bg-surface/50 text-muted-foreground border border-border rounded-lg px-5 py-2.5 font-medium text-sm transition-colors">
                        <Tag className="w-4 h-4 mr-2" />
                        Réglages éditoriaux
                    </TabsTrigger>
                </TabsList>

                <TabsContent value="dofusdex" className="space-y-6 animate-in fade-in duration-200">
                    <DofusDexManager />
                </TabsContent>

                <TabsContent value="tags" className="space-y-6 animate-in fade-in duration-200">
                    <DofusTagManager />
                </TabsContent>
            </Tabs>
        </div>
    );
}
