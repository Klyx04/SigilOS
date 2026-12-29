"use client";

import { useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { saveDoc, type DocPageData, type CreateDocInput } from "@/server/actions/doc-actions";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { AdvancedEditor } from "@/components/editor/advanced-editor";
import { DocContent } from "@/components/doc/doc-content";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { Shield, Globe, Save, X, Eye, FileText, HelpCircle, Upload, Users, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { docSlugFromTitle } from "@/lib/doc-slug";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";

export function DocEditor({ initialData }: { initialData?: DocPageData }) {
    const router = useRouter();
    const [loading, setLoading] = useState(false);
    const [isPreviewOpen, setIsPreviewOpen] = useState(true);

    const [formData, setFormData] = useState<CreateDocInput>({
        slug: initialData?.slug || "",
        title: initialData?.title || "",
        content: initialData?.content || "",
        category: initialData?.category || "Général",
        order: initialData?.order ?? 0,
        isPublished: initialData?.isPublished ?? true,
        accessLevel: initialData?.accessLevel || "MEMBER",
    });

    const handleChange = (field: keyof CreateDocInput, value: any) => {
        setFormData(prev => ({ ...prev, [field]: value }));
    };

    const htmlInputRef = useRef<HTMLInputElement>(null);

    /**
     * Import d'une page HTML **déjà mise en forme** (demande user du 10/12/2026).
     *
     * Le fichier remplit le contenu et, s'il n'y a pas encore de titre, le titre (`<title>`,
     * sinon le premier `<h1>`) — le slug s'en déduit, personne ne le gère.
     *
     * Sécurité : on ne garde que le `<body>` nettoyé de ses `script`/`style`/`link`/`meta`, et
     * le HTML est de toute façon assaini **deux fois** ensuite — au serveur (`saveDoc` →
     * `sanitizeHtml`) et au rendu (`DocContent` → `sanitizeHtml`).
     */
    async function handleHtmlImport(event: React.ChangeEvent<HTMLInputElement>) {
        const file = event.target.files?.[0];
        event.target.value = ""; // permet de réimporter le même fichier
        if (!file) return;
        if (file.size > 5_000_000) {
            toast.error("Fichier trop lourd (5 Mo maximum)");
            return;
        }

        try {
            const parsed = new DOMParser().parseFromString(await file.text(), "text/html");
            const importedTitle = (
                parsed.querySelector("title")?.textContent
                || parsed.querySelector("h1")?.textContent
                || ""
            ).trim();
            parsed.querySelectorAll("script, style, link, meta").forEach((node) => node.remove());
            const body = (parsed.body?.innerHTML || "").trim();

            if (!body) {
                toast.error("Aucun contenu lisible dans ce fichier");
                return;
            }

            setFormData(prev => ({
                ...prev,
                content: body,
                title: prev.title.trim() || importedTitle,
            }));
            toast.success(importedTitle ? `Importé : « ${importedTitle} »` : "Contenu importé");
        } catch {
            toast.error("Lecture du fichier impossible");
        }
    }

    const handleSubmit = async (e?: React.FormEvent) => {
        e?.preventDefault();
        setLoading(true);
        const res = await saveDoc({ ...formData, id: initialData?.id });
        if (res.success) {
            toast.success("Page sauvegardée avec succès !");
            router.push("/god/docs");
            router.refresh();
        } else {
            toast.error("Erreur de sauvegarde: " + res.error);
        }
        setLoading(false);
    };

    return (
        <div
            {...DA_DASHBOARD_SCOPE}
            className="da-portal da-docs-editor flex h-full flex-1 flex-col overflow-hidden bg-background/20 pt-2"
        >
            {/* Barre d'action supérieure */}
            <div className="da-docs-editor-bar z-30 flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
                <div className="flex min-w-0 items-center gap-3">
                    <div className="da-docs-icon-tile da-docs-icon-tile-sm" aria-hidden="true">
                        <FileText className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                        <h2 className="da-docs-title da-docs-title-sm truncate">
                            {initialData?.id ? "Mise à jour d'Archive" : "Nouvelle Entrée Documentaire"}
                        </h2>
                        <div className="mt-1.5 flex items-center gap-2">
                            <span className="da-docs-label">Status:</span>
                            <StatusBadge status={formData.isPublished ? "online" : "draft"} />
                        </div>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={() => setIsPreviewOpen(!isPreviewOpen)}
                        className="da-docs-btn"
                        data-variant={isPreviewOpen ? "main" : undefined}
                    >
                        <Eye className="h-4 w-4" aria-hidden="true" />
                        {isPreviewOpen ? "Masquer l'aperçu" : "Afficher l'aperçu"}
                    </button>
                    <button
                        type="button"
                        onClick={() => router.back()}
                        className="da-docs-btn"
                    >
                        <X className="h-4 w-4" aria-hidden="true" />
                        Annuler
                    </button>
                    <button
                        type="button"
                        onClick={() => handleSubmit()}
                        disabled={loading}
                        className="da-docs-btn"
                        data-variant="main"
                    >
                        {loading ? (
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        ) : (
                            <>
                                <Save className="h-4 w-4" aria-hidden="true" />
                                Publier les Changements
                            </>
                        )}
                    </button>
                </div>
            </div>

            {/* Interface principale d'édition */}
            <div className="flex-1 overflow-hidden">
                <ResizablePanelGroup orientation="horizontal" className="h-full">
                    {/* Gauche : formulaire et éditeur */}
                    <ResizablePanel defaultSize={60} minSize={30} className="flex flex-col">
                        <div className="flex-1 space-y-8 overflow-y-auto p-4 sm:p-6 lg:p-8 scrollbar-thin">

                            {/* Métadonnées */}
                            <div className="da-docs-editor-panel grid grid-cols-1 gap-5 p-4 sm:p-6 md:grid-cols-2">
                                {/* TITRE */}
                                <div className="space-y-3 md:col-span-2">
                                    <Label className="da-docs-label">Titre de la page</Label>
                                    <Input
                                        value={formData.title}
                                        onChange={(e) => handleChange("title", e.target.value)}
                                        placeholder="Ex: Quête de l'Ocre"
                                        className="da-docs-input h-14 text-base font-bold"
                                    />
                                </div>

                                {/* SLUG — plus jamais saisi à la main : il se déduit du titre (le serveur
                                    suffixe en cas de doublon de titre). */}
                                <div className="space-y-3">
                                    <div className="flex items-center justify-between gap-2">
                                        <Label className="da-docs-label">Lien d&apos;accès</Label>
                                        <span className="da-docs-label">Déduit du titre</span>
                                    </div>
                                    <div className="relative">
                                        <div className="absolute left-3 top-1/2 z-10 -translate-y-1/2 font-mono text-sm text-muted-foreground">/docs/</div>
                                        <div className="da-docs-input da-docs-slug-field flex h-12 items-center overflow-hidden font-mono text-sm">
                                            <span className="truncate">{formData.slug || docSlugFromTitle(formData.title) || "…"}</span>
                                        </div>
                                    </div>
                                </div>


                                {/* CATÉGORIE */}
                                <div className="space-y-3">
                                    <div className="flex items-center justify-between gap-2">
                                        <Label className="da-docs-label">Catégorie (Classification)</Label>
                                        <div className="group relative">
                                            <HelpCircle className="h-3.5 w-3.5 cursor-help text-muted-foreground" aria-hidden="true" />
                                            <div className="absolute bottom-full right-0 z-50 mb-2 w-48 rounded-md border border-border bg-surface p-2 text-caption text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 pointer-events-none">
                                                Ex: <strong>Guides Utilisateurs</strong>, <strong>Administration</strong> ou <strong>Documentation Technique</strong>.
                                            </div>
                                        </div>
                                    </div>
                                    <Input
                                        value={formData.category}
                                        onChange={(e) => handleChange("category", e.target.value)}
                                        placeholder="Ex: Guides Utilisateurs"
                                        className="da-docs-input h-12 font-bold"
                                    />
                                </div>

                                {/* NIVEAU D'ACCÈS */}
                                <div className="space-y-3">
                                    <Label className="da-docs-label">Niveau d&apos;Accès</Label>
                                    <Select
                                        value={formData.accessLevel}
                                        onValueChange={(val: any) => handleChange("accessLevel", val)}
                                    >
                                        <SelectTrigger className="da-docs-input h-12">
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent {...DA_DASHBOARD_SCOPE} className="da-portal border-border bg-surface">
                                            <SelectItem value="MEMBER" className="focus:bg-accent/20 py-3">
                                                <div className="flex items-center gap-2">
                                                    <Users className="h-4 w-4 text-success" aria-hidden="true" />
                                                    <div className="flex flex-col text-left">
                                                        <span className="text-xs font-bold uppercase tracking-wide text-foreground">Membres</span>
                                                        <span className="text-caption font-medium text-muted-foreground">Tout membre connecté d&apos;une guilde</span>
                                                    </div>
                                                </div>
                                            </SelectItem>
                                            <SelectItem value="ADMIN" className="focus:bg-accent/20 py-3">
                                                <div className="flex items-center gap-2">
                                                    <Shield className="h-4 w-4 text-warning" aria-hidden="true" />
                                                    <div className="flex flex-col text-left">
                                                        <span className="text-xs font-bold uppercase tracking-wide text-foreground">Staff</span>
                                                        <span className="text-caption font-medium text-muted-foreground">Rôle staff (RBAC) uniquement</span>
                                                    </div>
                                                </div>
                                            </SelectItem>
                                            {/* `PUBLIC` n'est plus proposé : mesuré, il n'a AUCUN public propre —
                                                tout membre connecté reçoit PUBLIC *et* MEMBER (`getAllDocs`), et
                                                `/docs` exige déjà une session + une guilde. Il reste affiché pour les
                                                fiches qui le portent encore, sinon leur valeur serait blanche ET les
                                                enregistrer réécrirait la donnée à l'insu de l'auteur. */}
                                            {formData.accessLevel === "PUBLIC" && (
                                                <SelectItem value="PUBLIC" className="focus:bg-accent/20 py-3">
                                                    <div className="flex items-center gap-2">
                                                        <Globe className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                                                        <div className="flex flex-col text-left">
                                                            <span className="text-xs font-bold uppercase tracking-wide text-foreground">Membres (ancien « Public »)</span>
                                                            <span className="text-caption font-medium text-muted-foreground">Hérité — même public que « Membres »</span>
                                                        </div>
                                                    </div>
                                                </SelectItem>
                                            )}
                                        </SelectContent>
                                    </Select>
                                    {/* La doc n'est JAMAIS publique au sens « internet » : `/docs` exige une
                                        connexion ET une guilde (garde du layout). Ce réglage ne choisit qu'entre
                                        « membre » et « staff » — cf. tests/unit/doc-acces-membres.test.ts. */}
                                    <p className="text-caption leading-snug text-muted-foreground">
                                        Aucun visiteur anonyme ne lit la doc : <span className="font-mono">/docs</span> demande une
                                        connexion <em>et</em> une guilde. « Staff » suit le <strong>rôle RBAC</strong> de la guilde
                                        (permission staff), pas une liste tenue ici.
                                    </p>
                                </div>


                                {/* BASCULE DE PUBLICATION — « publiée » (brouillon ⇄ en ligne), jamais
                                    « visibilité publique » : la visibilité, c'est le niveau d'accès
                                    ci-dessus (RBAC), pas cette bascule. */}
                                <div className="flex flex-col justify-end gap-3">
                                    <div className="da-docs-input flex h-12 items-center justify-between gap-3 p-3">
                                        <div className="flex items-center gap-2">
                                            <span
                                                className={cn("h-1.5 w-1.5 rounded-full", formData.isPublished ? "bg-success" : "bg-border")}
                                                aria-hidden="true"
                                            />
                                            <span className="da-docs-label">Publiée</span>
                                        </div>
                                        <button
                                            type="button"
                                            role="switch"
                                            aria-checked={formData.isPublished}
                                            aria-label="Publier la page"
                                            onClick={() => handleChange("isPublished", !formData.isPublished)}
                                            className="da-docs-switch"
                                            data-on={formData.isPublished ? "true" : "false"}
                                        >
                                            <span className="da-docs-switch-knob" />
                                        </button>
                                    </div>
                                    <p className="text-caption leading-snug text-muted-foreground">
                                        {formData.isPublished
                                            ? "En ligne pour son public — le niveau d'accès (ci-dessus) décide qui la lit."
                                            : "Brouillon : invisible pour tout le monde, même le staff."}
                                    </p>
                                </div>

                            </div>

                            {/* Éditeur de contenu */}
                            <div className="space-y-4">
                                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-2">
                                    <Label className="da-docs-label">Contenu (Rich Text)</Label>
                                    <div className="flex flex-wrap items-center gap-4">
                                        <span className="text-caption font-mono text-muted-foreground">Markdown supporté</span>
                                        <button
                                            type="button"
                                            onClick={() => htmlInputRef.current?.click()}
                                            className="da-docs-link inline-flex items-center gap-1.5 text-xs"
                                            title="Importer une page .html déjà mise en forme"
                                        >
                                            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                                            Importer un .html
                                        </button>
                                        <input
                                            ref={htmlInputRef}
                                            type="file"
                                            accept=".html,.htm,text/html"
                                            className="hidden"
                                            onChange={handleHtmlImport}
                                        />
                                    </div>
                                </div>
                                <AdvancedEditor
                                    initialContent={formData.content}
                                    onChange={(html) => handleChange("content", html)}
                                />
                            </div>
                        </div>
                    </ResizablePanel>

                    {isPreviewOpen && (
                        <>
                            <ResizableHandle withHandle className="da-docs-resize w-1.5" />
                            {/* Droite : aperçu */}
                            <ResizablePanel defaultSize={40} minSize={20} className="hidden flex-col lg:flex">
                                <div className="flex h-full flex-col">
                                    <div className="flex items-center justify-between border-b border-border p-4">
                                        <div className="flex items-center gap-2">
                                            <Eye className="h-3 w-3 text-accent" aria-hidden="true" />
                                            <span className="da-docs-label">Rendu Temps Réel</span>
                                        </div>
                                    </div>
                                    <div className="flex-1 overflow-y-auto p-6 lg:p-10 scrollbar-thin">
                                        <div className="mx-auto max-w-3xl">
                                            <DocContent content={formData.content} />
                                        </div>
                                    </div>
                                </div>
                            </ResizablePanel>
                        </>
                    )}


                </ResizablePanelGroup>
            </div>
        </div>
    );
}

function StatusBadge({ status }: { status: "online" | "draft" }) {
    return (
        <span className="da-docs-badge" data-tone={status === "online" ? "ok" : "warn"}>
            <span
                className={cn("h-1.5 w-1.5 rounded-full", status === "online" ? "bg-success" : "bg-warning")}
                aria-hidden="true"
            />
            {status === "online" ? "En ligne" : "Brouillon / Scan"}
        </span>
    );
}
