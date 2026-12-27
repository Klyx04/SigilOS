"use client";

import { useState } from "react";
import Link from "next/link";
import { Palmtree, ArrowRight } from "lucide-react";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from "@/components/ui/dialog";

export type VacationMember = {
    name: string;
    start: string;
    end: string | null;
    image: string | null;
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
                    <Palmtree className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {count} membre{count > 1 ? "s" : ""} en vacances
                </button>
            </DialogTrigger>
            <DialogContent className="max-h-[min(82dvh,36rem)] max-w-[min(32rem,calc(100vw-2rem))] overflow-hidden border-border bg-surface p-0 text-foreground">
                <DialogHeader className="border-b border-border p-4 pr-12">
                    <DialogTitle className="flex items-center gap-2 text-base font-semibold">
                        <Palmtree className="h-4 w-4 text-info" aria-hidden="true" />
                        Membres en vacances
                    </DialogTitle>
                    <DialogDescription className="text-xs text-muted-foreground">
                        {count} absence{count > 1 ? "s" : ""} en cours aujourd&apos;hui.
                    </DialogDescription>
                </DialogHeader>
                <ul className="max-h-[min(58dvh,25rem)] space-y-1.5 overflow-y-auto p-4">
                    {members.map((member) => {
                        const start = formatDay(member.start);
                        const end = formatDay(member.end);
                        const period = end ? `du ${start} au ${end}` : `depuis le ${start} · sans date de fin`;
                        return (
                            <li
                                key={`${member.name}-${member.start}`}
                                className="flex items-center gap-3 rounded-lg border border-border bg-background/40 p-2.5"
                            >
                                <span className="relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-elevated text-xs font-semibold text-muted-foreground">
                                    {member.image ? (
                                        // eslint-disable-next-line @next/next/no-img-element
                                        <img src={member.image} alt="" className="h-full w-full object-cover" />
                                    ) : (
                                        member.name.slice(0, 2).toUpperCase()
                                    )}
                                </span>
                                <span className="min-w-0 flex-1">
                                    <span className="block truncate text-sm font-semibold text-foreground">{member.name}</span>
                                    <span className="block truncate text-caption text-muted-foreground">{period}</span>
                                </span>
                            </li>
                        );
                    })}
                </ul>
                <div className="flex items-center justify-between gap-2 border-t border-border px-4 py-3">
                    <span className="text-caption text-muted-foreground">Données réservées au staff</span>
                    <Link
                        href={`/dashboard/${guildId}/admin/absence`}
                        onClick={() => setOpen(false)}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-info hover:underline"
                    >
                        Suivi des absences
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                </div>
            </DialogContent>
        </Dialog>
    );
}
