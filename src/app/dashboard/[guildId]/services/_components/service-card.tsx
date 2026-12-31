"use client";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Trash2, Pause, Play, Swords, Star, CloudOff, Send, Clock, Hammer } from "lucide-react";
import { DiscordIcon } from "@/components/shared/icons";
import { GameIcon } from "@/components/shared/game-icon";
import { type ServiceListingWithProfile } from "@/server/actions/service-actions";
import { CATEGORY_LABELS } from "@/server/actions/services-constants";
import { deleteServiceListing, toggleServiceStatus, republishServiceListing } from "@/server/actions/service-actions";
import { ServiceCategory } from "@prisma/client";
import { ServiceEditDialog } from "./service-edit-dialog";
import { ServiceContactDialog } from "./service-contact-dialog";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { memo, useState } from "react";
import Image from "next/image";
import { FM_JOBS } from "./service-form";
import { getAchievementIconUrl } from "@/lib/achievement-icon";
import { getJob, DOFUS_CLASSES } from "@/lib/dofus-assets";
import { cleanServiceListingTitle } from "@/lib/services/service-embeds";
import { serviceCategoryIconPath, serviceOcrePackIconPaths } from "@/lib/services/service-icons";
import { cn } from "@/lib/utils";
import { formatGroupedInteger } from "@/lib/market/kamas";

// ---------------------------------------------------------------------------
// DESIGN TOKENS
// ---------------------------------------------------------------------------

const CATEGORY_TEXT: Record<ServiceCategory, string> = {
    PASSAGE_DONJON: "text-info",
    FORGEMAGIE: "text-warning",
    METIER: "text-success",
    PACK: "text-success",
    COMBAT_QUETE: "text-info",
    QUETE: "text-info",
    OCRE: "text-warning",
    TUTORAT: "text-info",
    AUTRE: "text-muted-foreground",
};



// ---------------------------------------------------------------------------
// AVAILABILITY MINI — affiche les dispos du profil directement dans la carte
// ---------------------------------------------------------------------------

const JOURS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];
const JOUR_ABBR: Record<string, string> = {
    lundi: "Lun", mardi: "Mar", mercredi: "Mer", jeudi: "Jeu",
    vendredi: "Ven", samedi: "Sam", dimanche: "Dim",
};
const SLOT_COLORS: Record<string, string> = {
    matin: "bg-warning/70",
    midi: "bg-warning/70",
    soir: "bg-accent/70",
    nuit: "bg-info/70",
};
const SLOT_ABBR: Record<string, string> = {
    matin: "Matin", midi: "Midi", soir: "Soir", nuit: "Nuit",
};

function CategoryIcon({ category, className = "h-3.5 w-3.5" }: { category: ServiceCategory; className?: string }) {
    return (
        <Image
            src={serviceCategoryIconPath(category)}
            alt=""
            width={20}
            height={20}
            className={cn("shrink-0 object-contain", className)}
            aria-hidden="true"
        />
    );
}

function resolveAvailabilityMap(raw: unknown): Record<string, string[]> {
    if (!raw || typeof raw !== "object") return {};
    const obj = raw as Record<string, unknown>;
    if ("template" in obj || "weeks" in obj) {
        const template = (obj.template as Record<string, string[]>) || {};
        return template;
    }
    return raw as Record<string, string[]>;
}

function AvailabilityMini({ raw }: { raw: unknown }) {
    const map = resolveAvailabilityMap(raw);
    const activeDays = JOURS.filter(j => (map[j]?.length ?? 0) > 0);
    if (activeDays.length === 0) return null;

    return (
        <div className="space-y-1.5 py-1">
            <p className="text-caption font-bold text-muted-foreground">Disponibilités</p>
            <div className="grid grid-cols-7 gap-0.5">
                {JOURS.map(jour => {
                    const slots = map[jour] || [];
                    const isActive = slots.length > 0;
                    return (
                        <div key={jour} className="flex flex-col items-center gap-0.5">
                            <span className={`text-caption font-bold ${isActive ? "text-foreground" : "text-muted-foreground"}`}>
                                {JOUR_ABBR[jour]?.slice(0, 3)}
                            </span>
                            <div className="flex flex-col gap-0.5 w-full">
                                {["matin", "midi", "soir", "nuit"].map(slot => (
                                    <div
                                        key={slot}
                                        title={`${JOUR_ABBR[jour]} ${SLOT_ABBR[slot]}`}
                                        className={`h-1.5 w-full rounded-sm transition-all ${slots.includes(slot)
                                            ? SLOT_COLORS[slot]
                                            : "bg-elevated/50"
                                            }`}
                                    />
                                ))}
                            </div>
                        </div>
                    );
                })}
            </div>
            {/* Légende */}
            <div className="flex gap-2 mt-1">
                {["matin", "midi", "soir", "nuit"].map(s => (
                    <span key={s} className="flex items-center gap-0.5 text-caption text-muted-foreground">
                        <span className={`inline-block h-1.5 w-3 rounded-sm ${SLOT_COLORS[s]}`} />
                        {SLOT_ABBR[s]}
                    </span>
                ))}
            </div>
        </div>
    );
}

// ---------------------------------------------------------------------------
// PRICE TIERS
// ---------------------------------------------------------------------------

function PriceLine({ tier }: { tier: { label: string; price: string } }) {
    const isSimple = tier.label.toLowerCase().includes("simple") || tier.label.toLowerCase().includes("sans");
    return (
        <div className="flex items-center justify-between gap-3 py-0.5">
            <span className={`text-xs font-semibold truncate ${isSimple ? "text-foreground" : "text-info"}`}>
                {tier.label}
            </span>
            <span className="font-bold text-warning whitespace-nowrap flex items-center gap-1.5 shrink-0">
                <Image src="/assets/icons/kama.png" alt="kamas" width={14} height={14} className="object-contain" />
                {tier.price}
            </span>
        </div>
    );
}

// ---------------------------------------------------------------------------
// OCRE PACK BADGE — affichage premium pour packs Archi/Boss
// ---------------------------------------------------------------------------

const PACK_CONFIG: Record<string, { label: string }> = {
    "pack boss": { label: "Pack Boss" },
    "pack boss + archi": { label: "Pack Boss + Archi" },
    "pack archi": { label: "Pack Archi" },
};

function OcrePackBadge({ packLabel, price }: { packLabel: string; price: string | null }) {
    const key = packLabel.toLowerCase().trim();
    const config = PACK_CONFIG[key] ?? { label: packLabel };
    const packIcons = serviceOcrePackIconPaths(config.label);
    return (
        <div className="flex items-center gap-3 py-1">
            <div className="flex shrink-0 items-center gap-1" aria-hidden="true">
                <Image src={serviceCategoryIconPath("OCRE")} alt="" width={28} height={28} className="object-contain" />
                {packIcons.map((iconPath, index) => (
                    <Image key={`${iconPath}-${index}`} src={iconPath} alt="" width={22} height={22} className="object-contain" />
                ))}
            </div>
            <div className="flex-1 min-w-0">
                <p className="text-sm font-bold text-warning">{config.label}</p>
                <p className="text-caption text-muted-foreground font-medium">Quête Ocre complète</p>
            </div>
            {price && (
                <div className="shrink-0 flex items-center gap-1.5">
                    <Image src="/assets/icons/kama.png" alt="kamas" width={16} height={16} className="object-contain" />
                    <span className="font-bold text-warning text-base tabular-nums">{price}</span>
                </div>
            )}
        </div>
    );
}

// ---------------------------------------------------------------------------
// MAIN CARD
// ---------------------------------------------------------------------------

interface ServiceCardProps {
    listing: ServiceListingWithProfile;
    guildId: string;
    currentProfileId?: string;
    isAdmin?: boolean;
    autoOpenContact?: boolean;
    onFeedbackClick?: (providerName: string) => void;
}

export const ServiceCard = memo(function ServiceCard({ listing, guildId, currentProfileId, isAdmin, autoOpenContact = false, onFeedbackClick }: ServiceCardProps) {
    const router = useRouter();
    const [loading, setLoading] = useState(false);
    const isOwner = listing.profileId === currentProfileId;
    const isPaused = listing.status === "PAUSED";
    const name = listing.profile.pseudoDofus || listing.profile.discordNickname || listing.profile.user?.name || "Membre";
    const feedbackProviderName = listing.profile.pseudoDofus || listing.profile.discordNickname || listing.profile.user?.name || listing.title;
    const col = CATEGORY_TEXT[listing.category];
    const displayTitle = cleanServiceListingTitle({
        category: listing.category,
        title: listing.title,
        dungeonName: listing.dungeonName,
        price: listing.price,
    });
    const hasDedicatedTitle = (listing.category === "PASSAGE_DONJON" && Boolean(listing.dungeonName))
        || ((listing.category === "COMBAT_QUETE" || listing.category === "QUETE") && Boolean(listing.questName));

    const handleDelete = async () => {
        if (!confirm("Supprimer cette annonce ?")) return;
        setLoading(true);
        const result = await deleteServiceListing(guildId, listing.id);
        if (result.success) { toast.success("Annonce supprimée."); router.refresh(); }
        else toast.error(result.error || "Erreur.");
        setLoading(false);
    };

    /** (Re)publication Discord : utile quand la première tentative a échoué. */
    const handlePublish = async () => {
        setLoading(true);
        const result = await republishServiceListing(guildId, listing.id);
        if (result.success) {
            toast.success(result.data?.discordStatus === "updated" ? "Carte Discord mise à jour." : "Annonce publiée sur Discord !");
            router.refresh();
        } else {
            toast.error(result.error || "Publication impossible.");
        }
        setLoading(false);
    };

    // Une annonce sans `discordMessageId` n'a jamais atteint Discord (salon absent, refus…).
    const isPublished = Boolean(listing.discordMessageId);

    const handleToggle = async () => {
        setLoading(true);
        const result = await toggleServiceStatus(guildId, listing.id);
        if (result.success) { toast.success(isPaused ? "Annonce réactivée." : "Annonce mise en pause."); router.refresh(); }
        else toast.error(result.error || "Erreur.");
        setLoading(false);
    };

    return (
        <div className={cn(
            "cv-auto group relative flex flex-col overflow-hidden rounded-lg border transition-colors duration-200",
            isPaused 
                ? "border-border bg-background/40 opacity-60" 
                : "border-border bg-surface hover:border-border-strong"
        )}>
            <div className="relative flex h-full flex-col gap-4 p-5">

            {/* ── Header : catégorie + pause ── */}
            <div className="flex items-center justify-between gap-2">
                <span className={cn("inline-flex items-center gap-1.5 text-caption font-bold", col)}>
                    <CategoryIcon category={listing.category} className="h-4 w-4" />
                    {CATEGORY_LABELS[listing.category]}
                </span>
                {isPaused && (
                    <span className="text-caption font-bold text-warning">En pause</span>
                )}
            </div>

            {/* ── Donjon : image + nom (uniquement Passage Donjon) ── */}
            {listing.category === "PASSAGE_DONJON" && listing.dungeonName && (
                <div className="flex items-center gap-3">
                    {listing.dungeonImageUrl ? (
                        <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-lg">
                            <Image src={listing.dungeonImageUrl} alt={listing.dungeonName} fill className="object-cover" />
                        </div>
                    ) : (
                        <div className="h-14 w-14 rounded-lg shrink-0 bg-info/10 flex items-center justify-center">
                            <Swords className="h-6 w-6 text-info" />
                        </div>
                    )}
                    <div className="min-w-0">
                        <h3 className="text-lg font-bold text-foreground leading-tight group-hover:text-info transition-colors">{listing.dungeonName}</h3>
                        <p className="mt-0.5 text-caption font-bold text-info">Passage donjon</p>
                    </div>
                </div>
            )}

            {/* Quête (uniquement Quête) */}
            {(listing.category === "COMBAT_QUETE" || listing.category === "QUETE") && listing.questName && (
                <div className="flex items-center gap-2">
                    <CategoryIcon category="COMBAT_QUETE" className="h-5 w-5" />
                    <h3 className="text-lg font-bold text-foreground leading-tight">{listing.questName}</h3>
                </div>
            )}

            {/* Breeder Profession Decorative Banner — races réellement sélectionnées (priceTiers) */}
            {(listing.category === "METIER" || listing.category === "PACK") && (listing.professions as string[] | null)?.includes("Éleveur") && (() => {
                const tiers = (listing.priceTiers as { label: string; price: string }[] | null) || [];
                const tierLabels = tiers.map(t => t.label.toLowerCase());
                const has = (k: string) => tierLabels.some(l => l.includes(k));
                const hasDragodinde = has("dragodinde");
                const hasMuldo = has("muldo");
                const hasVolkorne = has("volkorne");
                const hasEmeraude = has("émeraude") || has("emeraude");
                const races = [
                    { race: "Dragodinde", icon: "/api/assets-dofus/items/97016?icon=1", active: hasDragodinde },
                    { race: "Muldo", icon: "/api/assets-dofus/items/97299?icon=1", active: hasMuldo },
                    { race: "Volkorne", icon: "/api/assets-dofus/items/97261?icon=1", active: hasVolkorne },
                ].filter(r => r.active);
                const label = races.length > 0
                    ? races.map(r => r.race).join(", ") + (hasEmeraude ? " (+ Émeraude)" : "")
                    : "Élevage de Montures";
                return (
                    <div className="flex items-center gap-3 py-1">
                        {(races.length > 0 || hasEmeraude) ? (
                            <div className="flex items-center gap-1 shrink-0">
                                {races.map(r => (
                                    <div key={r.race} className="relative h-8 w-8">
                                        <Image src={r.icon} alt={r.race} fill className="object-contain" />
                                    </div>
                                ))}
                                {hasEmeraude && (
                                    <div className="relative h-8 w-8">
                                        <Image src="/api/assets-dofus/items/23002?icon=1" alt="Dofus Émeraude" fill className="object-contain" />
                                    </div>
                                )}
                            </div>
                        ) : null}
                        <div className="flex-1 min-w-0">
                            <p className="text-caption text-success font-bold leading-none">Éleveur certifié</p>
                            <p className="text-xs text-muted-foreground font-bold mt-1 truncate">{label}</p>
                        </div>
                    </div>
                );
            })()}

            {/* ── Titre (sauf donjon/quête déjà portés par leur ligne dédiée) ── */}
            {!hasDedicatedTitle && (
                <h3 className="text-xl font-bold text-foreground leading-tight tracking-tight group-hover:text-info transition-colors duration-300">{displayTitle}</h3>
            )}

            {/* ── Description ── */}
            {listing.description && (
                <p className="text-sm text-muted-foreground leading-relaxed line-clamp-3 italic opacity-80 group-hover:opacity-100 transition-opacity">
                    "{listing.description}"
                </p>
            )}

            {/* ── Achievements avec icônes ── */}
            {listing.category === "PASSAGE_DONJON" && (listing.selectedAchievementNames as string[] | null)?.length ? (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    {(listing.selectedAchievementNames as string[]).slice(0, 6).map((achName) => {
                        const slug = achName.toLowerCase()
                            .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
                            .replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "");
                        const iconUrl = getAchievementIconUrl(slug);
                        return (
                            <span key={achName} className="flex items-center gap-1.5 text-xs font-bold text-info">
                                {iconUrl && (
                                    <div className="relative h-4 w-4 shrink-0">
                                        <Image src={iconUrl} alt={achName} fill className="object-contain"
                                            onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }} />
                                    </div>
                                )}
                                {achName}
                            </span>
                        );
                    })}
                    {(listing.selectedAchievementNames as string[]).length > 6 && (
                        <span className="text-xs text-muted-foreground">+{(listing.selectedAchievementNames as string[]).length - 6}</span>
                    )}
                </div>
            ) : null}

            {/* ── FM Professions ── */}
            {listing.category === "FORGEMAGIE" && (listing.professions as string[] | null)?.length ? (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    {(listing.professions as string[]).map((prof) => {
                        const jobDef = FM_JOBS.find(j => j.name === prof);
                        return (
                            <span key={prof} className="flex items-center gap-1.5 text-xs font-bold text-warning">
                                {jobDef && <div className="relative h-4 w-4 shrink-0"><Image src={jobDef.iconUrl} alt={prof} fill className="object-contain" /></div>}
                                {prof}
                            </span>
                        );
                    })}
                </div>
            ) : null}

            {/* ── METIER Professions ── */}
            {(listing.category === "METIER" || listing.category === "PACK") && (listing.professions as string[] | null)?.length ? (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    {(listing.professions as string[]).map((prof) => {
                        const jobDef = getJob(prof);
                        return (
                            <span key={prof} className="flex items-center gap-1.5 text-xs font-bold text-success">
                                {jobDef?.icon && (
                                    <div className="relative h-4 w-4 shrink-0">
                                        <Image src={jobDef.icon} alt={prof} fill className="object-contain" />
                                    </div>
                                )}
                                {prof}
                            </span>
                        );
                    })}
                </div>
            ) : null}

            {/* ── TUTORAT Classes ── */}
            {listing.category === "TUTORAT" && (listing.professions as string[] | null)?.length ? (
                <div className="space-y-1.5">
                    <p className="flex items-center gap-1.5 text-caption font-bold text-info">
                        <CategoryIcon category="TUTORAT" className="h-4 w-4" /> Classes proposées
                    </p>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                        {(listing.professions as string[]).map((classId) => {
                            const cls = DOFUS_CLASSES.find(c => c.id === classId);
                            if (!cls) return null;
                            return (
                                <span key={classId} className="flex items-center gap-1.5 text-xs font-bold text-info">
                                    <div className="relative h-4 w-4 shrink-0">
                                        <Image src={cls.icon} alt={cls.name} fill className="object-contain" />
                                    </div>
                                    {cls.name}
                                </span>
                            );
                        })}
                    </div>
                </div>
            ) : null}

            {/* ── OCRE : affichage pack premium ── */}
            {listing.category === "OCRE" && listing.price && (() => {
                // Prix kamas extrait du 1er priceTier si dispo
                const ocrePriceFromTier = (listing.priceTiers as { label: string; price: string }[] | null)?.[0]?.price ?? null;
                return (
                    <OcrePackBadge
                        packLabel={listing.price}
                        price={ocrePriceFromTier}
                    />
                );
            })()}

            {/* ── Tarifs par palier (non-OCRE) ── */}
            {listing.category !== "OCRE" && listing.priceTiers && (listing.priceTiers as any[]).length > 0 ? (
                <div className="space-y-1 py-1">
                    {(listing.priceTiers as any[]).map((tier, i) => <PriceLine key={i} tier={tier} />)}
                </div>
            ) : listing.price && listing.category !== "OCRE" ? (
                <div className="flex items-center gap-2.5 py-1">
                    <Image src="/assets/icons/kama.png" alt="kamas" width={18} height={18} className="object-contain shrink-0" />
                    <div className="flex flex-col">
                        <span className="font-bold text-foreground text-lg leading-none">
                            {/^\d+$/.test(listing.price.replace(/\s/g, ""))
                                ? formatGroupedInteger(Number(listing.price.replace(/\s/g, "")))
                                : listing.price}
                        </span>
                        <span className="text-caption text-muted-foreground font-bold mt-0.5">kamas total</span>
                    </div>
                </div>
            ) : null}

            {/* ── FM craftMeta ── */}
            {listing.category === "FORGEMAGIE" && listing.craftMeta && (
                <div className="space-y-0.5 text-sm text-muted-foreground">
                    {listing.craftMeta.fmItems && <div className="flex items-center gap-1.5"><Hammer className="h-3.5 w-3.5 text-warning shrink-0" aria-hidden="true" /> Items FM : <span className="text-foreground font-bold">{listing.craftMeta.fmItems}</span></div>}
                    {listing.craftMeta.passTrans && <div>Pass Trans : <span className="text-foreground font-bold">{listing.craftMeta.passTrans}</span></div>}
                    {listing.craftMeta.commandeExo && <div>Exo/Over : <span className="text-foreground font-bold">{listing.craftMeta.commandeExo}</span></div>}
                </div>
            )}

            {/* ── DISPONIBILITÉS du profil (heatmap mini) ── */}
            {listing.profile.availability ? (
                <AvailabilityMini raw={listing.profile.availability} />
            ) : listing.availability ? (
                <div className="flex items-start gap-2 text-sm text-muted-foreground">
                    <Clock className="h-4 w-4 mt-0.5 shrink-0" aria-hidden="true" />
                    <span className="leading-snug">{listing.availability}</span>
                </div>
            ) : null}

            {/* ── Contact ── */}
            {listing.contactMethod && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    {listing.contactMethod.includes("Discord") && (
                        <span className="flex items-center gap-1.5">
                            <DiscordIcon className="h-3 w-3" /> Discord
                        </span>
                    )}
                    {listing.contactMethod.includes("En jeu") && (
                        <span className="flex items-center gap-1.5">
                            <GameIcon src="/assets/dofus/modules/character.png" className="h-3 w-3" /> En jeu
                        </span>
                    )}
                    {!listing.contactMethod.includes("Discord") && !listing.contactMethod.includes("En jeu") && (
                        <span>{listing.contactMethod}</span>
                    )}
                </div>
            )}

            {/* ── Footer : auteur + actions ── */}
            <div className="flex items-center justify-between pt-5 border-t border-border mt-auto">
                <div className="flex items-center gap-3">
                    <div className="relative">
                        <Avatar className="h-9 w-9 rounded-lg border border-border">
                            <AvatarImage src={listing.profile.user?.image || undefined} />
                            <AvatarFallback className="text-xs bg-elevated font-bold text-muted-foreground">{name.slice(0, 2).toUpperCase()}</AvatarFallback>
                        </Avatar>
                        <div className="absolute -bottom-1 -right-1 h-3.5 w-3.5 rounded-full bg-success border-2 border-border" />
                    </div>
                    <div className="flex flex-col">
                        <span className="text-sm font-bold text-foreground tracking-tight leading-none">{name}</span>
                        <span className="text-caption text-muted-foreground mt-1">Vendeur certifié</span>
                        {isOwner && !isPublished && (
                            <span className="mt-1 inline-flex items-center gap-1 text-caption font-bold text-warning">
                                <CloudOff className="h-3 w-3" /> Non publiée sur Discord
                            </span>
                        )}
                    </div>
                </div>

                {isOwner ? (
                    <div className="flex items-center gap-2">
                        {!isPublished && (
                            <Button
                                size="sm"
                                onClick={handlePublish}
                                disabled={loading}
                                className="h-9 bg-warning/10 hover:bg-warning/15 text-warning font-bold px-3 text-xs"
                                title="Publier cette annonce dans le forum Discord"
                            >
                                <Send className="h-3.5 w-3.5 mr-1" /> Publier
                            </Button>
                        )}
                        <ServiceEditDialog listing={listing} guildId={guildId} />
                        <Button size="icon" variant="ghost" onClick={handleToggle} disabled={loading} className="h-9 w-9 rounded-lg bg-transparent hover:bg-elevated text-muted-foreground hover:text-foreground transition-colors">
                            {isPaused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
                        </Button>
                        <Button size="icon" variant="ghost" onClick={handleDelete} disabled={loading} className="h-9 w-9 rounded-lg bg-transparent hover:bg-danger/10 text-danger hover:text-danger transition-colors">
                            <Trash2 className="h-4 w-4" />
                        </Button>
                    </div>
                ) : (
                    <div className="flex items-center gap-2">
                        {onFeedbackClick && (
                            <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => onFeedbackClick(feedbackProviderName)}
                                className="h-9 px-2 text-xs font-bold text-warning hover:bg-warning/10"
                                title="Laisser un avis sur ce prestataire"
                            >
                                <Star className="h-3.5 w-3.5 mr-1 fill-warning" /> Avis
                            </Button>
                        )}
                        <ServiceContactDialog listing={listing} guildId={guildId} autoOpen={autoOpenContact} />
                        {isAdmin && (
                            <Button size="icon" variant="ghost" onClick={handleDelete} disabled={loading} className="h-9 w-9 rounded-lg bg-transparent hover:bg-danger/10 text-danger hover:text-danger transition-colors">
                                <Trash2 className="h-4 w-4" />
                            </Button>
                        )}
                    </div>
                )}
            </div>
            </div>
        </div>
    );
});