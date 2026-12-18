"use client";

import { useEffect, useState } from "react";
import { Loader2, User, Users } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useDaTheme } from "@/components/da/da-theme";
import { daScopeProps } from "@/lib/da-scope";
import { getClass } from "@/lib/dofus-assets";
import { MemberAvatar } from "@/components/shared/member-avatar";
import { getDofusEntryMembers } from "@/server/actions/dofus-quest-extras-actions";

type EntryMember = {
    profileId: string;
    pseudo: string;
    classe: string | null;
    avatarUrl: string | null;
    completed: number;
    inProgress: number;
    total: number;
    percent: number;
    currentQuestName: string | null;
};

type EntryMembersData = {
    entryId: string;
    name: string;
    isJalon: boolean;
    totalQuests: number;
    members: EntryMember[];
};

export function DofusEntryMembersModal({
    open,
    entry,
    guildId,
    portalContainer,
    onClose,
}: {
    open: boolean;
    entry: { id: string; name: string } | null;
    guildId: string;
    portalContainer?: HTMLElement | null;
    onClose: () => void;
}) {
    const daScope = daScopeProps(useDaTheme());
    const [loading, setLoading] = useState(false);
    const [data, setData] = useState<EntryMembersData | null>(null);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (!open || !entry) return;
        let cancelled = false;
        setLoading(true);
        setError(null);
        setData(null);
        void getDofusEntryMembers({ guildId, entryId: entry.id })
            .then((res) => {
                if (cancelled) return;
                if (res.success && res.data) {
                    setData(res.data as EntryMembersData);
                } else {
                    setError("Erreur" in res && res.error ? res.error : "Membres indisponibles");
                }
            })
            .catch(() => {
                if (!cancelled) setError("Membres indisponibles");
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [open, entry, guildId]);

    const members = data?.members ?? [];

    return (
        <Dialog open={open && !!entry} onOpenChange={(next) => { if (!next) onClose(); }}>
            <DialogContent
                {...daScope}
                portalContainer={portalContainer}
                overlayClassName="da-modal-scrim"
                className="da-modal da-portal w-[min(28rem,calc(100vw-2rem))] max-h-[82dvh] gap-0 p-0"
            >
                <DialogHeader className="da-modal-head">
                    <div className="flex min-w-0 items-center gap-3">
                        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[4px] border border-[color:var(--da-ln)] bg-[color:var(--da-field)] text-[color:var(--da-acc-ink)]">
                            <Users className="h-5 w-5" aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                            <DialogTitle className="da-modal-title">
                                {data?.isJalon === false ? "Membres sur la quête" : "Membres du jalon"}
                            </DialogTitle>
                            <DialogDescription className="da-modal-sub mt-0.5 truncate">
                                {data?.name ?? entry?.name ?? ""}
                            </DialogDescription>
                        </div>
                    </div>
                </DialogHeader>

                <div className="da-modal-body custom-scrollbar space-y-2">
                    {loading ? (
                        <p className="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                            Chargement des membres…
                        </p>
                    ) : error ? (
                        <p className="py-6 text-center text-xs text-muted-foreground">{error}</p>
                    ) : members.length === 0 ? (
                        <p className="py-6 text-center text-xs text-muted-foreground">
                            Aucun membre de la guilde n&apos;a encore commencé ce jalon.
                        </p>
                    ) : (
                        <>
                            <p className="text-[11px] text-muted-foreground">
                                {members.length} membre{members.length > 1 ? "s" : ""} ·{" "}
                                {data?.isJalon
                                    ? `${data.totalQuests} quête${data.totalQuests > 1 ? "s" : ""} dans ce jalon`
                                    : "progression communautaire"}
                            </p>
                            <ul className="space-y-1.5">
                                {members.map((member) => {
                                    const dofusClass = getClass(member.classe ?? "");
                                    const classLabel = dofusClass?.name ?? member.classe ?? "Classe non renseignée";
                                    return (
                                        <li key={member.profileId} className="da-entry-member">
                                            <span className="da-entry-member-icon" title={classLabel}>
                                                {dofusClass ? (
                                                    // eslint-disable-next-line @next/next/no-img-element
                                                    <img
                                                        src={dofusClass.icon}
                                                        alt={classLabel}
                                                        className="h-full w-full object-contain"
                                                        loading="lazy"
                                                    />
                                                ) : member.avatarUrl ? (
                                                    <MemberAvatar
                                                        src={member.avatarUrl}
                                                        name={member.pseudo}
                                                        className="h-full w-full"
                                                        fallbackClassName="text-[10px]"
                                                    />
                                                ) : (
                                                    <User className="h-4 w-4" aria-hidden="true" />
                                                )}
                                            </span>
                                            <span className="min-w-0 flex-1">
                                                <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                                    <span className="truncate text-xs font-semibold text-foreground">
                                                        {member.pseudo}
                                                    </span>
                                                    <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                                                        {classLabel}
                                                    </span>
                                                </span>
                                                <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-[color:var(--da-field)]">
                                                    <span
                                                        className="block h-full rounded-full bg-[color:var(--da-ok)]"
                                                        style={{ width: `${Math.max(0, Math.min(100, member.percent))}%` }}
                                                    />
                                                </span>
                                                {member.currentQuestName && member.completed < member.total && (
                                                    <span className="mt-0.5 block truncate text-[10px] text-[color:var(--da-amber-ink)]">
                                                        En cours : {member.currentQuestName}
                                                    </span>
                                                )}
                                            </span>
                                            <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
                                                {member.completed}/{member.total}
                                            </span>
                                        </li>
                                    );
                                })}
                            </ul>
                        </>
                    )}
                </div>

                <div className="da-modal-foot">
                    <button type="button" className="da-fiche-toolbar-btn" onClick={onClose}>
                        Fermer
                    </button>
                </div>
            </DialogContent>
        </Dialog>
    );
}
