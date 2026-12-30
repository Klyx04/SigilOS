"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Search, Loader2, FileText, LogOut } from "lucide-react";
import { useDebounce } from "use-debounce";
import { globalSearch, type SearchResult } from "@/server/actions/search-actions";
import {
    Command,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
    CommandSeparator,
} from "@/components/ui/command";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";
import { DiscordIcon } from "@/components/shared/icons";
import { DISCORD_INVITE_URL } from "@/lib/discord-invite";
import type { UserContext } from "@/server/actions/user-actions";

interface CommandMenuProps {
    guildId: string;
    user: UserContext;
}

type Suggestion = {
    title: string;
    href: string;
    category: string;
    iconSrc?: string;
    visible?: boolean;
};

const RESULT_ICON_SRC: Record<SearchResult["type"], string> = {
    MEMBER: "/assets/dofus/modules/social.png",
    MISSION: "/assets/dofus/modules/guildatons.png",
    PAGE: "/assets/dofus/modules/havenbag.png",
    DOC: "/assets/dofus/modules/guide.png",
    GAME_DATA: "/assets/dofus/modules/encyclopedia_2x.png",
    SERVICE: "/assets/dofus/modules/key.png",
    LOAN: "/assets/dofus/modules/exchange.png",
    SKIN: "/assets/dofus/modules/cosmetics.png",
    EVENT: "/assets/dofus/modules/calendar.png",
    ACTION: "/assets/dofus/modules/timeline.png",
};

const RESULT_LABEL: Record<SearchResult["type"], string> = {
    MEMBER: "Membres",
    MISSION: "Missions",
    PAGE: "Pages",
    DOC: "Documentation",
    GAME_DATA: "Monde des Douze",
    SERVICE: "Services & Artisans",
    LOAN: "Prêts",
    SKIN: "Galerie de Stuff",
    EVENT: "Événements",
    ACTION: "Actions rapides",
};

function CommandIcon({ src, className = "h-4 w-4" }: { src?: string; className?: string }) {
    if (!src) return <FileText className={className} aria-hidden="true" />;
    return (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" aria-hidden="true" className={`${className} shrink-0 object-contain`} loading="lazy" />
    );
}

export function CommandMenu({ guildId, user }: CommandMenuProps) {
    const [open, setOpen] = React.useState(false);
    const [query, setQuery] = React.useState("");
    const [debouncedQuery] = useDebounce(query, 300);
    const [results, setResults] = React.useState<SearchResult[]>([]);
    const [isLoading, setIsLoading] = React.useState(false);
    const router = useRouter();

    React.useEffect(() => {
        const down = (e: KeyboardEvent) => {
            if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                setOpen((value) => !value);
            }
        };
        const openMenu = () => setOpen(true);
        document.addEventListener("keydown", down);
        document.addEventListener("open-command-menu", openMenu);
        return () => {
            document.removeEventListener("keydown", down);
            document.removeEventListener("open-command-menu", openMenu);
        };
    }, []);

    React.useEffect(() => {
        if (debouncedQuery.trim().length < 2) {
            setResults([]);
            setIsLoading(false);
            return;
        }
        let cancelled = false;
        const performSearch = async () => {
            setIsLoading(true);
            try {
                const searchResults = await globalSearch(debouncedQuery, guildId);
                if (!cancelled) setResults(searchResults);
            } catch {
                if (!cancelled) setResults([]);
            } finally {
                if (!cancelled) setIsLoading(false);
            }
        };
        void performSearch();
        return () => {
            cancelled = true;
        };
    }, [debouncedQuery, guildId]);

    const runCommand = React.useCallback((command: () => void) => {
        setOpen(false);
        setQuery("");
        command();
    }, []);

    const searchItems = React.useMemo<Suggestion[]>(() => [
        { title: "Tableau de bord", href: `/dashboard/${guildId}`, category: "Général", iconSrc: "/assets/dofus/modules/havenbag.png", visible: user.canViewDashboard },
        { title: "Documentation", href: "/docs", category: "Général", iconSrc: "/assets/dofus/modules/guide.png", visible: user.canViewDocs },
        { title: "Profil", href: `/dashboard/${guildId}/profile`, category: "Compte", iconSrc: "/assets/dofus/modules/character.png", visible: user.canViewProfile },
        { title: "Réglages", href: `/dashboard/${guildId}/profile?tab=settings`, category: "Compte", iconSrc: "/assets/nav/cog.png", visible: user.canViewProfile },
        { title: "Missions hebdomadaires", href: `/dashboard/${guildId}/missions`, category: "Progression", iconSrc: "/assets/dofus/modules/guildatons.png", visible: user.canViewMissions },
        { title: "Ladder", href: `/dashboard/${guildId}/ladder`, category: "Progression", iconSrc: "/assets/dofus/modules/ladder.png", visible: user.canViewLadder },
        { title: "Succès", href: `/dashboard/${guildId}/succes`, category: "Progression", iconSrc: "/assets/dofus/modules/success.png", visible: user.canViewSucces },
        { title: "Défis de Guilde", href: `/dashboard/${guildId}/defis`, category: "Progression", iconSrc: "/assets/dofus/icons/challenges.png", visible: user.canViewDefis },
        { title: "Objectif Dofus", href: `/dashboard/${guildId}/quetes-dofus`, category: "Progression", iconSrc: "/assets/dofus/modules/dofus.png", visible: user.canViewQuests },
        { title: "Encyclopédie", href: `/dashboard/${guildId}/encyclopedie`, category: "Outils", iconSrc: "/assets/dofus/modules/encyclopedia_2x.png", visible: user.canViewEncyclopedie },
        { title: "Donjons & Quêtes", href: `/dashboard/${guildId}/donjons-et-quetes`, category: "Outils", iconSrc: "/assets/dofus/modules/quest.png", visible: user.canViewQuests },
        { title: "Songes Infinis", href: `/dashboard/${guildId}/songes`, category: "Outils", iconSrc: "/assets/dofus/modules/songes_run.png", visible: user.canViewSonges },
        { title: "Galerie de Stuff", href: `/dashboard/${guildId}/galerie-stuff`, category: "Outils", iconSrc: "/assets/dofus/modules/cosmetics.png", visible: user.canViewStuffGallery },
        { title: "Services & Artisans", href: `/dashboard/${guildId}/services`, category: "Outils", iconSrc: "/assets/dofus/modules/key.png", visible: user.canViewServices },
        { title: "Marché", href: `/dashboard/${guildId}/marche`, category: "Outils", iconSrc: "/assets/dofus/modules/auctionHouseEquipments.png", visible: user.canViewMarket },
        { title: "Planning", href: `/dashboard/${guildId}/planning`, category: "Outils", iconSrc: "/assets/dofus/modules/calendar.png", visible: user.canViewAvailability },
        { title: "Carte du Monde", href: `/dashboard/${guildId}/worldmap`, category: "Outils", iconSrc: "/assets/dofus/modules/map.png", visible: user.canViewWorldmap },
        { title: "Mini-Jeux", href: `/dashboard/${guildId}/mini-jeux`, category: "Outils", iconSrc: "/assets/dofus/modules/dice.png", visible: user.canViewMiniGames },
        { title: "Sondages", href: `/dashboard/${guildId}/sondages`, category: "Communauté", iconSrc: "/assets/dofus/modules/chat.png", visible: user.canViewPolls },
        { title: "Annuaire des membres", href: `/dashboard/${guildId}/members`, category: "Communauté", iconSrc: "/assets/dofus/modules/social.png", visible: user.canViewRoster },
        { title: "Calendrier", href: `/dashboard/${guildId}/calendar`, category: "Communauté", iconSrc: "/assets/dofus/modules/calendar.png", visible: user.canViewCalendar },
        { title: "La Guilde (Hub)", href: `/dashboard/${guildId}/guild-hub`, category: "Communauté", iconSrc: "/assets/dofus/modules/guild.png", visible: user.isMember },
        { title: "Ressources Dofus", href: `/dashboard/${guildId}/ressources`, category: "Communauté", iconSrc: "/assets/dofus/modules/resources.png", visible: user.canViewResources },
        { title: "Commandes Discord", href: `/dashboard/${guildId}/commandes`, category: "Communauté", iconSrc: "/assets/dofus/modules/bot_command.png", visible: user.canViewCommands },
        { title: "Mises à jour / Changelog", href: `/dashboard/${guildId}/changelog`, category: "Plateforme", iconSrc: "/assets/dofus/modules/timeline.png", visible: true },
        { title: "Tracker de signalements", href: `/dashboard/${guildId}/tracker`, category: "Plateforme", iconSrc: "/assets/dofus/game-icons/circle-warning.png", visible: true },
        { title: "Membres & Recrutement", href: `/dashboard/${guildId}/admin/members`, category: "Administration", iconSrc: "/assets/dofus/modules/social.png", visible: user.canManageMembers || user.canManageRelance },
        { title: "Validation", href: `/dashboard/${guildId}/admin/validation`, category: "Administration", iconSrc: "/assets/dofus/modules/success.png", visible: user.canValidateMissions },
        { title: "Paramètres Admin", href: `/dashboard/${guildId}/admin/settings`, category: "Administration", iconSrc: "/assets/nav/cog.png", visible: user.canViewSettings },
        { title: "Rôles & Permissions", href: `/dashboard/${guildId}/admin/permissions`, category: "Administration", iconSrc: "/assets/dofus/game-icons/shield.png", visible: user.canManageRBAC },
        { title: "Logs d'audit", href: `/dashboard/${guildId}/admin/logs`, category: "Administration", iconSrc: "/assets/dofus/modules/timeline.png", visible: user.canViewAuditLogs },
    ], [guildId, user]);

    const filteredSearchItems = React.useMemo(
        () => searchItems.filter((item) => item.visible !== false),
        [searchItems],
    );

    const groupedResults = React.useMemo(() => {
        const groups = new Map<SearchResult["type"], SearchResult[]>();
        for (const result of results) {
            const list = groups.get(result.type) ?? [];
            list.push(result);
            groups.set(result.type, list);
        }
        return [...groups.entries()];
    }, [results]);

    const hasQuery = debouncedQuery.trim().length >= 2;

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogContent
                {...DA_DASHBOARD_SCOPE}
                overlayClassName="da-modal-scrim"
                showCloseButton={false}
                className="da-modal da-portal da-command-modal w-[min(calc(100vw-2rem),42rem)] max-w-[42rem] gap-0 overflow-hidden p-0"
            >
                <DialogTitle className="sr-only">Recherche globale</DialogTitle>
                <DialogDescription className="sr-only">
                    Rechercher dans les pages, les membres, la documentation et les données de jeu.
                </DialogDescription>
                <Command shouldFilter={false} className="flex h-full w-full flex-col overflow-hidden bg-transparent">
                    <div className="da-command-input flex items-center gap-2 border-b border-border px-4">
                        <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <CommandInput
                            placeholder="Rechercher une page, un membre, un guide, un donjon…"
                            className="h-14 flex-1 border-none bg-transparent text-sm font-medium outline-none focus:ring-0"
                            value={query}
                            onValueChange={setQuery}
                        />
                        {isLoading && <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" aria-hidden="true" />}
                        <kbd className="da-command-kbd hidden sm:inline-flex">Échap</kbd>
                    </div>

                    <CommandList className="max-h-[min(62dvh,430px)] overflow-y-auto p-2">
                        <CommandEmpty className="py-12 text-center text-xs text-muted-foreground">
                            Aucun résultat pour &quot;{query}&quot;. Essaie un pseudo, un donjon, un guide ou un module.
                        </CommandEmpty>

                        {hasQuery && results.length > 0 && (
                            <>
                                {groupedResults.map(([type, items]) => (
                                    <CommandGroup
                                        key={type}
                                        heading={<span className="da-command-group-heading">{RESULT_LABEL[type]}</span>}
                                    >
                                        {items.map((r) => (
                                            <CommandItem
                                                key={r.id}
                                                onSelect={() => runCommand(() => router.push(r.href))}
                                                className="da-command-item"
                                            >
                                                <span className="da-command-icon">
                                                    <CommandIcon src={RESULT_ICON_SRC[r.type]} />
                                                </span>
                                                <span className="flex min-w-0 flex-col">
                                                    <span className="truncate text-sm font-semibold text-foreground">{r.title}</span>
                                                    {r.subtitle && <span className="truncate text-caption text-muted-foreground">{r.subtitle}</span>}
                                                </span>
                                            </CommandItem>
                                        ))}
                                    </CommandGroup>
                                ))}
                                <CommandSeparator className="my-1 bg-border" />
                            </>
                        )}

                        {hasQuery && !isLoading && results.length === 0 && (
                            <div className="px-3 py-2 text-caption text-muted-foreground">
                                Astuce : la recherche couvre pages, membres, missions, docs, services, prêts, skins, événements, donjons et quêtes.
                            </div>
                        )}

                        {!hasQuery && (
                            <CommandGroup heading={<span className="da-command-group-heading">Suggestions</span>}>
                                {filteredSearchItems.map((item) => (
                                    <CommandItem
                                        key={item.href + item.title}
                                        value={item.title}
                                        onSelect={() => runCommand(() => router.push(item.href))}
                                        className="da-command-item"
                                    >
                                        <span className="da-command-icon">
                                            <CommandIcon src={item.iconSrc} />
                                        </span>
                                        <span className="flex min-w-0 flex-col">
                                            <span className="truncate text-sm font-semibold text-foreground">{item.title}</span>
                                            <span className="text-caption text-muted-foreground">{item.category}</span>
                                        </span>
                                    </CommandItem>
                                ))}
                            </CommandGroup>
                        )}

                        {!hasQuery && (
                            <>
                                <CommandSeparator className="my-1 bg-border" />
                                <CommandGroup>
                                    <CommandItem
                                        onSelect={() => runCommand(() => router.push("/api/auth/signout"))}
                                        className="da-command-item text-danger"
                                    >
                                        <span className="da-command-icon">
                                            <LogOut className="h-4 w-4" aria-hidden="true" />
                                        </span>
                                        <span className="text-sm font-semibold">Déconnexion</span>
                                    </CommandItem>
                                </CommandGroup>
                            </>
                        )}
                    </CommandList>

                    <div className="da-command-foot flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3 text-caption text-muted-foreground">
                        <span>Recherche globale</span>
                        <span className="flex items-center gap-3">
                            <span><kbd className="da-command-kbd">↑↓</kbd> naviguer</span>
                            <span><kbd className="da-command-kbd">↵</kbd> ouvrir</span>
                            <a
                                href={DISCORD_INVITE_URL}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 font-semibold text-foreground hover:text-accent"
                            >
                                <DiscordIcon className="h-3.5 w-3.5" />
                                Besoin d&apos;aide ?
                            </a>
                        </span>
                    </div>
                </Command>
            </DialogContent>
        </Dialog>
    );
}
