"use client";

import { usePathname } from "next/navigation";
import Link from "next/link";

import { cn } from "@/lib/utils";
import {
    ChevronRight,
    Menu,
    Home,
    Shield,
    MessageSquare
} from "lucide-react";
import { SmartBar } from "./smart-bar";
import { HeaderEventChip } from "./header-event-chip";
import { ThemeToggle } from "./ThemeToggle";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { FeedBell } from "@/components/notifications/feed-bell";
import { ActivityToaster } from "@/components/notifications/activity-toaster";
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { AppSidebar } from "./app-sidebar";
import { UpcomingEvent } from "@/server/actions/event-actions";
import { LiveStreamBadge } from "@/components/notifications/live-stream-badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { DiscordAvatarImage } from "@/components/shared/discord-avatar-image";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { signOut } from "next-auth/react";
import { User, Settings, LogOut } from "lucide-react";
import { GamesLiveWidget } from "@/components/shared/GamesLiveWidget";
import { Suspense, use, useState } from "react";

// Helper to format breadcrumbs with friendly labels
const MODULE_NAMES: Record<string, string> = {
    members: "Membres",
    missions: "Missions",
    songes: "Songes Infinis",
    "donjons-et-quetes": "Donjons & Quêtes",
    "succes": "Succès",
    ladder: "Classement",
    services: "Services & Artisans",
    ressources: "Ressources",
    "stuff-hub": "Galerie de Stuff",
    "guild-hub": "La Guilde",
    worldmap: "Carte du Monde",
    "mini-jeux": "Mini-Jeux",
    profile: "Mon Profil",
    admin: "Administration",
    validation: "Validation",
    settings: "Paramètres",
    calendar: "Calendrier",
    polls: "Sondages",
};

const formatSegment = (segment: string) => {
    if (MODULE_NAMES[segment.toLowerCase()]) {
        return MODULE_NAMES[segment.toLowerCase()];
    }

    if (segment.length > 20) {
        return "Détails";
    }

    return decodeURIComponent(segment)
        .replace(/-/g, " ")
        .replace(/^\w/, c => c.toUpperCase());
};

interface TopNavProps {
    // Props passed down for the mobile sidebar
    sidebarProps: React.ComponentProps<typeof AppSidebar>;
    userId: string;
    events?: UpcomingEvent[];
    eventsPromise?: Promise<UpcomingEvent[]>;
}

function DeferredEventChip({ eventsPromise, guildId, canViewCalendar }: {
    eventsPromise: Promise<UpcomingEvent[]>;
    guildId: string;
    canViewCalendar: boolean;
}) {
    const events = use(eventsPromise);
    return <HeaderEventChip events={events} guildId={guildId} canViewCalendar={canViewCalendar} />;
}

export function TopNav({ sidebarProps, userId, events = [], eventsPromise }: TopNavProps) {
    const pathname = usePathname();
    const segments = pathname.split("/").filter(Boolean);
    // segments: ["dashboard", "guildId", "module", "subpage", ...]
    const breadcrumbSegments = segments.slice(2);

    const [isArcadeOpen, setIsArcadeOpen] = useState(false);
    const [roomCount, setRoomCount] = useState(0);

    return (
        // Fond OPAQUE volontaire (pas de backdrop-blur) : le header contient des
        // animations infinies (animate-ping des pastilles live/événements) et surplombe
        // des surfaces GPU lourdes (worldmap Leaflet). Chaque frame du ping forcerait
        // sinon un recalcul du flou → clignotement du header sur Chromium/Opera GX
        // (aggravé par le limiteur RAM/VRAM de GX). bg-background uni = coût nul.
        <header
            data-da="wakfu"
            data-block="emeraude"
            className="da-portal da-topnav sticky top-0 z-40 bg-background border-b border-border h-14 px-4 lg:px-6 flex items-center justify-between gap-4 transition-colors duration-150"
        >

            {/* LEFT: Mobile Trigger & Clear Readable Breadcrumbs */}
            <div className="flex items-center gap-4 shrink-0">

                {/* Mobile Sidebar Trigger */}
                <Sheet>
                    <SheetTrigger asChild>
                        <Button variant="ghost" size="icon" className="da-topnav-burger lg:hidden -ml-2 text-muted-foreground hover:text-foreground hover:bg-muted rounded-xl">
                            <Menu className="h-5 w-5" />
                        </Button>
                    </SheetTrigger>
                    <SheetContent
                        side="left"
                        data-da="wakfu"
                        data-block="emeraude"
                        className="da-portal da-topnav-sheet p-0 w-[min(320px,calc(100vw-2rem))] border-r border-border bg-background"
                    >
                        <SheetTitle className="sr-only">Menu de Navigation Mobile</SheetTitle>
                        <SheetDescription className="sr-only">Accédez aux différents modules et outils de votre guilde.</SheetDescription>
                        <AppSidebar {...sidebarProps} />
                    </SheetContent>
                </Sheet>

                {/* Clear, High-Contrast Breadcrumbs */}
                <nav className="da-topnav-crumbs hidden sm:flex items-center text-xs font-medium text-muted-foreground gap-1.5">
                    <Link 
                        href={`/dashboard/${sidebarProps.guildId}`} 
                        className={cn(
                            "flex items-center gap-1.5 px-2 py-1 rounded-md transition-colors hover:text-foreground hover:bg-surface",
                            breadcrumbSegments.length === 0 ? "text-foreground bg-surface" : "text-muted-foreground"
                        )}
                    >
                        <Home className="w-3.5 h-3.5 text-muted-foreground" />
                        <span>Tableau de bord</span>
                    </Link>

                    {breadcrumbSegments.map((segment, index) => {
                        const href = `/dashboard/${sidebarProps.guildId}/${breadcrumbSegments.slice(0, index + 1).join("/")}`;
                        const isLast = index === breadcrumbSegments.length - 1;

                        return (
                            <div key={href} className="flex items-center gap-1.5">
                                <ChevronRight className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                                <Link
                                    href={href}
                                    className={cn(
                                        "px-2 py-1 rounded-md transition-colors truncate max-w-[120px] lg:max-w-[200px]",
                                        isLast 
                                            ? "text-foreground bg-surface border border-border" 
                                            : "text-muted-foreground hover:text-foreground hover:bg-surface font-medium"
                                    )}
                                >
                                    {formatSegment(segment)}
                                </Link>
                            </div>
                        );
                    })}
                </nav>
            </div>

            {/* CENTER: intentionally empty — calme par défaut (direction 2026 §9.2) */}
            <div className="flex-1 min-w-0" />

            {/* RIGHT: Command Center (pilulier live + event, cloches, profil) */}
            <div className="da-topnav-right flex items-center gap-2">
                {/* Live stream badge (déplacé hors du centre) */}
                <div className="hidden md:flex items-center shrink-0">
                    <LiveStreamBadge guildId={sidebarProps.guildId} />
                </div>

                {/* Events chip — OUTSIDE overflow-hidden pill so popover is not clipped */}
                {eventsPromise ? (
                    <Suspense fallback={null}>
                        <DeferredEventChip
                            eventsPromise={eventsPromise}
                            guildId={sidebarProps.guildId}
                            canViewCalendar={sidebarProps.user.canViewCalendar}
                        />
                    </Suspense>
                ) : (
                    <HeaderEventChip
                        events={events}
                        guildId={sidebarProps.guildId}
                        canViewCalendar={sidebarProps.user.canViewCalendar}
                    />
                )}

                <div className="flex items-center gap-1 shrink-0">
                    {/* 1. Smart Bar (Hidden on Mobile) — pas de contour : le bloc ne doit pas
                        ressembler à une carte imbriquée dans une autre. */}
                    <div className="hidden md:block">
                        <SmartBar
                            memberCount={sidebarProps.guildData?.memberCount}
                            onlineCount={sidebarProps.guildData?.activeCount}
                            canSearch={sidebarProps.user?.canViewRoster}
                        />
                    </div>

                    {/* Interactive Tools — icônes nues, même gabarit 36 px, hover seul. */}
                    <div className="flex items-center gap-0.5">
                        {sidebarProps.user.isAdmin && (
                            <Link href={`/dashboard/${sidebarProps.guildId}/admin/permissions`} className="hidden lg:flex da-topnav-tool h-11 w-11 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-success" title="RBAC / Permissions">
                                <Shield className="w-4 h-4" />
                            </Link>
                        )}
                        <div className="da-topnav-feed hidden md:flex">
                            <FeedBell
                                guildId={sidebarProps.guildId}
                                className="h-11 w-11 bg-transparent hover:bg-foreground/5 text-muted-foreground hover:text-foreground rounded-lg transition-all"
                            />
                        </div>
                        <NotificationBell
                            userId={userId}
                            guildId={sidebarProps.guildId}
                            className="h-11 w-11 bg-transparent hover:bg-foreground/5 text-muted-foreground hover:text-foreground rounded-lg transition-all"
                        />
                        {/* Chantier N (lot N-3) : les bulles d'activité de guilde, en haut à droite
                            sous le profil, pour tout le monde (montées ici : c'est l'en-tête qui
                            porte le profil et les cloches). */}
                        <ActivityToaster guildId={sidebarProps.guildId} />
                    </div>

                    {/* 3. Arcade (Live Games) — pastille autonome, jamais un séparateur vertical. */}
                    {roomCount > 0 && (
                        <div className="flex items-center">
                            <Button
                                variant="ghost"
                                onClick={() => setIsArcadeOpen(!isArcadeOpen)}
                                className={cn(
                                    "h-9 px-3 bg-success/10 hover:bg-success/15 text-success rounded-xl transition-all flex items-center gap-2",
                                    isArcadeOpen && "bg-success/20"
                                )}
                            >
                                <span className="relative flex h-2 w-2">
                                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-success opacity-75"></span>
                                    <span className="relative inline-flex rounded-full h-2 w-2 bg-success"></span>
                                </span>
                                <span className="text-caption font-semibold uppercase tracking-tighter hidden xl:inline">Live</span>
                                <span className="bg-success text-success-foreground text-caption font-semibold px-1.5 py-0.5 rounded-md">
                                    {roomCount}
                                </span>
                            </Button>
                            <GamesLiveWidget 
                                isOpen={isArcadeOpen} 
                                onOpenChange={setIsArcadeOpen} 
                                onRoomCountChange={setRoomCount}
                                guildId={sidebarProps.guildId}
                            />
                        </div>
                    )}
                </div>

                {/* Guild Chat Trigger */}
                {((sidebarProps as any).modules?.chat) && (
                    <button 
                        onClick={() => window.dispatchEvent(new CustomEvent("sigilos:open-chat"))}
                        className="h-9 px-3 flex items-center justify-center gap-2 text-success text-success bg-success/10 hover:bg-success/20 border border-success/20 rounded-xl transition-colors group relative mr-2 ring-1 ring-success/10 hover:ring-success/30"
                        title="Chat de Guilde"
                    >
                        <MessageSquare className="w-4 h-4  transition-transform" />
                        <span className="text-caption font-semibold uppercase tracking-wider hidden sm:inline">Chat Live</span>
                        <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-success rounded-full animate-pulse border-[2px] border-background" />
                    </button>
                )}

                {/* #16/V2 — Bascule clair / sombre (désactivée si kill-switch God actif) */}
                <div className="da-topnav-theme">
                    <ThemeToggle />
                </div>

                {/* 4. User Profile (Standalone Dropdown) */}
                <div className="da-topnav-user flex items-center ml-2">
                    {sidebarProps.user.canViewProfile ? (
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <button
                                    type="button"
                                    className="da-topnav-userbtn flex min-w-0 items-center gap-3 rounded-xl px-2 py-1 outline-none transition-colors hover:bg-surface"
                                >
                                    <div className="hidden min-w-0 max-w-[7rem] flex-col items-end leading-tight lg:flex xl:max-w-[12rem]">
                                        <span className="w-full truncate text-right text-xs font-bold text-foreground group-hover:text-foreground transition-colors" title={sidebarProps.user.name}>
                                            {sidebarProps.user.name}
                                        </span>
                                        <span className="w-full truncate text-right text-caption text-muted-foreground font-medium" title={sidebarProps.user.roleName || "Membre"}>
                                            {sidebarProps.user.roleName || "Membre"}
                                        </span>
                                    </div>
                                    <Avatar className="da-topnav-avatar h-8 w-8 border border-border rounded-lg shrink-0">
                                        <DiscordAvatarImage src={sidebarProps.user.image || undefined} />
                                        <AvatarFallback className="text-xs font-bold bg-elevated text-foreground">
                                            {sidebarProps.user.name?.slice(0, 2).toUpperCase()}
                                        </AvatarFallback>
                                    </Avatar>
                                </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent
                                data-da="wakfu"
                                data-block="emeraude"
                                className="da-portal da-side-menu w-[min(15rem,calc(100vw-1rem))] bg-background border border-border rounded-xl p-1"
                                align="end"
                                sideOffset={8}
                            >
                                <DropdownMenuLabel className="px-3 py-2 text-caption font-bold text-muted-foreground uppercase tracking-wider">
                                    Mon Compte
                                </DropdownMenuLabel>
                                <DropdownMenuSeparator className="bg-surface" />
                                <DropdownMenuItem asChild className="focus:bg-elevated focus:text-foreground data-[highlighted]:bg-elevated data-[highlighted]:text-foreground cursor-pointer rounded-lg px-3 py-2.5 transition-colors">
                                    <Link href={`/dashboard/${sidebarProps.guildId}/profile`} className="flex min-w-0 items-center gap-2.5">
                                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-muted-foreground">
                                            <User className="h-4 w-4" aria-hidden="true" />
                                        </span>
                                        <span className="min-w-0">
                                            <span className="block truncate text-xs font-semibold text-foreground">Mon Profil</span>
                                            <span className="block truncate text-caption text-muted-foreground">Ma fiche, mes builds et mon activité</span>
                                        </span>
                                    </Link>
                                </DropdownMenuItem>
                                
                                <DropdownMenuItem asChild className="focus:bg-elevated focus:text-foreground data-[highlighted]:bg-elevated data-[highlighted]:text-foreground cursor-pointer rounded-lg px-3 py-2.5 transition-colors">
                                    <Link href={`/dashboard/${sidebarProps.guildId}/profile?tab=settings`} className="flex min-w-0 items-center gap-2.5">
                                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-muted-foreground">
                                            <Settings className="h-4 w-4" aria-hidden="true" />
                                        </span>
                                        <span className="min-w-0">
                                            <span className="block truncate text-xs font-semibold text-foreground">Réglages</span>
                                            <span className="block truncate text-caption text-muted-foreground">Préférences, compte et notifications</span>
                                        </span>
                                    </Link>
                                </DropdownMenuItem>
                                
                                <DropdownMenuSeparator className="bg-surface" />
                                
                                <DropdownMenuItem 
                                    onClick={() => signOut()} 
                                    className="text-danger focus:text-danger focus:bg-danger/10 data-[highlighted]:bg-danger/10 cursor-pointer rounded-lg px-3 py-2.5 transition-colors flex items-center gap-2.5 text-xs font-medium"
                                >
                                    <LogOut className="w-4 h-4" aria-hidden="true" />
                                    <span>Déconnexion</span>
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    ) : (
                        <div className="h-9 w-9 rounded-xl bg-muted border border-border/40 flex items-center justify-center opacity-40">
                             <Avatar className="h-7 w-7 opacity-50 grayscale">
                                <DiscordAvatarImage src={sidebarProps.user.image || undefined} />
                                <AvatarFallback>?</AvatarFallback>
                            </Avatar>
                        </div>
                    )}
                </div>
            </div>
        </header>
    );
}
