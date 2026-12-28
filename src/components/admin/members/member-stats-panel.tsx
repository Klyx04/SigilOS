"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import {
    MEMBER_STATS_PERIODS,
    type MemberActivityReport,
    type MemberStatsPeriod,
} from "@/lib/member-stats";
import { getMemberActivityReport } from "@/server/actions/member-stats-actions";
import { cn } from "@/lib/utils";

function formatMinutes(total: number): string {
    if (total < 60) return `${total} min`;
    const hours = Math.floor(total / 60);
    const mins = total % 60;
    return mins === 0 ? `${hours} h` : `${hours} h ${mins}`;
}

function formatDay(iso: string | null): string {
    if (!iso) return "—";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "—";
    return format(date, "dd/MM/yyyy", { locale: fr });
}

function StatTile({ label, value, hint }: { label: string; value: string; hint?: string }) {
    return (
        <div className="rounded-md border border-border bg-surface p-3">
            <p className="text-caption uppercase text-muted-foreground">{label}</p>
            <p className="mt-1 tabular-nums text-sm font-semibold text-foreground">{value}</p>
            {hint && <p className="mt-0.5 text-[11px] text-muted-foreground">{hint}</p>}
        </div>
    );
}

/**
 * Onglet staff « Statistiques » de la fiche membre (Lot 1 de PLAN-STATS-MEMBRE).
 * Lecture consolidée des sources existantes, 0 migration.
 */
export function MemberStatsPanel({
    guildId,
    subject,
    displayName,
}: {
    guildId: string;
    subject: { profileId?: string | null; discordId?: string | null };
    displayName: string;
}) {
    const [period, setPeriod] = useState<MemberStatsPeriod>("30d");
    const [report, setReport] = useState<MemberActivityReport | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);
    const subjectKey = `${subject.profileId ?? ""}|${subject.discordId ?? ""}`;

    useEffect(() => {
        let active = true;
        setLoading(true);
        setError(null);
        getMemberActivityReport(guildId, subject, period)
            .then((res) => {
                if (!active) return;
                if (res.success && res.data) {
                    setReport(res.data);
                } else {
                    setReport(null);
                    setError(res.error || "Statistiques indisponibles");
                }
            })
            .catch(() => {
                if (active) setError("Statistiques indisponibles");
            })
            .finally(() => {
                if (active) setLoading(false);
            });
        return () => {
            active = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [guildId, subjectKey, period]);

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground">
                    Bilan consolidé de <strong className="text-foreground">{displayName}</strong>
                </p>
                <div className="inline-flex items-center gap-1 rounded-md border border-border bg-surface p-0.5" role="group" aria-label="Période des statistiques">
                    {MEMBER_STATS_PERIODS.map((p) => (
                        <button
                            key={p.id}
                            type="button"
                            onClick={() => setPeriod(p.id)}
                            aria-pressed={period === p.id}
                            className={cn(
                                "min-h-8 rounded px-2.5 text-xs font-medium transition-colors",
                                period === p.id
                                    ? "bg-accent-soft text-accent"
                                    : "text-muted-foreground hover:text-foreground",
                            )}
                        >
                            {p.label}
                        </button>
                    ))}
                </div>
            </div>

            {loading ? (
                <div className="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground" role="status">
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Agrégation des statistiques…
                </div>
            ) : error || !report ? (
                <p className="rounded-md border border-border-strong bg-surface p-3 text-xs text-muted-foreground">
                    {error || "Statistiques indisponibles."}
                </p>
            ) : (
                <div className="space-y-4">
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        <StatTile
                            label="Messages (cumul)"
                            value={report.discord.messagesTotal.toLocaleString("fr-FR")}
                            hint={report.discord.firstSeenAt ? `Mesuré dès ${formatDay(report.discord.firstSeenAt)}` : undefined}
                        />
                        <StatTile
                            label="Vocal (cumul)"
                            value={formatMinutes(report.discord.voiceMinutesTotal)}
                        />
                        <StatTile
                            label="Dernière vue site"
                            value={formatDay(report.lastSeenAt)}
                        />
                        <StatTile
                            label="Dernière activité"
                            value={formatDay(report.lastActivityAt)}
                        />
                    </div>

                    {report.source === "discordOnly" ? (
                        <p className="rounded-md border border-border bg-surface p-3 text-xs text-muted-foreground">
                            Membre Discord hors dashboard : seules les mesures Discord brutes sont disponibles.
                        </p>
                    ) : (
                        <>
                            {report.counters && (
                                <section className="space-y-2">
                                    <p className="text-caption uppercase tracking-wide text-muted-foreground">
                                        Compteurs cumulés (profil)
                                    </p>
                                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                                        <StatTile label="XP" value={report.counters.xp.toLocaleString("fr-FR")} />
                                        <StatTile label="Contrib." value={report.counters.contributionPoints.toLocaleString("fr-FR")} />
                                        <StatTile label="Guildatons" value={report.counters.guildatons.toLocaleString("fr-FR")} />
                                        <StatTile label="Succès" value={report.counters.achievementPoints.toLocaleString("fr-FR")} />
                                        <StatTile label="Entraide" value={report.counters.entraidePoints.toLocaleString("fr-FR")} />
                                    </div>
                                </section>
                            )}

                            <section className="space-y-2">
                                <p className="text-caption uppercase tracking-wide text-muted-foreground">
                                    Activité sur la période ({MEMBER_STATS_PERIODS.find((p) => p.id === report.period)?.label})
                                </p>
                                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                                    {report.dj && (
                                        <StatTile
                                            label="Donjons & Quêtes"
                                            value={`${report.dj.created} créés · ${report.dj.joined} rejoints`}
                                        />
                                    )}
                                    {report.events && (
                                        <StatTile
                                            label="Événements"
                                            value={`${report.events.created} créés · ${report.events.joined} inscrits`}
                                        />
                                    )}
                                    {report.dreamRunsJoined !== null && (
                                        <StatTile
                                            label="Songes"
                                            value={`${report.dreamRunsJoined} run${report.dreamRunsJoined > 1 ? "s" : ""}`}
                                        />
                                    )}
                                    {report.polls && (
                                        <StatTile
                                            label="Sondages"
                                            value={`${report.polls.total} vote${report.polls.total > 1 ? "s" : ""}`}
                                            hint={`${report.polls.classic} site · ${report.polls.postDates} dates · ${report.polls.discordPolls} Discord`}
                                        />
                                    )}
                                    {report.loans && (
                                        <StatTile
                                            label="Prêts"
                                            value={`${report.loans.given} prêtés · ${report.loans.received} reçus`}
                                        />
                                    )}
                                    {report.kamaDonations && (
                                        <StatTile
                                            label="Dons kamas"
                                            value={`${report.kamaDonations.count}`}
                                            hint={`${report.kamaDonations.totalAmount.toLocaleString("fr-FR")} k validés`}
                                        />
                                    )}
                                    {report.achievementSubmissions !== null && (
                                        <StatTile
                                            label="Succès validés"
                                            value={String(report.achievementSubmissions)}
                                        />
                                    )}
                                    {report.raidPresence && (
                                        <StatTile
                                            label="Présences raids"
                                            value={`${report.raidPresence.present} P · ${report.raidPresence.noShow} NS`}
                                            hint={`${report.raidPresence.warned} prév. · ${report.raidPresence.excused} exc.`}
                                        />
                                    )}
                                </div>
                            </section>
                        </>
                    )}
                </div>
            )}
        </div>
    );
}
