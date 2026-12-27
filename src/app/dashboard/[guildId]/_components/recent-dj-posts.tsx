"use client";

import { useState, useTransition } from "react";
import { ArrowRight, Check, Pencil, Search, ScrollText, Users, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { renameDjGroup, type UnifiedGroup } from "@/server/actions/unified-groups-actions";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import NextImage from "next/image";

export function RecentDjPosts({
    guildId,
    groups = [],
}: {
    guildId: string;
    groups?: UnifiedGroup[];
}) {
    const router = useRouter();
    const [editingId, setEditingId] = useState<string | null>(null);
    const [draftTitle, setDraftTitle] = useState("");
    const [isPending, startTransition] = useTransition();

    // Show up to 5 active groups
    const displayGroups = (groups || []).slice(0, 5);

    function startEditing(group: UnifiedGroup) {
        setEditingId(group.id);
        setDraftTitle(group.title);
    }

    function submitRename(group: UnifiedGroup) {
        const title = draftTitle.trim();
        if (title.length < 2) {
            toast.error("Le titre doit faire au moins 2 caractères.");
            return;
        }
        startTransition(async () => {
            const result = await renameDjGroup(guildId, group.id, title);
            if (!result.success) {
                toast.error(result.error || "Renommage impossible");
                return;
            }
            toast.success("Groupe renommé");
            setEditingId(null);
            router.refresh();
        });
    }

    return (
        <div className="da-dash-panel rounded-xl border border-border bg-card px-4 py-3.5">
            <div className="flex items-center justify-between gap-3 mb-3">
                <h2 className="text-sm font-semibold text-foreground">
                    Groupes{displayGroups.length > 0 && (
                        <span className="ml-2 text-xs font-medium text-muted-foreground tabular-nums">{displayGroups.length}</span>
                    )}
                </h2>
                <Link href={`/dashboard/${guildId}/donjons-et-quetes`} className="text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors">
                    Voir tout
                </Link>
            </div>

            <div className="space-y-2">
                {displayGroups.length > 0 ? (
                    displayGroups.map((group) => {
                        const isDream = group.type === "DREAM";
                        const isQuest = group.type === "QUEST";
                        const href = isDream
                            ? `/dashboard/${guildId}/songes/${group.id}`
                            : `/dashboard/${guildId}/donjons-et-quetes`;
                        const isFull = group.participantsCount >= group.maxMembers;
                        const canRename = !!group.canRename && !isDream;

                        if (editingId === group.id) {
                            return (
                                <div
                                    key={group.id}
                                    className="p-2.5 rounded-xl border border-border-strong bg-surface flex flex-wrap items-center gap-2"
                                >
                                    <label htmlFor={`group-rename-${group.id}`} className="sr-only">
                                        Renommer le groupe {group.title}
                                    </label>
                                    <input
                                        id={`group-rename-${group.id}`}
                                        value={draftTitle}
                                        onChange={(event) => setDraftTitle(event.target.value)}
                                        onKeyDown={(event) => {
                                            if (event.key === "Enter") {
                                                event.preventDefault();
                                                submitRename(group);
                                            }
                                            if (event.key === "Escape") setEditingId(null);
                                        }}
                                        maxLength={100}
                                        autoFocus
                                        className="h-9 min-w-0 flex-1 rounded-md border border-border bg-background px-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                    />
                                    <button
                                        type="button"
                                        onClick={() => submitRename(group)}
                                        disabled={isPending}
                                        className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-border bg-surface text-success hover:border-border-strong disabled:opacity-50"
                                        aria-label="Enregistrer le nouveau nom"
                                    >
                                        <Check className="h-4 w-4" />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setEditingId(null)}
                                        disabled={isPending}
                                        className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-border bg-surface text-muted-foreground hover:border-border-strong disabled:opacity-50"
                                        aria-label="Annuler le renommage"
                                    >
                                        <X className="h-4 w-4" />
                                    </button>
                                </div>
                            );
                        }

                        return (
                            <div key={group.id} className="flex items-stretch gap-1.5">
                                <Link href={href} className="min-w-0 flex-1">
                                    <div className="p-2.5 h-full rounded-xl border border-border hover:border-border-strong hover:bg-surface transition-colors flex items-center gap-3">
                                        <div className="w-10 h-10 rounded-lg overflow-hidden shrink-0 border border-border relative bg-surface flex items-center justify-center">
                                            {group.imageUrl ? (
                                                <NextImage
                                                    src={group.imageUrl}
                                                    alt={group.title}
                                                    fill
                                                    className="object-cover"
                                                />
                                            ) : (
                                                <div className="text-muted-foreground">
                                                    {isQuest ? <ScrollText className="w-5 h-5" /> : <Search className="w-5 h-5" />}
                                                </div>
                                            )}
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <div className="flex items-center gap-2">
                                                <h4 className="text-xs font-semibold text-foreground truncate">
                                                    {group.title}
                                                </h4>
                                                <span className="text-xs text-muted-foreground shrink-0">
                                                    {isDream ? "Songes" : `Niv. ${group.level}`}
                                                </span>
                                            </div>
                                            <div className="flex items-center gap-1.5 mt-1">
                                                <Avatar className="h-3.5 w-3.5">
                                                    <AvatarImage src={group.authorImage ?? undefined} />
                                                    <AvatarFallback className="text-[9px]">{group.authorName[0]}</AvatarFallback>
                                                </Avatar>
                                                <p className="text-xs text-muted-foreground truncate">par {group.authorName}</p>
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-1.5 text-xs tabular-nums shrink-0 ml-2">
                                            <Users className="w-3.5 h-3.5 text-muted-foreground" />
                                            <span className={isFull ? "text-warning font-semibold" : "text-muted-foreground"}>
                                                {group.participantsCount}/{group.maxMembers}
                                            </span>
                                            {!isFull && <ArrowRight className="w-3.5 h-3.5 text-muted-foreground" />}
                                        </div>
                                    </div>
                                </Link>
                                {canRename && (
                                    <button
                                        type="button"
                                        onClick={() => startEditing(group)}
                                        className="inline-flex w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-muted-foreground transition-colors hover:border-border-strong hover:text-foreground"
                                        aria-label={`Renommer le groupe ${group.title}`}
                                        title="Renommer le groupe"
                                    >
                                        <Pencil className="h-3.5 w-3.5" />
                                    </button>
                                )}
                            </div>
                        );
                    })
                ) : (
                    <div className="py-6 text-center">
                        <p className="text-xs text-muted-foreground">Aucun groupe en cours</p>
                        <Link href={`/dashboard/${guildId}/donjons-et-quetes`} className="text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors">
                            Créer un groupe →
                        </Link>
                    </div>
                )}
            </div>
        </div>
    );
}
