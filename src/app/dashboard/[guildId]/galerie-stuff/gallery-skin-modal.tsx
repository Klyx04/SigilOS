"use client";

import { useEffect, useMemo, useState } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Copy, ExternalLink, Globe, Loader2, Pause, Play, RotateCw, Shirt } from "lucide-react";
import { toast } from "sonner";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";
import { DOFUS_CLASSES, resolveDofusClassId } from "@/lib/dofus-assets";
import { brandIconForUrl } from "@/lib/source-icons";
import { getNumericClassId } from "@/components/gallery/gallery-filters";
import { SpriteGround } from "@/components/dofus/sprite-ground";
import { cn } from "@/lib/utils";
import type { GallerySkin } from "@/server/actions/gallery-actions";

interface GallerySkinModalProps {
    skin: GallerySkin | null;
    isOwner: boolean;
    shareConfigured: boolean;
    sharing: boolean;
    onClose: () => void;
    onShare: (skin: GallerySkin) => void;
}

interface SkinEquipmentEntry {
    name?: string;
    type?: string;
    icon?: string;
    local?: {
        ankamaId: number;
        typeName: string;
        level: number;
        iconUrl: string;
        href: string;
    };
}

const DISCORD_PATH = "M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028 14.09 14.09 0 0 0 1.226-1.994.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03z";

function proxyImage(url?: string | null): string | null {
    if (!url) return null;
    if (url.startsWith("/")) return url;
    if (!/^https?:\/\//i.test(url)) return null;
    return `/api/proxy-image?url=${encodeURIComponent(url)}`;
}

export function GallerySkinModal({ skin, isOwner, shareConfigured, sharing, onClose, onShare }: GallerySkinModalProps) {
    const [flipped, setFlipped] = useState(false);
    const [paused, setPaused] = useState(false);
    const [viewMode, setViewMode] = useState<"tenue" | "sprite">("tenue");
    const [thumbnailFailed, setThumbnailFailed] = useState(false);
    const [spriteFallback, setSpriteFallback] = useState(false);

    // Chaque skin ouvert repart d'un état propre (orientation, pause, aperçu).
    useEffect(() => {
        setFlipped(false);
        setPaused(false);
        setViewMode("tenue");
        setThumbnailFailed(false);
        setSpriteFallback(false);
    }, [skin?.id]);

    const cls = useMemo(() => {
        if (!skin?.metadata?.class) return undefined;
        const raw = String(skin.metadata.class);
        const resolvedId = resolveDofusClassId(raw);
        return DOFUS_CLASSES.find((c) => c.id === resolvedId || getNumericClassId(c) === Number(raw));
    }, [skin?.metadata?.class]);

    const isFemale = useMemo(() => {
        const g = String(skin?.metadata?.gender ?? "").toLowerCase();
        return g.startsWith("f") || g.includes("femme") || g.includes("\u2640");
    }, [skin?.metadata?.gender]);

    const thumbnailSrc = proxyImage(skin?.thumbnailUrl);
    const hasThumbnail = !!thumbnailSrc && !thumbnailFailed;
    const spriteBase = cls ? `/assets/dofus/classes/renders/${cls.id}${isFemale && !spriteFallback ? "-f" : ""}` : null;
    const spriteSrc = spriteBase ? `${spriteBase}${paused ? "-static" : ""}.webp` : null;
    const branding = brandIconForUrl(skin?.url);
    const colors = skin?.colors && typeof skin.colors === "object" ? (skin.colors as Record<string, string>) : {};
    const equipment = Array.isArray(skin?.equipment) ? (skin.equipment as SkinEquipmentEntry[]) : [];
    const effectiveMode = hasThumbnail ? viewMode : "sprite";

    if (!skin) return null;

    return (
        <Dialog open={!!skin} onOpenChange={(open) => { if (!open) onClose(); }}>
            <DialogContent
                {...DA_DASHBOARD_SCOPE}
                overlayClassName="da-modal-scrim"
                className="da-modal da-portal max-h-[94dvh] w-[min(64rem,calc(100vw-2rem))] gap-0 overflow-hidden p-0"
            >
                <DialogTitle className="sr-only">Détails du look — {skin.name}</DialogTitle>
                <DialogDescription className="sr-only">Aperçu animé, couleurs et équipement du skin partagé par la guilde.</DialogDescription>

                <div className="da-skin-modal-body grid min-h-0 flex-1 grid-cols-1 gap-0 overflow-y-auto md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:overflow-hidden">
                    {/* ── Scène visuelle ── */}
                    <section className="flex min-h-0 flex-col gap-3 border-b border-border p-4 md:border-b-0 md:border-r">
                        <div className="da-skin-stage relative flex min-h-[260px] flex-1 items-center justify-center overflow-hidden rounded-lg border border-border">
                            {effectiveMode === "tenue" && thumbnailSrc ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                    src={thumbnailSrc}
                                    alt={skin.name}
                                    className="h-full max-h-[54dvh] w-full object-contain p-4"
                                    onError={() => { setThumbnailFailed(true); setViewMode("sprite"); }}
                                />
                            ) : spriteSrc ? (
                                <span className="da-sprite-figure da-sprite-figure-lg da-skin-figure">
                                    <SpriteGround />
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img
                                        src={spriteSrc}
                                        alt={cls ? `${cls.name} — ${skin.name}` : skin.name}
                                        className={cn("transition-transform", flipped && "-scale-x-100")}
                                        onError={() => {
                                            if (isFemale && !spriteFallback) setSpriteFallback(true);
                                            else if (!paused) setPaused(true);
                                        }}
                                    />
                                </span>
                            ) : thumbnailSrc ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={thumbnailSrc} alt={skin.name} className="h-full max-h-[54dvh] w-full object-contain p-4" />
                            ) : (
                                <span className="text-sm text-muted-foreground">Aperçu indisponible</span>
                            )}

                            <div className="absolute left-3 top-3 flex flex-wrap items-center gap-2">
                                {branding ? (
                                    <span className="da-skin-pill">
                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                        <img src={branding.src} alt="" className="h-4 w-4 object-contain" />
                                        {branding.label}
                                    </span>
                                ) : (
                                    <span className="da-skin-pill">
                                        <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                                        {skin.provider}
                                    </span>
                                )}
                                {cls && (
                                    <span className="da-skin-pill">
                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                        <img src={cls.icon} alt="" className="h-4 w-4 object-contain" />
                                        {cls.name}
                                    </span>
                                )}
                                {skin.metadata?.gender && (
                                    <span className="da-skin-pill">{isFemale ? "Femelle" : "Mâle"}</span>
                                )}
                            </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-center gap-2">
                            {hasThumbnail && spriteSrc && (
                                <div className="da-skin-toggle" role="group" aria-label="Type d'aperçu">
                                    <button type="button" aria-pressed={viewMode === "tenue"} onClick={() => setViewMode("tenue")} className="da-skin-toggle-btn">
                                        Tenue
                                    </button>
                                    <button type="button" aria-pressed={viewMode === "sprite"} onClick={() => setViewMode("sprite")} className="da-skin-toggle-btn">
                                        Classe (sans tenue)
                                    </button>
                                </div>
                            )}
                            {spriteSrc && effectiveMode === "sprite" && (
                                <>
                                    <Button type="button" variant="outline" size="sm" className="da-skin-tool gap-1.5" onClick={() => setFlipped((v) => !v)} aria-label="Retourner le personnage">
                                        <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                                        Retourner
                                    </Button>
                                    <Button type="button" variant="outline" size="sm" className="da-skin-tool gap-1.5" onClick={() => setPaused((v) => !v)} aria-label={paused ? "Reprendre l'animation" : "Mettre en pause"}>
                                        {paused ? <Play className="h-3.5 w-3.5" aria-hidden="true" /> : <Pause className="h-3.5 w-3.5" aria-hidden="true" />}
                                        {paused ? "Reprendre" : "Pause"}
                                    </Button>
                                </>
                            )}
                        </div>
                        {effectiveMode === "sprite" && (
                            <p className="text-center text-[11px] text-muted-foreground">
                                Sprite de classe de base : la tenue, les couleurs et les objets réels du skin sont dans l&apos;aperçu « Tenue ».
                            </p>
                        )}
                    </section>

                    {/* ── Informations, couleurs, équipement ── */}
                    <section className="flex min-h-0 flex-col gap-5 overflow-y-auto p-5 custom-scrollbar">
                        <header className="space-y-2">
                            <div className="flex items-center gap-2 text-xs text-muted-foreground">
                                <Avatar className="h-5 w-5">
                                    <AvatarImage src={skin.author.image || undefined} />
                                    <AvatarFallback className="bg-surface text-[9px]">{skin.author.name.substring(0, 2).toUpperCase()}</AvatarFallback>
                                </Avatar>
                                <span>Partagé par <span className="font-semibold text-foreground">{skin.author.name}</span></span>
                            </div>
                            <h2 className="da-skin-title">{skin.name}</h2>
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                                <Button asChild variant="outline" size="sm" className="da-skin-action gap-2">
                                    <a href={skin.url} target="_blank" rel="noopener noreferrer">
                                        {branding && (
                                            // eslint-disable-next-line @next/next/no-img-element
                                            <img src={branding.src} alt="" className="h-4 w-4 object-contain" />
                                        )}
                                        Voir la source
                                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                                    </a>
                                </Button>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="da-skin-action gap-2"
                                    onClick={() => {
                                        navigator.clipboard.writeText(skin.url);
                                        toast.success("Lien copié");
                                    }}
                                >
                                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                                    Copier le lien
                                </Button>
                                {isOwner && (
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        className="da-skin-action da-skin-discord gap-2"
                                        onClick={() => onShare(skin)}
                                        disabled={sharing || !shareConfigured}
                                        title={shareConfigured ? "Partager sur Discord" : "Salon de partage non configuré"}
                                    >
                                        {sharing ? (
                                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                        ) : (
                                            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                                                <path d={DISCORD_PATH} />
                                            </svg>
                                        )}
                                        Partager sur Discord
                                    </Button>
                                )}
                            </div>
                        </header>

                        {Object.keys(colors).length > 0 && (
                            <div className="space-y-2.5">
                                <h3 className="da-skin-section-title">Harmonie de couleurs</h3>
                                <div className="grid grid-cols-2 gap-2">
                                    {Object.entries(colors).map(([label, hex]) => (
                                        <button
                                            key={label}
                                            type="button"
                                            onClick={() => {
                                                navigator.clipboard.writeText(String(hex));
                                                toast.success(`Couleur ${label} (${hex}) copiée`);
                                            }}
                                            className="da-skin-color"
                                            title="Cliquer pour copier le code hexadécimal"
                                        >
                                            <span className="da-skin-swatch" style={{ backgroundColor: String(hex) }} aria-hidden="true" />
                                            <span className="min-w-0 flex-1 text-left">
                                                <span className="block truncate text-[11px] text-muted-foreground">{label}</span>
                                                <span className="block font-mono text-xs font-semibold text-foreground">{String(hex)}</span>
                                            </span>
                                            <Copy className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}

                        {equipment.length > 0 && (
                            <div className="space-y-2.5">
                                <h3 className="da-skin-section-title">
                                    Ce qu&apos;il porte
                                    <span className="ml-1 font-normal text-muted-foreground">({equipment.length})</span>
                                </h3>
                                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                    {equipment.map((item, idx) => {
                                        const local = item.local;
                                        const iconSrc = local?.iconUrl ?? proxyImage(item.icon);
                                        const subtitle = local
                                            ? `${local.typeName} · Niv. ${local.level}`
                                            : (item.type || "Équipement");
                                        const content = (
                                            <>
                                                <span className="da-skin-item-icon">
                                                    {iconSrc ? (
                                                        // eslint-disable-next-line @next/next/no-img-element
                                                        <img src={iconSrc} alt="" className="h-8 w-8 object-contain" loading="lazy" />
                                                    ) : (
                                                        <Shirt className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                                                    )}
                                                </span>
                                                <span className="min-w-0">
                                                    <span className="block truncate text-sm font-semibold text-foreground">{item.name}</span>
                                                    <span className="block truncate text-[11px] text-muted-foreground">
                                                        {subtitle}
                                                        {local && <span className="ml-1 text-success">· base locale</span>}
                                                    </span>
                                                </span>
                                            </>
                                        );
                                        return local?.href ? (
                                            <a key={`${item.name}-${idx}`} href={local.href} className="da-skin-item transition-colors hover:border-border-strong" title="Ouvrir la fiche Encyclopédie">
                                                {content}
                                            </a>
                                        ) : (
                                            <div key={`${item.name}-${idx}`} className="da-skin-item">
                                                {content}
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        )}
                    </section>
                </div>
            </DialogContent>
        </Dialog>
    );
}
