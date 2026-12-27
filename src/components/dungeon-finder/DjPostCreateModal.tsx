"use client";

import { cn } from "@/lib/utils";


import { useState, useEffect, useTransition, useMemo } from "react";
import { motion } from "framer-motion";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { logger } from "@/lib/logger";
import { recoverFromStaleDeployment } from "@/lib/stale-deployment";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import {
    Plus, Search, Swords, Map, Zap, Crown,
    Users, CheckCircle2, X, ChevronsUpDown, Check, ChevronRight, ScrollText, Hash, AlertTriangle, Layers
} from "lucide-react";
import { createDjPost, createDjPosts, getDjGuildMembersForClose } from "@/server/actions/dungeon-finder-actions";
import { CreatorClassSelector } from "@/components/shared/creator-class-selector";
import { MemberMultiPicker } from "@/components/shared/member-multi-picker";
import { DjMultiDungeonModal, type MultiDungeonSelection } from "./DjMultiDungeonModal";
import { getDungeonsWithAchievements } from "@/server/actions/game-data-actions";
import { AchievementIcon } from "@/components/ui/achievement-icon";
import { getGuildDefisForPicker } from "@/server/actions/defi-actions";
import { getTitans } from "@/server/actions/titan-admin-actions";
import { getDiscordRolesAction } from "@/server/actions/user-actions";
import { PingEstimate } from "@/components/shared/ping-estimate";
import { Switch } from "@/components/ui/switch";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { DOFUS_CLASSES } from "@/lib/dofus-assets";
import {
    Command,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DateTimePicker } from "@/components/ui/date-time-picker";
import { getDiscordChannelInfo } from "@/server/actions/discord-actions";
import { getDungeonFinderConfig } from "@/server/actions/dungeon-finder-actions";
import { Eye } from "lucide-react";
import { QuestThumbnail } from "./quest-thumbnail";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";
import { DatePollFields, buildDatePollSubmission, createEmptyDatePollDraft, type DatePollDraft } from "@/components/sondages/date-poll-fields";

/** Les 4 modes du chercheur de groupe. */
type FinderMode = "DONJON" | "QUETE" | "DEFI" | "TITAN";

/**
 * Picto **réel** de chaque mode — assets Dofus officiels déjà versionnés dans le dépôt
 * (`public/assets/dofus/icons`) : fini les icônes génériques (constat user du 27/09/2026 :
 * « groupe quête : ai slop, suppression icône slop et vrai assets »).
 */
const MODE_ASSET: Record<FinderMode, string> = {
    DONJON: "/assets/dofus/icons/boss.png",
    QUETE: "/assets/dofus/icons/quests.png",
    DEFI: "/assets/dofus/icons/challenges.png",
    TITAN: "/assets/dofus/icons/crown.png",
};

/** Picto d'un mode (taille et opacité laissées à l'appelant). */
function ModeGlyph({ mode, className }: { mode: FinderMode; className?: string }) {
    return <img src={MODE_ASSET[mode]} alt="" className={cn("object-contain shrink-0", className)} />;
}

interface Dungeon {
    id: string;
    name: string;
    bossName: string;
    level: number;
    imageUrl?: string | null;
    isExpedition: boolean;
    isOcreQuest?: boolean;
    achievements: {
        id: string;
        points: number;
        challenge: { id: string; name: string; iconUrl?: string | null; slug?: string | null };
    }[];
}

interface Defi {
    id: string;
    name: string;
    slug: string;
    zone?: string | null;
    level?: number | null;
    imageUrl?: string | null;
    iconUrl?: string | null;
    bossNames?: { name: string }[] | null;
}

interface Titan {
    id: string;
    name: string;
    slug: string;
    zone?: string | null;
    level?: number | null;
    imageUrl?: string | null;
    maxMembers?: number;
    scheduleConfig?: any;
}

interface DjPostCreateModalProps {
    guildId: string;
    isOpen: boolean;
    initialDungeonId?: string;
    initialDefiId?: string;
    initialQuestName?: string;
    isDiscordConfigured?: boolean;
    onClose: () => void;
    onCreated: () => void;
}

/**
 * Source d'un résultat de recherche de quête : la route `/api/dofusdb/quests` cherche **d'abord
 * dans NOTRE base** (`GameQuest` : 1 976 quêtes siphonnées) et ne sollicite DofusDB qu'en repli.
 * Le libellé « DofusDB » du champ était donc trompeur (constat user du 16/10/2026) : on montre la
 * provenance réelle de chaque ligne au lieu de la supposer.
 */
function QuestSourceChip({ isLocal }: { isLocal?: boolean }) {
    return (
        <span
            className={`ml-auto shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                isLocal ? "bg-success/10 text-success" : "bg-surface text-muted-foreground"
            }`}
        >
            {isLocal ? "base locale" : "DofusDB"}
        </span>
    );
}

export function DjPostCreateModal({ guildId, isOpen, initialDungeonId, initialDefiId, initialQuestName, isDiscordConfigured, onClose, onCreated }: DjPostCreateModalProps) {
    // Top-Level Mode
    const [step, setStep] = useState(1);
    const [mode, setMode] = useState<"DONJON" | "QUETE" | "DEFI" | "TITAN">("DONJON");

    // Défis
    const [defis, setDefis] = useState<Defi[]>([]);
    const [loadingDefis, setLoadingDefis] = useState(false);
    const [defiSearch, setDefiSearch] = useState("");
    const [selectedDefi, setSelectedDefi] = useState<Defi | null>(null);

    // Titans
    const [titans, setTitans] = useState<Titan[]>([]);
    const [loadingTitans, setLoadingTitans] = useState(false);
    const [titanSearch, setTitanSearch] = useState("");
    const [selectedTitan, setSelectedTitan] = useState<Titan | null>(null);

    // Donjons
    const [dungeons, setDungeons] = useState<Dungeon[]>([]);
    const [loadingDungeons, setLoadingDungeons] = useState(false);
    const [dungeonSearch, setDungeonSearch] = useState("");
    const [selectedDungeon, setSelectedDungeon] = useState<Dungeon | null>(null);
    const [selectedAchievements, setSelectedAchievements] = useState<string[]>([]);

    // Mode multi-donjons (chantier #26) : 2 à 5 donjons dans une publication
    const [multiDungeons, setMultiDungeons] = useState<MultiDungeonSelection[] | null>(null);
    const [isMultiOpen, setIsMultiOpen] = useState(false);

    // Quêtes
    const [questSearchQuery, setQuestSearchQuery] = useState("");
    const [questSearchResults, setQuestSearchResults] = useState<any[]>([]);
    const [isSearchingQuests, setIsSearchingQuests] = useState(false);
    const [selectedQuest, setSelectedQuest] = useState<{ id: number; name: string } | null>(null);
    const [questUrl, setQuestUrl] = useState("");

    // Optional quest linked to a DONJON post
    const [showLinkedQuest, setShowLinkedQuest] = useState(false);
    const [linkedQuestSearch, setLinkedQuestSearch] = useState("");
    const [linkedQuestResults, setLinkedQuestResults] = useState<any[]>([]);
    const [isSearchingLinkedQuest, setIsSearchingLinkedQuest] = useState(false);
    const [linkedQuest, setLinkedQuest] = useState<{ id: number; name: string } | null>(null);

    // Shared Config
    const [maxMembers, setMaxMembers] = useState(4);

    // Mode Titan : la taille du groupe est FIXE = maxMembers du titan (pas plus, pas moins).
    useEffect(() => {
        if (mode === "TITAN" && selectedTitan?.maxMembers) {
            setMaxMembers(selectedTitan.maxMembers);
        }
    }, [mode, selectedTitan]);
    const [message, setMessage] = useState("");
    const [targetDate, setTargetDate] = useState("");
    const [datePollDraft, setDatePollDraft] = useState<DatePollDraft>(() => createEmptyDatePollDraft());
    const [requiredClasses, setRequiredClasses] = useState<string[]>([]);
    // Classe du CRÉATEUR (main ou mule) : le sélecteur partagé charge le roster et
    // pré-sélectionne le personnage principal. Ce n'est PAS « les classes recherchées ».
    const [creatorClass, setCreatorClass] = useState<string | null>(null);
    const [isDiscordPublished, setIsDiscordPublished] = useState(false);
    const [presetMemberProfileIds, setPresetMemberProfileIds] = useState<string[]>([]);
    const [presetMemberClasses, setPresetMemberClasses] = useState<Record<string, string>>({});
    const [mentionRoleIds, setMentionRoleIds] = useState<string[]>([]);
    const [discordRoles, setDiscordRoles] = useState<{ id: string, name: string, color: string }[]>([]);
    const [isLoadingRoles, setIsLoadingRoles] = useState(false);
    const [roleOpen, setRoleOpen] = useState(false);
    /** ⚠️ Un échec de chargement des rôles ne doit JAMAIS masquer le bloc en silence :
     *  sans ce message, l'absence de l'étape « ping d'un rôle » était inexplicable pour
     *  l'utilisateur (constat du 17/10/2026). */
    const [rolesError, setRolesError] = useState<string | null>(null);
    /** Incrémenté par « Réessayer » ⇒ relance l'effet de chargement des rôles. */
    const [rolesReloadKey, setRolesReloadKey] = useState(0);
    const [targetChannelName, setTargetChannelName] = useState<string>("annonces");

    const [isPending, startTransition] = useTransition();

    // Mode Titan — contraintes de disponibilité (jours/heures) calquées sur le scheduleConfig du titan.
    const titanSchedule = useMemo(() => {
        if (mode !== "TITAN") return null;
        const s = ((selectedTitan as any)?.scheduleConfig ?? {}) as { onlyWeekend?: boolean; daysOfWeek?: number[]; startTime?: string; endTime?: string };
        const days = s.daysOfWeek?.length ? s.daysOfWeek : (s.onlyWeekend ? [5, 6, 0] : undefined);
        let hourRange: [number, number] | undefined;
        if (s.startTime && s.endTime) {
            const st = parseInt(String(s.startTime).split(":")[0], 10);
            const en = parseInt(String(s.endTime).split(":")[0], 10);
            if (!Number.isNaN(st) && !Number.isNaN(en) && st >= 0 && en <= 23) hourRange = [st, en];
        }
        return { days, hourRange };
    }, [mode, selectedTitan]);

    // Reset all state on open, and re-check isDiscordConfigured when it changes
    useEffect(() => {
        if (isOpen) {
            setStep(1);
            setMode(initialDefiId ? "DEFI" : initialQuestName ? "QUETE" : "DONJON");
            setDungeonSearch("");
            setSelectedDungeon(null);
            setSelectedAchievements([]);
            setDefiSearch("");
            setSelectedDefi(null);
            setQuestSearchQuery(initialQuestName || "");
            setQuestSearchResults([]);
            setSelectedQuest(null);
            setQuestUrl("");
            setShowLinkedQuest(false);
            setLinkedQuestSearch("");
            setLinkedQuestResults([]);
            setLinkedQuest(null);
            setMaxMembers(4);
            setMessage("");
            setTargetDate("");
            setDatePollDraft(createEmptyDatePollDraft());
            setRequiredClasses([]);
            setIsDiscordPublished(isDiscordConfigured === true);
            setPresetMemberProfileIds([]);
            setPresetMemberClasses({});
            setMentionRoleIds([]);
            setRolesError(null);
            setRolesReloadKey(0);
            setMultiDungeons(null);
            setIsMultiOpen(false);
        }
    }, [isOpen, isDiscordConfigured, initialQuestName, initialDefiId]);

    // Fetch Discord Roles and auto-fill whitelisted ping roles
    useEffect(() => {
        // ⚠️ Garde conservée (un seul chargement à l'ouverture) + « Réessayer » qui la force :
        // sans `rolesReloadKey`, un échec laissait le bloc vide et muet pour toujours.
        if (!isOpen || !isDiscordPublished) return;
        if (discordRoles.length > 0 && rolesReloadKey === 0) return;

        let cancelled = false;
        setIsLoadingRoles(true);
        setRolesError(null);

        getDiscordRolesAction(guildId, { context: "dj" })
            .then(res => {
                if (cancelled) return;
                if (res.success && res.roles) {
                    // Aucune auto-sélection : par défaut, aucun rôle n'est pingé.
                    setDiscordRoles(res.roles.filter(r => r.name !== "@everyone") as any);
                } else {
                    setRolesError(res.error || "Les rôles Discord n'ont pas pu être récupérés.");
                }
            })
            .catch((err) => {
                if (cancelled) return;
                // Décalage de build : la reprise est déjà déclenchée (rechargement de l'onglet),
                // inutile d'alarmer en plus sur un état qui va disparaître.
                if (recoverFromStaleDeployment(err)) return;
                logger.error("[DJ] Rôles Discord indisponibles (modale de création)", err);
                setRolesError("Les rôles Discord n'ont pas pu être récupérés.");
            })
            .finally(() => {
                if (!cancelled) setIsLoadingRoles(false);
            });

        return () => { cancelled = true; };
    }, [isOpen, isDiscordPublished, guildId, discordRoles.length, rolesReloadKey]);

    // Fetch Target Channel Name
    useEffect(() => {
        if (isOpen && isDiscordPublished) {
            getDungeonFinderConfig(guildId).then(res => {
                if (res.success && res.data?.djNotifyChannelId) {
                    getDiscordChannelInfo(guildId, res.data.djNotifyChannelId).then(chanRes => {
                        if (chanRes.success && chanRes.data) {
                            setTargetChannelName(chanRes.data.name ?? "Salon masqué");
                        }
                    });
                }
            });
        }
    }, [isOpen, isDiscordPublished, guildId]);

    // Handle initialDungeonId when dungeons are loaded
    useEffect(() => {
        if (isOpen && initialDungeonId && dungeons.length > 0) {
            const found = dungeons.find(d => d.id === initialDungeonId);
            if (found) {
                setMode("DONJON");
                setSelectedDungeon(found);
                setStep(2); // Jump directly to config
            }
        }
    }, [isOpen, initialDungeonId, dungeons]);

    // Deep link depuis /defis : « Organiser une sortie » pré-remplit le défi.
    useEffect(() => {
        if (isOpen && initialDefiId && defis.length > 0) {
            const found = defis.find((defi) => defi.id === initialDefiId);
            if (found) {
                setMode("DEFI");
                setSelectedDefi(found);
                setStep(2);
            }
        }
    }, [isOpen, initialDefiId, defis]);

    // Fetch Dungeons on open
    useEffect(() => {
        if (isOpen && dungeons.length === 0) {
            setLoadingDungeons(true);
            getDungeonsWithAchievements()
                .then(res => { if (res.success && res.data) setDungeons(res.data); })
                .catch((err) => {
                    // Décalage de build : la reprise (rechargement) est déjà déclenchée.
                    if (recoverFromStaleDeployment(err)) return;
                    console.error(err);
                })
                .finally(() => setLoadingDungeons(false));
        }
    }, [isOpen, dungeons.length]);

    // Fetch Défis on open (mode Défi) — liste directe des défis de la guilde.
    useEffect(() => {
        if (isOpen && defis.length === 0) {
            setLoadingDefis(true);
            getGuildDefisForPicker(guildId)
                .then(res => { if (res.success && res.data) setDefis(res.data as Defi[]); })
                .catch((err) => {
                    if (recoverFromStaleDeployment(err)) return;
                    console.error(err);
                })
                .finally(() => setLoadingDefis(false));
        }
    }, [isOpen, guildId, defis.length]);

    // Fetch Titans on open (mode Titan)
    useEffect(() => {
        if (isOpen && titans.length === 0) {
            setLoadingTitans(true);
            getTitans()
                .then(res => { if (res.success && res.data) setTitans(res.data as Titan[]); })
                .catch((err) => {
                    if (recoverFromStaleDeployment(err)) return;
                    console.error(err);
                })
                .finally(() => setLoadingTitans(false));
        }
    }, [isOpen, titans.length]);

    const filteredDefis = useMemo(() => {
        if (!defiSearch.trim()) return defis;
        const q = defiSearch.toLowerCase();
        return defis.filter(d => d.name.toLowerCase().includes(q) || (d.zone || "").toLowerCase().includes(q));
    }, [defis, defiSearch]);

    const filteredTitans = useMemo(() => {
        if (!titanSearch.trim()) return titans;
        const q = titanSearch.toLowerCase();
        return titans.filter(d => d.name.toLowerCase().includes(q) || (d.zone || "").toLowerCase().includes(q));
    }, [titans, titanSearch]);

    // DofusDB Quest search debounce
    useEffect(() => {
        if (mode !== "QUETE" || questSearchQuery.trim().length < 3) {
            setQuestSearchResults([]);
            return;
        }

        const controller = new AbortController();
        setIsSearchingQuests(true);

        const timer = setTimeout(() => {
            const proxyUrl = `/api/dofusdb/quests?q=${encodeURIComponent(questSearchQuery.trim())}&limit=8`;
            fetch(proxyUrl, { signal: controller.signal })
                .then(res => {
                    if (!res.ok) throw new Error("Proxy DofusDB indisponible");
                    return res.json();
                })
                .then(data => {
                    if (data.data) {
                        setQuestSearchResults(data.data);
                        
                        // Casing & accent-insensitive exact matching
                        const cleanStr = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
                        const targetClean = cleanStr(questSearchQuery);
                        const match = data.data.find((q: any) => cleanStr(q.name?.fr || "") === targetClean);
                        if (match) {
                            setSelectedQuest({ id: match.id, name: match.name?.fr || "" });
                        }
                    }
                })
                .catch(err => {
                    if (err.name !== "AbortError") console.error("Erreur DofusDB:", err);
                })
                .finally(() => setIsSearchingQuests(false));
        }, 400);

        return () => {
            clearTimeout(timer);
            controller.abort();
        };
    }, [questSearchQuery, mode]);

    // Linked quest search (DONJON mode optional quest)
    useEffect(() => {
        if (!showLinkedQuest || linkedQuestSearch.trim().length < 3) {
            setLinkedQuestResults([]);
            return;
        }
        const controller = new AbortController();
        setIsSearchingLinkedQuest(true);
        const timer = setTimeout(() => {
            const linkedProxyUrl = `/api/dofusdb/quests?q=${encodeURIComponent(linkedQuestSearch.trim())}&limit=6`;
            fetch(linkedProxyUrl, { signal: controller.signal })
                .then(res => res.json())
                .then(data => { if (data.data) setLinkedQuestResults(data.data); })
                .catch(err => { if (err.name !== "AbortError") console.error(err); })
                .finally(() => setIsSearchingLinkedQuest(false));
        }, 400);
        return () => { clearTimeout(timer); controller.abort(); };
    }, [linkedQuestSearch, showLinkedQuest]);

    const filteredDungeons = useMemo(() => {
        if (!dungeonSearch.trim()) return dungeons;
        const q = dungeonSearch.toLowerCase();
        return dungeons.filter(d =>
            d.name.toLowerCase().includes(q) ||
            d.bossName.toLowerCase().includes(q)
        );
    }, [dungeons, dungeonSearch]);

    function handleClose() {
        if (!isPending) onClose();
    }

    function toggleAchievement(id: string) {
        setSelectedAchievements(prev =>
            prev.includes(id) ? prev.filter(a => a !== id) : [...prev, id]
        );
    }

    function toggleClass(className: string) {
        setRequiredClasses(prev =>
            prev.includes(className) ? prev.filter(c => c !== className) : [...prev, className]
        );
    }

    // ── Blocage SUIVANT/CONFIRMER : message clair « pourquoi / à quel endroit » ──
    const multiActive = (multiDungeons?.length ?? 0) >= 2;
    const blockReason = (() => {
        if (isPending) return null;
        if (!multiActive && mode === "DONJON" && !selectedDungeon) return "Sélectionne un donjon dans la liste ci-dessus.";
        if (!multiActive && mode === "QUETE" && !selectedQuest) return "Choisis une quête dans la recherche ci-dessus.";
        if (!multiActive && mode === "DEFI" && !selectedDefi) return "Choisis un défi dans la liste ci-dessus.";
        if (!multiActive && mode === "TITAN" && !selectedTitan) return "Choisis un titan dans la liste ci-dessus.";
        // La date est OPTIONNELLE (sauf Titan, dont le créneau est imposé par sa dispo) :
        // on ne bloque plus la publication faute de date.
        if (!multiActive && mode === "TITAN" && !targetDate) return "Choisis un créneau dans la fenêtre de disponibilité du titan.";
        return null;
    })();

    async function handleSubmit() {
        if (step < 2) {
            setStep(2);
            return;
        }

        // Mode multi-donjons (chantier #26) : 2 à 5 donjons → UNE publication.
        if (multiDungeons && multiDungeons.length >= 2) {
            if (step === 2 && isDiscordConfigured) {
                setStep(3);
                return;
            }
            const multiPosts = [];
            for (const s of multiDungeons) {
                const builtPoll = buildDatePollSubmission(s.datePoll);
                if (!builtPoll.ok) {
                    toast.error(`${s.dungeon.name} : ${builtPoll.error}`);
                    return;
                }
                multiPosts.push({
                    dungeonId: s.dungeon.id,
                    wantedAchievementIds: s.achievements,
                    message: s.message ? s.message : null,
                    targetDate: s.targetDate ? new Date(s.targetDate) : null,
                    // #203 — taille de groupe par donjon (fallback : la valeur globale)
                    maxMembers: s.maxMembers ?? maxMembers,
                    // #26 — classes recherchées propres à ce donjon (l'UI les demande par donjon)
                    requiredClasses: s.requiredClasses ?? [],
                    memberProfileIds: s.memberProfileIds ?? [],
                    memberClasses: s.memberClasses ?? {},
                    ...(builtPoll.value ? { datePoll: builtPoll.value } : {}),
                });
            }
            const input = {
                posts: multiPosts,
                maxMembers,
                requiredClasses,
                creatorClass: creatorClass ?? undefined,
                isDiscordPublished,
                mentionRoleIds,
            };
            startTransition(async () => {
                const res = await createDjPosts(guildId, input);
                if (res.success) {
                    toast.success("Vos recherches de groupe sont en ligne !");
                    handleClose();
                    onCreated();
                } else {
                    toast.error(res.error || "Erreur lors de la publication.");
                }
            });
            return;
        }

        if (mode === "DONJON" && !selectedDungeon) {
            toast.error("Veuillez sélectionner un donjon.");
            return;
        }
        if (mode === "QUETE" && !selectedQuest) {
            toast.error("Veuillez choisir ou saisir manuellement une quête.");
            return;
        }
        if (mode === "DEFI" && !selectedDefi) {
            toast.error("Veuillez choisir un défi.");
            return;
        }
        if (mode === "TITAN" && !selectedTitan) {
            toast.error("Veuillez choisir un titan.");
            return;
        }
        if (mode === "TITAN" && !targetDate) {
            toast.error("Veuillez choisir un créneau de la fenêtre de disponibilité du titan.");
            return;
        }

        if (step === 2 && isDiscordConfigured) {
            setStep(3);
            return;
        }

        const builtPoll = buildDatePollSubmission(datePollDraft);
        if (!builtPoll.ok) {
            toast.error(builtPoll.error);
            return;
        }
        const input = {
            mode,
            dungeonId: mode === "DONJON" ? selectedDungeon!.id : null,
            questId: mode === "QUETE" ? selectedQuest!.id : (linkedQuest ? linkedQuest.id : null),
            questName: mode === "QUETE" ? selectedQuest!.name : (linkedQuest ? linkedQuest.name : null),
            questUrl: mode === "QUETE" && questUrl ? questUrl : null,
            defiId: mode === "DEFI" ? selectedDefi!.id : null,
            defiName: mode === "DEFI" ? selectedDefi!.name : null,
            titanId: mode === "TITAN" ? selectedTitan!.id : null,
            titanName: mode === "TITAN" ? selectedTitan!.name : null,
            wantedAchievementIds: mode === "DONJON" ? selectedAchievements : [],
            maxMembers,
            message: message ? message : null,
            targetDate: targetDate ? new Date(targetDate) : null,
            requiredClasses,
            creatorClass: creatorClass ?? undefined,
            isDiscordPublished,
            mentionRoleIds,
            memberProfileIds: presetMemberProfileIds,
            memberClasses: presetMemberClasses,
            ...(builtPoll.value ? { datePoll: builtPoll.value } : {}),
        };

        startTransition(async () => {
            const res = await createDjPost(guildId, input);

            if (res.success) {
                toast.success("Votre recherche de groupe est en ligne !");
                handleClose();
                onCreated();
            } else {
                toast.error(res.error || "Erreur lors de la publication.");
            }
        });
    }

    return (
        <>
            <Dialog open={isOpen} onOpenChange={handleClose}>
                <DialogContent
                    {...DA_DASHBOARD_SCOPE}
                    overlayClassName="da-modal-scrim"
                    className="da-modal da-portal w-[min(95vw,42rem)] max-w-[42rem] p-0 gap-0 sm:min-w-[min(34rem,calc(100vw-2rem))] max-h-[90dvh]"
                >
                <div className="da-modal-head shrink-0 pr-10">
                    <DialogTitle className="da-modal-title flex items-center gap-3">
                        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-border bg-background">
                            <ModeGlyph mode={mode} className="w-6 h-6" />
                        </div>
                        <div className="flex flex-col">
                            <span className="leading-none text-foreground">
                                {mode === "DONJON" ? "Nouveau Groupe Donjon" : mode === "DEFI" ? "Nouveau Groupe Défi" : mode === "TITAN" ? "Nouveau Groupe Titan" : "Nouveau Groupe Quête"}
                            </span>
                            <span className="da-modal-sub mt-1 normal-case">
                                Planifier une session de guilde
                            </span>
                        </div>
                    </DialogTitle>
                </div>

                {/* Content Area — seule cette partie scrolle (header fixe, footer atteignable) */}
                <div className="da-modal-body premium-scrollbar min-h-0">
                        {step === 1 && (
                            <div className="space-y-6">
                                {/* Mode Selector - Refined (4 modes : Donjon / Quête / Défi / Titan) */}
                                <div className="grid grid-cols-2 md:grid-cols-4 relative bg-surface/80 border border-border p-1 rounded-lg w-full">
                                    <button
                                        onClick={() => setMode("DONJON")}
                                        className={`relative z-10 flex items-center justify-center gap-2 py-3 text-sm font-bold rounded-lg transition-all ${mode === "DONJON" ? "bg-elevated border border-border text-foreground" : "text-muted-foreground hover:text-foreground"}`}
                                    >
                                        <ModeGlyph mode="DONJON" className={cn("w-4 h-4 transition-opacity", mode === "DONJON" ? "opacity-100" : "opacity-50")} />
                                        Mode Donjons
                                    </button>
                                    <button
                                        onClick={() => setMode("QUETE")}
                                        className={`relative z-10 flex items-center justify-center gap-2 py-3 text-sm font-bold rounded-lg transition-all ${mode === "QUETE" ? "bg-elevated border border-border text-foreground" : "text-muted-foreground hover:text-foreground"}`}
                                    >
                                        <ModeGlyph mode="QUETE" className={cn("w-4 h-4 transition-opacity", mode === "QUETE" ? "opacity-100" : "opacity-50")} />
                                        Mode Quêtes
                                    </button>
                                    <button
                                        onClick={() => setMode("DEFI")}
                                        className={`relative z-10 flex items-center justify-center gap-2 py-3 text-sm font-bold rounded-lg transition-all ${mode === "DEFI" ? "bg-elevated border border-border text-foreground" : "text-muted-foreground hover:text-foreground"}`}
                                    >
                                        <ModeGlyph mode="DEFI" className={cn("w-4 h-4 transition-opacity", mode === "DEFI" ? "opacity-100" : "opacity-50")} />
                                        Mode Défi
                                    </button>
                                    <button
                                        onClick={() => setMode("TITAN")}
                                        className={`relative z-10 flex items-center justify-center gap-2 py-3 text-sm font-bold rounded-lg transition-all ${mode === "TITAN" ? "bg-elevated border border-border text-foreground" : "text-muted-foreground hover:text-foreground"}`}
                                    >
                                        <ModeGlyph mode="TITAN" className={cn("w-4 h-4 transition-opacity", mode === "TITAN" ? "opacity-100" : "opacity-50")} />
                                        Mode Titan
                                    </button>
                                </div>

                                {/* Donjon Search */}
                                {mode === "DONJON" && (
                                    <div className="space-y-4">
                                        <div className="relative group">
                                            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground group-focus-within:text-warning transition-colors" />
                                            <input
                                                autoFocus
                                                type="text"
                                                value={dungeonSearch}
                                                onChange={(e) => setDungeonSearch(e.target.value)}
                                                placeholder="Rechercher un donjon ou un boss..."
                                                className="w-full bg-surface/60 border border-border focus:border-warning/50 rounded-lg pl-11 pr-4 py-3.5 text-sm text-foreground focus:outline-none placeholder:text-muted-foreground"
                                            />
                                        </div>

                                        {loadingDungeons ? (
                                            <div className="py-16 text-center text-muted-foreground bg-surface/30 rounded-lg border border-border">
                                                Consultation du bestiaire...
                                            </div>
                                        ) : (
                                            <div className="h-72 overflow-y-auto space-y-2 pr-2 premium-scrollbar p-1">
                                                {filteredDungeons.length === 0 ? (
                                                    <div className="text-center py-20 bg-surface/30 rounded-lg border border-border border-dashed">
                                                        <Search className="w-8 h-8 mx-auto mb-3 text-muted-foreground opacity-50" />
                                                        <p className="text-muted-foreground text-sm">Aucun donjon trouvé pour "{dungeonSearch}"</p>
                                                    </div>
                                                ) : filteredDungeons.map((d) => (
                                                    <button
                                                        key={d.id}
                                                        onClick={() => { setSelectedDungeon(d); setStep(2); }}
                                                        className="group relative flex w-full items-center gap-4 overflow-hidden rounded-lg border border-border bg-surface/40 p-3 text-left transition-all hover:border-warning/30 hover:bg-elevated"
                                                    >
                                                        <div className="relative z-10 h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-border bg-background">
                                                            {d.imageUrl
                                                                ? <img src={d.imageUrl} alt={d.bossName} className="w-full h-full object-contain p-1 group- transition-transform duration-300" />
                                                                : <div className="w-full h-full flex items-center justify-center text-muted-foreground"><Swords className="w-6 h-6" /></div>}
                                                        </div>
                                                        <div className="flex-1 min-w-0 relative z-10">
                                                            <div className="flex items-center gap-2">
                                                                <p className="text-sm font-bold text-foreground group-hover:text-foreground transition-colors truncate">{d.name}</p>
                                                                {d.isOcreQuest && (
                                                                    <img
                                                                        src="/module-dofus/Dofus_Ocre.png"
                                                                        alt="Quête Ocre"
                                                                        title="Donjon de la Quête Ocre"
                                                                        className="w-4 h-4 object-contain shrink-0"
                                                                    />
                                                                )}
                                                                <span className="text-caption font-bold bg-warning/10 text-warning px-1.5 py-0.5 rounded border border-warning/20 shrink-0">Lvl {d.level}</span>
                                                            </div>
                                                            <p className="text-xs text-muted-foreground mt-0.5 truncate group-hover:text-muted-foreground">{d.bossName}</p>
                                                        </div>
                                                        <div className="w-8 h-8 rounded-full bg-surface flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all group-hover:translate-x-0 translate-x-4 relative z-10 border border-border">
                                                            <Plus className="w-4 h-4 text-foreground" />
                                                        </div>
                                                    </button>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                )}

                                {/* Mode multi-donjons (2 à 5) — chantier #26 */}
                                {mode === "DONJON" && (
                                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-lg border border-border bg-surface/40">
                                        <div className="flex items-center gap-3">
                                            <div className="w-9 h-9 rounded-lg bg-warning/10 border border-warning/20 flex items-center justify-center">
                                                <Layers className="w-4 h-4 text-warning" />
                                            </div>
                                            <div>
                                                <p className="text-xs font-bold text-foreground">Lancer un multi-donjons</p>
                                                <p className="text-caption text-muted-foreground">2 à 5 donjons dans une seule publication, un seul ping</p>
                                            </div>
                                        </div>
                                        <Button size="sm" variant="outline" onClick={() => setIsMultiOpen(true)} className="h-9 px-4 rounded-lg text-caption font-bold shrink-0">
                                            {multiDungeons ? `Modifier (${multiDungeons.length})` : "Choisir"}
                                        </Button>
                                    </div>
                                )}

                                {/* Mode Défi — choisir un défi (événement one-shot) */}
                                {mode === "DEFI" && (
                                    <div className="space-y-4">
                                        <div className="space-y-4 p-4 bg-surface rounded-lg border border-border">
                                            <div className="space-y-3">
                                                <p className="text-sm font-bold text-foreground">Choisir un défi</p>
                                                {selectedDefi ? (
                                                    <div className="flex items-center justify-between bg-warning/10 border border-warning/30 rounded-lg p-3">
                                                        <div className="flex items-center gap-3 min-w-0">
                                                            <div className="w-20 h-12 rounded-lg overflow-hidden bg-background border border-border shrink-0">
                                                                {selectedDefi.imageUrl ? (
                                                                    <img src={selectedDefi.imageUrl} alt={selectedDefi.name} className="w-full h-full object-cover" />
                                                                ) : (
                                                                    <div className="w-full h-full flex items-center justify-center"><Zap className="w-4 h-4 text-warning" /></div>
                                                                )}
                                                            </div>
                                                            <div className="min-w-0">
                                                                <p className="text-sm font-bold text-warning truncate">{selectedDefi.name}</p>
                                                                <p className="text-caption text-muted-foreground truncate">{selectedDefi.zone || "Zone inconnue"}</p>
                                                            </div>
                                                        </div>
                                                        <Button variant="ghost" size="sm" onClick={() => setSelectedDefi(null)} className="text-muted-foreground hover:text-foreground shrink-0 ml-2">Modifier</Button>
                                                    </div>
                                                ) : (
                                                    <div className="space-y-3">
                                                        <div className="relative">
                                                            <Search className="absolute left-3 top-3 w-4 h-4 text-muted-foreground" />
                                                            <input
                                                                type="text"
                                                                value={defiSearch}
                                                                onChange={(e) => setDefiSearch(e.target.value)}
                                                                placeholder="Filtrer les défis (optionnel)..."
                                                                className="w-full bg-surface/60 hover:bg-surface/80 border border-border focus:border-warning/50 rounded-lg pl-9 pr-4 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-warning/10 transition-all placeholder:text-muted-foreground"
                                                            />
                                                        </div>
                                                        <div className="bg-surface/50 border border-border rounded-lg overflow-hidden premium-scrollbar max-h-64 overflow-y-auto relative">
                                                            {loadingDefis ? (
                                                                <div className="p-4 text-sm text-muted-foreground">Chargement…</div>
                                                            ) : defis.length === 0 ? (
                                                                <div className="p-4 text-sm text-muted-foreground">
                                                                    Aucun défi configuré pour la guilde. Crée-le dans l&apos;onglet Défi du module Succès.
                                                                </div>
                                                            ) : filteredDefis.length === 0 ? (
                                                                <div className="p-4 text-sm text-muted-foreground">Aucun défi trouvé pour “{defiSearch}”.</div>
                                                            ) : filteredDefis.map((d) => (
                                                                <button
                                                                    key={d.id}
                                                                    onClick={() => { setSelectedDefi(d); setDefiSearch(""); }}
                                                                    className="w-full flex items-center gap-3 p-3 hover:bg-elevated/60 border-b border-border/50 last:border-0 text-left transition-colors"
                                                                >
                                                                    <div className="w-14 h-10 rounded-lg overflow-hidden bg-background border border-border shrink-0">
                                                                        {d.iconUrl || d.imageUrl ? (
                                                                            <img src={(d.iconUrl || d.imageUrl) as string} alt={d.name} className="w-full h-full object-contain p-1" />
                                                                        ) : (
                                                                            <div className="w-full h-full flex items-center justify-center"><Zap className="w-4 h-4 text-warning" /></div>
                                                                        )}
                                                                    </div>
                                                                    <div className="flex-1 min-w-0">
                                                                        <p className="text-sm font-bold text-foreground truncate">{d.name}</p>
                                                                        <p className="text-caption text-muted-foreground truncate">{d.zone || "Zone inconnue"}{d.level ? ` · Lvl ${d.level}` : ""}</p>
                                                                    </div>
                                                                </button>
                                                            ))}
                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                        </div>

                                        {/* ⚠️ Sans ce bouton, le mode Défi restait bloqué à l'étape 1
                                            (aucun moyen de valider la sélection) — parité avec Titan/Quête. */}
                                        <Button
                                            className="h-12 w-full bg-accent text-sm font-bold text-accent-foreground hover:bg-accent/90 disabled:opacity-50"
                                            disabled={!selectedDefi}
                                            onClick={() => setStep(2)}
                                        >
                                            Suivant
                                        </Button>
                                    </div>
                                )}

                                {/* Mode Titan — choisir un titan (Événement Krosmique) */}
                                {mode === "TITAN" && (
                                    <div className="space-y-4">
                                        <div className="space-y-4 p-4 bg-surface rounded-lg border border-border">
                                            <p className="text-sm font-bold text-foreground">Choisir un titan</p>
                                            {selectedTitan ? (
                                                <div className="flex items-center justify-between bg-warning/10 border border-warning/30 rounded-lg p-3">
                                                    <div className="flex items-center gap-3 min-w-0">
                                                        {selectedTitan.imageUrl ? <img src={selectedTitan.imageUrl} alt={selectedTitan.name} className="w-9 h-9 object-contain rounded-lg bg-background border border-border shrink-0" /> : <Crown className="w-6 h-6 text-warning shrink-0" />}
                                                        <div className="min-w-0">
                                                            <p className="text-sm font-bold text-foreground truncate">{selectedTitan.name}</p>
                                                            <p className="text-caption text-muted-foreground">Niveau {selectedTitan.level ?? "—"} · {selectedTitan.zone || "—"}</p>
                                                        </div>
                                                    </div>
                                                    <Button variant="ghost" size="sm" onClick={() => setSelectedTitan(null)} className="text-muted-foreground hover:text-foreground shrink-0 ml-2">Modifier</Button>
                                                </div>
                                            ) : (
                                                <div className="relative">
                                                    <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                                                    <input autoFocus type="text" value={titanSearch} onChange={(e) => setTitanSearch(e.target.value)} placeholder="Rechercher un titan... (ex. Gargandyas)" className="w-full bg-surface/60 border border-border focus:border-warning/50 rounded-lg pl-11 pr-4 py-3.5 text-sm text-foreground focus:outline-none placeholder:text-muted-foreground" />
                                                </div>
                                            )}

                                            {!selectedTitan && (
                                                <div className="h-60 overflow-y-auto space-y-2 pr-2 premium-scrollbar">
                                                    {loadingTitans ? (
                                                        <div className="py-16 text-center text-muted-foreground bg-surface/30 rounded-lg border border-border">Consultation du temple...</div>
                                                    ) : filteredTitans.length === 0 ? (
                                                        <div className="text-center py-16 bg-surface/30 rounded-lg border border-border border-dashed">
                                                            <Crown className="w-8 h-8 mx-auto mb-3 text-muted-foreground opacity-50" />
                                                            <p className="text-muted-foreground text-sm">Aucun titan trouvé.</p>
                                                        </div>
                                                    ) : filteredTitans.map((t) => (
                                                        <button key={t.id} onClick={() => setSelectedTitan(t)} className="w-full flex items-center gap-4 p-3 rounded-lg bg-surface/40 border border-border hover:border-warning/30 hover:bg-elevated transition-all group text-left">
                                                            <div className="w-12 h-12 rounded-lg overflow-hidden bg-background border border-border shrink-0 flex items-center justify-center">{t.imageUrl ? <img src={t.imageUrl} alt={t.name} className="w-full h-full object-contain p-1" /> : <Crown className="w-6 h-6 text-warning" />}</div>
                                                            <div className="flex-1 min-w-0">
                                                                <p className="text-sm font-bold text-foreground truncate">{t.name}</p>
                                                                <p className="text-xs text-muted-foreground mt-0.5 truncate">Niveau {t.level ?? "—"} · {t.zone || "Dimension inconnue"} · {t.maxMembers ?? 4} joueurs max</p>
                                                            </div>
                                                            <Plus className="w-4 h-4 text-muted-foreground group-hover:text-foreground shrink-0" />
                                                        </button>
                                                    ))}
                                                </div>
                                            )}
                                        </div>

                                        <Button className="h-12 w-full bg-accent text-sm font-bold text-accent-foreground hover:bg-accent/90 disabled:opacity-50" disabled={!selectedTitan} onClick={() => setStep(2)}>Suivant</Button>
                                    </div>
                                )}

                                {/* Quête Search */}
                                {mode === "QUETE" && (
                                    <div className="space-y-4">
                                        <div className="space-y-4 p-4 bg-surface rounded-lg border border-border">
                                            <div className="relative z-50">
                                                <p className="text-sm font-bold text-foreground mb-2">Rechercher une quête</p>

                                                {selectedQuest ? (
                                                    <div className="flex items-center justify-between bg-info/10 border border-info/30 rounded-lg p-3">
                                                        <div className="flex items-center gap-3 min-w-0">
                                                            <CheckCircle2 className="w-5 h-5 text-info shrink-0" />
                                                            <span className="text-sm font-bold text-info truncate">{selectedQuest.name}</span>
                                                            {selectedQuest.id === -1 && <span className="text-caption bg-elevated px-2 py-0.5 rounded text-muted-foreground font-mono border border-border shrink-0">Saisie Libre</span>}
                                                        </div>
                                                        <Button variant="ghost" size="sm" onClick={() => setSelectedQuest(null)} className="text-muted-foreground hover:text-foreground shrink-0 ml-2">Modifier</Button>
                                                    </div>
                                                ) : (
                                                    <div className="relative">
                                                        <Search className="absolute left-3 top-3 w-4 h-4 text-muted-foreground" />
                                                        <input
                                                            autoFocus
                                                            type="text"
                                                            value={questSearchQuery}
                                                            onChange={(e) => setQuestSearchQuery(e.target.value)}
                                                            placeholder="Ex: L'Étoile du Gerbé..."
                                                            className="w-full bg-surface/60 hover:bg-surface/80 border border-border focus:border-info/50 rounded-lg pl-9 pr-4 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-info/10 transition-all placeholder:text-muted-foreground "
                                                        />

                                                        {questSearchQuery.trim().length > 0 && (
                                                            <div className="mt-3 bg-surface/50 border border-border rounded-lg overflow-hidden premium-scrollbar max-h-64 overflow-y-auto relative ">
                                                                <button
                                                                    onClick={() => setSelectedQuest({ id: -1, name: questSearchQuery.trim() })}
                                                                    className="w-full text-left px-4 py-3 text-sm font-bold text-info bg-info/20 hover:bg-info/40 transition-colors border-b border-border/50 flex items-center gap-2"
                                                                >
                                                                    <Plus className="w-4 h-4" />
                                                                    Saisir manuellement "{questSearchQuery}"
                                                                </button>

                                                                {questSearchQuery.length >= 3 && (
                                                                    <>
                                                                        {isSearchingQuests && <div className="p-4 text-sm text-muted-foreground flex items-center gap-2"><div className="w-4 h-4 border-2 border-border border-t-info rounded-full animate-spin" /> Recherche Base de Données...</div>}

                                                                        {!isSearchingQuests && questSearchResults.length === 0 && (
                                                                            <div className="p-4 text-sm text-muted-foreground">Aucune quête trouvée dans la base.</div>
                                                                        )}

                                                                        {!isSearchingQuests && questSearchResults.map(q => (
                                                                            <button
                                                                                key={q.id}
                                                                                onClick={() => setSelectedQuest({ id: q.id, name: q.name?.fr || "" })}
                                                                                className="w-full text-left px-3 py-2.5 text-sm text-foreground hover:bg-muted hover:text-foreground transition-colors border-b border-border/50 last:border-0 flex items-center gap-3"
                                                                            >
                                                                                {/* Vrai visuel de la quête (carte de départ du jeu, sinon icône de quête
                                                                                    Dofus) et plus aucun id technique `#606` dans la liste.
                                                                                    Repli sur l'icône si la carte manque du cache disque
                                                                                    (`<QuestThumbnail>` : jamais d'image cassée). */}
                                                                                <span className="w-14 h-10 rounded-lg overflow-hidden bg-background border border-border shrink-0">
                                                                                    <QuestThumbnail quest={q} />
                                                                                </span>
                                                                                <span className="truncate block font-medium min-w-0">{q.name?.fr}</span>
                                                                                <QuestSourceChip isLocal={q.isLocal} />
                                                                            </button>
                                                                        ))}
                                                                    </>
                                                                )}
                                                            </div>
                                                        )}
                                                    </div>
                                                )}
                                            </div>
                                        </div>

                                        <Button
                                            className="h-12 w-full bg-accent text-sm font-bold text-accent-foreground hover:bg-accent/90 disabled:opacity-50"
                                            disabled={!selectedQuest}
                                            onClick={() => setStep(2)}
                                        >
                                            Suivant
                                        </Button>
                                    </div>
                                )}
                            </div>
                        )}

                        {step === 2 && (
                            <div className="space-y-6">
                                {multiDungeons && multiDungeons.length >= 2 ? (
                                    <div className="flex items-center justify-between gap-3 bg-surface/60 rounded-lg p-5 border border-border">
                                        <div className="flex items-center gap-3 min-w-0">
                                            <div className="w-12 h-12 rounded-lg bg-warning/10 border border-warning/20 flex items-center justify-center shrink-0">
                                                <Layers className="w-5 h-5 text-warning" />
                                            </div>
                                            <div className="min-w-0">
                                                <p className="font-bold text-foreground text-base truncate">{multiDungeons.length} donjons sélectionnés</p>
                                                <p className="text-caption text-muted-foreground truncate">{multiDungeons.map(s => s.dungeon.name).join(" · ")}</p>
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-2 shrink-0">
                                            <Button
                                                variant="ghost"
                                                size="sm"
                                                onClick={() => { setMultiDungeons(null); setSelectedDungeon(null); setSelectedAchievements([]); setTargetDate(""); setStep(1); }}
                                                title="Revenir au mode simple (un donjon ou une quête)"
                                                className="h-9 px-3 rounded-lg text-caption font-bold whitespace-nowrap text-muted-foreground hover:text-warning bg-surface hover:bg-surface"
                                            >
                                                <X className="w-3 h-3 mr-1" /> Mode simple
                                            </Button>
                                            <Button
                                                variant="ghost"
                                                size="sm"
                                                onClick={() => setIsMultiOpen(true)}
                                                className="h-9 px-4 rounded-lg text-caption font-bold whitespace-nowrap text-muted-foreground hover:text-foreground bg-surface hover:bg-surface"
                                            >
                                                MODIFIER
                                            </Button>
                                        </div>
                                    </div>
                                ) : (
                                    <div className="flex items-center gap-4 rounded-lg border border-border bg-surface/60 p-5">
                                        <div className={`relative z-10 grid h-14 w-14 shrink-0 place-items-center rounded-lg border ${mode === "DONJON" ? "border-border bg-background" : mode === "DEFI" || mode === "TITAN" ? "border-warning/30 bg-warning/10" : "border-success/20 bg-success/10"}`}>
                                            {/* Image de l'entité choisie si elle existe, sinon le picto **réel**
                                                du mode (asset Dofus) — plus d'icônes génériques. */}
                                            {mode === "DONJON" && selectedDungeon?.imageUrl ? (
                                                <img src={selectedDungeon.imageUrl} alt="" className="w-10 h-10 object-contain group- transition-transform duration-300" />
                                            ) : mode === "DEFI" && selectedDefi?.imageUrl ? (
                                                <img src={selectedDefi.imageUrl} alt="" className="w-10 h-10 object-contain group- transition-transform duration-300" />
                                            ) : mode === "TITAN" && selectedTitan?.imageUrl ? (
                                                <img src={selectedTitan.imageUrl} alt="" className="w-10 h-10 object-contain group- transition-transform duration-300" />
                                            ) : (
                                                <ModeGlyph mode={mode} className="w-7 h-7" />
                                            )}
                                        </div>
                                        <div className="flex-1 min-w-0 relative z-10">
                                            <p className="font-bold text-foreground text-lg truncate leading-tight">
                                                {mode === "DONJON" ? selectedDungeon?.name : mode === "DEFI" ? selectedDefi?.name : mode === "TITAN" ? selectedTitan?.name : selectedQuest?.name}
                                            </p>
                                            <div className="flex items-center gap-2 mt-1">
                                                {mode === "DONJON" ? (
                                                    <>
                                                        <span className="text-caption font-bold bg-warning/10 text-warning px-1.5 py-0.5 rounded border border-warning/20">NIVEAU {selectedDungeon?.level}</span>
                                                        <span className="text-caption font-medium text-muted-foreground truncate">{selectedDungeon?.bossName}</span>
                                                    </>
                                                ) : mode === "TITAN" ? (
                                                    <span className="text-caption font-bold bg-warning/10 text-warning px-1.5 py-0.5 rounded border border-warning/20 ">TITAN</span>
                                                ) : (
                                                    <span className="text-caption font-bold bg-success/10 text-success px-1.5 py-0.5 rounded border border-success/20 ">GROUPE QUÊTE</span>
                                                )}
                                            </div>
                                        </div>
                                        <Button variant="ghost" size="sm" onClick={() => setStep(1)} className="h-9 px-4 rounded-lg text-xs font-bold text-muted-foreground hover:text-foreground bg-surface hover:bg-surface shrink-0 relative z-10">
                                            RETOUR
                                        </Button>
                                    </div>
                                )}

                                {/* Résumé multi-donjons : succès / date / note par donjon */}
                                {multiDungeons && multiDungeons.length >= 2 && (
                                    <div className="space-y-2">
                                        {multiDungeons.map((s) => (
                                            <div key={s.dungeon.id} className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-3 p-3 rounded-lg bg-surface/40 border border-border">
                                                <span className="text-xs font-bold text-foreground truncate">{s.dungeon.name}</span>
                                                <span className="text-caption text-muted-foreground">
                                                    {s.achievements.length > 0 ? `${s.achievements.length} succès` : "sans succès"}
                                                    {s.targetDate ? ` · ${new Date(s.targetDate).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}` : ""}
                                                    {(s.memberProfileIds?.length ?? 0) > 0 ? ` · ${s.memberProfileIds.length} membre${s.memberProfileIds.length > 1 ? "s" : ""}` : ""}
                                                </span>
                                                {s.message && <span className="text-caption text-muted-foreground truncate">· {s.message}</span>}
                                            </div>
                                        ))}
                                    </div>
                                )}

                                {/* Dynamic Fields depending on Mode */}
                                {!multiDungeons && mode === "DONJON" && selectedDungeon?.achievements.length ? (
                                    <div className="space-y-3">
                                        <p className="text-caption font-bold text-muted-foreground ml-1">Succès visés (optionnel)</p>
                                        <div className="grid grid-cols-2 gap-2">
                                            {selectedDungeon.achievements.map((a) => {
                                                const selected = selectedAchievements.includes(a.id);
                                                return (
                                                    <button
                                                        key={a.id}
                                                        onClick={() => toggleAchievement(a.id)}
                                                        className={`flex items-center gap-3 px-3 py-2.5 rounded-lg border text-caption font-bold transition-all ${selected
                                                            ? "border-warning/40 bg-warning/10 text-warning"
                                                            : "border-border bg-surface/50 hover:bg-elevated text-muted-foreground hover:text-foreground"
                                                            }`}
                                                    >
                                                        <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border ${selected ? "bg-warning/20 border-warning/20" : "bg-background border-border"}`}>
                                                            <AchievementIcon iconUrl={a.challenge.iconUrl} slug={a.challenge.slug ?? null} size={20} />
                                                        </div>
                                                        <span className="flex-1 text-left truncate">{a.challenge.name}</span>
                                                        {selected && <CheckCircle2 className="w-3.5 h-3.5 text-warning" />}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                ) : mode === "QUETE" && (
                                    <div className="space-y-3">
                                        <p className="text-caption font-bold text-muted-foreground ml-1">Lien vers un Tutoriel (Optionnel)</p>
                                        <div className="relative group">
                                            <Map className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground group-focus-within:text-success transition-colors" />
                                            <input
                                                type="url"
                                                value={questUrl}
                                                onChange={(e) => setQuestUrl(e.target.value)}
                                                placeholder="Ex: https://www.dofuspourlesnoobs.com/..."
                                                className="w-full bg-surface/60 hover:bg-surface/80 border border-border focus:border-success/50 rounded-lg pl-11 pr-4 py-4 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-success/10 transition-all placeholder:text-muted-foreground "
                                            />
                                        </div>
                                    </div>
                                )}

                                {/* Optional linked quest for DONJON mode */}
                                {mode === "DONJON" && (
                                    <div className="space-y-2">
                                        <button
                                            type="button"
                                            onClick={() => { setShowLinkedQuest(v => !v); setLinkedQuest(null); setLinkedQuestSearch(""); }}
                                            className="flex items-center gap-2 text-xs font-bold text-muted-foreground hover:text-info transition-colors"
                                        >
                                            <Map className="w-3.5 h-3.5" />
                                            {showLinkedQuest ? "▼ Masquer la quête liée" : "▶ Associer une quête (optionnel)"}
                                        </button>
                                        {showLinkedQuest && (
                                            <div className="bg-surface/60 border border-border/60 rounded-lg p-3 space-y-2">
                                                {linkedQuest ? (
                                                    <div className="flex items-center justify-between bg-info/10 border border-info/20 rounded-lg px-3 py-2">
                                                        <span className="text-sm text-info font-medium flex items-center gap-2">
                                                            <Map className="w-3.5 h-3.5" />
                                                            {linkedQuest.name}
                                                        </span>
                                                        <button onClick={() => setLinkedQuest(null)} className="text-muted-foreground hover:text-danger text-xs">✕</button>
                                                    </div>
                                                ) : (
                                                    <>
                                                        <input
                                                            type="text"
                                                            value={linkedQuestSearch}
                                                            onChange={e => setLinkedQuestSearch(e.target.value)}
                                                            placeholder="Rechercher une quête..."
                                                            className="w-full bg-surface/60 hover:bg-surface/80 border border-border focus:border-info/50 rounded-lg px-4 py-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-info/10 transition-all placeholder:text-muted-foreground "
                                                        />
                                                        {isSearchingLinkedQuest && <p className="text-xs text-muted-foreground">Recherche...</p>}
                                                        {linkedQuestResults.length > 0 && (
                                                            <div className="space-y-1 max-h-32 overflow-y-auto">
                                                                {linkedQuestResults.map(q => (
                                                                    <button key={q.id} type="button"
                                                                        onClick={() => { setLinkedQuest({ id: q.id, name: q.name?.fr || "" }); setLinkedQuestResults([]); setLinkedQuestSearch(""); }}
                                                                        className="w-full text-left px-3 py-1.5 rounded-lg bg-elevated hover:bg-muted text-sm text-foreground transition-colors"
                                                                    >
                                                                        {q.name?.fr}
                                                                        {q.levelMin && <span className="text-xs text-muted-foreground ml-2">Niv. {q.levelMin}</span>}
                                                                        <QuestSourceChip isLocal={q.isLocal} />
                                                                    </button>
                                                                ))}
                                                            </div>
                                                        )}
                                                    </>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                )}

                                {/* Date & Membres */}
                                <div className={`grid gap-6 ${multiDungeons ? "grid-cols-1" : "grid-cols-1 sm:grid-cols-2"}`}>
                                    {!multiDungeons && (
                                        <div className="space-y-3">
                                            <p className="text-caption font-bold text-muted-foreground ml-1">Date & Heure prévue <span className="normal-case font-medium">(optionnel)</span></p>
                                            <DateTimePicker
                                                value={targetDate}
                                                onChange={setTargetDate}
                                                minDate={new Date()}
                                                placeholder="Choisir date & heure"
                                                timeOptional={mode !== "TITAN"}
                                                allowedDaysOfWeek={mode === "TITAN" ? titanSchedule?.days : undefined}
                                                hourRange={mode === "TITAN" ? titanSchedule?.hourRange : undefined}
                                            />
                                            {mode === "TITAN" && titanSchedule?.days && (
                                                <p className="text-caption text-muted-foreground ml-1">📅 Jours & horaires calqués sur la disponibilité du titan.</p>
                                            )}
                                            {!targetDate && mode !== "TITAN" && (
                                                <p className="text-caption text-muted-foreground ml-1">Sans date, le groupe se cale une fois complet. Tu pourras en ajouter une plus tard.</p>
                                            )}
                                        </div>
                                    )}
                                        <div className="space-y-3">
                                        <p className="text-caption font-bold text-muted-foreground ml-1">Taille du groupe</p>
                                        {mode === "TITAN" ? (
                                            <div className="flex items-center gap-2 bg-surface border border-warning/30 rounded-lg px-4 h-[52px]">
                                                <span className="text-lg font-bold text-warning">{selectedTitan?.maxMembers ?? 4}</span>
                                                <span className="text-caption font-bold text-muted-foreground">membre{(selectedTitan?.maxMembers ?? 4) > 1 ? "s" : ""} (taille fixe)</span>
                                            </div>
                                        ) : (
                                            <div className="flex bg-surface border border-border rounded-lg p-1 h-[52px] items-center">
                                                {[2, 3, 4, 5, 6, 7, 8].map((n) => (
                                                    <button
                                                        key={n}
                                                        onClick={() => setMaxMembers(n)}
                                                        className={`flex-1 flex justify-center items-center h-full text-xs font-bold transition-all rounded-lg ${maxMembers === n ? "bg-elevated text-foreground border border-border " : "text-muted-foreground hover:text-muted-foreground hover:bg-surface"}`}
                                                    >
                                                        {n}
                                                    </button>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                </div>

                                {/* Ma classe (créateur) — indépendante des classes recherchées */}
                                <CreatorClassSelector
                                    guildId={guildId}
                                    value={creatorClass}
                                    onChange={setCreatorClass}
                                    label="Ma classe pour ce groupe"
                                    description="Ton personnage principal et tes mules du profil SigilOS. Une classe que tu ne possèdes pas ne peut pas être choisie."
                                />

                                {multiDungeons && multiDungeons.length >= 2 ? (
                                    <p className="m-0 rounded-lg border border-border bg-surface/50 px-3 py-2 text-caption text-muted-foreground">
                                        Membres à inscrire : choisis-les par donjon dans « MODIFIER » (un même membre peut être inscrit à plusieurs donjons).
                                    </p>
                                ) : (
                                    <MemberMultiPicker
                                        loadMembers={async () => {
                                            const res = await getDjGuildMembersForClose(guildId);
                                            if (!res.success || !res.data) {
                                                return { success: false, error: res.error || "Impossible de charger les membres." };
                                            }
                                            return {
                                                success: true,
                                                data: res.data.map((member) => ({
                                                    id: member.id,
                                                    name: member.name,
                                                    image: member.image,
                                                    classes: member.classes,
                                                })),
                                            };
                                        }}
                                        selectedIds={presetMemberProfileIds}
                                        onChange={(ids, classes) => {
                                            setPresetMemberProfileIds(ids);
                                            setPresetMemberClasses(classes);
                                        }}
                                        title="Inscrire des membres à la création"
                                        hint="Optionnel — ils seront inscrits au groupe dès la publication (file d'attente si le groupe est complet)."
                                    />
                                )}

                                {/* Classes Requises */}
                                <div className="space-y-3">
                                    <div className="flex items-center justify-between ml-1">
                                        <p className="text-caption font-bold text-muted-foreground ">Besoin spécifique (Options)</p>
                                        <span className="text-caption font-bold text-muted-foreground whitespace-nowrap bg-surface px-3 py-0.5 rounded border border-border">{requiredClasses.length} sél.</span>
                                    </div>
                                    <div className="grid grid-cols-5 sm:grid-cols-8 gap-2 p-4 rounded-lg bg-surface/40 border border-border">
                                        {DOFUS_CLASSES.map((c) => {
                                            const isSelected = requiredClasses.includes(c.name);
                                            return (
                                                <button
                                                    key={c.id}
                                                    title={c.name}
                                                    onClick={() => toggleClass(c.name)}
                                                    className={`aspect-square rounded-lg flex items-center justify-center transition-colors border group/class ${isSelected
                                                        ? "border-warning/50 bg-warning/10"
                                                        : "border-transparent opacity-30 hover:opacity-100 hover:bg-elevated hover:border-border"}`}
                                                >
                                                    <img src={c.icon} alt={c.name} className="w-9 h-9 object-contain" onError={(e) => e.currentTarget.style.display = 'none'} />
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>

                                {!multiDungeons && (
                                    <DatePollFields
                                        idPrefix="dj-datepoll"
                                        value={datePollDraft}
                                        onChange={setDatePollDraft}
                                    />
                                )}

                                {/* Message */}
                                {!multiDungeons && (
                                <div className="space-y-3">
                                    <div className="flex items-center justify-between ml-1">
                                        <p className="text-caption font-bold text-muted-foreground ">Note pour la guilde</p>
                                        <span className="text-[11px] font-mono text-muted-foreground">{message.length}/200</span>
                                    </div>
                                    <textarea
                                        value={message}
                                        maxLength={200}
                                        onChange={(e) => setMessage(e.target.value.slice(0, 200))}
                                        rows={3}
                                        placeholder="Ex: On cherche un tank pour clean les succès du premier coup..."
                                        className="w-full bg-surface/60 hover:bg-surface/80 border border-border focus:border-warning/50 focus:ring-2 focus:ring-warning/10 rounded-lg px-5 py-4 text-sm text-foreground focus:outline-none transition-all resize-none placeholder:text-muted-foreground"
                                    />
                                </div>
                                )}

                                {/* Footer Action - Details Step */}
                                <div className="pt-8 border-t border-border mt-4">
                                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full">
                                        <Button
                                            variant="ghost"
                                            onClick={() => setStep(1)}
                                            className="h-12 px-8 rounded-lg text-caption font-bold text-muted-foreground hover:text-foreground transition-all border border-border hover:bg-surface order-2 sm:order-1"
                                        >
                                            Retour
                                        </Button>
                                        <Button
                                            className="order-1 h-12 flex-1 overflow-hidden rounded-lg bg-accent px-10 text-caption font-bold text-accent-foreground transition-all hover:bg-accent/90 active:scale-95 sm:order-2"
                                            onClick={() => setStep(3)}
                                            disabled={isPending || !!blockReason}
                                        >
                                            <div className="relative z-10 flex items-center justify-center gap-3">
                                                {isPending ? (
                                                    <div className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
                                                ) : (
                                                    <ChevronRight className="w-4 h-4" />
                                                )}
                                                {isPending ? "PUBLICATION..." : "SUIVANT"}
                                            </div>
                                        </Button>
                                    </div>
                                    {blockReason && (
                                        <p className="text-caption font-bold text-warning/90 text-center mt-3 flex items-center justify-center gap-1.5">
                                            <AlertTriangle className="w-3 h-3 shrink-0" /> {blockReason}
                                        </p>
                                    )}
                                </div>
                            </div>
                        )}

                        {step === 3 && (
                            <div className="space-y-6">
                                <div className="text-center space-y-3 mb-8">
                                    <div className="w-16 h-16 rounded-lg bg-info/10 border border-info/20 flex items-center justify-center mx-auto ">
                                        <Hash className="w-8 h-8 text-info" />
                                    </div>
                                    <h3 className="text-xl font-bold text-foreground">Configuration Discord</h3>
                                    <p className="text-sm text-muted-foreground max-w-xs mx-auto font-medium">Voulez-vous notifier la guilde de cette session sur Discord ?</p>
                                </div>

                                <div className={`p-6 rounded-lg border transition-all duration-300 ${isDiscordPublished ? 'bg-info/10 border-info/30' : 'bg-surface/50 border-border'}`}>
                                    <div className="flex items-center justify-between">
                                        <div className="flex flex-col">
                                            <span className={`text-sm font-bold ${isDiscordPublished ? 'text-info' : 'text-foreground'}`}>Synchro Automatique</span>
                                            {isDiscordPublished ? (
                                                <div className="mt-1 flex items-center gap-1">
                                                    <Hash className="w-3 h-3 text-info/70" />
                                                    <span className="text-caption text-info/70 font-bold ">Sera posté dans #{targetChannelName}</span>
                                                </div>
                                            ) : (
                                                <span className="text-caption text-muted-foreground font-bold mt-1">Désactivé</span>
                                            )}
                                        </div>
                                        <Switch
                                            checked={isDiscordPublished && isDiscordConfigured}
                                            onCheckedChange={setIsDiscordPublished}
                                            disabled={!isDiscordConfigured}
                                            className="data-[state=checked]:bg-info scale-125 origin-right"
                                        />
                                    </div>

                                    {!isDiscordConfigured && (
                                        <div className="mt-4 p-3 rounded-lg bg-warning/10 border border-warning/20 flex items-center gap-3">
                                            <AlertTriangle className="w-4 h-4 text-warning shrink-0" />
                                            <p className="text-caption text-warning/70 font-bold ">
                                                Discord non configuré pour ce module. Contactez un admin.
                                            </p>
                                        </div>
                                    )}

                                    {isDiscordPublished && (
                                        <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} className="mt-8 pt-6 border-t border-warning/20 space-y-3">
                                            {/* ⚠️ Ce bloc n'était rendu que si `discordRoles.length > 0` : un échec de
                                                chargement (ou une whitelist de ping vide) faisait donc **disparaître**
                                                l'étape « ping d'un rôle » sans un mot (constat du 17/10/2026).
                                                Ici, chaque état se dit : chargement · erreur · whitelist vide · prêt. */}
                                            {isLoadingRoles && (
                                                <p className="text-caption font-bold text-muted-foreground ml-1 animate-pulse">
                                                    Chargement des rôles Discord…
                                                </p>
                                            )}

                                            {!isLoadingRoles && rolesError && (
                                                <div className="flex items-start gap-2.5 px-3 py-2.5 rounded-lg bg-danger/8 border border-danger/20">
                                                    <AlertTriangle className="h-3.5 w-3.5 text-danger shrink-0 mt-0.5" />
                                                    <p className="text-caption text-danger/90 font-medium leading-relaxed">
                                                        {rolesError}{" "}
                                                        <button
                                                            type="button"
                                                            onClick={() => setRolesReloadKey((key) => key + 1)}
                                                            className="font-bold underline underline-offset-2 hover:text-danger"
                                                        >
                                                            Réessayer
                                                        </button>
                                                    </p>
                                                </div>
                                            )}

                                            {!isLoadingRoles && !rolesError && discordRoles.length === 0 && (
                                                <div className="flex items-start gap-2.5 px-3 py-2.5 rounded-lg bg-warning/8 border border-warning/20">
                                                    <AlertTriangle className="h-3.5 w-3.5 text-warning shrink-0 mt-0.5" />
                                                    <p className="text-caption text-warning/80 font-medium leading-relaxed">
                                                        <span className="font-bold text-warning">Aucun rôle autorisé au ping.</span>{" "}
                                                        Un administrateur doit en autoriser à l&apos;étape « Rôles de Ping Autorisés » des{" "}
                                                        <Link
                                                            href={`/dashboard/${guildId}/admin/settings`}
                                                            className="font-bold underline underline-offset-2 hover:text-warning"
                                                        >
                                                            réglages Donjons &amp; Quêtes
                                                        </Link>{" "}
                                                        — sans cela, aucun rôle n&apos;est proposé ici.
                                                    </p>
                                                </div>
                                            )}

                                            {!isLoadingRoles && !rolesError && discordRoles.length > 0 && (
                                            <>
                                            <div className="flex items-start gap-2.5 px-3 py-2.5 rounded-lg bg-warning/8 border border-warning/20">
                                                <AlertTriangle className="h-3.5 w-3.5 text-warning shrink-0 mt-0.5" />
                                                <p className="text-caption text-warning/80 font-medium leading-relaxed">
                                                    <span className="font-bold text-warning">Aucun ping par défaut.</span> Sans sélection, personne ne sera notifié. Pinge un rôle pour que ton post soit visible.
                                                </p>
                                            </div>
                                            <span className="text-caption font-bold text-warning/70 ml-1">Mentionner un rôle (Ping)</span>
                                            <Popover open={roleOpen} onOpenChange={setRoleOpen}>
                                                <PopoverTrigger asChild>
                                                    <Button
                                                        variant="outline"
                                                        role="combobox"
                                                        aria-expanded={roleOpen}
                                                        className="h-14 bg-background/50 border-border text-sm font-bold rounded-lg justify-between group/role w-full hover:bg-background px-4"
                                                    >
                                                        <div className="flex items-center gap-3 truncate">
                                                            {mentionRoleIds.length > 0 ? (
                                                    <div className="flex items-center gap-1.5 flex-wrap">
                                                        {mentionRoleIds.slice(0, 3).map(id => {
                                                                        const role = discordRoles.find(r => r.id === id);
                                                                        if (!role) return null;
                                                                        const roleColor = role.color === "#000000" ? "#9ca3af" : role.color;
                                                                        return (
                                                                            <div 
                                                                                key={id} 
                                                                                className="flex items-center gap-1.5 px-2 py-0.5 rounded-lg border transition-all"
                                                                                style={{ 
                                                                                    backgroundColor: `${roleColor}15`, 
                                                                                    borderColor: `${roleColor}40`,
                                                                                    color: roleColor 
                                                                                }}
                                                                            >
                                                                                <div 
                                                                                    className="w-1.5 h-1.5 rounded-full shrink-0 " 
                                                                                    style={{ backgroundColor: roleColor }} 
                                                                                />
                                                                                <span className="text-caption font-bold truncate max-w-[80px]">{role.name}</span>
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={(e) => {
                                                                                        e.stopPropagation();
                                                                                        setMentionRoleIds(prev => prev.filter(rid => rid !== id));
                                                                                    }}
                                                                                    className="ml-0.5 hover:bg-elevated rounded-full p-0.5 transition-colors"
                                                                                >
                                                                                    <X className="h-2.5 w-2.5" />
                                                                                </button>
                                                                            </div>
                                                                        );
                                                        })}
                                                        {mentionRoleIds.length > 3 && (
                                                            <span className="text-caption font-bold text-muted-foreground px-1.5">
                                                                +{mentionRoleIds.length - 3} rôles
                                                            </span>
                                                        )}
                                                    </div>
                                                ) : (
                                                                <span className="text-muted-foreground italic">Aucun ping (recommandé si petit besoin)</span>
                                                            )}
                                                        </div>
                                                        <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                                                    </Button>
                                                </PopoverTrigger>
                                                <PopoverContent {...DA_DASHBOARD_SCOPE} className="da-portal w-[var(--radix-popover-trigger-width)] overflow-hidden rounded-lg border border-border bg-surface p-0" align="center" sideOffset={8}>
                                                    <Command className="bg-transparent text-foreground">
                                                        <CommandInput placeholder="Rechercher un rôle..." className="h-12 border-none focus:ring-0 text-sm" />
                                                        <CommandList className="max-h-[320px] premium-scrollbar p-2">
                                                            <CommandEmpty>Aucun rôle.</CommandEmpty>
                                                            <CommandGroup>
                                                                <CommandItem
                                                                    onSelect={() => {
                                                                        setMentionRoleIds([]);
                                                                    }}
                                                                    className="text-muted-foreground italic focus:bg-surface cursor-pointer text-xs py-3 px-3 rounded-lg flex items-center justify-between group"
                                                                >
                                                                    <span className="font-bold ">Aucun ping</span>
                                                                    {mentionRoleIds.length === 0 && <Check className="h-4 w-4 text-muted-foreground" />}
                                                                </CommandItem>
                                                                {discordRoles.map((role) => (
                                                                    <CommandItem
                                                                        key={role.id}
                                                                        onSelect={() => {
                                                                            setMentionRoleIds(prev => 
                                                                                prev.includes(role.id) 
                                                                                    ? prev.filter(id => id !== role.id) 
                                                                                    : [...prev, role.id]
                                                                            );
                                                                        }}
                                                                        className="text-foreground focus:bg-surface cursor-pointer text-xs py-3 px-3 rounded-lg flex items-center justify-between group mt-1"
                                                                    >
                                                                        <div className="flex items-center gap-3 flex-1 truncate font-bold ">
                                                                            <div 
                                                                                className="w-2.5 h-2.5 rounded-full shrink-0 " 
                                                                                style={{ 
                                                                                    backgroundColor: role.color === "#000000" ? "#9ca3af" : role.color,
                                                                                    color: role.color === "#000000" ? "#9ca3af" : role.color
                                                                                }} 
                                                                            />
                                                                            <span className="truncate group-hover:translate-x-1 transition-transform">{role.name}</span>
                                                                        </div>
                                                                        {mentionRoleIds.includes(role.id) && <Check className="h-4 w-4 text-info shrink-0" />}
                                                                    </CommandItem>
                                                                ))}
                                                            </CommandGroup>
                                                        </CommandList>
                                                    </Command>
                                                </PopoverContent>
                                            </Popover>
                                            <PingEstimate guildId={guildId} roleIds={mentionRoleIds} className="ml-1" />
                                            </>
                                            )}
                                        </motion.div>
                                    )}
                                </div>

                                <div className="pt-8 border-t border-border mt-4">
                                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full">
                                        <Button
                                            variant="ghost"
                                            onClick={() => setStep(2)}
                                            className="h-12 px-8 rounded-lg text-caption font-bold text-muted-foreground hover:text-foreground transition-all border border-border hover:bg-surface order-2 sm:order-1"
                                        >
                                            Retour
                                        </Button>
                                        <Button
                                            className="order-1 h-12 flex-1 overflow-hidden rounded-lg bg-accent px-10 text-caption font-bold text-accent-foreground transition-all hover:bg-accent/90 active:scale-95 sm:order-2"
                                            onClick={handleSubmit}
                                            disabled={isPending || !!blockReason}
                                        >
                                            <div className="relative z-10 flex items-center justify-center gap-3">
                                                {isPending ? (
                                                    <div className="w-4 h-4 border-2 border-border/20 border-t-current rounded-full animate-spin" />
                                                ) : (
                                                    <CheckCircle2 className="w-4 h-4" />
                                                )}
                                                {isPending ? "PUBLICATION..." : "CONFIRMER & LANCER"}
                                            </div>
                                        </Button>
                                    </div>
                                    {blockReason && (
                                        <p className="text-caption font-bold text-warning/90 text-center mt-3 flex items-center justify-center gap-1.5">
                                            <AlertTriangle className="w-3 h-3 shrink-0" /> {blockReason}
                                        </p>
                                    )}
                                </div>
                            </div>
                        )}
                </div>
            </DialogContent>
            </Dialog>

            {/* Modale multi-donjons (SIBLING du Dialog parent — évite l'imbrication
                de Dialog Radix qui provoquait une couche/largeur résiduelle) */}
            <DjMultiDungeonModal
                isOpen={isMultiOpen}
                guildId={guildId}
                initial={multiDungeons ?? undefined}
                onClose={() => setIsMultiOpen(false)}
                onConfirm={(selections) => {
                    setMultiDungeons(selections.map((s) => ({ ...s, datePoll: s.datePoll ?? createEmptyDatePollDraft() })));
                    setIsMultiOpen(false);
                    if (step < 2) setStep(2);
                }}
            />
        </>
    );
}
