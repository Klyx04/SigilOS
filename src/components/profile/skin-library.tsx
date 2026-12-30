"use client";

import { useState, useEffect, useMemo } from "react";
import { 
    Sparkles, 
    Plus, 
    Trash2, 
    ExternalLink, 
    LayoutGrid, 
    Info, 
    Loader2, 
    RefreshCw, 
    HelpCircle, 
    Search,
    ArrowUpRight,
    Globe,
} from "lucide-react";
import { ClassFilter, GenderFilter } from "@/components/gallery/gallery-filters";
import { DOFUS_CLASSES, resolveDofusClassId } from "@/lib/dofus-assets";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { addUserSkin, deleteUserSkin, getSkinPreview, type SkinData, updateUserSkin } from "@/server/actions/skin-actions";
import { shareGalleryItemOnDiscord, type GallerySkin } from "@/server/actions/gallery-actions";
import { GallerySkinCard } from "@/app/dashboard/[guildId]/galerie-stuff/gallery-skin-card";
import { GallerySkinModal } from "@/app/dashboard/[guildId]/galerie-stuff/gallery-skin-modal";

interface SkinEquipment {
    name: string;
    type?: string;
    icon?: string;
}

interface SkinMetadata {
    class?: string;
    gender?: string;
    author?: string;
    head?: string;
}

interface Skin {
    id: string;
    name: string;
    url: string;
    provider: string;
    thumbnailUrl: string | null;
    equipment?: SkinEquipment[];
    colors?: Record<string, string>;
    metadata?: SkinMetadata;
    createdAt: Date | string;
}

interface SkinLibraryProps {
    initialSkins: Skin[];
    guildId: string;
    readOnly?: boolean;
    profileId: string;
    author?: { id: string; name: string; image: string | null };
}

function proxyImage(url?: string | null): string | null {
    if (!url) return null;
    if (url.startsWith("/")) return url;
    if (!/^https?:\/\//i.test(url)) return null;
    return `/api/proxy-image?url=${encodeURIComponent(url)}`;
}

export function SkinLibrary({ initialSkins, guildId, readOnly = false, profileId, author }: SkinLibraryProps) {
    const [skins, setSkins] = useState<Skin[]>(initialSkins);
    const [isAddOpen, setIsAddOpen] = useState(false);
    const [newSkinUrl, setNewSkinUrl] = useState("");
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [refreshingId, setRefreshingId] = useState<string | null>(null);
    const [sharingId, setSharingId] = useState<string | null>(null);
    const [selectedSkin, setSelectedSkin] = useState<Skin | null>(null);
    const [previewData, setPreviewData] = useState<SkinData | null>(null);
    const [isPreviewLoading, setIsPreviewLoading] = useState(false);

    const [isEditOpen, setIsEditOpen] = useState(false);
    const [skinToEdit, setSkinToEdit] = useState<Skin | null>(null);
    const [editedName, setEditedName] = useState("");
    const [editedUrl, setEditedUrl] = useState("");

    // Filter State
    const [searchQuery, setSearchQuery] = useState("");
    const [selectedClass, setSelectedClass] = useState<string | number | null>(null);
    const [selectedGender, setSelectedGender] = useState<string | null>(null);

    const cardAuthor = author || { id: profileId, name: "Membre", image: null };

    const toGallerySkin = (skin: Skin): GallerySkin => ({
        id: skin.id,
        name: skin.name,
        url: skin.url,
        provider: skin.provider,
        thumbnailUrl: skin.thumbnailUrl,
        equipment: skin.equipment,
        colors: skin.colors,
        metadata: skin.metadata || {},
        author: cardAuthor,
        votesCount: 0,
        hasVoted: false,
        createdAt: skin.createdAt instanceof Date ? skin.createdAt : new Date(skin.createdAt),
    });

    // Client-side filtering logic
    const filteredSkins = useMemo(() => {
        const normalize = (s: string) => s ? s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim() : "";

        return skins.filter(skin => {
            if (searchQuery) {
                const q = searchQuery.toLowerCase();
                const matchesTitle = skin.name.toLowerCase().includes(q);
                const matchesAuthor = skin.metadata?.author?.toLowerCase().includes(q);
                if (!matchesTitle && !matchesAuthor) return false;
            }

            if (selectedClass) {
                const skinClass = skin.metadata?.class;
                if (!skinClass) return false;

                const targetClass = DOFUS_CLASSES.find((c) => {
                    const match = c.icon.match(/classes\/(\d+)\.png/);
                    return match && match[1] === String(selectedClass);
                });
                if (!targetClass) return false;

                const matchesId = String(skinClass) === String(selectedClass);
                const matchesResolved = resolveDofusClassId(skinClass) === targetClass.id;
                const matchesName = normalize(skinClass).includes(normalize(targetClass.name));

                if (!matchesId && !matchesResolved && !matchesName) return false;
            }

            if (selectedGender) {
                const skinGender = skin.metadata?.gender;
                if (!skinGender) return false;

                const mValues = ["M", "Homme", "♂", "Mâle", "Male"];
                const fValues = ["F", "Femme", "♀", "Femelle"];
                const valuesToMatch = selectedGender === "M" ? mValues : fValues;

                const normalizedSearch = valuesToMatch.map(v => normalize(v));
                if (!normalizedSearch.includes(normalize(skinGender))) return false;
            }

            return true;
        });
    }, [skins, searchQuery, selectedClass, selectedGender]);

    // Live Preview Effect
    useEffect(() => {
        if (!newSkinUrl.trim() || newSkinUrl.length < 15) {
            setPreviewData(null);
            return;
        }

        const timer = setTimeout(async () => {
            const SUPPORTED_SKIN_HOSTS = ["barbofus.com", "dofusskinmanga.com"];
            const isSupported = (() => {
                try {
                    const hostname = new URL(newSkinUrl.trim()).hostname.toLowerCase();
                    return SUPPORTED_SKIN_HOSTS.some(
                        (h) => hostname === h || hostname.endsWith(`.${h}`)
                    );
                } catch {
                    return false;
                }
            })();

            if (!isSupported) return;

            setIsPreviewLoading(true);
            try {
                const res = await getSkinPreview(newSkinUrl.trim());
                if (res.success && res.data) {
                    setPreviewData(res.data);
                }
            } finally {
                setIsPreviewLoading(false);
            }
        }, 800);

        return () => clearTimeout(timer);
    }, [newSkinUrl]);

    const handleAddSkin = async () => {
        if (!newSkinUrl.trim()) {
            toast.error("Veuillez entrer une URL");
            return;
        }

        setIsSubmitting(true);
        try {
            const res = await addUserSkin({ guildId, url: newSkinUrl.trim() });
            if (res.success && res.data) {
                toast.success("Skin ajouté à votre bibliothèque !");
                setIsAddOpen(false);
                setNewSkinUrl("");
                setSkins(prev => [res.data, ...prev]);
            } else {
                toast.error(res.error || "Une erreur est survenue");
            }
        } catch {
            toast.error("Erreur serveur lors de l'ajout du skin");
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleCopyLink = (url: string) => {
        navigator.clipboard.writeText(url);
        toast.success("Lien copié dans le presse-papiers");
    };

    const handleShareSkin = async (skinId: string) => {
        setSharingId(skinId);
        try {
            const res = await shareGalleryItemOnDiscord(guildId, skinId, "SKIN", profileId);
            if (res.success) toast.success("Partagé sur Discord !");
            else toast.error(res.error || "Erreur lors du partage");
        } catch {
            toast.error("Erreur serveur lors du partage");
        } finally {
            setSharingId(null);
        }
    };

    const handleRefreshMetadata = async (skinId: string, url: string) => {
        setIsSubmitting(true);
        setRefreshingId(skinId);
        toast.info("Actualisation des données du skin...");
        try {
            const res = await addUserSkin({ guildId, url: url.trim(), existingSkinId: skinId });
            if (res.success && res.data) {
                setSkins(prev => prev.map(s => s.id === skinId ? res.data : s));
                setSelectedSkin(prev => (prev && prev.id === skinId ? res.data : prev));
                toast.success("Données actualisées !");
            } else {
                toast.error(res.error || "Erreur lors de la mise à jour");
            }
        } catch {
            toast.error("Erreur serveur lors de la synchronisation");
        } finally {
            setIsSubmitting(false);
            setRefreshingId(null);
        }
    };

    const [isDeleteOpen, setIsDeleteOpen] = useState(false);
    const [skinToDelete, setSkinToDelete] = useState<string | null>(null);

    const handleDeleteSkin = async () => {
        if (readOnly || !skinToDelete) return;

        setIsSubmitting(true);
        try {
            const res = await deleteUserSkin(guildId, skinToDelete);
            if (res.success) {
                setSkins(prev => prev.filter(s => s.id !== skinToDelete));
                toast.success("Skin supprimé avec succès");
                setIsDeleteOpen(false);
                setSkinToDelete(null);
            } else {
                toast.error(res.error || "Erreur lors de la suppression");
            }
        } catch {
            toast.error("Erreur serveur lors de la suppression");
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleUpdateSkin = async () => {
        if (!skinToEdit || !editedName.trim()) return;

        setIsSubmitting(true);
        try {
            const res = await updateUserSkin(guildId, skinToEdit.id, { 
                name: editedName.trim(),
                url: editedUrl.trim() 
            });
            if (res.success && res.data) {
                setSkins(prev => prev.map(s => s.id === skinToEdit.id ? res.data : s));
                toast.success("Skin mis à jour avec succès !");
                setIsEditOpen(false);
                setSkinToEdit(null);
            } else {
                toast.error(res.error || "Erreur lors de la modification");
            }
        } catch {
            toast.error("Erreur serveur lors de la modification");
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <div className="flex flex-col gap-4">
            {/* Header Card */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-surface/40 p-5 sm:p-6 rounded-xl border border-border">
                <div className="flex items-center gap-3.5">
                    <div className="w-11 h-11 rounded-xl bg-accent/10 border border-accent/25 flex items-center justify-center text-accent shrink-0">
                        <Sparkles className="w-5 h-5" />
                    </div>
                    <div>
                        <div className="flex items-center gap-3">
                            <h3 className="text-lg font-bold text-foreground">Garde-Robe & Skins</h3>
                            <Popover>
                                <PopoverTrigger asChild>
                                    <Button 
                                        variant="outline" 
                                        size="sm" 
                                        className="h-7 px-2.5 rounded-lg border-border text-xs text-muted-foreground hover:text-foreground hover:bg-surface gap-1.5 font-medium transition-colors"
                                    >
                                        <HelpCircle className="w-3.5 h-3.5" />
                                        Guide
                                    </Button>
                                </PopoverTrigger>
                                <PopoverContent className="w-80 bg-background/95 border-border p-4 rounded-xl space-y-4">
                                    <div className="space-y-1">
                                        <h4 className="text-xs font-bold text-foreground flex items-center gap-1.5 uppercase tracking-wider">
                                            <Sparkles className="w-3.5 h-3.5 text-accent" />
                                            Comment importer un skin ?
                                        </h4>
                                        <p className="text-xs text-muted-foreground leading-relaxed">
                                            Composez votre apparat sur l&apos;un des sites partenaires et importez-le ici en collant simplement son URL.
                                        </p>
                                    </div>

                                    <div className="space-y-2">
                                        <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">Sites compatibles</p>
                                        <div className="grid grid-cols-1 gap-2">
                                            <a 
                                                href="https://barbofus.com" 
                                                target="_blank" 
                                                rel="noopener noreferrer"
                                                className="flex items-center justify-between p-2.5 bg-surface/60 hover:bg-surface border border-border rounded-xl transition-all group"
                                            >
                                                <div className="flex items-center gap-2.5">
                                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                                    <img src="/assets/brands/barbofus.png" alt="Barbofus" className="w-4 h-4 object-contain rounded" />
                                                    <span className="text-xs font-semibold text-foreground">Barbofus</span>
                                                </div>
                                                <ExternalLink className="w-3.5 h-3.5 text-muted-foreground group-hover:text-foreground transition-colors" />
                                            </a>
                                            <a 
                                                href="https://dofusskinmanga.com" 
                                                target="_blank" 
                                                rel="noopener noreferrer"
                                                className="flex items-center justify-between p-2.5 bg-surface/60 hover:bg-surface border border-border rounded-xl transition-all group"
                                            >
                                                <div className="flex items-center gap-2.5">
                                                    <Globe className="w-4 h-4 text-muted-foreground" />
                                                    <span className="text-xs font-semibold text-foreground">SkinManga</span>
                                                </div>
                                                <ExternalLink className="w-3.5 h-3.5 text-muted-foreground group-hover:text-foreground transition-colors" />
                                            </a>
                                        </div>
                                    </div>

                                    <div className="pt-2 border-t border-border space-y-1.5 text-xs text-muted-foreground">
                                        <p className="font-medium text-foreground">Étapes rapides :</p>
                                        <ol className="list-decimal list-inside space-y-1 pl-1">
                                            <li>Créez votre look sur le site partenaire.</li>
                                            <li>Copiez l&apos;URL de la page.</li>
                                            <li>Cliquez sur « Importer un Skin » et collez le lien.</li>
                                        </ol>
                                    </div>
                                </PopoverContent>
                            </Popover>
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5">
                            Gérez et partagez vos compositions d&apos;apparat avec la guilde.
                        </p>
                    </div>
                </div>

                {!readOnly && (
                    <Dialog open={isAddOpen} onOpenChange={setIsAddOpen}>
                        <DialogTrigger asChild>
                            <Button 
                                className="rounded-xl gap-2 font-medium bg-accent text-accent-foreground hover:bg-accent/90 border border-accent/80 h-10 px-4 transition-all"
                            >
                                <Plus className="w-4 h-4" />
                                Importer un Skin
                            </Button>
                        </DialogTrigger>
                        <DialogContent {...DA_DASHBOARD_SCOPE} className="bg-background border-border text-foreground sm:max-w-md rounded-xl">
                            <DialogHeader>
                                <DialogTitle className="text-base font-bold">Importer un nouveau skin</DialogTitle>
                                <DialogDescription className="text-xs text-muted-foreground">
                                    Collez l&apos;URL d&apos;un apparat Barbofus ou DofusSkinManga pour l&apos;ajouter à votre profil.
                                </DialogDescription>
                            </DialogHeader>
                            <div className="space-y-4 py-2">
                                <div className="space-y-1.5">
                                    <Label htmlFor="skin-url" className="text-xs font-semibold">URL du Skin</Label>
                                    <Input
                                        id="skin-url"
                                        placeholder="https://barbofus.com/fr/skin/..."
                                        value={newSkinUrl}
                                        onChange={(e) => setNewSkinUrl(e.target.value)}
                                        className="bg-surface border-border text-xs h-10 rounded-xl focus:border-accent/50"
                                    />
                                </div>

                                {(isPreviewLoading || previewData) && (
                                    <div className="da-profil-panel p-3">
                                        <div className="flex items-center gap-3">
                                            <div className="w-14 h-14 bg-background/40 rounded-lg relative flex items-center justify-center border border-border overflow-hidden shrink-0">
                                                {isPreviewLoading ? (
                                                    <Loader2 className="w-5 h-5 text-accent animate-spin" />
                                                ) : previewData?.thumbnailUrl ? (
                                                    // eslint-disable-next-line @next/next/no-img-element
                                                    <img
                                                        src={proxyImage(previewData.thumbnailUrl) || previewData.thumbnailUrl}
                                                        alt="Preview"
                                                        className="h-full w-full object-contain p-1"
                                                    />
                                                ) : (
                                                    <Sparkles className="w-5 h-5 text-muted-foreground" />
                                                )}
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                {isPreviewLoading ? (
                                                    <div className="space-y-1.5">
                                                        <div className="h-3.5 bg-elevated rounded animate-pulse w-3/4" />
                                                        <div className="h-3 bg-elevated rounded animate-pulse w-1/2" />
                                                    </div>
                                                ) : (
                                                    <>
                                                        <p className="text-xs font-bold text-foreground truncate">{previewData?.name}</p>
                                                        <div className="flex items-center gap-2 mt-1">
                                                            <span className="text-[11px] font-semibold text-accent uppercase tracking-wider">
                                                                {previewData?.provider}
                                                                {(previewData?.equipment?.length > 0 || Object.keys(previewData?.colors || {}).length > 0) && " · Détails détectés"}
                                                            </span>
                                                        </div>
                                                    </>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                )}

                                <div className="da-profil-subcard p-3 flex gap-2.5 items-start">
                                    <Info className="w-4 h-4 text-accent shrink-0 mt-0.5" />
                                    <p className="text-xs text-muted-foreground leading-relaxed">
                                        SigilOS extrait automatiquement la miniature, les couleurs et les équipements associés.
                                    </p>
                                </div>
                            </div>
                            <DialogFooter className="gap-2 sm:gap-0">
                                <Button 
                                    variant="ghost" 
                                    onClick={() => setIsAddOpen(false)} 
                                    disabled={isSubmitting}
                                    className="rounded-xl text-xs text-muted-foreground hover:text-foreground"
                                >
                                    Annuler
                                </Button>
                                <Button 
                                    onClick={handleAddSkin} 
                                    disabled={isSubmitting || !newSkinUrl.trim()}
                                    className="rounded-xl text-xs font-semibold bg-accent text-accent-foreground hover:bg-accent/90 border border-accent/80"
                                >
                                    {isSubmitting ? (
                                        <>
                                            <Loader2 className="w-3.5 h-3.5 mr-2 animate-spin" /> 
                                            Importation...
                                        </>
                                    ) : "Importer"}
                                </Button>
                            </DialogFooter>
                        </DialogContent>
                    </Dialog>
                )}
            </div>

            {/* Filters Bar */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-surface/30 p-3 rounded-xl border border-border">
                <div className="relative flex-1 max-w-sm">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                    <Input 
                        placeholder="Filtrer par nom, créateur..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="bg-surface/80 border-border pl-9 h-9 rounded-lg text-xs"
                    />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <ClassFilter selectedClass={selectedClass} onSelectClass={(id) => setSelectedClass(id)} />
                    <GenderFilter selectedGender={selectedGender} onSelectGender={setSelectedGender} />
                    
                    {(searchQuery || selectedClass || selectedGender) && (
                        <Button 
                            variant="ghost" 
                            size="sm" 
                            onClick={() => { setSearchQuery(""); setSelectedClass(null); setSelectedGender(null); }}
                            className="h-8 px-2.5 rounded-lg text-muted-foreground hover:text-foreground text-xs gap-1.5"
                        >
                            <RefreshCw className="w-3 h-3" />
                            Réinitialiser
                        </Button>
                    )}

                    <div className="hidden sm:block text-xs text-muted-foreground font-medium pl-2 border-l border-border">
                        <span className="font-bold text-foreground">{filteredSkins.length}</span> skin{filteredSkins.length > 1 ? "s" : ""}
                    </div>
                </div>
            </div>

            {/* Empty State */}
            {skins.length === 0 && (
                <div className="flex flex-col items-center justify-center p-12 sm:p-16 bg-surface/20 rounded-xl border border-dashed border-border text-center">
                    <div className="p-4 bg-surface/60 rounded-xl border border-border mb-3.5 text-muted-foreground">
                        <LayoutGrid className="w-8 h-8" />
                    </div>
                    <h4 className="text-sm font-bold text-foreground mb-1">Votre garde-robe est vide</h4>
                    <p className="text-xs text-muted-foreground max-w-sm mb-6 leading-relaxed">
                        Créez vos compositions sur nos sites partenaires et importez-les ici pour les présenter à vos compagnons de guilde.
                    </p>

                    <div className="flex flex-wrap items-center justify-center gap-3">
                        <a 
                            href="https://barbofus.com" 
                            target="_blank" 
                            rel="noopener noreferrer"
                            className="px-4 py-2 bg-surface hover:bg-surface/80 rounded-xl border border-border text-xs font-semibold text-foreground transition-all flex items-center gap-2"
                        >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src="/assets/brands/barbofus.png" alt="Barbofus" className="w-4 h-4 object-contain" />
                            Créer sur Barbofus
                            <ArrowUpRight className="w-3.5 h-3.5 text-muted-foreground" />
                        </a>
                        <a 
                            href="https://dofusskinmanga.com" 
                            target="_blank" 
                            rel="noopener noreferrer"
                            className="px-4 py-2 bg-surface hover:bg-surface/80 rounded-xl border border-border text-xs font-semibold text-foreground transition-all flex items-center gap-2"
                        >
                            <Globe className="w-4 h-4 text-muted-foreground" />
                            Créer sur SkinManga
                            <ArrowUpRight className="w-3.5 h-3.5 text-muted-foreground" />
                        </a>
                    </div>
                </div>
            )}

            {/* Grille iso avec la galerie de guilde (`GallerySkinCard`). */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                {filteredSkins.map((skin) => (
                    <div key={skin.id} className="cv-auto h-full">
                        <GallerySkinCard
                            skin={toGallerySkin(skin)}
                            isOwner={!readOnly}
                            shareConfigured
                            sharing={sharingId === skin.id}
                            onOpen={() => setSelectedSkin(skin)}
                            onShare={() => void handleShareSkin(skin.id)}
                            onRefresh={readOnly ? undefined : () => void handleRefreshMetadata(skin.id, skin.url)}
                            refreshing={refreshingId === skin.id}
                            onEdit={readOnly ? undefined : () => {
                                setSkinToEdit(skin);
                                setEditedName(skin.name);
                                setEditedUrl(skin.url);
                                setIsEditOpen(true);
                            }}
                            onDelete={readOnly ? undefined : () => {
                                setSkinToDelete(skin.id);
                                setIsDeleteOpen(true);
                            }}
                        />
                    </div>
                ))}
            </div>

            {/* Modale détail — identique à la galerie de guilde (`GallerySkinModal`). */}
            {selectedSkin && (
                <GallerySkinModal
                    skin={toGallerySkin(selectedSkin)}
                    isOwner={!readOnly}
                    shareConfigured
                    sharing={sharingId === selectedSkin.id}
                    onClose={() => setSelectedSkin(null)}
                    onShare={(s) => void handleShareSkin(s.id)}
                />
            )}

            {/* Delete Confirmation Modal */}
            <Dialog open={isDeleteOpen} onOpenChange={setIsDeleteOpen}>
                <DialogContent {...DA_DASHBOARD_SCOPE} className="bg-background border-border text-foreground sm:max-w-md p-6 rounded-xl">
                    <DialogHeader>
                        <div className="w-10 h-10 bg-danger/10 text-danger rounded-xl flex items-center justify-center border border-danger/20 mb-2">
                            <Trash2 className="w-5 h-5" />
                        </div>
                        <DialogTitle className="text-base font-bold">Supprimer ce skin ?</DialogTitle>
                        <DialogDescription className="text-xs text-muted-foreground">
                            Êtes-vous sûr de vouloir retirer ce skin de votre bibliothèque ? Cette action est irréversible.
                        </DialogDescription>
                    </DialogHeader>

                    <DialogFooter className="gap-2 sm:gap-0 mt-4">
                        <Button 
                            variant="ghost" 
                            onClick={() => setIsDeleteOpen(false)}
                            className="rounded-xl text-xs text-muted-foreground"
                        >
                            Annuler
                        </Button>
                        <Button 
                            variant="destructive"
                            onClick={handleDeleteSkin}
                            disabled={isSubmitting}
                            className="rounded-xl text-xs font-semibold"
                        >
                            {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : "Supprimer"}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Edit Name Modal */}
            <Dialog open={isEditOpen} onOpenChange={setIsEditOpen}>
                <DialogContent {...DA_DASHBOARD_SCOPE} className="bg-background border-border text-foreground sm:max-w-md rounded-xl">
                    <DialogHeader>
                        <DialogTitle className="text-base font-bold">Modifier votre skin</DialogTitle>
                        <DialogDescription className="text-xs text-muted-foreground">
                            Mettez à jour le titre ou le lien source de votre apparat.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-4 py-2">
                        <div className="space-y-1.5">
                            <Label htmlFor="edit-name" className="text-xs font-semibold">Nom du Look</Label>
                            <Input
                                id="edit-name"
                                value={editedName}
                                onChange={(e) => setEditedName(e.target.value)}
                                className="bg-surface border-border text-xs h-10 rounded-xl focus:border-accent/50"
                            />
                        </div>
                        <div className="space-y-1.5">
                            <Label htmlFor="edit-url" className="text-xs font-semibold">Lien du Skin (Barbofus / Manga)</Label>
                            <Input
                                id="edit-url"
                                value={editedUrl}
                                onChange={(e) => setEditedUrl(e.target.value)}
                                className="bg-surface border-border text-xs h-10 rounded-xl focus:border-accent/50"
                                placeholder="https://..."
                            />
                            {editedUrl !== skinToEdit?.url && (
                                <p className="text-[11px] text-muted-foreground italic">
                                    Note : Changer le lien actualisera la miniature et les détails.
                                </p>
                            )}
                        </div>
                    </div>
                    <DialogFooter className="gap-2 sm:gap-0">
                        <Button 
                            variant="ghost" 
                            onClick={() => setIsEditOpen(false)}
                            disabled={isSubmitting}
                            className="rounded-xl text-xs text-muted-foreground"
                        >
                            Annuler
                        </Button>
                        <Button 
                            onClick={handleUpdateSkin}
                            disabled={isSubmitting || !editedName.trim() || !editedUrl.trim() || (editedName === skinToEdit?.name && editedUrl === skinToEdit?.url)}
                            className="rounded-xl text-xs font-semibold bg-accent text-accent-foreground hover:bg-accent/90 border border-accent/80"
                        >
                            {isSubmitting ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" /> : null}
                            Enregistrer
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
