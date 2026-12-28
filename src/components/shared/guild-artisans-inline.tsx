"use client";

import { useEffect, useState } from "react";
import { Loader2, Users } from "lucide-react";
import { MemberAvatar } from "@/components/shared/member-avatar";
import { getClass } from "@/lib/dofus-assets";
import {
    getRushMetierMembers,
    type RushMetierMember,
} from "@/server/actions/rush-metier-actions";
import { cn } from "@/lib/utils";

/**
 * Liste compacte des artisans de guilde qui pratiquent un métier donné.
 * S'appuie sur l'action existante `getRushMetierMembers` (lecture seule, cloisonnée guilde).
 */
export function GuildArtisansInline({
    guildId,
    metierName,
    requiredLevel = null,
    maxVisible = 6,
    title = "Artisans disponibles en guilde",
    className,
}: {
    guildId: string;
    metierName: string;
    requiredLevel?: number | null;
    maxVisible?: number;
    title?: string;
    className?: string;
}) {
    const [members, setMembers] = useState<RushMetierMember[]>([]);
    const [loading, setLoading] = useState(Boolean(guildId && metierName));
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        if (!guildId || !metierName) {
            setMembers([]);
            setLoading(false);
            setFailed(false);
            return;
        }
        let cancelled = false;
        setLoading(true);
        setFailed(false);
        setMembers([]);
        void getRushMetierMembers({
            guildId,
            metierName,
            requiredLevel: requiredLevel ?? null,
        })
            .then((result) => {
                if (cancelled) return;
                if (!result.success) {
                    setFailed(true);
                    setMembers([]);
                    return;
                }
                setMembers(result.data.members);
            })
            .catch(() => {
                if (!cancelled) {
                    setFailed(true);
                    setMembers([]);
                }
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [guildId, metierName, requiredLevel]);

    const qualified = requiredLevel != null ? members.filter((m) => m.qualified) : members;
    const visible = qualified.slice(0, maxVisible);
    const extra = qualified.length - visible.length;

    return (
        <div
            className={cn(
                "rounded-lg border border-border bg-surface/70 p-2.5",
                className,
            )}
        >
            <div className="flex items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 text-caption font-semibold text-muted-foreground">
                    <Users className="h-3.5 w-3.5" aria-hidden="true" />
                    {title}
                </p>
                {!loading && !failed && (
                    <span className="reg-mono text-caption text-muted-foreground">
                        {qualified.length} membre{qualified.length > 1 ? "s" : ""}
                    </span>
                )}
            </div>
            {loading ? (
                <p className="mt-2 flex items-center gap-1.5 text-caption text-muted-foreground">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    Recherche des artisans…
                </p>
            ) : failed ? (
                <p className="mt-2 text-caption text-muted-foreground">
                    Artisans momentanément indisponibles.
                </p>
            ) : qualified.length === 0 ? (
                <p className="mt-2 text-caption text-muted-foreground">
                    Aucun membre n&apos;a encore renseigné ce métier au niveau requis.
                </p>
            ) : (
                <ul className="mt-2 flex flex-wrap gap-1.5">
                    {visible.map((member) => {
                        const klass = member.classe ? getClass(member.classe) : null;
                        return (
                            <li
                                key={member.profileId}
                                className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-border bg-background/60 px-1.5 py-1"
                                title={`${member.name} — niveau ${member.level}`}
                            >
                                <span className="grid h-5 w-5 shrink-0 place-items-center overflow-hidden rounded-full border border-border bg-elevated">
                                    <MemberAvatar
                                        src={member.avatar ?? undefined}
                                        name={member.name}
                                        className="h-full w-full"
                                        fallbackClassName="text-[9px] font-semibold text-muted-foreground"
                                    />
                                </span>
                                {klass && (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img
                                        src={klass.icon}
                                        alt=""
                                        className="h-3.5 w-3.5 shrink-0 object-contain"
                                    />
                                )}
                                <span className="max-w-[110px] truncate text-caption font-semibold text-foreground">
                                    {member.name}
                                </span>
                                <span className="reg-mono shrink-0 text-[10px] font-semibold text-success">
                                    {member.level}
                                </span>
                            </li>
                        );
                    })}
                    {extra > 0 && (
                        <li className="inline-flex items-center rounded-md border border-border bg-background/60 px-2 py-1 text-caption text-muted-foreground">
                            +{extra} autre{extra > 1 ? "s" : ""}
                        </li>
                    )}
                </ul>
            )}
        </div>
    );
}
