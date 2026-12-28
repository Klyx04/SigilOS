"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { UserProfile, User } from "@prisma/client";
import Image from "next/image";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Palmtree, ShieldCheck, Copy } from "lucide-react";
import { toast } from "sonner";
import { getClass, DOFUS_JOBS, getAlignment, getOrder } from "@/lib/dofus-assets";
import { getDisplayName } from "@/lib/display-name";
import { metierIds } from "@/lib/metiers";
import { ClassIcon } from "@/components/shared/class-icon";
import { GameIcon } from "@/components/shared/game-icon";
import { cn } from "@/lib/utils";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";
import {
    isMemberOnline,
    isMemberOnTrial,
    isMemberOnVacation,
    isMemberUpcomingVacation,
} from "@/lib/directory-filters";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import {
    Tooltip,
    TooltipContent,
    TooltipProvider,
    TooltipTrigger,
} from "@/components/ui/tooltip";

interface ExtendedProfile extends UserProfile {
    user: User;
    displayName?: string;
    roleColor?: number;
    roleName?: string;
    isAdmin?: boolean;
    isStaff?: boolean;
    alignment: string | null;
    alignmentOrder: string | null;
    alignmentLevel: number | null;
    legendaryCrafts?: any[];
}

interface MemberCardProps {
    profile: ExtendedProfile;
    guildId: string;
    /** Mode lecture seule (fiche membre consultée en lecture) : la carte n'est plus un lien. */
    readOnly?: boolean;
    /** Horloge partagée par l'annuaire (ms) pour rester cohérent avec les filtres de statut. */
    nowMs?: number;
}

function MemberCardShell({
    readOnly,
    href,
    children,
}: {
    readOnly: boolean;
    href: string;
    children: React.ReactNode;
}) {
    if (readOnly) return <>{children}</>;
    return <Link href={href}>{children}</Link>;
}

/**
 * Emblèmes de faction — assets Dofus réels (`/ordres/*`), jamais un glyphe générique.
 */
const FACTION_EMBLEM: Record<string, string> = {
    neutre: "/ordres/neutre.png",
    bontarien: "/ordres/bonta.png",
    brakmarien: "/ordres/brakmar.png",
};

/**
 * Carte de membre **iso** : quatre zones de hauteur fixe (en-tête, métiers, statut,
 * pied) pour que toutes les cartes s'alignent, même quand un membre n'a ni métier,
 * ni mule, ni artisanat. Les vides sont dits en clair, jamais laissés en trou.
 */
export function MemberCard({ profile, guildId, readOnly = false, nowMs }: MemberCardProps) {
    const [mounted, setMounted] = useState(false);
    useEffect(() => setMounted(true), []);
    // Même règle que l'annuaire (`directory-filters`) et même horloge après montage :
    // SSR et premier rendu client sont identiques (aucun #418), puis se rafraîchissent ensemble.
    const clock = mounted ? (nowMs && nowMs > 0 ? nowMs : Date.now()) : 0;

    const jobs = metierIds(profile.metiers);
    const topJobs = jobs.slice(0, 3);
    const remaining = jobs.length - 3;

    const classData = getClass(profile.classe || "");
    const displayName = profile.displayName || getDisplayName(profile) || "Voyageur";

    const altPseudos = Array.isArray(profile.altPseudos) ? (profile.altPseudos as any[]) : [];
    const alignedMules = altPseudos.filter(
        (mule: any) =>
            mule && typeof mule === "object" && mule.pseudo && mule.alignment && mule.alignment !== "neutre" && mule.alignmentOrder,
    );
    const mulesCount = altPseudos.length;
    const legendaryCrafts = Array.isArray(profile.legendaryCrafts) ? profile.legendaryCrafts : [];

    const roleColor =
        profile.roleColor && profile.roleColor > 0 ? `#${profile.roleColor.toString(16).padStart(6, "0")}` : undefined;

    const vacationStart = profile.vacationStart ? new Date(profile.vacationStart) : null;
    const vacationEnd = profile.vacationEnd ? new Date(profile.vacationEnd) : null;
    const isOnVacation = clock > 0 && isMemberOnVacation(profile, clock);
    const isUpcoming = clock > 0 && isMemberUpcomingVacation(profile, clock);
    const isOnline = clock > 0 && isMemberOnline(profile, clock);
    const nowDate = clock > 0 ? new Date(clock) : null;
    const vacationLabel =
        nowDate && vacationStart
            ? `Absent${vacationStart <= nowDate ? " du" : " dès le"} ${format(vacationStart, "d MMM", { locale: fr })}${
                  vacationEnd ? ` au ${format(vacationEnd, "d MMM", { locale: fr })}` : " (indéfini)"
              }`
            : "";
    const onTrial = clock > 0 && isMemberOnTrial(profile, clock);
    const isStaff = Boolean(profile.isStaff ?? profile.isAdmin);

    const alignmentData = getAlignment(profile.alignment || "");
    const orderData = profile.alignment && profile.alignmentOrder ? getOrder(profile.alignment, profile.alignmentOrder) : null;
    const alignmentLabel = alignmentData?.name || (profile.alignment ? profile.alignment : "Alignement");

    const handleCopyPseudo = (e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        const pseudo = profile.pseudoDofus || profile.discordNickname || displayName;
        if (!pseudo) return;
        navigator.clipboard
            .writeText(`/w ${pseudo}`)
            .then(() => toast.success(`Pseudo "${pseudo}" copié (commande /w prête)`))
            .catch(() => toast.error("Impossible de copier le pseudo"));
    };

    return (
        <MemberCardShell
            readOnly={readOnly}
            href={`/dashboard/${guildId}/members/${encodeURIComponent(profile.pseudoDofus || profile.id)}`}
        >
            <article
                className={cn(
                    "da-member-card cv-auto group relative flex h-full flex-col overflow-hidden",
                    readOnly ? "cursor-default" : "cursor-pointer",
                    isOnVacation && "da-member-card-away",
                )}
                style={roleColor ? { borderColor: `${roleColor}55` } : undefined}
            >
                <div
                    className="da-member-role-line"
                    style={{ backgroundColor: roleColor || "var(--da-acc2, var(--border-strong))" }}
                    aria-hidden="true"
                />

                {/* ── 1. En-tête : avatar, pseudo, classe, copie /w ───────────── */}
                <header className="da-member-head">
                    <div className="relative shrink-0">
                        <Avatar className="h-16 w-16 rounded-lg border border-border-strong">
                            <AvatarImage src={profile.user.image || ""} className="object-cover" />
                            <AvatarFallback className="rounded-lg bg-surface text-lg font-semibold text-muted-foreground">
                                {displayName.slice(0, 2).toUpperCase()}
                            </AvatarFallback>
                        </Avatar>
                        <TooltipProvider>
                            <Tooltip>
                                <TooltipTrigger asChild>
                                    <span
                                        className={cn(
                                            "absolute -bottom-1 -right-1 h-4 w-4 rounded-full border-2 border-surface",
                                            isOnline ? "bg-success" : "bg-muted",
                                        )}
                                        aria-label={isOnline ? "En ligne" : "Hors ligne"}
                                    />
                                </TooltipTrigger>
                                <TooltipContent
                                    {...DA_DASHBOARD_SCOPE}
                                    side="right"
                                    className="da-member-tooltip text-caption font-semibold"
                                >
                                    {isOnline ? "En ligne récemment" : "Hors ligne"}
                                </TooltipContent>
                            </Tooltip>
                        </TooltipProvider>
                        {profile.alignment && (
                            <TooltipProvider>
                                <Tooltip>
                                    <TooltipTrigger asChild>
                                        <span className="absolute -left-1.5 -top-1.5 flex h-7 w-7 items-center justify-center overflow-hidden rounded-md border border-border-strong bg-surface">
                                            {orderData ? (
                                                <Image src={orderData.icon} alt={orderData.name} width={24} height={24} className="h-full w-full object-contain p-0.5" unoptimized />
                                            ) : (
                                                <Image
                                                    src={FACTION_EMBLEM[String(profile.alignment).toLowerCase()] ?? FACTION_EMBLEM.neutre}
                                                    alt={alignmentData?.name ?? alignmentLabel}
                                                    width={24}
                                                    height={24}
                                                    className="h-full w-full object-contain p-0.5"
                                                    unoptimized
                                                />
                                            )}
                                        </span>
                                    </TooltipTrigger>
                                    <TooltipContent
                                        {...DA_DASHBOARD_SCOPE}
                                        side="right"
                                        className="da-member-tooltip text-caption font-semibold"
                                    >
                                        {alignmentLabel}
                                        {orderData ? ` — ${orderData.name}` : ""}
                                    </TooltipContent>
                                </Tooltip>
                            </TooltipProvider>
                        )}
                    </div>

                    <div className="min-w-0 flex-1">
                        <div className="flex min-w-0 items-center gap-1.5">
                            <h3 className="min-w-0 flex-1 truncate text-base font-semibold text-foreground" title={displayName}>
                                {displayName}
                            </h3>
                            <button
                                type="button"
                                onClick={handleCopyPseudo}
                                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border bg-surface text-muted-foreground transition-colors hover:border-border-strong hover:text-foreground"
                                title={`Copier /w ${profile.pseudoDofus || profile.discordNickname || displayName}`}
                                aria-label="Copier le pseudo"
                            >
                                <Copy className="h-3.5 w-3.5" />
                            </button>
                        </div>
                        <div className="mt-1 flex min-w-0 flex-wrap items-center gap-1.5">
                            {classData && <ClassIcon classId={classData.id} size={16} className="opacity-90" />}
                            <span className="truncate text-xs font-medium text-muted-foreground">
                                {classData?.name || profile.classe || "Aventurier"}
                            </span>
                            {profile.roleName && profile.roleName !== "Membre" && (
                                <span className="truncate text-caption text-muted-foreground">· {profile.roleName}</span>
                            )}
                        </div>
                    </div>
                </header>

                {/* ── 2. Métiers : 3 max + « +N », ligne neutre sinon ────────── */}
                <section className="da-member-jobs" aria-label="Métiers">
                    {topJobs.length > 0 ? (
                        <>
                            {topJobs.map((job) => {
                                const jobData = Object.values(DOFUS_JOBS).flat().find((j) => j.id === job);
                                return (
                                    <span key={job} className="da-member-chip">
                                        {jobData?.icon ? (
                                            jobData.icon.startsWith("/") ? (
                                                <Image src={jobData.icon} alt="" width={14} height={14} className="h-3.5 w-3.5 shrink-0 object-contain" unoptimized />
                                            ) : (
                                                <span aria-hidden="true">{jobData.icon}</span>
                                            )
                                        ) : (
                                            <GameIcon src="hammer.png" className="h-3.5 w-3.5 opacity-70" />
                                        )}
                                        <span className="truncate">{jobData?.name || job}</span>
                                    </span>
                                );
                            })}
                            {remaining > 0 && (
                                <TooltipProvider>
                                    <Tooltip>
                                        <TooltipTrigger asChild>
                                            <span className="da-member-chip da-member-chip-more">+{remaining}</span>
                                        </TooltipTrigger>
                                        <TooltipContent
                                            {...DA_DASHBOARD_SCOPE}
                                            side="top"
                                            className="da-member-tooltip text-caption"
                                        >
                                            {jobs.length} métiers déclarés
                                        </TooltipContent>
                                    </Tooltip>
                                </TooltipProvider>
                            )}
                        </>
                    ) : (
                        <span className="text-caption text-muted-foreground">Aucun métier</span>
                    )}
                </section>

                {/* ── 3. Statut : présence/vacances + rôle/essai/artisan ─────── */}
                <section className="da-member-status" aria-label="Statut">
                    <div className="flex min-w-0 items-center gap-1.5">
                        {isOnVacation || isUpcoming ? (
                            <>
                                <Palmtree className="h-3.5 w-3.5 shrink-0 text-info" aria-hidden="true" />
                                <span className="truncate text-xs font-semibold text-info" title={vacationLabel}>
                                    {isOnVacation ? vacationLabel || "En vacances" : "Absence à venir"}
                                </span>
                            </>
                        ) : (
                            <>
                                <span
                                    className={cn("h-1.5 w-1.5 shrink-0 rounded-full", isOnline ? "bg-success" : "bg-muted")}
                                    aria-hidden="true"
                                />
                                <span className="text-xs text-muted-foreground">{isOnline ? "En ligne" : "Hors ligne"}</span>
                            </>
                        )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                        {isStaff && (
                            <span className="da-member-status-tag text-warning">
                                <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                                Staff
                            </span>
                        )}
                        {onTrial && <span className="da-member-status-tag text-info">Essai</span>}
                        {legendaryCrafts.length > 0 && (
                            <span className="da-member-status-tag text-foreground">
                                <GameIcon src="recipe.png" className="h-3 w-3" />
                                Artisan légendaire
                            </span>
                        )}
                        {!isStaff && !onTrial && legendaryCrafts.length === 0 && (
                            <span className="text-caption text-muted-foreground">Membre</span>
                        )}
                    </div>
                </section>

                {/* ── 4. Pied : mules alignées + artisanat, toujours 2 lignes ── */}
                <footer className="da-member-foot">
                    <div className="flex min-w-0 items-center gap-1.5">
                        <GameIcon src="party.png" className="h-3.5 w-3.5 opacity-70" />
                        <span className="truncate text-caption text-muted-foreground">
                            {mulesCount > 0
                                ? `${mulesCount} mule${mulesCount > 1 ? "s" : ""}`
                                : "Aucune mule"}
                            {alignedMules.length > 0 && (
                                <> · {alignedMules.slice(0, 2).map((mule: any) => mule.pseudo).join(", ")}</>
                            )}
                            {alignedMules.length > 2 && <> +{alignedMules.length - 2}</>}
                        </span>
                    </div>
                    <div className="flex min-w-0 items-center gap-1.5">
                        <GameIcon
                            src={legendaryCrafts.length > 0 ? "star-filled.png" : "star-empty.png"}
                            className={cn("h-3.5 w-3.5", legendaryCrafts.length > 0 ? "opacity-90" : "opacity-40")}
                        />
                        <span className="truncate text-caption text-muted-foreground">
                            {legendaryCrafts.length > 0
                                ? legendaryCrafts.slice(0, 2).map((craft: any) => craft.name).filter(Boolean).join(", ") || "Artisan légendaire"
                                : "Pas d'artisanat légendaire"}
                        </span>
                    </div>
                </footer>
            </article>
        </MemberCardShell>
    );
}
