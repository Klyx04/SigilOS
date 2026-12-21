"use client";

import { useState, useTransition } from "react";
import {
    Dialog,
    DialogContent,
    DialogTitle,
    DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Loader2, MessageSquare, Swords, ScrollText, CheckCircle2 } from "lucide-react";
import { contactPasseurAction } from "@/server/actions/service-actions";
import { type ServiceListingWithProfile } from "@/server/actions/service-actions";
import { getAchievementIconUrl } from "@/lib/achievement-icon";
import { toast } from "sonner";
import Image from "next/image";
import { cn } from "@/lib/utils";
import { FM_JOBS } from "./service-form";
import { getJob } from "@/lib/dofus-assets";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";

interface ServiceContactDialogProps {
    listing: ServiceListingWithProfile;
    guildId: string;
    isDiscordConfigured?: boolean;
}

export function ServiceContactDialog({ listing, guildId, isDiscordConfigured = false }: ServiceContactDialogProps) {
    const [open, setOpen] = useState(false);
    const [isPending, startTransition] = useTransition();
    const [message, setMessage] = useState("");
    const [selectedOptions, setSelectedOptions] = useState<string[]>([]);

    const professionsList = (listing.professions as string[] | null) || [];

    // Get icon for a specific profession name
    const getProfessionIcon = (prof: string) => {
        if (listing.category === "FORGEMAGIE") {
            const jobDef = FM_JOBS.find(j => j.name === prof);
            return jobDef?.iconUrl || null;
        } else {
            const jobDef = getJob(prof);
            return jobDef?.icon || null;
        }
    };

    // Determine the available options based on listing data
    const getAvailableOptions = () => {
        if (listing.category === "FORGEMAGIE" || listing.category === "METIER") {
            if (professionsList.length > 1) {
                return professionsList;
            }
            return [];
        }
        if (listing.priceTiers && (listing.priceTiers as any[]).length > 0) {
            return (listing.priceTiers as any[]).map(t => `${t.label} (${t.price})`);
        }
        if (listing.category === "PASSAGE_DONJON" && (listing.selectedAchievementNames as string[] | null)?.length) {
            return (listing.selectedAchievementNames as string[]).map(name => `${name}`);
        }
        if (listing.category === "PASSAGE_DONJON") {
            return ["Passage classique"];
        }
        return [];
    };

    const options = getAvailableOptions();

    const handleOpen = () => {
        setMessage("");
        setSelectedOptions([]);
        setOpen(true);
    };

    const handleOptionToggle = (option: string) => {
        setSelectedOptions(prev =>
            prev.includes(option)
                ? prev.filter(o => o !== option)
                : [...prev, option]
        );
    };

    const handleSubmit = () => {
        startTransition(async () => {
            // If no options selected, default to the first one (only if options are available)
            // or if it's a single profession, use that single profession.
            let finalOptions = selectedOptions;
            if (finalOptions.length === 0) {
                if (options.length > 0) {
                    finalOptions = [options[0]];
                } else if ((listing.category === "FORGEMAGIE" || listing.category === "METIER") && professionsList.length === 1) {
                    finalOptions = [professionsList[0]];
                }
            }
            const res = await contactPasseurAction(guildId, listing.id, finalOptions, message.trim() || null);
            if (res.success) {
                // Vérité mesurée : la demande est **enregistrée** dans le module, mais Discord
                // peut avoir refusé l'annonce (permissions, forum fermé…). On ne prétend plus
                // au client que le passeur a été notifié quand ce n'est pas le cas.
                if (res.data?.discordDelivered) {
                    toast.success("Demande envoyée ! Le passeur a été notifié sur Discord.");
                } else {
                    toast.warning("Demande enregistrée, mais Discord n'a pas pu être notifié. Le passeur la verra dans le module Services.");
                }
                setOpen(false);
            } else {
                toast.error(res.error || "Impossible d'envoyer la demande.");
            }
        });
    };

    const name = listing.profile.pseudoDofus || listing.profile.discordNickname || listing.profile.user?.name || "Passeur";

    // Resolve profession icon if there's exactly one profession
    const singleProfessionIcon = professionsList.length === 1 ? getProfessionIcon(professionsList[0]) : null;

    return (
        <Dialog open={open && isDiscordConfigured} onOpenChange={isDiscordConfigured ? setOpen : undefined}>
            <DialogTrigger asChild>
                <Button
                    onClick={isDiscordConfigured ? handleOpen : undefined}
                    disabled={!isDiscordConfigured}
                    className={cn(
                        "h-9 w-fit shrink-0 rounded-lg px-4 text-caption font-bold transition-all sm:px-5 sm:text-xs",
                        isDiscordConfigured 
                            ? "bg-accent text-accent-foreground hover:bg-accent/90" 
                            : "cursor-not-allowed border border-border/50 bg-elevated text-muted-foreground opacity-60"
                    )}
                >
                    <MessageSquare className="h-4 w-4 mr-2" />
                    {isDiscordConfigured ? "Contacter" : "Non configuré"}
                </Button>
            </DialogTrigger>
            <DialogContent
                {...DA_DASHBOARD_SCOPE}
                overlayClassName="da-modal-scrim"
                className="da-modal da-portal w-[min(95vw,32rem)] max-w-lg gap-0 overflow-hidden p-0"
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
                    {/* Readonly Context Box */}
                    <div className="space-y-3 rounded-lg border border-border bg-surface p-4">
                        <div className="flex items-center gap-3">
                            {listing.category === "PASSAGE_DONJON" && listing.dungeonImageUrl ? (
                                <div className="relative h-10 w-10 rounded-lg shrink-0 overflow-hidden border border-info/20">
                                    <Image src={listing.dungeonImageUrl} alt={listing.dungeonName || ""} fill className="object-cover" />
                                </div>
                            ) : listing.category === "PASSAGE_DONJON" ? (
                                <div className="h-10 w-10 rounded-lg shrink-0 bg-info/10 flex items-center justify-center border border-info/20">
                                    <Swords className="h-5 w-5 text-info" />
                                </div>
                            ) : singleProfessionIcon ? (
                                <div className="relative h-10 w-10 rounded-lg shrink-0 bg-surface border border-border p-1.5 flex items-center justify-center overflow-hidden">
                                    <Image src={singleProfessionIcon} alt={professionsList[0]} fill className="object-contain p-1" />
                                </div>
                            ) : (
                                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-surface">
                                    <ScrollText className="h-5 w-5 text-info" />
                                </div>
                            )}
                            <div>
                                <p className="text-xs text-muted-foreground font-bold leading-none">Service demandé</p>
                                <p className="text-sm font-bold text-foreground mt-1 leading-tight">{listing.title}</p>
                            </div>
                        </div>
                    </div>

                    {/* Options Selection */}
                    {options.length > 0 && (
                        <div className="space-y-3">
                            <Label className="text-muted-foreground text-xs font-bold">Options du service (Sélectionnez)</Label>
                            <div className="grid grid-cols-1 gap-2.5">
                                {options.map((option) => {
                                    const isChecked = selectedOptions.includes(option);
                                    // Resolve achievement icon if category is PASSAGE_DONJON
                                    let achievementIcon: string | null = null;
                                    if (listing.category === "PASSAGE_DONJON") {
                                        const matchName = (listing.selectedAchievementNames as string[] | null)?.find(
                                            name => name === option || option.startsWith(name)
                                        );
                                        if (matchName) {
                                            const slug = matchName.toLowerCase()
                                                .normalize("NFD").replace(/[\u0300./\u036f]/g, "")
                                                .replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "");
                                            achievementIcon = getAchievementIconUrl(slug);
                                        }
                                    }

                                    // Resolve profession icon if category is FORGEMAGIE or METIER
                                    const professionIcon = (listing.category === "FORGEMAGIE" || listing.category === "METIER")
                                        ? getProfessionIcon(option)
                                        : null;

                                    const displayIcon = achievementIcon || professionIcon;

                                    return (
                                        <button
                                            key={option}
                                            type="button"
                                            onClick={() => handleOptionToggle(option)}
                                            className={cn(
                                                "flex items-center gap-3 justify-between rounded-lg border p-3.5 text-left transition-all duration-300",
                                                isChecked
                                                    ? "border-info/40 bg-info/5 text-info-foreground"
                                                    : "border-border bg-surface text-muted-foreground hover:border-border hover:text-foreground"
                                            )}
                                        >
                                            <div className="flex items-center gap-3 flex-1 min-w-0">
                                                {displayIcon && (
                                                    <div className="relative h-6 w-6 shrink-0">
                                                        <Image 
                                                            src={displayIcon} 
                                                            alt={option} 
                                                            fill 
                                                            className="object-contain"
                                                            onError={(e) => { e.currentTarget.style.display = 'none'; }}
                                                        />
                                                    </div>
                                                )}
                                                <span className="text-xs font-bold leading-tight truncate">{option}</span>
                                            </div>
                                            <div className={cn(
                                                "h-5 w-5 rounded-lg border flex items-center justify-center transition-all shrink-0",
                                                isChecked
                                                    ? "border-info bg-info text-info-foreground"
                                                    : "border-border-strong bg-surface"
                                            )}>
                                                {isChecked && <CheckCircle2 className="h-3.5 w-3.5 text-foreground" strokeWidth={3} />}
                                            </div>
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    {/* Custom Message */}
                    <div className="space-y-2">
                        <Label className="text-muted-foreground text-xs font-bold">Votre message (Optionnel)</Label>
                        <Textarea
                            value={message}
                            onChange={(e) => setMessage(e.target.value)}
                            placeholder="Ex: Salut ! Je suis dispo ce soir à 21h, j'ai mes clés. Merci !"
                            className="bg-muted/30 border-border text-foreground rounded-lg placeholder:text-muted-foreground focus:border-info/50 resize-none h-24 text-xs leading-relaxed"
                            maxLength={1000}
                        />
                    </div>
                </div>

                <div className="da-modal-foot">
                    <Button
                        variant="ghost"
                        onClick={() => setOpen(false)}
                        className="h-12 flex-1 rounded-lg border border-border bg-surface font-bold text-foreground transition-all hover:bg-surface hover:text-foreground"
                    >
                        Annuler
                    </Button>
                    <Button
                        onClick={handleSubmit}
                        disabled={isPending}
                        className="h-12 flex-1 rounded-lg bg-accent font-bold text-accent-foreground transition-all hover:bg-accent/90"
                    >
                        {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Envoyer la demande"}
                    </Button>
                </div>
            </DialogContent>
        </Dialog>
    );
}
