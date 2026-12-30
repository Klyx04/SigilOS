"use client";

import { cn } from "@/lib/utils";
import { SONGES_BUTTON } from "@/lib/songes/ui";


import { useState, useTransition, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence } from "framer-motion";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";
import {
    CheckCircle2,
    Circle,
    X,
    Loader2,
    Star,
    Sparkles,
    UserPlus,
    Search,
    ChevronDown,
    Moon,
    Flag,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
    getSongesGuildMembersForClose,
    closeRunWithContributions,
} from "@/server/actions/songes/dream-run-actions";
import { toast } from "sonner";
import { DIFFICULTIES, type DifficultyKey } from "@/lib/songes/types";

// ─── Types ──────────────────────────────────────────────────────────────────

type GuildMember = { id: string; userId: string; name: string; image: string | null };

interface RunCloseModalProps {
    isOpen: boolean;
    runId: string;
    guildId: string;
    difficulty: string;
    /** Libellé de l'épreuve quand la run en est une (« Épreuve FONSOCAC ») — affiché, jamais bloquant. */
    epreuveLabel?: string | null;
    /** userIds of run members (excl. leader) — used to match against guild profiles */
    memberUserIds: string[];
    /** Clôture par le staff non-leader : points bornés aux membres réels de la run. */
    staffClosure?: boolean;
    onClose: () => void;
    onClosed: () => void;
}

// ─── Points helper (mirrors server) ─────────────────────────────────────────

function getSongesPoints(difficulty: string): number {
    if (difficulty.startsWith("CAUCHEMAR")) return 3;
    if (difficulty.startsWith("PARADOXE")) return 2;
    return 1;
}

// ─── Component ───────────────────────────────────────────────────────────────

export function RunCloseModal({
    isOpen,
    runId,
    guildId,
    difficulty,
    memberUserIds,
    epreuveLabel = null,
    staffClosure = false,
    onClose,
    onClosed,
}: RunCloseModalProps) {
    const [isPending, startTransition] = useTransition();

    const pts = getSongesPoints(difficulty);
    const diffConfig = DIFFICULTIES[difficulty as DifficultyKey];
    const accentColor = diffConfig?.couleur ?? "var(--color-info)";

    // ── All guild members (profileId, userId, name, image) ──────────────────
    const [allMembers, setAllMembers] = useState<GuildMember[]>([]);
    const [loadingMembers, setLoadingMembers] = useState(false);

    useEffect(() => {
        if (!isOpen || allMembers.length > 0) return;
        setLoadingMembers(true);
        getSongesGuildMembersForClose(guildId).then((res) => {
            if (res.success && res.data) setAllMembers(res.data);
            setLoadingMembers(false);
        });
    }, [isOpen, guildId, allMembers.length]);

    // ── Derive "run participants" (matches by userId → profileId) ───────────
    // This is the source-of-truth list once allMembers is loaded
    const runParticipants: GuildMember[] = allMembers.filter((m) =>
        memberUserIds.includes(m.userId)
    );

    // ── Validated set: pre-select all run participants ───────────────────────
    // Re-initialise when allMembers loads (once only)
    const [validated, setValidated] = useState<Set<string>>(new Set());
    const [validatedInitialized, setValidatedInitialized] = useState(false);

    useEffect(() => {
        if (validatedInitialized || runParticipants.length === 0) return;
        setValidated(new Set(runParticipants.map((m) => m.id)));
        setValidatedInitialized(true);
    }, [runParticipants, validatedInitialized]);

    // ── Extra members (added manually beyond the run list) ───────────────────
    const [extraMembers, setExtraMembers] = useState<GuildMember[]>([]);
    const [search, setSearch] = useState("");
    const [dropdownOpen, setDropdownOpen] = useState(false);
    const searchRef = useRef<HTMLInputElement>(null);
    const dropdownRef = useRef<HTMLDivElement>(null);

    // Close dropdown on outside click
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

    function toggle(profileId: string) {
        setValidated((prev) => {
            const next = new Set(prev);
            if (next.has(profileId)) next.delete(profileId);
            else next.add(profileId);
            return next;
        });
    }

    // Already-listed profileIds (avoid duplicates in dropdown)
    const alreadyListedIds = new Set([
        ...runParticipants.map((m) => m.id),
        ...extraMembers.map((m) => m.id),
    ]);

    const filteredSuggestions = allMembers.filter(
        (m) =>
            !alreadyListedIds.has(m.id) &&
            m.name.toLowerCase().includes(search.toLowerCase())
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

    // Reset state when modal re-opens
    useEffect(() => {
        if (!isOpen) {
            setExtraMembers([]);
            setSearch("");
            setDropdownOpen(false);
            setValidatedInitialized(false);
            setValidated(new Set());
        }
    }, [isOpen]);

    // ── Confirm ──────────────────────────────────────────────────────────────

    function handleConfirm() {
        startTransition(async () => {
            const res = await closeRunWithContributions(
                guildId,
                runId,
                Array.from(validated)
            );
            if (res.success) {
                const count = validated.size;
                const awarded = res.data?.pointsAwarded ?? pts;
                toast.success(
                    `Run clôturée ! ${count} membre${count > 1 ? "s ont" : " a"} reçu +${awarded} point${awarded > 1 ? "s" : ""} de contribution.`
                );
                onClosed();
                onClose();
            } else {
                toast.error(res.error ?? "Une erreur est survenue");
            }
        });
    }

    const validatedCount = validated.size;
    const totalListCount = runParticipants.length + extraMembers.length;
    const isLoading = loadingMembers && allMembers.length === 0;

    if (typeof document === "undefined") return null;

    return createPortal(
        <AnimatePresence>
            {isOpen && (
                <div
                    {...DA_DASHBOARD_SCOPE}
                    role="dialog"
                    aria-modal="true"
                    aria-label="Clôturer la run Songes"
                    className="da-portal da-songes-close-modal fixed inset-0 z-[100] flex items-center justify-center p-4"
                    onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
                >
                    {/* Backdrop */}
                    <div className="da-modal-scrim absolute inset-0" />

                    <div
                        className="da-modal da-songes-modal relative w-full max-w-[min(30rem,calc(100vw-2rem))] max-h-[88dvh] overflow-hidden"
                        onClick={(e) => e.stopPropagation()}
                    >
                        {/* Filet supérieur (la couleur du palier vient de la donnée, jamais d'un halo) */}
                        <div className="absolute top-0 left-0 right-0 h-px bg-border" />

                        {/* Header */}
                        <div className="da-modal-head">
                            <div className="flex items-start justify-between gap-3">
                                <div className="flex items-center gap-3">
                                    <div
                                        className="w-10 h-10 rounded-lg border flex items-center justify-center shrink-0"
                                        style={{
                                            backgroundColor: `${accentColor}20`,
                                            borderColor: `${accentColor}40`,
                                        }}
                                    >
                                        <Moon className="w-5 h-5" style={{ color: accentColor }} />
                                    </div>
                                    <div>
                                        <h2 className="da-modal-title">
                                            Clôturer la Run
                                        </h2>
                                        <p
                                            className="text-xs mt-0.5 font-semibold "
                                            style={{ color: accentColor }}
                                        >
                                            {diffConfig?.label ?? difficulty}
                                        </p>
                                    </div>
                                </div>
                                <button
                                    onClick={onClose}
                                    className="text-muted-foreground hover:text-foreground transition-colors mt-0.5"
                                >
                                    <X className="w-4 h-4" />
                                </button>
                            </div>
                        </div>

                        {/* Body */}
                        <div className="da-modal-body space-y-4">

                            {/* Loading state */}
                            {isLoading && (
                                <div className="flex flex-col items-center justify-center py-8 gap-3 text-muted-foreground">
                                    <Loader2 className="w-6 h-6 animate-spin" style={{ color: accentColor }} />
                                    <span className="text-sm">Chargement des profils…</span>
                                </div>
                            )}

                            {!isLoading && (
                                <>
                                    {/* Run épreuve : on le DIT (le barème s'applique comme ailleurs) —
                                        l'écran envoyait sinon le leader vers une erreur serveur. */}
                                    {epreuveLabel && (
                                        <div className="flex items-start gap-2.5 rounded-lg px-3.5 py-3 border border-border bg-surface">
                                            <Flag className="w-4 h-4 mt-0.5 shrink-0 text-muted-foreground" />
                                            <p className="text-xs text-foreground leading-relaxed">
                                                Run <strong>épreuve — {epreuveLabel}</strong>. Les points du barème
                                                sont attribués exactement comme pour une run standard.
                                            </p>
                                        </div>
                                    )}

                                    {/* Info banner */}
                                    <div
                                        className="flex items-start gap-2.5 rounded-lg px-3.5 py-3 border"
                                        style={{
                                            backgroundColor: `${accentColor}10`,
                                            borderColor: `${accentColor}30`,
                                        }}
                                    >
                                        <Sparkles
                                            className="w-4 h-4 mt-0.5 shrink-0"
                                            style={{ color: accentColor }}
                                        />
                                        <p className="text-xs text-foreground leading-relaxed">
                                            Valide les membres qui ont{" "}
                                            <strong className="text-foreground">réellement participé</strong>{" "}
                                            pour leur attribuer{" "}
                                            <strong style={{ color: accentColor }}>
                                                +{pts} point{pts > 1 ? "s" : ""} de contribution
                                            </strong>
                                            .{" "}
                                            <span className="text-muted-foreground">
                                                Tu ne reçois pas de point en tant que leader.
                                            </span>
                                        </p>
                                    </div>

                                    {/* Difficulty / points scale */}
                                    <div className="flex items-center gap-2">
                                        <div
                                            className="w-2 h-2 rounded-full shrink-0"
                                            style={{ backgroundColor: accentColor }}
                                        />
                                        <span className="text-caption font-bold text-muted-foreground">
                                            Barème — {diffConfig?.label}
                                        </span>
                                        <div className="flex items-center gap-1 ml-auto">
                                            {[1, 2, 3].map((i) => (
                                                <Star
                                                    key={i}
                                                    className="w-3 h-3"
                                                    style={{
                                                        color: i <= pts ? accentColor : "var(--color-border)",
                                                        fill: i <= pts ? accentColor : "transparent",
                                                    }}
                                                />
                                            ))}
                                            <span
                                                className="text-xs font-semibold ml-1"
                                                style={{ color: accentColor }}
                                            >
                                                {pts} pt{pts > 1 ? "s" : ""}
                                            </span>
                                        </div>
                                    </div>

                                    {/* Participants list */}
                                    {totalListCount > 0 && (
                                        <div className="space-y-2">
                                            <p className="text-caption text-muted-foreground font-bold ">
                                                Membres ({runParticipants.length} dans la run
                                                {extraMembers.length > 0
                                                    ? ` + ${extraMembers.length} ajouté${extraMembers.length > 1 ? "s" : ""}`
                                                    : ""})
                                            </p>

                                            {/* Run members */}
                                            {runParticipants.map((m) => {
                                                const isVal = validated.has(m.id);
                                                return (
                                                    <button
                                                        key={m.id}
                                                        onClick={() => toggle(m.id)}
                                                        className={cn(
                                                            "w-full flex items-center gap-3 p-3 rounded-lg border transition-all text-left",
                                                            isVal 
                                                                ? "bg-elevated/60 border-border" 
                                                                : "bg-surface/20 border-border hover:bg-surface/40"
                                                        )}
                                                    >
                                                        <Avatar className="w-8 h-8 shrink-0">
                                                            <AvatarImage src={m.image ?? undefined} />
                                                            <AvatarFallback className="bg-elevated text-foreground/50 text-caption font-semibold">
                                                                {m.name.charAt(0).toUpperCase()}
                                                            </AvatarFallback>
                                                        </Avatar>
                                                        <div className="flex-1 min-w-0">
                                                            <p className="text-sm font-bold text-foreground/90 truncate">
                                                                {m.name}
                                                            </p>
                                                        </div>
                                                        {isVal && (
                                                            <span
                                                                className="flex items-center gap-1 text-caption font-semibold px-2 py-0.5 rounded-md border"
                                                                style={{
                                                                    color: `${accentColor}cc`,
                                                                    backgroundColor: `${accentColor}10`,
                                                                    borderColor: `${accentColor}20`,
                                                                }}
                                                            >
                                                                +{pts} pt{pts > 1 ? "s" : ""}
                                                            </span>
                                                        )}
                                                        {isVal ? (
                                                            <div className="w-5 h-5 rounded-full flex items-center justify-center bg-surface border border-border">
                                                                <CheckCircle2 className="w-3.5 h-3.5" style={{ color: accentColor }} />
                                                            </div>
                                                        ) : (
                                                            <Circle className="w-5 h-5 text-foreground/5 shrink-0" />
                                                        )}
                                                    </button>
                                                );
                                            })}

                                            {/* Extra members */}
                                            {extraMembers.map((m) => {
                                                const isVal = validated.has(m.id);
                                                return (
                                                    <div
                                                        key={m.id}
                                                        className="w-full flex items-center gap-3 p-3 rounded-lg border bg-warning/10 border-warning/30"
                                                    >
                                                        <Avatar className="w-8 h-8 shrink-0">
                                                            <AvatarImage src={m.image ?? undefined} />
                                                            <AvatarFallback className="bg-muted text-foreground text-xs font-bold">
                                                                {m.name.charAt(0).toUpperCase()}
                                                            </AvatarFallback>
                                                        </Avatar>
                                                        <div className="flex-1 min-w-0">
                                                            <p className="text-sm font-bold text-foreground truncate">
                                                                {m.name}
                                                            </p>
                                                            <p className="text-caption text-warning/70">
                                                                Ajouté manuellement
                                                            </p>
                                                        </div>
                                                        <button onClick={() => toggle(m.id)} className="shrink-0">
                                                            {isVal ? (
                                                                <CheckCircle2 className="w-5 h-5 text-success" />
                                                            ) : (
                                                                <Circle className="w-5 h-5 text-muted-foreground" />
                                                            )}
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

                                    {/* Empty state */}
                                    {totalListCount === 0 && (
                                        <div className="text-center py-4 text-muted-foreground">
                                            <Circle className="w-8 h-8 mx-auto mb-2 opacity-30" />
                                            <p className="text-sm">Aucun membre dans cette run.</p>
                                            {!staffClosure && (
                                                <p className="text-xs text-muted-foreground mt-1">
                                                    Tu peux en ajouter manuellement ci-dessous.
                                                </p>
                                            )}
                                        </div>
                                    )}

                                    {/* ── Add member manually (leader uniquement) ─────────── */}
                                    {!staffClosure && (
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
                                                className="w-full flex items-center gap-2 px-3 py-2.5 bg-surface/60 border border-border rounded-lg text-sm text-muted-foreground hover:border-info/40 hover:text-foreground transition-all"
                                            >
                                                <Search className="w-4 h-4 shrink-0" />
                                                <span className="flex-1 text-left truncate">
                                                    Rechercher un membre de la guilde…
                                                </span>
                                                <ChevronDown
                                                    className={`w-4 h-4 shrink-0 transition-transform ${dropdownOpen ? "rotate-180" : ""}`}
                                                />
                                            </button>

                                            <AnimatePresence>
                                                {dropdownOpen && (
                                                    <div
                                                       
                                                       
                                                       
                                                       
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
                                                                    className="flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground outline-none py-1"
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
                                                                        <Avatar className="w-7 h-7 shrink-0">
                                                                            <AvatarImage src={m.image ?? undefined} />
                                                                            <AvatarFallback className="bg-muted text-foreground text-xs">
                                                                                {m.name.charAt(0).toUpperCase()}
                                                                            </AvatarFallback>
                                                                        </Avatar>
                                                                        <span className="text-sm text-foreground font-medium truncate">
                                                                            {m.name}
                                                                        </span>
                                                                    </button>
                                                                ))
                                                            )}
                                                        </div>
                                                    </div>
                                                )}
                                            </AnimatePresence>
                                        </div>
                                    </div>
                                    )}

                                    {/* Summary */}
                                    {validatedCount > 0 && (
                                        <p className="text-caption text-muted-foreground text-center">
                                            <strong className="text-foreground">{validatedCount}</strong>{" "}
                                            membre{validatedCount > 1 ? "s" : ""}{" "}
                                            recevra{validatedCount > 1 ? "ont" : ""}{" "}
                                            <strong style={{ color: accentColor }}>
                                                +{pts} point{pts > 1 ? "s" : ""} de contribution
                                            </strong>
                                        </p>
                                    )}
                                </>
                            )}
                        </div>

                        {/* Footer */}
                        <div className="da-modal-foot flex-col sm:flex-row items-stretch sm:items-center gap-2">
                            <Button
                                variant="ghost"
                                onClick={onClose}
                                disabled={isPending}
                                className={cn(SONGES_BUTTON.ghost, "flex-1 h-11 rounded-lg order-2 sm:order-1")}
                            >
                                Annuler
                            </Button>
                            <Button
                                onClick={handleConfirm}
                                disabled={isPending || isLoading}
                                className={cn(SONGES_BUTTON.close, "flex-1 h-11 text-caption rounded-lg order-1 sm:order-2")}
                            >
                                {isPending ? (
                                    <>
                                        <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                                        Clôture…
                                    </>
                                ) : (
                                    <>
                                        <Sparkles className="w-4 h-4 mr-2" style={{ color: accentColor }} />
                                        Confirmer & Distribuer
                                    </>
                                )}
                            </Button>
                        </div>
                    </div>
                </div>
            )}
        </AnimatePresence>,
        document.body,
    );
}
