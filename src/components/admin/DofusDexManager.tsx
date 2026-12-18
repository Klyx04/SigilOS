"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
    AlertTriangle,
    CheckCircle2,
    ChevronDown,
    ChevronUp,
    Link2,
    RefreshCcw,
    Search,
    Sparkles,
} from "lucide-react";
import {
    applyDofusDexImport,
    assignDungeonDofusDbId,
    listDungeonsForDofusDex,
    previewDofusDexImport,
} from "@/server/actions/dofusdex-actions";
import type {
    DofusDexPreviewDofus,
    DofusDexPreviewEntry,
    DofusDexSyncReport,
} from "@/lib/dofusdex";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";

type DungeonOption = {
    id: string;
    slug: string;
    name: string;
    bossName: string;
    level: number;
    dofusdbId: number | null;
};

const ACTION_LABELS: Record<DofusDexPreviewEntry["action"], string> = {
    create: "créé",
    update: "mis à jour",
    unchanged: "inchangé",
};

function actionBadgeClass(action: DofusDexPreviewEntry["action"]): string {
    if (action === "create") return "border-success/40 text-success";
    if (action === "update") return "border-warning/40 text-warning";
    return "border-border text-muted-foreground";
}

function kindLabel(kind: DofusDexPreviewEntry["dexType"]): string {
    if (kind === "achievement") return "Succès";
    if (kind === "npc") return "PNJ";
    if (kind === "dungeon") return "Donjon";
    if (kind === "dofus") return "Dofus";
    return "Quête";
}

export default function DofusDexManager() {
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState<"preview" | "apply" | "assign" | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [report, setReport] = useState<DofusDexSyncReport | null>(null);
    const [preview, setPreview] = useState<DofusDexPreviewDofus[]>([]);
    const [search, setSearch] = useState("");
    const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
    const [expandedEntryId, setExpandedEntryId] = useState<string | null>(null);
    const [dungeons, setDungeons] = useState<DungeonOption[]>([]);
    const [unresolvedSearch, setUnresolvedSearch] = useState("");
    const [assignTargetKey, setAssignTargetKey] = useState<string | null>(null);
    const [assignQuery, setAssignQuery] = useState("");

    const loadPreview = useCallback(async () => {
        const res = await previewDofusDexImport();
        if (res.success && res.data) {
            setReport(res.data.report);
            setPreview(res.data.preview);
            setError(null);
            setSelectedSlug((current) => current ?? res.data?.preview[0]?.slug ?? null);
        } else {
            setError(res.error ?? "Erreur lors de la lecture du DofusDex");
        }
    }, []);

    useEffect(() => {
        let active = true;
        (async () => {
            setLoading(true);
            await loadPreview();
            const dungeonRes = await listDungeonsForDofusDex();
            if (active && dungeonRes.success && dungeonRes.data) setDungeons(dungeonRes.data);
            if (active) setLoading(false);
        })();
        return () => {
            active = false;
        };
    }, [loadPreview]);

    const filteredPreview = useMemo(() => {
        const query = search.trim().toLowerCase();
        if (!query) return preview;
        return preview.filter(
            (dofus) =>
                dofus.name.toLowerCase().includes(query) ||
                dofus.slug.toLowerCase().includes(query) ||
                String(dofus.dexId).includes(query),
        );
    }, [preview, search]);

    const selectedDofus = preview.find((dofus) => dofus.slug === selectedSlug) ?? null;

    const filteredDungeons = useMemo(() => {
        const query = assignQuery.trim().toLowerCase();
        const source = query
            ? dungeons.filter(
                  (dungeon) =>
                      dungeon.name.toLowerCase().includes(query) ||
                      dungeon.bossName.toLowerCase().includes(query) ||
                      (dungeon.dofusdbId !== null && String(dungeon.dofusdbId).includes(query)),
              )
            : dungeons;
        return source.slice(0, 12);
    }, [assignQuery, dungeons]);

    const unresolvedDungeons = useMemo(() => {
        if (!report) return [];
        const query = unresolvedSearch.trim().toLowerCase();
        return report.unresolvedDungeons.filter(
            (entry) =>
                !query ||
                entry.dofusSlug.toLowerCase().includes(query) ||
                entry.dofusName.toLowerCase().includes(query) ||
                entry.name.toLowerCase().includes(query),
        );
    }, [report, unresolvedSearch]);

    const runPreview = async () => {
        setBusy("preview");
        await loadPreview();
        setBusy(null);
        toast.success("Dry-run DofusDex actualisé");
    };

    const runApply = async () => {
        if (!window.confirm("Appliquer l'import DofusDex ISO ? Aucune suppression, progression conservée.")) {
            return;
        }
        setBusy("apply");
        const res = await applyDofusDexImport();
        if (res.success) {
            toast.success("Import DofusDex appliqué");
            await loadPreview();
        } else {
            toast.error(res.error ?? "Erreur lors de l'import DofusDex");
        }
        setBusy(null);
    };

    const assignDungeon = async (dungeon: DungeonOption, dofusdbId: number, targetKey: string) => {
        setBusy("assign");
        const res = await assignDungeonDofusDbId({ dungeonId: dungeon.id, dofusdbId });
        if (res.success) {
            toast.success(`« ${dungeon.name} » associé à l'id ${dofusdbId}`);
            setAssignTargetKey(null);
            setAssignQuery("");
            await loadPreview();
            const dungeonRes = await listDungeonsForDofusDex();
            if (dungeonRes.success && dungeonRes.data) setDungeons(dungeonRes.data);
            void targetKey;
        } else {
            toast.error(res.error ?? "Association impossible");
        }
        setBusy(null);
    };

    if (loading) {
        return (
            <div className="rounded-2xl border border-border bg-background/40 p-8 text-center text-sm text-muted-foreground">
                Lecture du DofusDex client et préparation du dry-run…
            </div>
        );
    }

    if (error) {
        return (
            <div className="rounded-2xl border border-destructive/40 bg-destructive/10 p-6 text-sm text-foreground">
                <div className="flex items-start gap-3">
                    <AlertTriangle className="mt-0.5 size-5 shrink-0 text-destructive" />
                    <div className="min-w-0 space-y-3">
                        <p className="font-semibold">DofusDex indisponible</p>
                        <p className="break-words text-muted-foreground">{error}</p>
                        <Button
                            type="button"
                            variant="outline"
                            className="min-h-11"
                            onClick={runPreview}
                            disabled={busy !== null}
                        >
                            Réessayer
                        </Button>
                    </div>
                </div>
            </div>
        );
    }

    if (!report) return null;

    return (
        <div className="space-y-6">
            <div className="flex flex-col gap-4 rounded-2xl border border-border bg-background/40 p-5 sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="min-w-0 space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                            <h2 className="text-xl font-bold text-foreground">DofusDex ISO</h2>
                            <Badge variant="outline">
                                {report.dryRun ? "Dry-run — aucune écriture" : "Apply — écritures appliquées"}
                            </Badge>
                        </div>
                        <p className="max-w-3xl text-sm text-muted-foreground">
                            Source : <code>public/game-data/dofusdex.json</code> (client du jeu
                            {report.source.generatedAt ? `, ${report.source.generatedAt.slice(0, 10)}` : ""}).
                            Les chaînes officielles <code>DOFUSDEX_PREREQUISITE</code> et{" "}
                            <code>DOFUSDEX_MAIN</code> sont créées / mises à jour sans jamais supprimer
                            les anciennes chaînes ni toucher à la progression des joueurs.
                        </p>
                    </div>
                    <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap">
                        <Button
                            type="button"
                            variant="outline"
                            className="min-h-11 w-full sm:w-auto"
                            onClick={runPreview}
                            disabled={busy !== null}
                        >
                            <RefreshCcw className={`size-4 ${busy === "preview" ? "animate-spin" : ""}`} />
                            Synchroniser (dry-run)
                        </Button>
                        <Button
                            type="button"
                            className="min-h-11 w-full sm:w-auto"
                            onClick={runApply}
                            disabled={busy !== null || report.operations > report.maxOperations}
                        >
                            <Sparkles className="size-4" />
                            Appliquer ({report.operations} op.)
                        </Button>
                    </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    <div className="min-w-0 rounded-xl border border-border bg-surface/40 p-4">
                        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                            Progressions
                        </p>
                        <p className="mt-1 break-words text-lg font-bold text-foreground">
                            {report.matchedDofus} suivies
                        </p>
                        <p className="break-words text-xs text-muted-foreground">
                            {report.unmatchedProgressions.length} hors module ·{" "}
                            {report.source.counts.steps} étapes · {report.source.counts.prerequisites} prérequis ·{" "}
                            {report.source.counts.objectives} objectifs
                        </p>
                    </div>
                    <div className="min-w-0 rounded-xl border border-border bg-surface/40 p-4">
                        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                            Chaînes / entrées
                        </p>
                        <p className="mt-1 break-words text-lg font-bold text-foreground">
                            {report.chains.created + report.chains.updated} écriture(s)
                        </p>
                        <p className="break-words text-xs text-muted-foreground">
                            entrées : {report.entries.created} créées · {report.entries.updated} mises à jour
                            {report.entries.moved > 0 ? ` (dont ${report.entries.moved} déplacées)` : ""} ·{" "}
                            {report.entries.unchanged} inchangées
                        </p>
                    </div>
                    <div className="min-w-0 rounded-xl border border-border bg-surface/40 p-4">
                        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                            Succès & objectifs
                        </p>
                        <p className="mt-1 break-words text-lg font-bold text-foreground">
                            {report.objectives.quests + report.objectives.achievements + report.objectives.other}{" "}
                            objectifs
                        </p>
                        <p className="break-words text-xs text-muted-foreground">
                            {report.objectives.quests} quêtes · {report.objectives.achievements} succès ·{" "}
                            {report.objectives.other} autres · {report.objectives.sharedQuests} partagée(s)
                        </p>
                    </div>
                    <div className="min-w-0 rounded-xl border border-border bg-surface/40 p-4">
                        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                            Donjons
                        </p>
                        <p className="mt-1 break-words text-lg font-bold text-foreground">
                            {report.dungeons.resolved} résolus
                        </p>
                        <p className="break-words text-xs text-muted-foreground">
                            {report.dungeons.unresolved} non résolus · progression conservée :{" "}
                            {report.progressRowsAffected} ligne(s)
                        </p>
                    </div>
                </div>
            </div>

            {report.unmatchedProgressions.length > 0 && (
                <div className="rounded-2xl border border-warning/30 bg-warning/5 p-5">
                    <p className="text-sm font-semibold text-foreground">
                        Progressions hors module (sans <code>DofusItem</code>, non importées)
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                        {report.unmatchedProgressions.map((progression) => (
                            <Badge key={progression.dexId} variant="outline">
                                {progression.name} (#{progression.dexId})
                            </Badge>
                        ))}
                    </div>
                </div>
            )}

            <div className="grid gap-4 xl:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
                <div className="min-w-0 space-y-3">
                    <div className="relative">
                        <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                        <Input
                            value={search}
                            onChange={(event) => setSearch(event.target.value)}
                            placeholder="Filtrer les Dofus…"
                            className="min-h-11 pl-9"
                        />
                    </div>
                    <div className="max-h-[32rem] space-y-2 overflow-y-auto pr-1 custom-scrollbar">
                        {filteredPreview.map((dofus) => (
                            <button
                                key={dofus.slug}
                                type="button"
                                onClick={() => {
                                    setSelectedSlug(dofus.slug);
                                    setExpandedEntryId(null);
                                }}
                                className={`min-h-11 w-full rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                                    selectedSlug === dofus.slug
                                        ? "border-accent/50 bg-accent/10"
                                        : "border-border bg-surface/30 hover:bg-surface/60"
                                }`}
                            >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="min-w-0 break-words text-sm font-semibold text-foreground">
                                        {dofus.name}
                                    </span>
                                    {dofus.unresolvedDungeons > 0 && (
                                        <Badge variant="outline" className="border-warning/40 text-warning">
                                            {dofus.unresolvedDungeons} donjon(s) ?
                                        </Badge>
                                    )}
                                </div>
                                <p className="mt-1 break-words text-xs text-muted-foreground">
                                    {dofus.slug} · #{dofus.dexId} ·{" "}
                                    {dofus.minLevel ?? "?"}–{dofus.maxLevel ?? "?"} ·{" "}
                                    {dofus.chains.reduce((total, chain) => total + chain.entries.length, 0)} entrées
                                </p>
                            </button>
                        ))}
                        {filteredPreview.length === 0 && (
                            <p className="rounded-xl border border-border p-4 text-sm text-muted-foreground">
                                Aucun Dofus ne correspond au filtre.
                            </p>
                        )}
                    </div>
                </div>

                <div className="min-w-0 rounded-2xl border border-border bg-background/40 p-4 sm:p-5">
                    {selectedDofus ? (
                        <div className="min-w-0 space-y-5">
                            <div className="min-w-0">
                                <h3 className="break-words text-lg font-bold text-foreground">
                                    {selectedDofus.name}
                                </h3>
                                <p className="break-words text-xs text-muted-foreground">
                                    slug {selectedDofus.slug} · Dex #{selectedDofus.dexId} · niveau{" "}
                                    {selectedDofus.minLevel ?? "?"}–{selectedDofus.maxLevel ?? "?"}
                                </p>
                            </div>
                            {selectedDofus.chains.map((chain) => (
                                <div key={chain.sectionType} className="min-w-0 space-y-2">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <Badge variant="outline">{chain.sectionType}</Badge>
                                        <span className="break-words text-sm font-semibold text-foreground">
                                            {chain.sectionName}
                                        </span>
                                        <span className="text-xs text-muted-foreground">
                                            {chain.entries.length} entrée(s)
                                        </span>
                                    </div>
                                    {chain.entries.length === 0 ? (
                                        <p className="rounded-xl border border-dashed border-border p-3 text-xs text-muted-foreground">
                                            Aucune entrée.
                                        </p>
                                    ) : (
                                        <ul className="space-y-2">
                                            {chain.entries.map((entry) => {
                                                const isChild = entry.parentEntryId !== null;
                                                const expanded = expandedEntryId === entry.id;
                                                return (
                                                    <li
                                                        key={entry.id}
                                                        className={`min-w-0 rounded-xl border border-border bg-surface/30 p-3 ${
                                                            isChild ? "ml-3 sm:ml-5" : ""
                                                        }`}
                                                    >
                                                        <div className="flex flex-wrap items-start justify-between gap-2">
                                                            <div className="min-w-0 flex-1 space-y-1">
                                                                <div className="flex flex-wrap items-center gap-2">
                                                                    <Badge variant="outline">
                                                                        {kindLabel(entry.dexType)}
                                                                    </Badge>
                                                                    <span className="min-w-0 break-words text-sm font-semibold text-foreground">
                                                                        {entry.name}
                                                                    </span>
                                                                    {isChild && (
                                                                        <Badge variant="outline" className="border-border text-muted-foreground">
                                                                            enfant
                                                                        </Badge>
                                                                    )}
                                                                </div>
                                                                <p className="break-words text-xs text-muted-foreground">
                                                                    dofusdbId {entry.dofusdbId} ·{" "}
                                                                    {entry.entryKind} · poids {entry.weight} · niveau{" "}
                                                                    {entry.level ?? "?"}
                                                                    {entry.moved ? " · déplacé" : ""}
                                                                </p>
                                                                {isChild && entry.parentEntryId && (
                                                                    <p className="break-all text-[11px] text-muted-foreground">
                                                                        parent : {entry.parentEntryId}
                                                                    </p>
                                                                )}
                                                            </div>
                                                            <div className="flex flex-wrap items-center gap-2">
                                                                <Badge
                                                                    variant="outline"
                                                                    className={actionBadgeClass(entry.action)}
                                                                >
                                                                    {ACTION_LABELS[entry.action]}
                                                                </Badge>
                                                                {(entry.objectives?.length ?? 0) > 0 || entry.dungeonsRequired ? (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() =>
                                                                            setExpandedEntryId(
                                                                                expanded ? null : entry.id,
                                                                            )
                                                                        }
                                                                        className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-border px-3 text-xs text-muted-foreground hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                                                        aria-expanded={expanded}
                                                                    >
                                                                        {expanded ? (
                                                                            <ChevronUp className="size-4" />
                                                                        ) : (
                                                                            <ChevronDown className="size-4" />
                                                                        )}
                                                                        Détail
                                                                    </button>
                                                                ) : null}
                                                            </div>
                                                        </div>
                                                        {expanded && (
                                                            <div className="mt-3 space-y-2 border-t border-border pt-3">
                                                                {(entry.objectives ?? []).map((objective, index) => (
                                                                    <div
                                                                        key={`${entry.id}-${objective.type}-${objective.id ?? index}-${index}`}
                                                                        className="rounded-lg border border-border bg-background/50 p-2 text-xs"
                                                                    >
                                                                        <div className="flex flex-wrap items-center gap-2">
                                                                            <Badge variant="outline">
                                                                                {objective.type}
                                                                            </Badge>
                                                                            <span className="min-w-0 break-words font-medium text-foreground">
                                                                                {objective.name}
                                                                            </span>
                                                                            <span className="text-muted-foreground">
                                                                                #{objective.id ?? "?"}
                                                                            </span>
                                                                        </div>
                                                                        {objective.entryId && (
                                                                            <p className="mt-1 break-all text-[11px] text-muted-foreground">
                                                                                entrée : {objective.entryId}
                                                                            </p>
                                                                        )}
                                                                        {objective.dungeon && (
                                                                            <p className="mt-1 break-words text-[11px] text-success">
                                                                                donjon local : {objective.dungeon.name} (
                                                                                {objective.dungeon.dungeonId})
                                                                            </p>
                                                                        )}
                                                                    </div>
                                                                ))}
                                                                {(entry.dungeonsRequired ?? []).map((dungeon) => (
                                                                    <div
                                                                        key={`${entry.id}-dungeon-${dungeon.dungeonId}`}
                                                                        className="flex items-center gap-2 rounded-lg border border-success/30 bg-success/5 p-2 text-xs text-foreground"
                                                                    >
                                                                        <CheckCircle2 className="size-4 shrink-0 text-success" />
                                                                        <span className="min-w-0 break-words">
                                                                            {dungeon.name} — boss {dungeon.bossName} ·
                                                                            niveau {dungeon.level} (local{" "}
                                                                            {dungeon.dungeonId})
                                                                        </span>
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        )}
                                                    </li>
                                                );
                                            })}
                                        </ul>
                                    )}
                                </div>
                            ))}
                        </div>
                    ) : (
                        <p className="text-sm text-muted-foreground">Sélectionnez un Dofus.</p>
                    )}
                </div>
            </div>

            <div className="rounded-2xl border border-border bg-background/40 p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                        <h3 className="text-base font-bold text-foreground">
                            Donjons / objectifs non résolus ({report.unresolvedDungeons.length})
                        </h3>
                        <p className="text-xs text-muted-foreground">
                            Résolution par <code>Dungeon.dofusdbId</code>, puis nom/boss normalisé. Aucun appel
                            DofusDB.
                        </p>
                    </div>
                    <div className="relative w-full sm:w-64">
                        <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                        <Input
                            value={unresolvedSearch}
                            onChange={(event) => setUnresolvedSearch(event.target.value)}
                            placeholder="Filtrer…"
                            className="min-h-11 pl-9"
                        />
                    </div>
                </div>

                {unresolvedDungeons.length === 0 ? (
                    <p className="mt-4 text-sm text-success">Aucun donjon non résolu.</p>
                ) : (
                    <ul className="mt-4 space-y-2">
                        {unresolvedDungeons.slice(0, 60).map((entry) => {
                            const key = `${entry.dofusSlug}:${entry.stepType}:${entry.id ?? entry.name}`;
                            const canAssign = entry.stepType === "dungeon" && entry.id !== null;
                            const assigning = assignTargetKey === key;
                            return (
                                <li
                                    key={key}
                                    className="min-w-0 rounded-xl border border-border bg-surface/30 p-3"
                                >
                                    <div className="flex flex-wrap items-start justify-between gap-2">
                                        <div className="min-w-0 flex-1">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <Badge variant="outline">{entry.dofusSlug}</Badge>
                                                <Badge variant="outline">{entry.stepType}</Badge>
                                                <span className="min-w-0 break-words text-sm text-foreground">
                                                    {entry.name}
                                                </span>
                                                {entry.id !== null && (
                                                    <span className="text-xs text-muted-foreground">
                                                        #{entry.id}
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                        {canAssign && (
                                            <Button
                                                type="button"
                                                variant="outline"
                                                className="min-h-11"
                                                onClick={() => {
                                                    setAssignTargetKey(assigning ? null : key);
                                                    setAssignQuery("");
                                                }}
                                                disabled={busy !== null}
                                            >
                                                <Link2 className="size-4" />
                                                Associer un donjon local
                                            </Button>
                                        )}
                                    </div>
                                    {assigning && entry.id !== null && (
                                        <div className="mt-3 space-y-3 border-t border-border pt-3">
                                            <Input
                                                value={assignQuery}
                                                onChange={(event) => setAssignQuery(event.target.value)}
                                                placeholder="Chercher un donjon local (nom, boss, id DofusDB)…"
                                                className="min-h-11"
                                            />
                                            <div className="grid gap-2 sm:grid-cols-2">
                                                {filteredDungeons.map((dungeon) => (
                                                    <button
                                                        key={dungeon.id}
                                                        type="button"
                                                        onClick={() =>
                                                            assignDungeon(dungeon, entry.id as number, key)
                                                        }
                                                        disabled={busy !== null}
                                                        className="min-h-11 min-w-0 rounded-xl border border-border bg-background/50 p-3 text-left text-xs hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                                                    >
                                                        <span className="block break-words font-semibold text-foreground">
                                                            {dungeon.name}
                                                        </span>
                                                        <span className="block break-words text-muted-foreground">
                                                            boss {dungeon.bossName} · niveau {dungeon.level}
                                                            {dungeon.dofusdbId !== null
                                                                ? ` · dofusdbId ${dungeon.dofusdbId}`
                                                                : ""}
                                                        </span>
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                )}
                {unresolvedDungeons.length > 60 && (
                    <p className="mt-3 text-xs text-muted-foreground">
                        … {unresolvedDungeons.length - 60} autre(s) — affinez le filtre.
                    </p>
                )}
            </div>
        </div>
    );
}
