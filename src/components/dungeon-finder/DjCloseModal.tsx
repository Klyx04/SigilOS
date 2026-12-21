"use client";

import { useState, useTransition, useEffect, useRef, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { CheckCircle2, Circle, Trophy, X, Loader2, Star, ShieldCheck, UserPlus, Search, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { closeDjPostWithContributions, closeDjPost, closeDjDungeon, getDjGuildMembersForClose } from "@/server/actions/dungeon-finder-actions";
import { toast } from "sonner";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import type { DjPostWithDetails } from "@/server/actions/dungeon-finder-actions";
import { AchievementIcon } from "@/components/ui/achievement-icon";
import { getMultiDungeons, isDjDungeonClosed } from "@/lib/dungeon-finder-utils";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";

interface DjCloseModalProps {
    isOpen: boolean;
    post: DjPostWithDetails;
    guildId: string;
    onClose: () => void;
    onClosed: () => void;
    /** #138 — vrai pour une clôture admin (pas de points de contribution, mais succès possibles). */
    adminMode?: boolean;
    /**
     * Clôture **unitaire** : index du donjon visé dans un post multi (demande du 23/10/2026).
     * `null`/absent = clôture du groupe entier (comportement historique).
     */
    dungeonIndex?: number | null;
}

type GuildMember = { id: string; name: string; image: string | null };

/** Mirror of server-side getContributionPoints */
function getPointsFromLevel(level?: number | null): number {
    if (!level) return 1;
    if (level >= 200) return 4;
    if (level >= 150) return 3;
    if (level >= 100) return 2;
    return 1;
}

export function DjCloseModal({ isOpen, post, guildId, onClose, onClosed, adminMode = false, dungeonIndex = null }: DjCloseModalProps) {
    const [isPending, startTransition] = useTransition();
    // #option-b — Motif obligatoire quand un admin ferme le post d'un autre membre.
    const [reason, setReason] = useState("");

    // ── Participants qui se sont inscrits formellement ──────────────────────
    const acceptedParticipants = post.participants.filter(
        (p) =>
            p.status === "ACCEPTED" &&
            p.profile.id !== post.profileId &&
            // Clôture unitaire : ne proposer que les inscrits de CE donjon.
            (dungeonIndex === null || p.dungeonIndex === dungeonIndex || p.dungeonIndex == null)
    );

    // IDs validés (cochés) : tous les inscrits par défaut
    const [validated, setValidated] = useState<Set<string>>(
        new Set(acceptedParticipants.map((p) => p.profile.id))
    );

    // ── #138 Succès concernés par ce post (simple OU multi-donjons) ──────────
    const successItems = useMemo(() => {
        const items: { dungeonId: string; achievementId: string; dungeonName: string; label: string }[] = [];
        // `getMultiDungeons` et non `Array.isArray` : l'enveloppe `{ _items }` (écrite par les
        // rappels d'inactivité comme par les ids de messages) n'est pas un tableau — la liste
        // des succès sortait alors **vide** (constat du 16/10/2026, même piège que les icônes).
        const multiEntries = getMultiDungeons(post.dungeonsJson);
        if (multiEntries.length > 0) {
            multiEntries.forEach((d, index) => {
                // Clôture unitaire : seuls les succès DU donjon visé sont proposés.
                if (dungeonIndex !== null && index !== dungeonIndex) return;
                const names = new Map((d.achievements ?? []).map((a) => [a.id, a.name]));
                for (const aid of d.wantedAchievementIds ?? []) {
                    items.push({ dungeonId: d.dungeonId, achievementId: aid, dungeonName: d.name, label: names.get(aid) ?? "Succès" });
                }
            });
        } else if ((post.wantedAchievementIds?.length ?? 0) > 0 && post.dungeon) {
            const names = new Map((post.dungeon.achievements ?? []).map((a) => [a.id, a.challenge.name]));
            for (const aid of post.wantedAchievementIds) {
                items.push({ dungeonId: post.dungeon.id, achievementId: aid, dungeonName: post.dungeon.name, label: names.get(aid) ?? "Succès" });
            }
        }
        return items;
    }, [post, dungeonIndex]);

    // Succès validés « Oui » par le créateur/admin (défaut : Non — fail-closed, on n'écrit rien sans confirmation).
    const [validatedSuccesses, setValidatedSuccesses] = useState<Set<string>>(new Set());

    function toggleSuccess(achievementId: string) {
        setValidatedSuccesses((prev) => {
            const next = new Set(prev);
            if (next.has(achievementId)) next.delete(achievementId);
            else next.add(achievementId);
            return next;
        });
    }

    // ── Membres supplémentaires (hors-post) ─────────────────────────────────
    const [allMembers, setAllMembers] = useState<GuildMember[]>([]);
    const [extraMembers, setExtraMembers] = useState<GuildMember[]>([]);
    const [search, setSearch] = useState("");
    const [dropdownOpen, setDropdownOpen] = useState(false);
    const [loadingMembers, setLoadingMembers] = useState(false);
    const searchRef = useRef<HTMLInputElement>(null);
    const dropdownRef = useRef<HTMLDivElement>(null);

    // Ferme la dropdown si on clique en dehors
    useEffect(() => {
        if (!dropdownOpen) return;
        function handler(e: MouseEvent) {
            if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
                setDropdownOpen(false);
                setSearch("");
            }
        }
        document.addEventListener("mousedown", handler);
        return () => document.removeEventListener("mousedown", handler);
    }, [dropdownOpen]);

    // Charge la liste des membres quand la modale s'ouvre
    useEffect(() => {
        if (!isOpen || allMembers.length > 0) return;
        setLoadingMembers(true);
        getDjGuildMembersForClose(guildId).then((res) => {
            if (res.success && res.data) setAllMembers(res.data);
            setLoadingMembers(false);
        });
    }, [isOpen, guildId, allMembers.length]);

    // Reset du motif à chaque ouverture.
    useEffect(() => {
        if (isOpen) setReason("");
    }, [isOpen]);

    function toggle(profileId: string) {
        setValidated((prev) => {
            const next = new Set(prev);
            if (next.has(profileId)) next.delete(profileId);
            else next.add(profileId);
            return next;
        });
    }

    // IDs déjà dans la liste (formels + extra) pour éviter les doublons dans la dropdown
    const alreadyListedIds = new Set([
        post.profileId,
        ...acceptedParticipants.map((p) => p.profile.id),
        ...extraMembers.map((m) => m.id),
    ]);

    const filteredSuggestions = allMembers.filter(
        (m) => !alreadyListedIds.has(m.id) && m.name.toLowerCase().includes(search.toLowerCase())
    );

    function addExtra(member: GuildMember) {
        setExtraMembers((prev) => [...prev, member]);
        setValidated((prev) => new Set([...prev, member.id]));
        setSearch("");
        setDropdownOpen(false);
    }

    function removeExtra(id: string) {
        setExtraMembers((prev) => prev.filter((m) => m.id !== id));
        setValidated((prev) => {
            const next = new Set(prev);
            next.delete(id);
            return next;
        });
    }

    // ── Points & clôture ────────────────────────────────────────────────────
    // Clôture unitaire : le niveau qui compte est celui du donjon visé.
    const singleEntry = dungeonIndex !== null ? getMultiDungeons(post.dungeonsJson)[dungeonIndex] ?? null : null;
    // Un post Titan n'a pas de donjon : son niveau porte les mêmes paliers de points.
    const dungeonLevel = singleEntry?.level ?? post.dungeon?.level ?? (post.mode === "TITAN" ? post.titan?.level : null) ?? null;
    const pts = getPointsFromLevel(dungeonLevel);

    function handleConfirm() {
        startTransition(async () => {
            // #138 — Succès cochés « Oui » uniquement (fail-closed par défaut).
            const successValidations = successItems
                .filter((s) => validatedSuccesses.has(s.achievementId))
                .map((s) => ({ dungeonId: s.dungeonId, achievementId: s.achievementId }));

            const res = dungeonIndex !== null
                // Clôture UNITAIRE : un seul donjon (points + succès de ce donjon, suppression
                // de SON message Discord — les autres messages restent en place).
                ? await closeDjDungeon(guildId, post.id, dungeonIndex, Array.from(validated), successValidations)
                : adminMode
                    ? await closeDjPost(guildId, post.id, successValidations, Array.from(validated), reason.trim())
                    : await closeDjPostWithContributions(guildId, post.id, Array.from(validated), successValidations);

            if (res.success) {
                const count = validated.size;
                const successCount = successValidations.length;
                const successMsg = successCount > 0
                    ? ` 🏆 ${successCount} succès validé${successCount > 1 ? "s" : ""} pour le groupe.`
                    : "";
                if (dungeonIndex !== null) {
                    const remaining = (res as { data?: { remaining?: number } }).data?.remaining;
                    toast.success(
                        `Donjon clôturé.${remaining !== undefined
                            ? ` ${remaining} donjon${remaining > 1 ? "s" : ""} encore ouvert${remaining > 1 ? "s" : ""}.`
                            : ""}${successMsg}`
                    );
                } else if (adminMode) {
                    toast.success(`Post fermé.${successMsg}`);
                } else {
                    const awarded = (res as any).data?.pointsAwarded ?? pts;
                    toast.success(
                        `Groupe clôturé ! ${count} membre${count > 1 ? "s ont" : " a"} reçu +${awarded} point${awarded > 1 ? "s" : ""} de contribution.${successMsg}`
                    );
                }
                onClosed();
                onClose();
            } else {
                toast.error(res.error);
            }
        });
    }

    const title = singleEntry?.name ?? (post.mode === "DONJON" ? post.dungeon?.name : post.mode === "DEFI" ? (post.defiName || "Défi") : post.mode === "TITAN" ? (post.titanName || "Titan") : post.questName);
    const validatedCount = validated.size;
    const totalListCount = acceptedParticipants.length + extraMembers.length;

    return (
        <AnimatePresence>
            {isOpen && (
                <motion.div
                    {...DA_DASHBOARD_SCOPE}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="da-portal fixed inset-0 z-[130] flex items-center justify-center p-4"
                    onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
                >
                    {/* Backdrop */}
                    <div className="da-modal-scrim absolute inset-0" />

                    <motion.div
                        initial={{ opacity: 0, scale: 0.97, y: 8 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.97, y: 8 }}
                        transition={{ duration: 0.16 }}
                        className="da-modal relative w-[min(28rem,calc(100vw-2rem))] max-h-[90dvh]"
                    >
                        {/* Header */}
                        <div className="da-modal-head">
                            <div className="flex items-start justify-between gap-3">
                                <div className="flex items-center gap-3">
                                    <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-border bg-background">
                                        <ShieldCheck className="w-5 h-5 text-info" />
                                    </div>
                                    <div>
                                        <h2 className="da-modal-title text-foreground">Clôturer le groupe</h2>
                                        <p className="da-modal-sub mt-0.5 truncate max-w-[240px] normal-case">{title}</p>
                                    </div>
                                </div>
                                <button onClick={onClose} aria-label="Fermer" className="mt-0.5 text-muted-foreground transition-colors hover:text-foreground">
                                    <X className="w-4 h-4" />
                                </button>
                            </div>
                        </div>

                        {/* Body */}
                        <div className="da-modal-body space-y-5">
                            {/* Info banner */}
                            <div className="flex items-start gap-2.5 bg-info/8 border border-info/20 rounded-lg px-3.5 py-3">
                                <Trophy className="w-4 h-4 text-info mt-0.5 shrink-0" />
                                <p className="text-xs text-foreground leading-relaxed">
                                    Valide les membres qui ont <strong className="text-foreground">réellement participé</strong> pour leur attribuer{" "}
                                    <strong className="text-info">+{pts} point{pts > 1 ? "s" : ""} de contribution</strong>.
                                    {dungeonLevel != null && (
                                        <span className="ml-1 text-muted-foreground">
                                            ({post.mode === "TITAN" ? "Titan" : "Donjon"} niveau {dungeonLevel})
                                        </span>
                                    )}
                                    {" "}<span className="text-muted-foreground">Tu ne reçois pas de point en tant que créateur.</span>
                                </p>
                            </div>

                            {/* Participants inscrits */}
                            {totalListCount > 0 && (
                                <div className="space-y-2">
                                    <p className="text-caption text-muted-foreground font-bold">
                                        Participants ({acceptedParticipants.length} inscrit{acceptedParticipants.length > 1 ? "s" : ""}{extraMembers.length > 0 ? ` + ${extraMembers.length} ajouté${extraMembers.length > 1 ? "s" : ""}` : ""})
                                    </p>

                                    {/* Inscrits formels */}
                                    {acceptedParticipants.map((p) => {
                                        const isVal = validated.has(p.profile.id);
                                        return (
                                            <button
                                                key={p.profile.id}
                                                onClick={() => toggle(p.profile.id)}
                                                className={`w-full flex items-center gap-3 p-3 rounded-lg border transition-all text-left group ${isVal
                                                    ? "bg-success/10 border-success/30 "
                                                    : "bg-surface/40 border-border hover:bg-surface/60"
                                                    }`}
                                            >
                                                <div className="w-8 h-8 rounded-full overflow-hidden bg-muted shrink-0">
                                                    {p.profile.user.image && (
                                                        <img loading="lazy" decoding="async" src={p.profile.user.image} alt="" className="w-full h-full object-cover" />
                                                    )}
                                                </div>
                                                <div className="flex-1 min-w-0">
                                                    <p className="text-sm font-bold text-foreground truncate">
                                                        {p.profile.discordNickname || p.profile.pseudoDofus || (p.profile as any).dofusPseudo || "Membre"}
                                                    </p>
                                                    <p className="text-caption text-muted-foreground">
                                                        {p.classe && <span>{p.classe} · </span>}
                                                        <span title={new Date(p.createdAt).toLocaleString("fr-FR")}>
                                                            Inscrit {format(new Date(p.createdAt), "d MMM à HH:mm", { locale: fr })}
                                                        </span>
                                                    </p>
                                                </div>
                                                {isVal && (
                                                    <span className="flex items-center gap-1 text-caption font-bold text-success bg-success/20 px-2 py-0.5 rounded-md border border-success/30 shrink-0">
                                                        <Star className="w-2.5 h-2.5" /> +{pts} pt{pts > 1 ? "s" : ""}
                                                    </span>
                                                )}
                                                {isVal
                                                    ? <CheckCircle2 className="w-5 h-5 text-success shrink-0" />
                                                    : <Circle className="w-5 h-5 text-muted-foreground shrink-0" />
                                                }
                                            </button>
                                        );
                                    })}

                                    {/* Membres ajoutés manuellement */}
                                    {extraMembers.map((m) => {
                                        const isVal = validated.has(m.id);
                                        return (
                                            <div
                                                key={m.id}
                                                className="w-full flex items-center gap-3 p-3 rounded-lg border bg-warning/10 border-warning/30"
                                            >
                                                <div className="w-8 h-8 rounded-full overflow-hidden bg-muted shrink-0">
                                                    {m.image && <img loading="lazy" decoding="async" src={m.image} alt="" className="w-full h-full object-cover" />}
                                                </div>
                                                <div className="flex-1 min-w-0">
                                                    <p className="text-sm font-bold text-foreground truncate">{m.name}</p>
                                                    <p className="text-caption text-warning/70">Ajouté manuellement</p>
                                                </div>
                                                <button
                                                    onClick={() => toggle(m.id)}
                                                    className="shrink-0"
                                                >
                                                    {isVal
                                                        ? <CheckCircle2 className="w-5 h-5 text-success" />
                                                        : <Circle className="w-5 h-5 text-muted-foreground" />
                                                    }
                                                </button>
                                                <button
                                                    onClick={() => removeExtra(m.id)}
                                                    className="text-muted-foreground hover:text-danger transition-colors shrink-0"
                                                >
                                                    <X className="w-4 h-4" />
                                                </button>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}

                            {/* Empty state quand aucun inscrit */}
                            {totalListCount === 0 && (
                                <div className="text-center py-4 text-muted-foreground">
                                    <Circle className="w-8 h-8 mx-auto mb-2 opacity-30" />
                                    <p className="text-sm">Aucun participant inscrit.</p>
                                    <p className="text-xs text-muted-foreground mt-1">Tu peux en ajouter ci-dessous.</p>
                                </div>
                            )}

                            {/* ── Ajouter un membre hors-liste ─────────────────────────────── */}
                            <div className="pt-2 border-t border-border" ref={dropdownRef}>
                                <p className="text-caption text-muted-foreground font-bold mb-2 flex items-center gap-1.5">
                                    <UserPlus className="w-3 h-3" />
                                    Ajouter un participant hors-liste
                                </p>
                                <div className="relative">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setDropdownOpen((v) => !v);
                                            setTimeout(() => searchRef.current?.focus(), 50);
                                        }}
                                        className="flex w-full items-center gap-2 rounded-lg border border-border bg-surface/60 px-3 py-2.5 text-sm text-muted-foreground transition-colors hover:border-info/40 hover:text-foreground"
                                    >
                                        <Search className="w-4 h-4 shrink-0" />
                                        <span className="flex-1 text-left truncate">
                                            {loadingMembers ? "Chargement…" : "Rechercher un membre de la guilde…"}
                                        </span>
                                        <ChevronDown className={`w-4 h-4 shrink-0 transition-transform ${dropdownOpen ? "rotate-180" : ""}`} />
                                    </button>

                                    <AnimatePresence>
                                        {dropdownOpen && (
                                            <motion.div
                                                initial={{ opacity: 0, y: -4 }}
                                                animate={{ opacity: 1, y: 0 }}
                                                exit={{ opacity: 0, y: -4 }}
                                                transition={{ duration: 0.15 }}
                                                className="absolute z-10 top-full mt-1 w-full bg-surface border border-border rounded-lg overflow-hidden"
                                            >
                                                <div className="p-2 border-b border-border">
                                                    <div className="flex items-center gap-2 px-2">
                                                        <Search className="w-3 h-3 text-muted-foreground shrink-0" />
                                                        <input
                                                            ref={searchRef}
                                                            type="text"
                                                            value={search}
                                                            onChange={(e) => setSearch(e.target.value)}
                                                            placeholder="Nom du membre…"
                                                            className="flex-1 bg-transparent py-1 text-sm text-foreground outline-none placeholder:text-muted-foreground/60"
                                                        />
                                                    </div>
                                                </div>
                                                <div className="max-h-48 overflow-y-auto">
                                                    {filteredSuggestions.length === 0 ? (
                                                        <p className="text-center text-xs text-muted-foreground py-4 italic">
                                                            {search ? "Aucun résultat" : "Tous les membres sont déjà listés"}
                                                        </p>
                                                    ) : (
                                                        filteredSuggestions.map((m) => (
                                                            <button
                                                                key={m.id}
                                                                type="button"
                                                                onClick={() => addExtra(m)}
                                                                className="w-full flex items-center gap-3 px-3 py-2.5 hover:bg-surface transition-colors text-left"
                                                            >
                                                                <div className="w-7 h-7 rounded-full overflow-hidden bg-muted shrink-0">
                                                                    {m.image && <img loading="lazy" decoding="async" src={m.image} alt="" className="w-full h-full object-cover" />}
                                                                </div>
                                                                <span className="text-sm text-foreground font-medium truncate">{m.name}</span>
                                                            </button>
                                                        ))
                                                    )}
                                                </div>
                                            </motion.div>
                                        )}
                                    </AnimatePresence>
                                </div>
                            </div>

                            {post.mode === "TITAN" && (
                                <p className="rounded-lg border border-warning/20 bg-warning/5 px-3.5 py-2.5 text-xs text-muted-foreground">
                                    <strong className="text-foreground">{title}</strong> sera marqué comme vaincu pour tous les membres validés.
                                </p>
                            )}
                            {post.mode === "DEFI" && (
                                <p className="rounded-lg border border-warning/20 bg-warning/5 px-3.5 py-2.5 text-xs text-muted-foreground">
                                    Le défi <strong className="text-foreground">{title}</strong> sera validé pour tous les membres validés.
                                </p>
                            )}

                            {/* #138 — Validation des succès (obligatoire si le post porte des succès) */}
                            {successItems.length > 0 && (
                                <div className="pt-4 border-t border-border">
                                    <div className="flex items-center justify-between gap-3 mb-2">
                                        <p className="text-caption text-muted-foreground font-bold flex items-center gap-1.5">
                                            <Trophy className="w-3.5 h-3.5 text-warning" />
                                            Succès concernés — avez-vous validé ?
                                        </p>
                                        <div className="flex items-center gap-3">
                                            <button
                                                type="button"
                                                onClick={() => setValidatedSuccesses(new Set())}
                                                className="text-caption font-bold text-muted-foreground hover:text-foreground underline underline-offset-2"
                                            >
                                                Tout Non
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setValidatedSuccesses(new Set(successItems.map((s) => s.achievementId)))}
                                                className="text-caption font-bold text-warning hover:opacity-80"
                                            >
                                                Tout Oui
                                            </button>
                                        </div>
                                    </div>
                                    <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                                        {successItems.map((s) => {
                                            const isOk = validatedSuccesses.has(s.achievementId);
                                            // Icône du succès : **la** règle du dépôt (asset local `game-data`
                                            // encodé — le « spécial » accentué —, sinon proxy DofusDB). Jamais le
                                            // champ brut, et plus jamais `Array.isArray(dungeonsJson)` : un post
                                            // portant l'enveloppe `{ _items }` (rappels / ids de messages) laissait
                                            // la liste **sans aucune icône** (constat du 16/10/2026).
                                            /* Valeurs STOCKÉES (jamais une URL déjà résolue : `AchievementIcon`
                                               applique la règle UNE fois — une URL `…/api/assets-dofus/…`
                                               re-résolue serait perdue, la règle ne reconnaît que
                                               `/game-data/…` et les URLs DofusDB). */
                                            const iconSource = (() => {
                                                if (post.dungeon) {
                                                    const ach = post.dungeon.achievements.find(a => a.id === s.achievementId);
                                                    // Le slug est le 2ᵉ candidat d'icône (asset local) :
                                                    // voir `achievementIconCandidates`.
                                                    return {
                                                        iconUrl: ach?.challenge?.iconUrl ?? null,
                                                        slug: ach?.challenge?.slug ?? null,
                                                    };
                                                }
                                                for (const d of getMultiDungeons(post.dungeonsJson)) {
                                                    const ach = (d.achievements ?? []).find((a) => a.id === s.achievementId);
                                                    if (ach?.iconUrl) return { iconUrl: ach.iconUrl, slug: ach.slug ?? null };
                                                }
                                                return { iconUrl: null, slug: null };
                                            })();
                                            return (
                                                <div key={s.achievementId} className="flex items-center gap-3 bg-surface/50 border border-border rounded-lg px-3 py-2.5">
                                                    {/* Icône du succès */}
                                                    <div className="w-8 h-8 rounded-lg bg-warning/10 border border-warning/20 shrink-0 flex items-center justify-center p-1">
                                                        <AchievementIcon {...iconSource} size={24} fallbackClassName="text-warning/60" />
                                                    </div>
                                                    <div className="flex-1 min-w-0">
                                                        <p className="text-sm font-bold text-foreground truncate">{s.label}</p>
                                                        <p className="text-caption text-muted-foreground truncate">{s.dungeonName}</p>
                                                    </div>
                                                    <div className="flex items-center gap-1.5 shrink-0">
                                                        <button
                                                            type="button"
                                                            onClick={() => toggleSuccess(s.achievementId)}
                                                            className={`px-2.5 py-1.5 rounded-lg border text-xs font-bold transition-colors ${!isOk ? "bg-danger/10 border-danger/30 text-danger" : "border-border text-muted-foreground"}`}
                                                        >
                                                            Non
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => toggleSuccess(s.achievementId)}
                                                            className={`px-2.5 py-1.5 rounded-lg border text-xs font-bold transition-colors ${isOk ? "bg-success/15 border-success/40 text-success" : "border-border text-muted-foreground"}`}
                                                        >
                                                            Oui
                                                        </button>
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                    <p className="text-caption text-muted-foreground mt-2">
                                        Les succès cochés « Oui » seront écrits pour tous les présents (participants + toi). Les succès déjà validés ne sont pas ré-écrits.
                                    </p>
                                </div>
                            )}

                            {/* Summary */}
                            {!adminMode && validatedCount > 0 && (
                                <p className="text-caption text-muted-foreground text-center">
                                    <strong className="text-foreground">{validatedCount}</strong> membre{validatedCount > 1 ? "s" : ""} recevra{validatedCount > 1 ? "ont" : ""}{" "}
                                    <strong className="text-info">+{pts} point{pts > 1 ? "s" : ""} de contribution</strong>
                                </p>
                            )}
                        </div>

                        {adminMode && (
                            <div className="px-5 pb-1">
                                <label className="text-caption font-bold text-foreground">
                                    Motif de fermeture (obligatoire)
                                </label>
                                <Textarea
                                    value={reason}
                                    onChange={(e) => setReason(e.target.value)}
                                    placeholder="Pourquoi ce post est-il fermé par la modération ? (visible dans le journal)"
                                    maxLength={500}
                                    rows={2}
                                    className="mt-2 resize-none border-border bg-background text-foreground"
                                />
                            </div>
                        )}
                        {/* Footer */}
                        <div className="da-modal-foot">
                            <Button
                                variant="ghost"
                                onClick={onClose}
                                disabled={isPending}
                                className="h-12 flex-1 border border-border bg-surface font-bold text-foreground transition-colors hover:bg-surface hover:text-foreground"
                            >
                                Annuler
                            </Button>
                            <Button
                                onClick={handleConfirm}
                                disabled={isPending || (adminMode && reason.trim().length === 0)}
                                className="h-12 flex-1 bg-accent font-bold text-accent-foreground hover:bg-accent/90 disabled:opacity-40"
                            >
                                {isPending ? (
                                    <><Loader2 className="w-5 h-5 mr-2 animate-spin" /> Clôture…</>
                                ) : (
                                    <><ShieldCheck className="w-5 h-5 mr-2" /> Confirmer</>
                                )}
                            </Button>
                        </div>
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    );
}
