"use client";

import { useCallback, useEffect, useState } from "react";
import {
    AlertTriangle,
    CheckCircle2,
    ChevronDown,
    ChevronUp,
    Clock,
    Copy,
    Database,
    FileSearch,
    HardDrive,
    RefreshCw,
    ScrollText,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import {
    getGameDataClientSnapshotsAction,
    getGameDataIconPackStatusAction,
} from "@/server/actions/game-data-snapshot-actions";
import {
    getGameDataChangelogConfigAction,
    publishGameDataChangelogAction,
} from "@/server/actions/game-data-changelog-actions";
import {
    getGameDataAuditReportAction,
    runGameDataAuditAction,
} from "@/server/actions/game-data-audit-actions";
import type { GameDataClientSnapshotView } from "@/lib/game-data-client-snapshots";
import type { GameDataAuditReport, GameDataAuditSample } from "@/lib/game-data-audit";
import {
    GAME_DATA_ICON_FAMILIES,
    GAME_DATA_ICON_FAMILY_LABEL,
    type GameDataIconPackStatusView,
} from "@/lib/game-data-icon-pack";
import type { GameDataJournalDataset } from "@/lib/game-data-changelog";
import { GameDataChangeLogModal } from "./GameDataChangeLogModal";

/**
 * God — snapshots du client Dofus reçus par la route machine (Lot 2).
 *
 * Lecture seule : la réception vient de l'outil privé `client-siphon` sur le PC (tâche
 * planifiée `sync`). Aucune action n'écrit dans les données de jeu ici ; le journal par
 * dataset s'ouvre dans la modale existante (`GameDataChangeLogModal`).
 */

function formatBytes(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes <= 0) return "0 Ko";
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
    return `${Math.round(bytes / 1024)} Ko`;
}

function formatWhen(iso: string | null): string {
    if (!iso) return "—";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" });
}

function SnapshotStatusChip({ status }: { status: string }) {
    if (status === "COMPLETE") {
        return (
            <span className="inline-flex items-center gap-1 rounded-lg border border-success/40 bg-success/10 px-2 py-0.5 text-[11px] font-bold text-success">
                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                Complet
            </span>
        );
    }
    return (
        <span className="inline-flex items-center gap-1 rounded-lg border border-warning/40 bg-warning/10 px-2 py-0.5 text-[11px] font-bold text-warning">
            <Clock className="h-3 w-3" aria-hidden="true" />
            Réception en cours
        </span>
    );
}

function AnomalyChip() {
    return (
        <span className="inline-flex items-center gap-1 rounded-lg border border-danger/40 bg-danger/10 px-2 py-0.5 text-[11px] font-bold text-danger">
            <AlertTriangle className="h-3 w-3" aria-hidden="true" />
            Anomalie — publication bloquée
        </span>
    );
}

function AuditSampleList({
    title,
    count,
    samples,
}: {
    title: string;
    count: number;
    samples: GameDataAuditSample[];
}) {
    if (count <= 0) return null;
    return (
        <div className="min-w-0">
            <p className="text-[11px] font-bold text-foreground">
                {title} ({count.toLocaleString("fr-FR")})
            </p>
            {samples.length > 0 ? (
                <ul className="mt-1 space-y-0.5 text-[11px] text-muted-foreground">
                    {samples.map((sample, index) => (
                        <li key={`${sample.id}-${index}`} className="break-words">
                            <span className="font-mono text-foreground">{sample.id}</span>
                            {sample.name ? ` — ${sample.name}` : ""}
                            {sample.detail ? ` (${sample.detail})` : ""}
                        </li>
                    ))}
                </ul>
            ) : (
                <p className="mt-1 text-[11px] text-muted-foreground">Aucun échantillon.</p>
            )}
            {count > samples.length ? (
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                    + {(count - samples.length).toLocaleString("fr-FR")} autre(s) (voir JSON).
                </p>
            ) : null}
        </div>
    );
}

export function GameDataClientSnapshotsPanel({
    variant = "full",
    onOpenClient,
}: {
    variant?: "full" | "compact";
    onOpenClient?: () => void;
} = {}) {
    const [snapshots, setSnapshots] = useState<GameDataClientSnapshotView[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [expanded, setExpanded] = useState<Record<string, boolean>>({});
    const [journal, setJournal] = useState<{ dataset: GameDataJournalDataset; label: string } | null>(null);
    const [channelConfigured, setChannelConfigured] = useState<boolean | null>(null);
    const [publishingId, setPublishingId] = useState<string | null>(null);
    const [anomalyConfirm, setAnomalyConfirm] = useState<{ id: string; refresh: boolean } | null>(null);
    const [audit, setAudit] = useState<GameDataAuditReport | null>(null);
    const [auditBusy, setAuditBusy] = useState(false);
    const [auditOpenFamily, setAuditOpenFamily] = useState<string | null>(null);
    const [iconPack, setIconPack] = useState<GameDataIconPackStatusView | null | undefined>(undefined);
    const [iconPackState, setIconPackState] = useState<"loading" | "ready" | "error">("loading");

    const load = useCallback(async () => {
        setBusy(true);
        try {
            const [res, config, auditRes, iconRes] = await Promise.all([
                getGameDataClientSnapshotsAction(variant === "compact" ? 1 : 10),
                getGameDataChangelogConfigAction(),
                variant === "full" ? getGameDataAuditReportAction() : Promise.resolve({ success: false } as const),
                getGameDataIconPackStatusAction(),
            ]);
            if (config.success && config.data) setChannelConfigured(config.data.channelConfigured);
            if (auditRes && auditRes.success && "data" in auditRes) setAudit(auditRes.data ?? null);
            if (iconRes.success && "data" in iconRes) {
                setIconPack(iconRes.data ?? null);
                setIconPackState("ready");
            } else {
                setIconPackState("error");
            }
            if (res.success && res.data) {
                setSnapshots(res.data);
                setError(null);
            } else {
                setError(res.error || "Snapshots indisponibles");
            }
        } finally {
            setBusy(false);
        }
    }, [variant]);

    const runAudit = async () => {
        if (auditBusy) return;
        setAuditBusy(true);
        try {
            const res = await runGameDataAuditAction();
            if (res.success && res.data) {
                setAudit(res.data);
                toast.success("Audit terminé (lecture seule).");
            } else {
                toast.error(res.error || "Audit impossible");
            }
        } finally {
            setAuditBusy(false);
        }
    };

    const copyAuditJson = async () => {
        if (!audit) return;
        try {
            await navigator.clipboard.writeText(JSON.stringify(audit, null, 2));
            toast.success("Rapport JSON copié.");
        } catch {
            toast.error("Copie impossible depuis ce navigateur.");
        }
    };

    const publishChangelog = async (
        snapshot: GameDataClientSnapshotView,
        allowAnomaly: boolean,
        refresh = false,
    ) => {
        setPublishingId(snapshot.id);
        try {
            const res = await publishGameDataChangelogAction(snapshot.id, { allowAnomaly, refresh });
            if (res.success) {
                toast.success(refresh ? "Message Discord mis à jour." : "Changelog publié sur Discord.");
                setAnomalyConfirm(null);
                await load();
            } else {
                toast.error(res.error || "Publication impossible");
            }
        } finally {
            setPublishingId(null);
        }
    };

    useEffect(() => {
        void load();
    }, [load]);

    if (variant === "compact") {
        const latest = snapshots?.[0] ?? null;
        return (
            <div className="rounded-xl border border-border/70 bg-surface/40 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <Database className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                        <span className="text-xs font-bold text-foreground">Version client Dofus</span>
                        {latest ? (
                            <span className="rounded-lg border border-primary/40 bg-primary/10 px-2 py-0.5 text-xs font-bold text-primary">
                                {latest.clientVersion}
                            </span>
                        ) : (
                            <span className="text-xs text-muted-foreground">aucun snapshot reçu</span>
                        )}
                        {latest && latest.status !== "COMPLETE" ? <SnapshotStatusChip status={latest.status} /> : null}
                        {latest?.anomaly ? <AnomalyChip /> : null}
                        {latest?.completedAt ? (
                            <span className="text-[11px] text-muted-foreground">
                                reçu le {formatWhen(latest.completedAt)}
                            </span>
                        ) : null}
                    </div>
                    <div className="flex items-center gap-2">
                        {onOpenClient ? (
                            <button
                                type="button"
                                onClick={onOpenClient}
                                className="rounded-lg border border-border px-2.5 py-1 text-[11px] font-bold text-muted-foreground transition-colors hover:bg-elevated hover:text-foreground"
                            >
                                Voir les snapshots
                            </button>
                        ) : null}
                        <button
                            type="button"
                            onClick={() => void load()}
                            disabled={busy}
                            aria-label="Rafraîchir les snapshots client"
                            className="rounded-lg border border-border p-1.5 text-muted-foreground transition-colors hover:bg-elevated hover:text-foreground disabled:opacity-50"
                        >
                            <RefreshCw className={cn("h-3.5 w-3.5", busy && "animate-spin")} aria-hidden="true" />
                        </button>
                    </div>
                </div>
                {error ? <p className="mt-2 text-[11px] text-danger">{error}</p> : null}
                <p className="mt-1 text-[11px] text-muted-foreground">
                    Snapshots poussés par l&apos;outil privé (PC) — aucune écriture dans les données de jeu.
                </p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                    Icônes client F7 :{" "}
                    {iconPackState === "loading" ? (
                        "lecture…"
                    ) : iconPack ? (
                        <span className="font-bold text-foreground">
                            {iconPack.clientVersion} · {iconPack.totalEntries.toLocaleString("fr-FR")} fichiers
                        </span>
                    ) : iconPackState === "error" ? (
                        <span className="text-danger">état indisponible</span>
                    ) : (
                        "aucun pack installé"
                    )}
                </p>
            </div>
        );
    }

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                    <h3 className="flex items-center gap-2 text-sm font-bold text-foreground">
                        <Database className="h-4 w-4 text-primary" aria-hidden="true" />
                        Outil client Dofus — snapshots reçus
                    </h3>
                    <p className="mt-1 max-w-3xl text-[11px] leading-relaxed text-muted-foreground">
                        L&apos;outil privé (<code>client-siphon</code>, sur le PC) extrait les 31 datasets du client
                        et envoie le snapshot à la bêta via la route machine dédiée. Ici : lecture seule,
                        métadonnées, changements et journal. <strong>Aucune écriture dans les données de jeu.</strong>
                    </p>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                        Changelog Discord :{" "}
                        {channelConfigured === null ? (
                            <span>vérification…</span>
                        ) : channelConfigured ? (
                            <span className="font-bold text-success">salon configuré</span>
                        ) : (
                            <span className="font-bold text-warning">
                                salon non configuré — définir GAME_DATA_CHANGELOG_CHANNEL_ID sur la bêta
                            </span>
                        )}
                        <span> · publication automatique si changements réels et zéro anomalie, sinon manuelle ci-dessous.</span>
                    </p>
                </div>
                <button
                    type="button"
                    onClick={() => void load()}
                    disabled={busy}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-[11px] font-bold text-muted-foreground transition-colors hover:bg-elevated hover:text-foreground disabled:opacity-50"
                >
                    <RefreshCw className={cn("h-3.5 w-3.5", busy && "animate-spin")} aria-hidden="true" />
                    Rafraîchir
                </button>
            </div>

            {error ? (
                <p className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger">{error}</p>
            ) : null}

            <section className="min-w-0 space-y-2 rounded-xl border border-border/70 bg-card/60 p-4">
                <h4 className="flex items-center gap-2 text-sm font-bold text-foreground">
                    <HardDrive className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                    Icônes client (F7)
                </h4>
                {iconPackState === "loading" ? (
                    <p className="text-[11px] text-muted-foreground">Lecture de l&apos;état du pack…</p>
                ) : iconPack ? (
                    <>
                        <p className="text-[11px] text-muted-foreground">
                            Pack client <strong className="text-foreground">{iconPack.clientVersion}</strong>{" "}
                            ({iconPack.scale}) installé le {formatWhen(iconPack.installedAt)} ·{" "}
                            {iconPack.totalEntries.toLocaleString("fr-FR")} fichiers ·{" "}
                            {formatBytes(iconPack.totalBytes)}
                        </p>
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                            {GAME_DATA_ICON_FAMILIES.map((family) => (
                                <div key={family} className="rounded-lg border border-border/60 bg-surface/40 px-2.5 py-1.5">
                                    <p className="truncate text-[10px] uppercase tracking-wide text-muted-foreground">
                                        {GAME_DATA_ICON_FAMILY_LABEL[family]}
                                    </p>
                                    <p className="text-xs font-bold text-foreground">
                                        {iconPack.counts[family].toLocaleString("fr-FR")}
                                    </p>
                                    <p className="text-[10px] text-muted-foreground">
                                        {formatBytes(iconPack.bytes[family])}
                                    </p>
                                </div>
                            ))}
                        </div>
                        {iconPack.lastRun ? (
                            <p className="text-[11px] text-muted-foreground">
                                Dernière application : {iconPack.lastRun.written.toLocaleString("fr-FR")} écrite(s),{" "}
                                {iconPack.lastRun.unchanged.toLocaleString("fr-FR")} inchangée(s),{" "}
                                {iconPack.lastRun.archived.toLocaleString("fr-FR")} archivée(s).
                            </p>
                        ) : null}
                    </>
                ) : iconPackState === "error" ? (
                    <p className="text-[11px] text-danger">État du pack d&apos;icônes indisponible.</p>
                ) : (
                    <p className="text-[11px] text-muted-foreground">
                        Aucun pack d&apos;icônes client installé : le repli local et le siphon DofusDB restent actifs.
                    </p>
                )}
            </section>

            <section className="min-w-0 space-y-3 rounded-xl border border-border/70 bg-card/60 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                        <h4 className="flex items-center gap-2 text-sm font-bold text-foreground">
                            <FileSearch className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                            Audit d&apos;obsolescence base ↔ snapshot
                        </h4>
                        <p className="mt-1 max-w-3xl text-[11px] leading-relaxed text-muted-foreground">
                            Compare les tables du site au dernier snapshot stable (ou sinon le dernier reçu) :
                            manquants dans la base, orphelins en base, champs divergents.{" "}
                            <strong>Lecture seule — aucune écriture dans les données de jeu.</strong>
                        </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        {audit ? (
                            <button
                                type="button"
                                onClick={() => void copyAuditJson()}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-[11px] font-bold text-muted-foreground transition-colors hover:bg-elevated hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                            >
                                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                                Copier le JSON
                            </button>
                        ) : null}
                        <button
                            type="button"
                            onClick={() => void runAudit()}
                            disabled={auditBusy}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-primary/50 bg-primary/10 px-2.5 py-1.5 text-[11px] font-bold text-primary transition-colors hover:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 disabled:opacity-50"
                        >
                            <RefreshCw
                                className={cn("h-3.5 w-3.5", auditBusy && "animate-spin")}
                                aria-hidden="true"
                            />
                            {auditBusy ? "Audit en cours…" : audit ? "Relancer l'audit" : "Lancer l'audit"}
                        </button>
                    </div>
                </div>

                {audit ? (
                    <>
                        <p className="text-[11px] text-muted-foreground">
                            Snapshot{" "}
                            <strong className="text-foreground">{audit.snapshot.clientVersion}</strong> (
                            {audit.snapshot.environment}) · rapport généré le {formatWhen(audit.generatedAt)}
                        </p>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                            <div className="rounded-lg border border-danger/40 bg-danger/10 px-2.5 py-1.5">
                                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
                                    Manquants en base
                                </p>
                                <p className="text-sm font-bold text-danger">
                                    {audit.summary.missingInDb.toLocaleString("fr-FR")}
                                </p>
                            </div>
                            <div className="rounded-lg border border-warning/40 bg-warning/10 px-2.5 py-1.5">
                                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
                                    Orphelins en base
                                </p>
                                <p className="text-sm font-bold text-warning">
                                    {audit.summary.orphanInDb.toLocaleString("fr-FR")}
                                </p>
                            </div>
                            <div className="rounded-lg border border-primary/40 bg-primary/10 px-2.5 py-1.5">
                                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Divergents</p>
                                <p className="text-sm font-bold text-primary">
                                    {audit.summary.divergent.toLocaleString("fr-FR")}
                                </p>
                            </div>
                        </div>
                        <ul className="space-y-2">
                            {audit.families.map((family, familyIndex) => {
                                const familyKey = `${family.dataset}:${family.table}`;
                                const sampleListId = `audit-samples-${familyIndex}`;
                                const open = auditOpenFamily === familyKey;
                                const hasSamples =
                                    family.missingSample.length > 0 ||
                                    family.orphanSample.length > 0 ||
                                    family.divergentSample.length > 0;
                                return (
                                    <li
                                        key={familyKey}
                                        className="min-w-0 rounded-lg border border-border/60 bg-surface/40 p-2.5"
                                    >
                                        <div className="flex flex-wrap items-start justify-between gap-2">
                                            <div className="min-w-0">
                                                <p className="text-xs font-bold text-foreground">{family.label}</p>
                                                <p className="break-all text-[11px] text-muted-foreground">
                                                    {family.dataset} · {family.table} · snapshot{" "}
                                                    {family.snapshotCount.toLocaleString("fr-FR")} vs base{" "}
                                                    {family.databaseCount.toLocaleString("fr-FR")}
                                                </p>
                                                <p className="mt-0.5 text-[11px] text-muted-foreground">
                                                    fraîcheur snapshot {formatWhen(family.snapshotFreshness)} · base{" "}
                                                    {formatWhen(family.databaseFreshness)}
                                                    {family.snapshotHash
                                                        ? ` · sha ${family.snapshotHash.slice(0, 12)}`
                                                        : ""}
                                                </p>
                                            </div>
                                            <div className="flex flex-wrap gap-1.5 text-[11px] font-bold">
                                                <span
                                                    className={cn(
                                                        "rounded-lg border px-2 py-0.5",
                                                        family.missingInDb > 0
                                                            ? "border-danger/40 bg-danger/10 text-danger"
                                                            : "border-border text-muted-foreground",
                                                    )}
                                                >
                                                    Manquants {family.missingInDb.toLocaleString("fr-FR")}
                                                </span>
                                                <span
                                                    className={cn(
                                                        "rounded-lg border px-2 py-0.5",
                                                        family.orphanInDb > 0
                                                            ? "border-warning/40 bg-warning/10 text-warning"
                                                            : "border-border text-muted-foreground",
                                                    )}
                                                >
                                                    Orphelins {family.orphanInDb.toLocaleString("fr-FR")}
                                                </span>
                                                <span
                                                    className={cn(
                                                        "rounded-lg border px-2 py-0.5",
                                                        family.divergent > 0
                                                            ? "border-primary/40 bg-primary/10 text-primary"
                                                            : "border-border text-muted-foreground",
                                                    )}
                                                >
                                                    Divergents {family.divergent.toLocaleString("fr-FR")}
                                                </span>
                                            </div>
                                        </div>
                                        {family.metrics && family.metrics.length > 0 ? (
                                            <ul className="mt-1.5 space-y-0.5 text-[11px] text-muted-foreground">
                                                {family.metrics.map((metric, index) => (
                                                    <li key={`${metric.label}-${index}`} className="break-words">
                                                        <strong className="text-foreground">{metric.label} :</strong>{" "}
                                                        {metric.value}
                                                    </li>
                                                ))}
                                            </ul>
                                        ) : null}
                                        {family.note ? (
                                            <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
                                                {family.note}
                                            </p>
                                        ) : null}
                                        {hasSamples ? (
                                            <div className="mt-1.5">
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        setAuditOpenFamily(open ? null : familyKey)
                                                    }
                                                    aria-expanded={open}
                                                    aria-controls={sampleListId}
                                                    className="inline-flex items-center gap-1 text-[11px] font-bold text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                                                >
                                                    {open ? (
                                                        <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                                                    ) : (
                                                        <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                                                    )}
                                                    {open ? "Masquer" : "Voir"} les échantillons
                                                </button>
                                                {open ? (
                                                    <div
                                                        id={sampleListId}
                                                        className="mt-1.5 grid grid-cols-1 gap-2 md:grid-cols-3"
                                                    >
                                                        <AuditSampleList
                                                            title="Manquants dans la base"
                                                            count={family.missingInDb}
                                                            samples={family.missingSample}
                                                        />
                                                        <AuditSampleList
                                                            title="Orphelins en base"
                                                            count={family.orphanInDb}
                                                            samples={family.orphanSample}
                                                        />
                                                        <AuditSampleList
                                                            title="Divergents"
                                                            count={family.divergent}
                                                            samples={family.divergentSample}
                                                        />
                                                    </div>
                                                ) : null}
                                            </div>
                                        ) : null}
                                    </li>
                                );
                            })}
                        </ul>
                    </>
                ) : (
                    <p className="text-[11px] text-muted-foreground">Aucun audit exécuté pour l&apos;instant.</p>
                )}
            </section>

            {snapshots === null ? (
                <p className="text-xs text-muted-foreground">
                    {error ? "Snapshots indisponibles pour le moment." : "Lecture des snapshots…"}
                </p>
            ) : snapshots.length === 0 ? (
                <div className="rounded-xl border border-border/70 bg-surface/40 p-4">
                    <p className="text-xs font-bold text-foreground">Aucun snapshot reçu pour l&apos;instant.</p>
                    <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                        Sur le PC : <code>python -m client_siphon sync</code> (ou le raccourci{" "}
                        <code>scripts\sync.cmd</code>, ou la tâche planifiée quotidienne) envoie le snapshot dès
                        qu&apos;une version du client est disponible.
                    </p>
                </div>
            ) : (
                <div className="space-y-3">
                    {snapshots.map((snapshot) => {
                        const isExpanded = expanded[snapshot.id] === true;
                        const diffRows = snapshot.diffDatasets.filter(
                            (row) => row.added > 0 || row.modified > 0 || row.removed > 0,
                        );
                        return (
                            <article
                                key={snapshot.id}
                                className="min-w-0 space-y-3 rounded-xl border border-border/70 bg-card/60 p-4"
                            >
                                <header className="flex flex-wrap items-start justify-between gap-2">
                                    <div className="min-w-0">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className="text-sm font-bold text-foreground">
                                                Client {snapshot.clientVersion}
                                            </span>
                                            <span className="text-[11px] text-muted-foreground">
                                                {snapshot.environment}
                                                {snapshot.unityVersion ? ` · Unity ${snapshot.unityVersion}` : ""}
                                                {snapshot.toolVersion ? ` · outil ${snapshot.toolVersion}` : ""}
                                            </span>
                                            <SnapshotStatusChip status={snapshot.status} />
                                            {snapshot.anomaly ? (
                                                <AnomalyChip />
                                            ) : snapshot.hasChanges ? (
                                                <span className="rounded-lg border border-warning/40 bg-warning/10 px-2 py-0.5 text-[11px] font-bold text-warning">
                                                    {snapshot.changesCount ?? snapshot.journaledCount} changement(s)
                                                </span>
                                            ) : null}
                                        </div>
                                        <p className="mt-1 break-all text-[11px] text-muted-foreground">
                                            sha {snapshot.snapshotSha256.slice(0, 12)} · reçu {formatWhen(snapshot.receivedAt)}
                                            {snapshot.completedAt ? ` · complet ${formatWhen(snapshot.completedAt)}` : ""}
                                            {snapshot.diffFromVersion
                                                ? ` · diff depuis ${snapshot.diffFromVersion}`
                                                : " · première version"}
                                        </p>
                                    </div>
                                </header>

                                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                                    <div className="rounded-lg border border-border/60 bg-surface/40 px-2.5 py-1.5">
                                        <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Datasets</p>
                                        <p className="text-xs font-bold text-foreground">{snapshot.datasetCount}</p>
                                    </div>
                                    <div className="rounded-lg border border-border/60 bg-surface/40 px-2.5 py-1.5">
                                        <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Enregistrements</p>
                                        <p className="text-xs font-bold text-foreground">
                                            {snapshot.totalRecords.toLocaleString("fr-FR")}
                                        </p>
                                    </div>
                                    <div className="rounded-lg border border-border/60 bg-surface/40 px-2.5 py-1.5">
                                        <p className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-muted-foreground">
                                            <HardDrive className="h-3 w-3" aria-hidden="true" /> Taille gzip
                                        </p>
                                        <p className="text-xs font-bold text-foreground">
                                            {formatBytes(snapshot.totalGzipBytes)}
                                        </p>
                                    </div>
                                    <div className="rounded-lg border border-border/60 bg-surface/40 px-2.5 py-1.5">
                                        <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Journal</p>
                                        <p className="text-xs font-bold text-foreground">
                                            {snapshot.status !== "COMPLETE"
                                                ? "—"
                                                : snapshot.journaledAt
                                                  ? `${snapshot.journaledCount} entrée(s)`
                                                  : "en attente"}
                                        </p>
                                    </div>
                                </div>

                                {snapshot.anomaly && snapshot.anomalies.length > 0 ? (
                                    <ul className="space-y-1 rounded-lg border border-danger/40 bg-danger/10 p-2.5 text-[11px] text-danger">
                                        {snapshot.anomalies.slice(0, 6).map((anomaly, index) => (
                                            <li key={`${anomaly.dataset}-${index}`} className="break-words">
                                                <strong>{anomaly.dataset}</strong> : {anomaly.reason}
                                            </li>
                                        ))}
                                        {snapshot.anomalies.length > 6 ? (
                                            <li>+ {snapshot.anomalies.length - 6} autre(s) anomalie(s)</li>
                                        ) : null}
                                    </ul>
                                ) : null}

                                {snapshot.diffFromVersion ? (
                                    diffRows.length > 0 ? (
                                        <div className="space-y-1.5">
                                            <p className="text-[11px] font-bold text-muted-foreground">
                                                Changements depuis {snapshot.diffFromVersion} — cliquer un dataset pour
                                                ouvrir son journal
                                            </p>
                                            <div className="flex flex-wrap gap-1.5">
                                                {diffRows.slice(0, 10).map((row) => (
                                                    <button
                                                        key={row.name}
                                                        type="button"
                                                        onClick={() =>
                                                            setJournal({ dataset: row.name, label: row.label })
                                                        }
                                                        title={`Ouvrir le journal — ${row.label}`}
                                                        className="inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-lg border border-border bg-surface/60 px-2 py-1 text-[11px] text-foreground transition-colors hover:bg-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                                                    >
                                                        <ScrollText
                                                            className="h-3 w-3 shrink-0 text-muted-foreground"
                                                            aria-hidden="true"
                                                        />
                                                        <span className="min-w-0 truncate font-bold">{row.label}</span>
                                                        <span className="shrink-0 text-success">+{row.added}</span>
                                                        <span className="shrink-0 text-warning">~{row.modified}</span>
                                                        <span className="shrink-0 text-danger">−{row.removed}</span>
                                                    </button>
                                                ))}
                                                {diffRows.length > 10 ? (
                                                    <span className="self-center text-[11px] text-muted-foreground">
                                                        + {diffRows.length - 10} autre(s)
                                                    </span>
                                                ) : null}
                                            </div>
                                        </div>
                                    ) : (
                                        <p className="text-[11px] text-muted-foreground">
                                            Aucun changement par rapport à {snapshot.diffFromVersion}.
                                        </p>
                                    )
                                ) : null}

                                {snapshot.status === "COMPLETE" && snapshot.hasChanges ? (
                                    <div className="space-y-1.5 rounded-lg border border-border/60 bg-surface/40 p-2.5">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <div className="min-w-0">
                                                <p className="text-[11px] font-bold text-foreground">
                                                    Changelog Discord
                                                </p>
                                                <p className="text-[11px] text-muted-foreground">
                                                    {snapshot.changelog?.status === "PUBLISHED" ? (
                                                        <span className="text-success">
                                                            Publié le {formatWhen(snapshot.changelog.publishedAt)}
                                                        </span>
                                                    ) : snapshot.changelog?.status === "FAILED" ? (
                                                        <span className="text-danger">
                                                            Échec : {snapshot.changelog.lastError ?? "erreur Discord"}
                                                        </span>
                                                    ) : snapshot.changelog?.status === "DRAFT" ? (
                                                        snapshot.anomaly ? (
                                                            <span className="text-warning">
                                                                Publication automatique bloquée (anomalie) — publication
                                                                manuelle requise
                                                            </span>
                                                        ) : snapshot.changelog.branchMismatch ? (
                                                            <span className="text-warning">
                                                                Publication automatique bloquée (changement de branche
                                                                stable ↔ bêta) — publication manuelle requise
                                                            </span>
                                                        ) : !channelConfigured ? (
                                                            <span className="text-warning">
                                                                Brouillon prêt — salon Discord non configuré
                                                            </span>
                                                        ) : (
                                                            <span>Brouillon prêt</span>
                                                        )
                                                    ) : (
                                                        <span>Non généré</span>
                                                    )}
                                                </p>
                                            </div>
                                            {(snapshot.anomaly || snapshot.changelog?.branchMismatch === true) &&
                                            anomalyConfirm?.id === snapshot.id ? (
                                                <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
                                                    <span className="text-[11px] font-bold text-warning">
                                                        {snapshot.anomaly
                                                            ? anomalyConfirm.refresh
                                                                ? "Confirmer la mise à jour malgré l'anomalie ?"
                                                                : "Confirmer la publication malgré l'anomalie ?"
                                                            : anomalyConfirm.refresh
                                                              ? "Confirmer la mise à jour malgré le changement de branche ?"
                                                              : "Confirmer la publication malgré le changement de branche ?"}
                                                    </span>
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            void publishChangelog(
                                                                snapshot,
                                                                true,
                                                                anomalyConfirm.refresh,
                                                            )
                                                        }
                                                        disabled={publishingId === snapshot.id}
                                                        className="inline-flex items-center gap-1.5 rounded-lg border border-warning/60 bg-warning/15 px-2.5 py-1.5 text-[11px] font-bold text-warning transition-colors hover:bg-warning/25 disabled:opacity-50"
                                                    >
                                                        {publishingId === snapshot.id
                                                            ? "Publication…"
                                                            : anomalyConfirm.refresh
                                                              ? "Confirmer la mise à jour"
                                                              : "Confirmer la publication"}
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => setAnomalyConfirm(null)}
                                                        disabled={publishingId === snapshot.id}
                                                        className="rounded-lg border border-border px-2.5 py-1.5 text-[11px] font-bold text-muted-foreground transition-colors hover:bg-elevated hover:text-foreground disabled:opacity-50"
                                                    >
                                                        Annuler
                                                    </button>
                                                </div>
                                            ) : snapshot.changelog?.status !== "PUBLISHED" ? (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        if (snapshot.anomaly || snapshot.changelog?.branchMismatch === true) {
                                                            setAnomalyConfirm({ id: snapshot.id, refresh: false });
                                                        } else {
                                                            void publishChangelog(snapshot, false, false);
                                                        }
                                                    }}
                                                    disabled={publishingId === snapshot.id || channelConfigured !== true}
                                                    title={
                                                        channelConfigured === false
                                                            ? "Définir GAME_DATA_CHANGELOG_CHANNEL_ID sur la bêta"
                                                            : undefined
                                                    }
                                                    className={cn(
                                                        "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition-colors disabled:opacity-50",
                                                        snapshot.anomaly || snapshot.changelog?.branchMismatch
                                                            ? "border-warning/50 bg-warning/10 text-warning hover:bg-warning/20"
                                                            : "border-primary/50 bg-primary/10 text-primary hover:bg-primary/20",
                                                    )}
                                                >
                                                    {publishingId === snapshot.id
                                                        ? "Publication…"
                                                        : snapshot.anomaly
                                                          ? snapshot.changelog?.status === "FAILED"
                                                              ? "Réessayer malgré l'anomalie"
                                                              : "Publier malgré l'anomalie"
                                                          : snapshot.changelog?.branchMismatch
                                                            ? "Publier malgré le changement de branche"
                                                            : snapshot.changelog?.status === "FAILED"
                                                              ? "Réessayer la publication"
                                                              : "Publier le changelog"}
                                                </button>
                                            ) : (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        if (snapshot.anomaly || snapshot.changelog?.branchMismatch === true) {
                                                            setAnomalyConfirm({ id: snapshot.id, refresh: true });
                                                        } else {
                                                            void publishChangelog(snapshot, false, true);
                                                        }
                                                    }}
                                                    disabled={publishingId === snapshot.id || channelConfigured !== true}
                                                    title="Reconstruire l'édition et mettre à jour le message Discord existant"
                                                    className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-[11px] font-bold text-muted-foreground transition-colors hover:bg-elevated hover:text-foreground disabled:opacity-50"
                                                >
                                                    {publishingId === snapshot.id ? "Mise à jour…" : "Mettre à jour le message"}
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                ) : null}

                                {snapshot.datasets.length > 0 ? (
                                    <div className="space-y-1.5">
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setExpanded((prev) => ({ ...prev, [snapshot.id]: !prev[snapshot.id] }))
                                            }
                                            className="inline-flex items-center gap-1 text-[11px] font-bold text-muted-foreground transition-colors hover:text-foreground"
                                        >
                                            {isExpanded ? (
                                                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                                            ) : (
                                                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                                            )}
                                            {isExpanded ? "Masquer" : "Voir"} les {snapshot.datasets.length} datasets reçus
                                        </button>
                                        {isExpanded ? (
                                            <ul className="grid grid-cols-1 gap-1 sm:grid-cols-2 lg:grid-cols-3">
                                                {snapshot.datasets.map((dataset) => (
                                                    <li
                                                        key={dataset.name}
                                                        className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-border/60 bg-surface/40 px-2 py-1 text-[11px]"
                                                    >
                                                        <span className="truncate text-foreground">{dataset.label}</span>
                                                        <span className="shrink-0 text-muted-foreground">
                                                            {dataset.count.toLocaleString("fr-FR")}
                                                        </span>
                                                    </li>
                                                ))}
                                            </ul>
                                        ) : null}
                                    </div>
                                ) : null}
                            </article>
                        );
                    })}
                </div>
            )}

            <p className="text-[11px] leading-relaxed text-muted-foreground">
                Rétention bornée : 2 dernières versions complètes et brouillons expirés après 7 jours (base +
                fichiers). Les snapshots vivent dans <code>private_uploads/game-data/snapshots/</code> ; les
                données de jeu ne sont pas modifiées.
            </p>

            {journal ? (
                <GameDataChangeLogModal
                    dataset={journal.dataset}
                    label={journal.label}
                    onClose={() => setJournal(null)}
                />
            ) : null}
        </div>
    );
}
