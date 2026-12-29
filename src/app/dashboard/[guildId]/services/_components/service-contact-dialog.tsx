"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import {
    Dialog,
    DialogContent,
    DialogTitle,
    DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Loader2, MessageSquare, CheckCircle2 } from "lucide-react";
import { serviceCategoryIconPath, serviceOcrePackIconPaths } from "@/lib/services/service-icons";
import { contactPasseurAction } from "@/server/actions/service-actions";
import { type ServiceListingWithProfile } from "@/server/actions/service-actions";
import { getAchievementIconUrl } from "@/lib/achievement-icon";
import { getListingContactOptions } from "@/lib/services/contact-options";
import { resolveDofusClassId, DOFUS_CLASSES } from "@/lib/dofus-assets";
import { toast } from "sonner";
import Image from "next/image";
import { cn } from "@/lib/utils";
import { FM_JOBS } from "./service-form";
import { getJob } from "@/lib/dofus-assets";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";

interface ServiceContactDialogProps {
    listing: ServiceListingWithProfile;
    guildId: string;
    autoOpen?: boolean;
}

export function ServiceContactDialog({ listing, guildId, autoOpen = false }: ServiceContactDialogProps) {
    const [open, setOpen] = useState(false);
    const [isPending, startTransition] = useTransition();
    const [message, setMessage] = useState("");
    const [selectedOptions, setSelectedOptions] = useState<string[]>([]);

    const professionsList = (listing.professions as string[] | null) || [];

    const getProfessionIcon = (prof: string) => {
        if (listing.category === "FORGEMAGIE") {
            const jobDef = FM_JOBS.find(j => j.name === prof);
            return jobDef?.iconUrl || null;
        } else {
            const jobDef = getJob(prof);
            return jobDef?.icon || null;
        }
    };

    const options = useMemo(() => getListingContactOptions({
        category: listing.category,
        priceTiers: listing.priceTiers,
        professions: listing.professions,
        selectedAchievementNames: listing.selectedAchievementNames,
        price: listing.price,
    }), [listing.category, listing.priceTiers, listing.professions, listing.selectedAchievementNames, listing.price]);

    const cls = useMemo(() => {
        const raw = listing.profile.classe;
        if (!raw) return undefined;
        const id = resolveDofusClassId(raw);
        return DOFUS_CLASSES.find((c) => c.id === id);
    }, [listing.profile.classe]);

    const resetState = () => {
        setMessage("");
        setSelectedOptions([]);
    };

    const handleOpen = () => {
        resetState();
        setOpen(true);
    };

    useEffect(() => {
        if (autoOpen) {
            resetState();
            setOpen(true);
        }
    }, [autoOpen]);

    // Nettoie le deep-link `?contact=` après ouverture pour éviter toute réouverture au refresh.
    useEffect(() => {
        if (!autoOpen || typeof window === "undefined") return;
        const url = new URL(window.location.href);
        if (url.searchParams.has("contact")) {
            url.searchParams.delete("contact");
            window.history.replaceState({}, "", url.pathname + (url.search || ""));
        }
    }, [autoOpen]);

    const handleOptionToggle = (option: string) => {
        setSelectedOptions(prev =>
            prev.includes(option) ? prev.filter(o => o !== option) : [...prev, option]
        );
    };

    const handleSubmit = () => {
        if (options.length > 1 && selectedOptions.length === 0) {
            toast.error("Sélectionne au moins une option pour ce service.");
            return;
        }
        const finalOptions = options.length === 1 ? [options[0]] : selectedOptions;
        startTransition(async () => {
            const res = await contactPasseurAction(guildId, listing.id, finalOptions, message.trim() || null);
            if (res.success) {
                if (res.data?.discordDelivered) {
                    toast.success("Demande envoyée ! Le passeur a été notifié sur Discord.");
                } else {
                    toast.warning("Demande enregistrée. Le passeur la verra dans le module Services.");
                }
                setOpen(false);
            } else {
                toast.error(res.error || "Impossible d'envoyer la demande.");
            }
        });
    };

    const name = listing.profile.pseudoDofus || listing.profile.discordNickname || listing.profile.user?.name || "Passeur";
    const singleProfessionIcon = professionsList.length === 1 ? getProfessionIcon(professionsList[0]) : null;

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
                <Button
                    onClick={handleOpen}
                    className="h-9 w-fit shrink-0 rounded-lg bg-accent px-4 text-caption font-bold text-accent-foreground transition-all hover:bg-accent/90 sm:px-5 sm:text-xs"
                >
                    <MessageSquare className="h-4 w-4 mr-2" />
                    Contacter
                </Button>
            </DialogTrigger>
            <DialogContent
                {...DA_DASHBOARD_SCOPE}
                overlayClassName="da-modal-scrim"
                className="da-modal da-portal max-h-[calc(100dvh-2rem)] w-[min(95vw,32rem)] max-w-lg gap-0 overflow-hidden p-0"
            >
                <div className="da-modal-head">
                    <DialogTitle className="da-modal-title flex items-center gap-3 pr-8">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-background">
                            <MessageSquare className="w-4 h-4 text-info" strokeWidth={2} />
                        </div>
                        Contacter {name}
                    </DialogTitle>
                </div>

                <div className="da-modal-body space-y-6">
                    <div className="space-y-3 rounded-lg border border-border bg-surface p-4">
                        <div className="flex items-center gap-3">
                            {listing.category === "PASSAGE_DONJON" && listing.dungeonImageUrl ? (
                                <div className="relative h-10 w-10 rounded-lg shrink-0 overflow-hidden border border-info/20">
                                    <Image src={listing.dungeonImageUrl} alt={listing.dungeonName || ""} fill className="object-cover" />
                                </div>
                            ) : listing.category === "PASSAGE_DONJON" ? (
                                <div className="relative h-10 w-10 rounded-lg shrink-0 overflow-hidden border border-info/20 bg-surface p-1.5">
                                    <Image src={serviceCategoryIconPath("PASSAGE_DONJON")} alt="" fill className="object-contain p-1" />
                                </div>
                            ) : cls ? (
                                <div className="relative h-10 w-10 rounded-lg shrink-0 bg-surface border border-border p-1.5 flex items-center justify-center overflow-hidden">
                                    <Image src={cls.icon} alt={cls.name} fill className="object-contain p-1" />
                                </div>
                            ) : singleProfessionIcon ? (
                                <div className="relative h-10 w-10 rounded-lg shrink-0 bg-surface border border-border p-1.5 flex items-center justify-center overflow-hidden">
                                    <Image src={singleProfessionIcon} alt={professionsList[0]} fill className="object-contain p-1" />
                                </div>
                            ) : (
                                <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-lg border border-border bg-surface p-1.5">
                                    <Image src={serviceCategoryIconPath(listing.category)} alt="" fill className="object-contain p-1" />
                                </div>
                            )}
                            <div className="min-w-0">
                                <p className="text-xs text-muted-foreground font-bold leading-none">Service demandé</p>
                                <p className="text-sm font-bold text-foreground mt-1 leading-tight">{listing.title}</p>
                                {cls && (
                                    <span className="mt-1 inline-flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground">
                                        <Image src={cls.icon} alt="" width={14} height={14} className="object-contain" />
                                        {cls.name}
                                    </span>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Une seule option réelle : résumé lisible (jamais de fausse case). */}
                    {options.length === 1 && (
                        <div className="space-y-2">
                            <Label className="text-muted-foreground text-xs font-bold">Prestation proposée</Label>
                            <div className="flex items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2.5 text-xs font-semibold text-foreground">
                                <Image src={serviceCategoryIconPath(listing.category)} alt="" width={18} height={18} className="h-4 w-4 shrink-0 object-contain" aria-hidden="true" />
                                <span className="min-w-0 flex-1">{options[0]}</span>
                                <CheckCircle2 className="h-4 w-4 text-success shrink-0" aria-hidden="true" />
                            </div>
                        </div>
                    )}

                    {options.length > 1 && (
                        <div className="space-y-3">
                            <Label className="text-muted-foreground text-xs font-bold">Options du service (sélection obligatoire)</Label>
                            <div className="grid grid-cols-1 gap-2.5">
                                {options.map((option) => {
                                    const isChecked = selectedOptions.includes(option);
                                    let achievementIcon: string | null = null;
                                    if (listing.category === "PASSAGE_DONJON") {
                                        const matchName = (listing.selectedAchievementNames as string[] | null)?.find(
                                            name => name === option || option.startsWith(name)
                                        );
                                        if (matchName) {
                                            const slug = matchName.toLowerCase()
                                                .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
                                                .replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "");
                                            achievementIcon = getAchievementIconUrl(slug);
                                        }
                                    }
                                    const professionIcon = (listing.category === "FORGEMAGIE" || listing.category === "METIER" || listing.category === "PACK")
                                        ? getProfessionIcon(option)
                                        : null;
                                    const ocreIcon = listing.category === "OCRE"
                                        ? (serviceOcrePackIconPaths(option)[0] ?? serviceCategoryIconPath("OCRE"))
                                        : null;
                                    const displayIcon = achievementIcon || professionIcon || ocreIcon;
                                    return (
                                        <button
                                            key={option}
                                            type="button"
                                            onClick={() => handleOptionToggle(option)}
                                            aria-pressed={isChecked}
                                            className={cn(
                                                "flex items-center gap-3 justify-between rounded-lg border p-3.5 text-left transition-colors",
                                                isChecked
                                                    ? "border-info/40 bg-info/5 text-foreground"
                                                    : "border-border bg-surface text-muted-foreground hover:border-border-strong hover:text-foreground"
                                            )}
                                        >
                                            <div className="flex items-center gap-3 flex-1 min-w-0">
                                                {displayIcon && (
                                                    <div className="relative h-6 w-6 shrink-0">
                                                        <Image src={displayIcon} alt="" fill className="object-contain" />
                                                    </div>
                                                )}
                                                <span className="text-xs font-bold leading-tight truncate">{option}</span>
                                            </div>
                                            <div className={cn(
                                                "h-5 w-5 rounded-lg border flex items-center justify-center transition-colors shrink-0",
                                                isChecked ? "border-info bg-info text-info-foreground" : "border-border-strong bg-surface"
                                            )}>
                                                {isChecked && <CheckCircle2 className="h-3.5 w-3.5 text-foreground" strokeWidth={3} />}
                                            </div>
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    {options.length === 0 && (
                        <div className="rounded-lg border border-border bg-surface px-3 py-2.5 text-xs text-muted-foreground">
                            Prestation standard — décris ton besoin dans le message ci-dessous.
                        </div>
                    )}

                    <div className="space-y-2">
                        <Label className="text-muted-foreground text-xs font-bold">Votre message (optionnel)</Label>
                        <Textarea
                            value={message}
                            onChange={(e) => setMessage(e.target.value)}
                            placeholder="Ex : Salut ! Je suis dispo ce soir à 21h, j'ai mes clés."
                            className="bg-muted/30 border-border text-foreground rounded-lg placeholder:text-muted-foreground focus:border-info/50 resize-none h-24 text-xs leading-relaxed"
                            maxLength={1000}
                        />
                    </div>
                </div>

                <div className="da-modal-foot">
                    <Button
                        variant="ghost"
                        onClick={() => setOpen(false)}
                        className="h-12 flex-1 rounded-lg border border-border bg-surface font-bold text-foreground hover:bg-surface"
                    >
                        Annuler
                    </Button>
                    <Button
                        onClick={handleSubmit}
                        disabled={isPending}
                        className="h-12 flex-1 rounded-lg bg-accent font-bold text-accent-foreground hover:bg-accent/90"
                    >
                        {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Envoyer la demande"}
                    </Button>
                </div>
            </DialogContent>
        </Dialog>
    );
}
