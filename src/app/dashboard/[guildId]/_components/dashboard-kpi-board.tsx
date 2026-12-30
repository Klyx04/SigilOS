import Link from "next/link";
import {
    Activity,
    AlertTriangle,
    BarChart3,
    CalendarDays,
    Crown,
    Headphones,
    HeartHandshake,
    MessageSquare,
    TrendingDown,
    TrendingUp,
    Trophy,
    Users,
} from "lucide-react";
import type { DashboardKpis } from "@/server/actions/dashboard-kpi-actions";
import { formatVoiceHours, type DashboardMonthlyGrowth, type DashboardWeeklyActivity } from "@/lib/dashboard-kpi";
import { getClass } from "@/lib/dofus-assets";
import { GameIcon } from "@/components/shared/game-icon";
import { VacationMembersDialog } from "./vacation-members-dialog";

function formatInt(value: number): string {
    return value.toLocaleString("fr-FR");
}

function formatEventDate(iso: string): string {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "—";
    return date.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short", timeZone: "Europe/Paris" });
}

function formatTime(iso: string): string {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "—";
    return date.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });
}

function formatSeniority(days: number): string {
    if (!Number.isFinite(days) || days <= 0) return "0 j";
    if (days >= 365) {
        const years = days / 365;
        return `${years.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} an${years >= 2 ? "s" : ""}`;
    }
    if (days >= 30) return `${Math.round(days / 30)} mois`;
    return `${Math.round(days)} j`;
}

/** Graphique SVG léger : barres arrivées (accent) / départs (avertissement) sur 6 mois. */
function GrowthChart({ data }: { data: DashboardMonthlyGrowth[] }) {
    const max = Math.max(1, ...data.flatMap((d) => [d.joins, d.leaves]));
    const width = 270;
    const height = 108;
    const baseline = 78;
    const top = 10;
    const groupWidth = width / Math.max(1, data.length);
    const barWidth = Math.min(11, groupWidth / 4.2);

    return (
        <svg
            viewBox={`0 0 ${width} ${height}`}
            role="img"
            aria-label="Arrivées et départs des six derniers mois"
            className="da-dash-chart"
            preserveAspectRatio="none"
        >
            <line x1="0" y1={baseline} x2={width} y2={baseline} className="da-dash-chart-axis" />
            {data.map((month, index) => {
                const cx = index * groupWidth + groupWidth / 2;
                const joinHeight = Math.max(2, ((baseline - top) * month.joins) / max);
                const leaveHeight = Math.max(2, ((baseline - top) * month.leaves) / max);
                return (
                    <g key={month.key}>
                        <rect
                            x={cx - barWidth - 1.5}
                            y={baseline - joinHeight}
                            width={barWidth}
                            height={joinHeight}
                            rx={2}
                            className="da-dash-chart-join"
                        >
                            <title>{`${month.label} : ${month.joins} arrivée(s)`}</title>
                        </rect>
                        <rect
                            x={cx + 1.5}
                            y={baseline - leaveHeight}
                            width={barWidth}
                            height={leaveHeight}
                            rx={2}
                            className="da-dash-chart-leave"
                        >
                            <title>{`${month.label} : ${month.leaves} départ(s)`}</title>
                        </rect>
                        <text x={cx} y={baseline + 15} textAnchor="middle" className="da-dash-chart-label">
                            {month.label}
                        </text>
                    </g>
                );
            })}
        </svg>
    );
}

/** Graphique SVG léger : activité des 7 derniers jours. */
function WeeklyChart({ data }: { data: DashboardWeeklyActivity[] }) {
    const max = Math.max(1, ...data.map((d) => d.count));
    const width = 270;
    const height = 96;
    const baseline = 70;
    const top = 8;
    const groupWidth = width / Math.max(1, data.length);
    const barWidth = Math.min(20, groupWidth - 8);

    return (
        <svg
            viewBox={`0 0 ${width} ${height}`}
            role="img"
            aria-label="Activité de guilde des sept derniers jours"
            className="da-dash-chart"
            preserveAspectRatio="none"
        >
            <line x1="0" y1={baseline} x2={width} y2={baseline} className="da-dash-chart-axis" />
            {data.map((day, index) => {
                const cx = index * groupWidth + groupWidth / 2;
                const barHeight = day.count > 0 ? Math.max(3, ((baseline - top) * day.count) / max) : 0;
                return (
                    <g key={day.key}>
                        {barHeight > 0 && (
                            <rect
                                x={cx - barWidth / 2}
                                y={baseline - barHeight}
                                width={barWidth}
                                height={barHeight}
                                rx={2}
                                className="da-dash-chart-join"
                            >
                                <title>{`${day.label} : ${day.count} action(s)`}</title>
                            </rect>
                        )}
                        <text x={cx} y={baseline + 15} textAnchor="middle" className="da-dash-chart-label">
                            {day.label}
                        </text>
                    </g>
                );
            })}
        </svg>
    );
}

const CLASS_FALLBACK_ICON = "/assets/dofus/game-icons/question-mark.png";

function classIconFor(label: string): string {
    if (label === "Autres" || label === "Inconnu") return CLASS_FALLBACK_ICON;
    return getClass(label)?.icon ?? CLASS_FALLBACK_ICON;
}

function KpiStat({ label, value, hint }: { label: string; value: string; hint?: string }) {
    return (
        <div className="da-dash-stat">
            <dt className="text-caption text-muted-foreground">{label}</dt>
            <dd className="da-mono text-lg font-semibold text-foreground">{value}</dd>
            {hint && <p className="text-caption text-muted-foreground">{hint}</p>}
        </div>
    );
}

export function DashboardKpiBoard({ guildId, data }: { guildId: string; data: DashboardKpis }) {
    const { members, progression, activity, records } = data;
    const monthDelta = members.joinsMonth - members.leavesMonth;
    const alerts = [
        members.trialsExpired > 0
            ? { href: `/dashboard/${guildId}/admin/members`, label: `${members.trialsExpired} essai${members.trialsExpired > 1 ? "s" : ""} échu${members.trialsExpired > 1 ? "s" : ""} à trancher`, tone: "warn" as const }
            : null,
        activity.pollsActive > 0
            ? { href: `/dashboard/${guildId}/sondages`, label: `${activity.pollsActive} sondage${activity.pollsActive > 1 ? "s" : ""} ouvert${activity.pollsActive > 1 ? "s" : ""}`, tone: "info" as const }
            : null,
    ].filter((item): item is NonNullable<typeof item> => item !== null);

    return (
        <div className="da-dash-panel da-dash-kpi-board p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                    <p className="reg-eyebrow flex items-center gap-2">
                        <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
                        Tableau de bord KPI
                    </p>
                    <h2 className="da-dash-section-title mt-1">Pilotage de la guilde</h2>
                    <p className="mt-1 text-xs text-muted-foreground">
                        Vue staff — données agrégées, mises à jour à {formatTime(data.generatedAt)}.
                    </p>
                </div>
                <span className="da-dash-chip">Staff</span>
            </div>

            {(alerts.length > 0 || members.onVacation > 0) && (
                <ul className="mt-3 flex flex-wrap gap-2" aria-label="Alertes staff">
                    {members.onVacation > 0 && (
                        <li>
                            <VacationMembersDialog guildId={guildId} members={members.vacations} />
                        </li>
                    )}
                    {alerts.map((alert) => (
                        <li key={alert.href + alert.label}>
                            <Link
                                href={alert.href}
                                className="da-dash-alert"
                                data-tone={alert.tone}
                            >
                                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                {alert.label}
                            </Link>
                        </li>
                    ))}
                </ul>
            )}

            <div className="da-dash-kpi-grid mt-4">
                {/* Membres & présence */}
                <article className="da-dash-kpi-card" data-tone="members">
                    <header className="da-dash-kpi-head">
                        <Users className="h-4 w-4" aria-hidden="true" />
                        <h3>Membres &amp; présence</h3>
                    </header>
                    <dl className="da-dash-stats">
                        <KpiStat label="Actifs" value={formatInt(members.active)} />
                        <KpiStat label="Part actifs" value={`${members.retentionRate} %`} hint="sur les profils gérés" />
                        <KpiStat
                            label="Ce mois"
                            value={`${monthDelta >= 0 ? "+" : ""}${monthDelta}`}
                            hint={`${members.joinsMonth} arrivée(s) · ${members.leavesMonth} départ(s) enregistré(s)`}
                        />
                        <KpiStat label="En vacances" value={formatInt(members.onVacation)} />
                        <KpiStat
                            label="Essais"
                            value={formatInt(members.trialsRunning)}
                            hint={members.trialsExpired > 0 ? `${members.trialsExpired} échu(s)` : "en cours"}
                        />
                    </dl>
                    <div className="mt-3 flex items-center gap-2 text-caption text-muted-foreground">
                        {monthDelta > 0 ? (
                            <TrendingUp className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                        ) : monthDelta < 0 ? (
                            <TrendingDown className="h-3.5 w-3.5 text-danger" aria-hidden="true" />
                        ) : null}
                        <span>Croissance sur 6 mois</span>
                    </div>
                    <GrowthChart data={members.growth} />
                </article>

                {/* Progression guilde */}
                <article className="da-dash-kpi-card" data-tone="progression">
                    <header className="da-dash-kpi-head">
                        <Trophy className="h-4 w-4" aria-hidden="true" />
                        <h3>Progression guilde</h3>
                    </header>
                    <dl className="da-dash-stats">
                        {data.questsEnabled && (
                            <KpiStat label="Avancement Dofus" value={`${progression.dofusCompletionRate} %`} hint="moyenne des membres suivis" />
                        )}
                        {data.successesEnabled && (
                            <KpiStat label="Succès validés ce mois" value={formatInt(progression.successesMonth)} />
                        )}
                        {!data.questsEnabled && !data.successesEnabled && (
                            <KpiStat label="Progression de jeu" value="—" hint="Modules Objectif Dofus et Succès désactivés" />
                        )}
                    </dl>
                    <div className="mt-3 space-y-2">
                        <p className="text-caption text-muted-foreground">Répartition des classes ({formatInt(progression.classes.total)} actifs)</p>
                        {progression.classes.entries.length > 0 ? (
                            progression.classes.entries.map((row) => (
                                <div key={row.classe} className="da-dash-class-row">
                                    <GameIcon src={classIconFor(row.classe)} className="h-4 w-4 shrink-0" />
                                    <span className="w-20 shrink-0 truncate text-xs font-medium text-foreground" title={row.classe}>
                                        {row.classe}
                                    </span>
                                    <span className="da-dash-bar" aria-hidden="true">
                                        <span style={{ width: `${Math.max(4, row.share)}%` }} />
                                    </span>
                                    <span className="da-mono w-12 shrink-0 text-right text-caption text-muted-foreground">
                                        {row.count} · {row.share} %
                                    </span>
                                </div>
                            ))
                        ) : (
                            <p className="text-xs text-muted-foreground">Aucune classe renseignée.</p>
                        )}
                    </div>
                </article>

                {/* Agenda & groupes */}
                <article className="da-dash-kpi-card" data-tone="agenda">
                    <header className="da-dash-kpi-head">
                        <CalendarDays className="h-4 w-4" aria-hidden="true" />
                        <h3>Agenda &amp; groupes</h3>
                    </header>
                    <dl className="da-dash-stats">
                        {data.calendarEnabled && (
                            <KpiStat label="Sorties à venir" value={formatInt(activity.upcomingEvents)} />
                        )}
                        <KpiStat label="Groupes actifs" value={formatInt(activity.activeGroups)} />
                        <KpiStat label="Remplissage groupes" value={`${activity.groupFillRate} %`} />
                        {data.pollsEnabled && (
                            <KpiStat label="Sondages ouverts" value={formatInt(activity.pollsActive)} />
                        )}
                    </dl>
                    <div className="mt-3 space-y-1.5">
                        <p className="text-caption text-muted-foreground">Prochain rendez-vous</p>
                        {!data.calendarEnabled ? (
                            <p className="text-xs text-muted-foreground">Module Calendrier désactivé.</p>
                        ) : activity.nextEvent ? (
                            <Link
                                href={`/dashboard/${guildId}/calendar`}
                                className="da-dash-next-event"
                            >
                                <span className="min-w-0 truncate font-semibold">{activity.nextEvent.title}</span>
                                <span className="shrink-0 text-caption text-muted-foreground">
                                    {formatEventDate(activity.nextEvent.startDate)}
                                </span>
                            </Link>
                        ) : (
                            <p className="text-xs text-muted-foreground">Aucune sortie programmée.</p>
                        )}
                    </div>
                </article>

                {/* Activité & engagement */}
                <article className="da-dash-kpi-card" data-tone="activity">
                    <header className="da-dash-kpi-head">
                        <Activity className="h-4 w-4" aria-hidden="true" />
                        <h3>Activité &amp; engagement</h3>
                    </header>
                    <dl className="da-dash-stats">
                        <KpiStat label="Messages Discord" value={formatInt(activity.discordMessagesTotal)} />
                        <KpiStat label="Vocal cumulé" value={activity.discordVoiceHours} />
                        <KpiStat label="Actifs Discord 7 j" value={formatInt(activity.discordActive7d)} />
                        <KpiStat label="Actions guilde 7 j" value={formatInt(activity.guildActivity7d)} />
                    </dl>
                    <div className="mt-3 flex items-center gap-2 text-caption text-muted-foreground">
                        <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Activité guilde (7 derniers jours)</span>
                    </div>
                    <WeeklyChart data={activity.weeklyActivity} />
                </article>

                {/* Records & arrivées */}
                <article className="da-dash-kpi-card da-dash-kpi-card-records" data-tone="records">
                    <header className="da-dash-kpi-head">
                        <Crown className="h-4 w-4" aria-hidden="true" />
                        <h3>Records &amp; arrivées</h3>
                    </header>
                    <dl className="da-dash-stats da-dash-stats-single">
                        {records.topXp && data.missionsEnabled && !data.vitrineMode && (
                            <KpiStat
                                label="Plus d'XP"
                                value={records.topXp.name}
                                hint={`${formatInt(records.topXp.value)} XP`}
                            />
                        )}
                        <KpiStat
                            label="Doyen de la guilde"
                            value={records.oldest ? records.oldest.name : "—"}
                            hint={records.oldest ? `${formatInt(records.oldest.days)} jours` : undefined}
                        />
                    </dl>
                    <div className="mt-3">
                        <p className="text-caption text-muted-foreground">Derniers membres arrivés</p>
                        <ul className="da-dash-recents mt-1.5 space-y-1.5">
                            {records.recentMembers.length > 0 ? (
                                records.recentMembers.map((member) => (
                                    <li key={member.name + member.joinedAt} className="flex items-center justify-between gap-2 text-xs">
                                        <span className="inline-flex min-w-0 items-center gap-2">
                                            <span className="da-dash-avatar" aria-hidden="true">
                                                {member.image ? (
                                                    // eslint-disable-next-line @next/next/no-img-element
                                                    <img src={member.image} alt="" className="h-full w-full object-cover" />
                                                ) : (
                                                    member.name.slice(0, 1).toUpperCase()
                                                )}
                                            </span>
                                            <span className="truncate font-medium text-foreground">{member.name}</span>
                                        </span>
                                        <time className="shrink-0 text-caption text-muted-foreground" dateTime={member.joinedAt}>
                                            {formatEventDate(member.joinedAt)}
                                        </time>
                                    </li>
                                ))
                            ) : (
                                <li className="text-xs text-muted-foreground">Aucun membre récent.</li>
                            )}
                        </ul>
                    </div>
                </article>

                {/* Assiduité Discord */}
                <article className="da-dash-kpi-card" data-tone="discord">
                    <header className="da-dash-kpi-head">
                        <Headphones className="h-4 w-4" aria-hidden="true" />
                        <h3>Assiduité Discord</h3>
                    </header>
                    <dl className="da-dash-stats">
                        <KpiStat
                            label="Présence 7 j"
                            value={`${activity.discordPresenceRate} %`}
                            hint={`${formatInt(activity.discordActive7d)} actif(s) sur ${formatInt(members.active)}`}
                        />
                        <KpiStat
                            label="Messages / actif"
                            value={formatInt(activity.discordMessagesPerActive)}
                            hint="cumulés"
                        />
                        <KpiStat label="Actifs messages 7 j" value={formatInt(activity.discordActiveMessages7d)} />
                        <KpiStat label="Actifs vocal 7 j" value={formatInt(activity.discordActiveVoice7d)} />
                        <KpiStat
                            label="Vocal / actif"
                            value={formatVoiceHours(activity.discordVoiceSecondsPerActive)}
                            hint="cumulé"
                        />
                    </dl>
                    <div className="mt-3">
                        <div className="flex items-center justify-between gap-2 text-caption text-muted-foreground">
                            <span>Présence Discord sur 7 jours</span>
                            <span className="da-mono text-foreground">{activity.discordPresenceRate} %</span>
                        </div>
                        <span className="da-dash-bar mt-1.5" aria-hidden="true">
                            <span style={{ width: `${Math.max(3, activity.discordPresenceRate)}%` }} />
                        </span>
                    </div>
                </article>

                {/* Ancienneté & fidélité */}
                <article className="da-dash-kpi-card" data-tone="loyalty">
                    <header className="da-dash-kpi-head">
                        <HeartHandshake className="h-4 w-4" aria-hidden="true" />
                        <h3>Ancienneté &amp; fidélité</h3>
                    </header>
                    <dl className="da-dash-stats">
                        <KpiStat
                            label="Ancienneté moyenne"
                            value={formatSeniority(members.avgSeniorityDays)}
                            hint={`${formatInt(members.avgSeniorityDays)} jours`}
                        />
                        <KpiStat
                            label="Membres ≥ 1 an"
                            value={`${members.membersOverYearShare} %`}
                            hint={`${formatInt(members.membersOverYear)} membre(s)`}
                        />
                        <KpiStat label="Arrivées 6 mois" value={formatInt(members.joins6m)} />
                        <KpiStat
                            label="Solde 6 mois"
                            value={`${members.net6m >= 0 ? "+" : ""}${members.net6m}`}
                            hint={`${formatInt(members.joins6m)} arrivée(s) · ${formatInt(members.leaves6m)} départ(s) enregistré(s)`}
                        />
                    </dl>
                    <div className="mt-3">
                        <div className="flex items-center justify-between gap-2 text-caption text-muted-foreground">
                            <span>Fidélité (membres depuis ≥ 1 an)</span>
                            <span className="da-mono text-foreground">{members.membersOverYearShare} %</span>
                        </div>
                        <span className="da-dash-bar mt-1.5" aria-hidden="true">
                            <span style={{ width: `${Math.max(3, members.membersOverYearShare)}%` }} />
                        </span>
                    </div>
                </article>
            </div>
        </div>
    );
}
