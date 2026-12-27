"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { BookOpen, CheckCircle2, Clock, ExternalLink, Flame, MapPin, Search, Swords, User, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";
import { dofusQuestHref, dofusQuestTargetHref } from "@/lib/dofus-quest-link";
import { SuccesClassIcon } from "./succes-character-select";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";

const QUEST_ICON_SRC = "/assets/dofus/icons/quest.png";
const QUEST_ICON_FALLBACK = "/assets/dofus/icons/btnIcon_quest.png";
const QUEST_ICON_FINAL = "/assets/dofus/icons/quests.png";

interface QuestMember {
    profileId: string;
    pseudo: string;
    avatarUrl?: string | null;
    dofusClass?: string | null;
    status: "COMPLETED" | "IN_PROGRESS";
}

export interface BossLinkedQuest {
    id: string;
    name: string;
    isDungeon: boolean;
    stepOrder: number;
    zone: string | null;
    chainName: string | null;
    dofusName: string | null;
    dofusSlug?: string | null;
    dofusImageUrl: string | null;
    dofusSuccessName?: string | null;
    dofusdbId?: number | null;
    level?: number | null;
    npcName?: string | null;
    objectives?: string[];
    isRush: boolean;
    myStatus: string;
    guildCompleted: number;
    guildInProgress: number;
    memberCount: number;
    members?: QuestMember[];
}

export interface BossLinkedQuestsData {
    quests: BossLinkedQuest[];
    rushActive: { pseudoDofus: string; dofusClass: string | null; milestoneId: string | null }[];
}

function normalizeSearch(value: string): string {
    return value
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "");
}

/**
 * Source unique d'affichage des quêtes liées à un boss / titan.
 * Consomme les données déjà chargées par la fiche (`getLinkedQuests`) :
 * aucun fetch ici, aucune duplication du bloc « Succès du donjon »
 * (déjà couvert par « Mes Succès »).
 *
 * Lot A 27/12/2026 : le clic sur une quête ouvre la **bonne entrée** de la fiche Dofus
 * (`?entry=<id>`) et « Voir qui l'a » ouvre un tiroir compact avec recherche au lieu
 * d'une grille de pseudos déployée dans la carte.
 */
export function SuccesBossQuests({ guildId, data, bossName }: { guildId: string; data: BossLinkedQuestsData; bossName: string }) {
    const [membersQuest, setMembersQuest] = useState<BossLinkedQuest | null>(null);
    const [memberQuery, setMemberQuery] = useState("");

    const groups = useMemo(() => {
        const map = new Map<string, { chainName: string; dofusName: string | null; dofusSlug: string | null; dofusImageUrl: string | null; dofusSuccessName: string | null; quests: BossLinkedQuest[] }>();
        for (const q of data.quests) {
            const key = q.chainName || "Quêtes liées";
            if (!map.has(key)) {
                map.set(key, { chainName: key, dofusName: q.dofusName || null, dofusSlug: q.dofusSlug || null, dofusImageUrl: q.dofusImageUrl || null, dofusSuccessName: q.dofusSuccessName || null, quests: [] });
            }
            const g = map.get(key)!;
            g.quests.push(q);
            if (!g.dofusName && q.dofusName) g.dofusName = q.dofusName;
            if (!g.dofusSlug && q.dofusSlug) g.dofusSlug = q.dofusSlug;
            if (!g.dofusImageUrl && q.dofusImageUrl) g.dofusImageUrl = q.dofusImageUrl;
            if (!g.dofusSuccessName && q.dofusSuccessName) g.dofusSuccessName = q.dofusSuccessName;
        }
        return Array.from(map.values());
    }, [data.quests]);

    const memberQuestResults = useMemo(() => {
        const members = membersQuest?.members ?? [];
        const term = normalizeSearch(memberQuery.trim());
        if (!term) return members;
        return members.filter((member) => normalizeSearch(member.pseudo).includes(term));
    }, [membersQuest, memberQuery]);

    function openMembers(quest: BossLinkedQuest) {
        setMemberQuery("");
        setMembersQuest(quest);
    }

    if (data.quests.length === 0) {
        return (
            <p className="text-xs text-muted-foreground py-4 text-center border border-dashed border-border rounded-xl bg-background/40">
                Aucune quête de Dofus liée à {bossName} pour le moment.
            </p>
        );
    }

    return (
        <div className="space-y-4">
            {data.rushActive.length > 0 && (
                <div className="p-3.5 rounded-xl bg-surface border border-border space-y-2">
                    <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                            <Flame className="w-3.5 h-3.5 text-warning" /> En rush Sylvestre ({data.rushActive.length})
                        </p>
                        <Link href={`/dashboard/${guildId}/quetes-dofus/guide/rush-sylvestre`} className="text-[11px] font-bold text-warning hover:underline">
                            Ouvrir le Rush Sylvestre →
                        </Link>
                    </div>
                    <div className="flex flex-wrap gap-2">
                        {data.rushActive.map((m, i) => (
                            <span key={i} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-background border border-border text-xs font-bold text-foreground">
                                <User className="w-3 h-3 text-muted-foreground" />
                                {m.pseudoDofus}
                                {m.dofusClass && <span className="text-[10px] text-muted-foreground font-normal">({m.dofusClass})</span>}
                            </span>
                        ))}
                    </div>
                </div>
            )}

            {groups.map((group) => (
                <div key={group.chainName} className="rounded-2xl border border-border bg-surface/60 overflow-hidden">
                    <div className="p-3.5 border-b border-border/70 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                            <div className="w-10 h-10 rounded-xl bg-background border border-border flex items-center justify-center p-1.5 shrink-0">
                                {/* Image du Dofus si on l'a, sinon la **vraie** icône de quête du client
                                    (`btnIcon_quest.png`), puis `quests.png` — plus de trophée « succès ». */}
                                <img
                                    src={group.dofusImageUrl || QUEST_ICON_SRC}
                                    alt=""
                                    className="w-full h-full object-contain"
                                    onError={(e) => {
                                        const img = e.currentTarget;
                                        if (!img.dataset.fallback) {
                                            img.dataset.fallback = "1";
                                            img.src = QUEST_ICON_FALLBACK;
                                            return;
                                        }
                                        if (img.dataset.fallback === "1") {
                                            img.dataset.fallback = "2";
                                            img.src = QUEST_ICON_FINAL;
                                            return;
                                        }
                                        img.style.display = "none";
                                    }}
                                />
                            </div>
                            <div className="min-w-0">
                                <h4 className="text-sm font-bold text-foreground truncate">{group.chainName}</h4>
                                <p className="text-[11px] text-muted-foreground">
                                    {group.quests.length} quête{group.quests.length > 1 ? "s" : ""} liée{group.quests.length > 1 ? "s" : ""}
                                    {group.dofusSuccessName ? ` · Série : ${group.dofusSuccessName}` : ""}
                                </p>
                            </div>
                        </div>
                        {group.dofusName && (
                            <Link
                                href={dofusQuestHref(guildId, group.dofusSlug)}
                                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-background hover:bg-elevated border border-border text-xs font-bold transition-colors shrink-0"
                                title={`Ouvrir les quêtes Dofus de ${group.dofusName}`}
                            >
                                {group.dofusImageUrl ? (
                                    <img src={group.dofusImageUrl} alt="" className="w-5 h-5 object-contain" />
                                ) : (
                                    <BookOpen className="w-4 h-4 text-muted-foreground" />
                                )}
                                <span className="text-muted-foreground">Quêtes :</span>
                                <span className="text-foreground">{group.dofusName}</span>
                                <ExternalLink className="w-3 h-3 text-muted-foreground" />
                            </Link>
                        )}
                    </div>

                    <div className="p-3.5 grid grid-cols-1 md:grid-cols-2 gap-3">
                        {group.quests.map((q) => {
                            const done = q.myStatus === "COMPLETED";
                            const progress = q.myStatus === "IN_PROGRESS";
                            const dot = done ? "bg-success" : progress ? "bg-warning" : "bg-muted-foreground/40";
                            const label = done ? "Validée" : progress ? "En cours" : "À faire";
                            const questHref = q.dofusSlug
                                ? dofusQuestTargetHref(guildId, q.dofusSlug, q.id, q.dofusdbId ?? null)
                                : null;
                            return (
                                <div key={q.id} className="p-4 rounded-xl bg-background/70 border border-border/80 flex flex-col justify-between gap-3">
                                    <div className="space-y-2.5">
                                        <div className="flex items-start justify-between gap-3">
                                            <div className="flex items-start gap-2.5 min-w-0">
                                                {questHref ? (
                                                    <Link
                                                        href={questHref}
                                                        title={`Ouvrir la quête « ${q.name} » dans la fiche Dofus`}
                                                        className="w-8 h-8 rounded-lg bg-surface border border-border flex items-center justify-center p-1.5 shrink-0 hover:border-border-strong transition-colors"
                                                    >
                                                        <img
                                                            src={QUEST_ICON_SRC}
                                                            alt={`Ouvrir ${q.name}`}
                                                            className="w-full h-full object-contain"
                                                            onError={(e) => {
                                                                const img = e.currentTarget;
                                                                if (!img.dataset.fallback) {
                                                                    img.dataset.fallback = "1";
                                                                    img.src = QUEST_ICON_FALLBACK;
                                                                    return;
                                                                }
                                                                if (img.dataset.fallback === "1") {
                                                                    img.dataset.fallback = "2";
                                                                    img.src = QUEST_ICON_FINAL;
                                                                    return;
                                                                }
                                                                img.style.display = "none";
                                                            }}
                                                        />
                                                    </Link>
                                                ) : (
                                                    <div className="w-8 h-8 rounded-lg bg-surface border border-border flex items-center justify-center p-1.5 shrink-0">
                                                        <img
                                                            src={QUEST_ICON_SRC}
                                                            alt=""
                                                            className="w-full h-full object-contain"
                                                            onError={(e) => {
                                                                const img = e.currentTarget;
                                                                if (!img.dataset.fallback) {
                                                                    img.dataset.fallback = "1";
                                                                    img.src = QUEST_ICON_FALLBACK;
                                                                    return;
                                                                }
                                                                if (img.dataset.fallback === "1") {
                                                                    img.dataset.fallback = "2";
                                                                    img.src = QUEST_ICON_FINAL;
                                                                    return;
                                                                }
                                                                img.style.display = "none";
                                                            }}
                                                        />
                                                    </div>
                                                )}
                                                <div className="min-w-0">
                                                    {questHref ? (
                                                        <Link
                                                            href={questHref}
                                                            className="text-sm font-bold text-foreground leading-snug hover:underline"
                                                        >
                                                            {q.name}
                                                        </Link>
                                                    ) : (
                                                        <h5 className="text-sm font-bold text-foreground leading-snug">{q.name}</h5>
                                                    )}
                                                    {q.level ? <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-surface border border-border text-muted-foreground">Niv. {q.level}</span> : null}
                                                    {q.isRush && (
                                                        <Link href={`/dashboard/${guildId}/quetes-dofus/guide/rush-sylvestre`} className="text-[10px] font-bold inline-flex items-center gap-1 mt-0.5 text-warning">
                                                            <Flame className="w-2.5 h-2.5" /> Rush Sylvestre
                                                        </Link>
                                                    )}
                                                </div>
                                            </div>
                                            <span className="px-2 py-1 text-[11px] font-bold text-muted-foreground shrink-0 inline-flex items-center gap-1.5">
                                                <span aria-hidden className={cn("w-1.5 h-1.5 rounded-full", dot)} />
                                                {done ? <CheckCircle2 className="w-3 h-3" /> : progress ? <Clock className="w-3 h-3" /> : null}
                                                <span>{label}</span>
                                            </span>
                                        </div>

                                        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                                            {q.isDungeon && (
                                                <span className="px-2 py-0.5 rounded border border-border text-[11px] font-bold inline-flex items-center gap-1">
                                                    <Swords className="w-3 h-3" /> Étape Donjon
                                                </span>
                                            )}
                                            {q.zone && (
                                                <span className="flex items-center gap-1">
                                                    <MapPin className="w-3 h-3" /> <span>{q.zone}</span>
                                                </span>
                                            )}
                                            {q.npcName && (
                                                <span className="flex items-center gap-1">
                                                    <User className="w-3 h-3" /> <span>PNJ : <strong className="text-foreground/90">{q.npcName}</strong></span>
                                                </span>
                                            )}
                                        </div>

                                        {q.objectives && q.objectives.length > 0 && (
                                            <div className="bg-surface/60 border border-border/50 rounded-lg p-2 text-xs text-muted-foreground">
                                                <span className="text-[10px] font-bold uppercase tracking-wider block mb-0.5">Objectif clé :</span>
                                                <p className="text-foreground/90 font-medium leading-relaxed">{q.objectives[0].replace(/\{monster,\d+\}/g, bossName)}</p>
                                            </div>
                                        )}
                                    </div>

                                    <div className="pt-2 border-t border-border/60 space-y-2">
                                        <div className="flex items-center justify-between text-[11px]">
                                            <button
                                                type="button"
                                                onClick={() => openMembers(q)}
                                                className="min-h-11 text-muted-foreground hover:text-foreground font-bold flex items-center gap-1 transition-colors"
                                            >
                                                <Users className="w-3 h-3" />
                                                <span>Progression guilde :</span>
                                                <span className="text-[10px] underline ml-1">Voir qui l&apos;a</span>
                                            </button>
                                            <span className="font-bold text-foreground tabular-nums">
                                                {q.guildCompleted} / {q.memberCount} ({Math.round((q.guildCompleted / Math.max(1, q.memberCount)) * 100)}%)
                                            </span>
                                        </div>
                                        <div className="w-full h-1 bg-surface rounded-full overflow-hidden border border-border/40">
                                            <div className="h-full bg-success rounded-full transition-all duration-300" style={{ width: `${Math.min(100, Math.round((q.guildCompleted / Math.max(1, q.memberCount)) * 100))}%` }} />
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            ))}

            <Dialog
                open={Boolean(membersQuest)}
                onOpenChange={(open) => {
                    if (!open) setMembersQuest(null);
                }}
            >
                <DialogContent
                    {...DA_DASHBOARD_SCOPE}
                    overlayClassName="da-modal-scrim"
                    className="da-modal da-portal flex max-h-[85dvh] w-[min(34rem,calc(100vw-2rem))] max-w-lg flex-col gap-0 overflow-hidden p-0"
                >
                    <div className="da-modal-head shrink-0 pr-12">
                        <DialogHeader>
                            <DialogTitle className="da-modal-title">
                                {membersQuest?.name ?? "Progression guilde"}
                            </DialogTitle>
                            <DialogDescription className="da-modal-sub normal-case">
                                {membersQuest
                                    ? `${membersQuest.guildCompleted} validée${membersQuest.guildCompleted > 1 ? "s" : ""} · ${membersQuest.guildInProgress} en cours · ${membersQuest.memberCount} membre${membersQuest.memberCount > 1 ? "s" : ""}`
                                    : "Membres de la guilde concernés par cette quête."}
                            </DialogDescription>
                        </DialogHeader>
                    </div>
                    <div className="da-modal-body min-h-0 flex-1 space-y-3 overflow-y-auto">
                        <div className="relative">
                            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                            <input
                                value={memberQuery}
                                onChange={(event) => setMemberQuery(event.target.value)}
                                placeholder="Rechercher un membre…"
                                aria-label="Rechercher un membre"
                                className="h-11 w-full rounded-lg border border-border bg-background pl-9 pr-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            />
                        </div>
                        {memberQuestResults.length > 0 ? (
                            <ul className="max-h-[55dvh] space-y-1.5 overflow-y-auto pr-1">
                                {memberQuestResults.map((m) => (
                                    <li
                                        key={m.profileId}
                                        className="flex min-w-0 items-center gap-2.5 rounded-lg border border-border bg-background/60 px-3 py-2"
                                    >
                                        <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-background">
                                            {m.avatarUrl ? (
                                                // eslint-disable-next-line @next/next/no-img-element
                                                <img
                                                    src={m.avatarUrl}
                                                    alt=""
                                                    className="h-full w-full object-cover"
                                                    loading="lazy"
                                                />
                                            ) : (
                                                <User className="h-3.5 w-3.5 text-muted-foreground/60" aria-hidden="true" />
                                            )}
                                        </span>
                                        <span className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">
                                            {m.pseudo}
                                        </span>
                                        <span
                                            className={cn(
                                                "rounded-md border border-border px-2 py-0.5 text-[10px] font-semibold",
                                                m.status === "COMPLETED" ? "text-success" : "text-warning"
                                            )}
                                        >
                                            {m.status === "COMPLETED" ? "Validée" : "En cours"}
                                        </span>
                                        <SuccesClassIcon classe={m.dofusClass} className="h-4 w-4" />
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <p className="py-6 text-center text-xs text-muted-foreground">
                                {memberQuery.trim()
                                    ? "Aucun membre ne correspond à cette recherche."
                                    : "Aucun membre n'a encore validé ou débuté cette quête."}
                            </p>
                        )}
                    </div>
                </DialogContent>
            </Dialog>
        </div>
    );
}
