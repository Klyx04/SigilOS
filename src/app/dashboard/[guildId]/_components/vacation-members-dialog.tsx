"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from "@/components/ui/dialog";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";
import { GameIcon } from "@/components/shared/game-icon";

export type VacationMember = {
    name: string;
    start: string;
    end: string | null;
    image: string | null;
    reason?: string | null;
};

function formatDay(iso: string | null): string {
    if (!iso) return "";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Paris" });
}

/** Badge « N membres en vacances » cliquable : ouvre la liste nominative (staff). */
export function VacationMembersDialog({ guildId, members }: { guildId: string; members: VacationMember[] }) {
    const [open, setOpen] = useState(false);
    const count = members.length;
    if (count === 0) return null;

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
                <button type="button" className="da-dash-alert" data-tone="info">
                    <GameIcon src="/assets/dofus/modules/hourglass.png" className="h-3.5 w-3.5 shrink-0" />
                    {count} membre{count > 1 ? "s" : ""} en vacances
                </button>
            </DialogTrigger>
            <DialogContent
                {...DA_DASHBOARD_SCOPE}
                overlayClassName="da-modal-scrim"
                className="da-modal da-portal grid max-h-[min(82dvh,36rem)] w-[min(32rem,calc(100vw-2rem))] grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden p-0"
            >
                <DialogHeader className="da-modal-head pr-12">
                    <DialogTitle className="da-modal-title flex items-center gap-2.5">
                        <span className="da-docs-icon-tile da-docs-icon-tile-sm" aria-hidden="true">
                            <GameIcon src="/assets/dofus/modules/calendar.png" className="h-4 w-4" />
                        </span>
                        Membres en vacances
                    </DialogTitle>
                    <DialogDescription className="da-modal-sub">
                        {count} absence{count > 1 ? "s" : ""} en cours aujourd&apos;hui.
                    </DialogDescription>
                </DialogHeader>
                <div className="da-modal-body min-h-0 overflow-y-auto p-4">
                    <ul className="da-vacation-list">
                        {members.map((member) => {
                            const start = formatDay(member.start);
                            const end = formatDay(member.end);
                            const period = end ? `du ${start} au ${end}` : `depuis le ${start} · sans date de fin`;
                            return (
                                <li key={`${member.name}-${member.start}`} className="da-vacation-row">
                                    <span className="da-vacation-avatar">
                                        {member.image ? (
                                            // eslint-disable-next-line @next/next/no-img-element
                                            <img src={member.image} alt="" className="h-full w-full object-cover" />
                                        ) : (
                                            member.name.slice(0, 2).toUpperCase()
                                        )}
                                    </span>
                                    <span className="min-w-0 flex-1">
                                        <span className="da-vacation-name">{member.name}</span>
                                        <span className="da-vacation-period">{period}</span>
                                        {member.reason && (
                                            <span className="da-vacation-period">{member.reason}</span>
                                        )}
                                    </span>
                                </li>
                            );
                        })}
                    </ul>
                </div>
                <div className="da-modal-foot flex-wrap justify-between gap-2">
                    <span className="text-caption text-muted-foreground">Données réservées au staff</span>
                    <Link
                        href={`/dashboard/${guildId}/admin/absence`}
                        onClick={() => setOpen(false)}
                        className="da-btn min-h-11"
                    >
                        Suivi des absences
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                </div>
            </DialogContent>
        </Dialog>
    );
}
