"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, Check, Loader2, Pencil, Plus, RefreshCw, Trash2, Trophy, Users, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DateTimePicker } from "@/components/ui/date-time-picker";
import { toLocalDateTimeInput } from "@/lib/date-utils";
import {
    DatePollFields,
    buildDatePollSubmission,
    createEmptyDatePollDraft,
    type DatePollDraft,
} from "@/components/sondages/date-poll-fields";
import {
    POST_DATE_POLL_DURATION_PRESETS,
    POST_DATE_POLL_MAX_OPTIONS,
    POST_DATE_POLL_MIN_OPTIONS,
} from "@/lib/polls/post-date-poll";
import {
    applyPostDatePollWinnerAction,
    closePostDatePollAction,
    createPostDatePollAction,
    getPostDatePollsForSource,
    updatePostDatePollAction,
    voteOnPostDatePollAction,
} from "@/server/actions/post-date-poll-actions";
import type { PostPollSourceType } from "@/lib/polls/post-date-poll";

type PollData = {
    polls: Array<{
        id: string;
        dungeonIndex: number | null;
        label: string | null;
        allowMultipleVotes: boolean;
        mentionParticipants: boolean;
        status: string;
        expiresAt: string;
        closedAt: string | null;
        appliedAt: string | null;
        appliedOptionId: string | null;
        totalVotes: number;
        eligible: boolean;
        options: Array<{
            id: string;
            startsAt: string;
            label: string | null;
            votes: Array<{ voterId: string; voterName: string; voterImage: string | null }>;
        }>;
    }>;
    canManage: boolean;
    sourceOpen: boolean;
    viewerProfileId: string | null;
    availableTargets: Array<{ dungeonIndex: number | null; label: string | null }>;
};

type EditOption = { id?: string; startsAt: string; label: string; hasVotes: boolean };
type EditState = {
    pollId: string;
    options: EditOption[];
    allowMultipleVotes: boolean;
    durationChoice: string;
    hasVotes: boolean;
};

function formatLocalDateTime(iso: string): string {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "—";
    return new Intl.DateTimeFormat("fr-FR", {
        weekday: "short",
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        timeZoneName: "short",
    }).format(date);
}

export function PostDatePollSection({
    guildId,
    sourceType,
    sourceId,
}: {
    guildId: string;
    sourceType: PostPollSourceType;
    sourceId: string;
}) {
    const router = useRouter();
    const [data, setData] = useState<PollData | null>(null);
    const [loading, setLoading] = useState(true);
    const [busyKey, setBusyKey] = useState<string | null>(null);
    const [edit, setEdit] = useState<EditState | null>(null);
    const [createOpen, setCreateOpen] = useState(false);
    const [createDraft, setCreateDraft] = useState<DatePollDraft>(() => createEmptyDatePollDraft());
    const [createTarget, setCreateTarget] = useState<string>("__mono");
    /** Origine du formulaire ouvert : nouveau sondage ou relance d'un sondage clos. */
    const [createMode, setCreateMode] = useState<"new" | "relaunch">("new");

    const load = useCallback(async () => {
        try {
            const result = await getPostDatePollsForSource(guildId, sourceType, sourceId);
            if (result.success && result.data) {
                setData(result.data as PollData);
            } else {
                setData(null);
            }
        } catch {
            setData(null);
        } finally {
            setLoading(false);
        }
    }, [guildId, sourceType, sourceId]);

    useEffect(() => {
        setLoading(true);
        void load();
    }, [load]);

    const now = Date.now();
    const visiblePolls = useMemo(() => data?.polls ?? [], [data]);

    if (loading) {
        return (
            <div className="da-sondages-panel flex items-center gap-2 rounded-lg border border-border bg-surface p-4 text-xs text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Chargement des sondages de dates…
            </div>
        );
    }
    if (!data) return null;
    const canAddPoll = data.canManage && data.sourceOpen && data.availableTargets.length > 0;
    if (visiblePolls.length === 0 && !canAddPoll) return null;

    const handleVote = async (pollId: string, optionId: string) => {
        setBusyKey(`vote:${pollId}:${optionId}`);
        try {
            const result = await voteOnPostDatePollAction(guildId, pollId, optionId);
            if (result.success) {
                toast.success(result.data?.action === "removed" ? "Vote retiré." : "Vote enregistré !");
                await load();
            } else {
                toast.error(result.error || "Vote impossible.");
            }
        } finally {
            setBusyKey(null);
        }
    };

    const handleClose = async (pollId: string) => {
        setBusyKey(`close:${pollId}`);
        try {
            const result = await closePostDatePollAction(guildId, pollId);
            if (result.success) {
                toast.success("Sondage clôturé.");
                await load();
            } else {
                toast.error(result.error || "Clôture impossible.");
            }
        } finally {
            setBusyKey(null);
        }
    };

    const handleApply = async (pollId: string, optionId: string) => {
        setBusyKey(`apply:${pollId}:${optionId}`);
        try {
            const result = await applyPostDatePollWinnerAction(guildId, pollId, optionId);
            if (result.success) {
                toast.success("Date gagnante appliquée au post.");
                await load();
                router.refresh();
            } else {
                toast.error(result.error || "Application impossible.");
            }
        } finally {
            setBusyKey(null);
        }
    };

    const openEdit = (poll: NonNullable<PollData["polls"]>[number]) => {
        setEdit({
            pollId: poll.id,
            options: poll.options.map((option) => ({
                id: option.id,
                startsAt: toLocalDateTimeInput(new Date(option.startsAt)),
                label: option.label || "",
                hasVotes: option.votes.length > 0,
            })),
            allowMultipleVotes: poll.allowMultipleVotes,
            durationChoice: "keep",
            hasVotes: poll.totalVotes > 0,
        });
    };

    const openCreate = () => {
        const draft = createEmptyDatePollDraft();
        draft.enabled = true;
        setCreateMode("new");
        setCreateDraft(draft);
        const first = data.availableTargets[0];
        setCreateTarget(first?.dungeonIndex == null ? "__mono" : String(first.dungeonIndex));
        setCreateOpen(true);
    };

    /**
     * Relance à la volée : rouvre le formulaire sur la même cible que le sondage
     * clos/expiré, en réutilisant ses créneaux futurs (sinon deux champs vides).
     */
    const openRelaunch = (poll: NonNullable<PollData["polls"]>[number]) => {
        const targetKey = poll.dungeonIndex == null ? "__mono" : String(poll.dungeonIndex);
        const target = data.availableTargets.find(
            (t) => (t.dungeonIndex == null ? "__mono" : String(t.dungeonIndex)) === targetKey,
        );
        if (!target) {
            toast.error("Un sondage est déjà en cours pour ce donjon.");
            return;
        }
        const draft = createEmptyDatePollDraft();
        draft.enabled = true;
        draft.allowMultipleVotes = poll.allowMultipleVotes;
        draft.mentionParticipants = poll.mentionParticipants;
        const minFuture = Date.now() + 5 * 60_000;
        const reusable = poll.options
            .filter((option) => new Date(option.startsAt).getTime() > minFuture)
            .slice(0, POST_DATE_POLL_MAX_OPTIONS)
            .map((option) => ({
                startsAt: toLocalDateTimeInput(new Date(option.startsAt)),
                label: option.label || "",
            }));
        while (reusable.length < POST_DATE_POLL_MIN_OPTIONS) {
            reusable.push({ startsAt: "", label: "" });
        }
        draft.options = reusable;
        setCreateMode("relaunch");
        setCreateDraft(draft);
        setCreateTarget(targetKey);
        setCreateOpen(true);
    };

    /** Un sondage clos/annulé/expiré peut être relancé si sa cible est libre. */
    const canRelaunch = (poll: NonNullable<PollData["polls"]>[number]) => {
        if (!data.canManage || !data.sourceOpen) return false;
        const key = poll.dungeonIndex == null ? "__mono" : String(poll.dungeonIndex);
        return data.availableTargets.some(
            (target) => (target.dungeonIndex == null ? "__mono" : String(target.dungeonIndex)) === key,
        );
    };

    const handleCreate = async () => {
        if (!data) return;
        const built = buildDatePollSubmission(createDraft);
        if (!built.ok) {
            toast.error(built.error);
            return;
        }
        if (!built.value) {
            toast.error("Active le sondage de dates pour proposer des créneaux.");
            return;
        }
        const target =
            data.availableTargets.find((t) =>
                (t.dungeonIndex == null ? "__mono" : String(t.dungeonIndex)) === createTarget,
            ) ?? data.availableTargets[0];
        if (!target) {
            toast.error("Aucune cible disponible pour ce sondage.");
            return;
        }
        setBusyKey("create");
        try {
            const result = await createPostDatePollAction(guildId, {
                sourceType,
                sourceId,
                dungeonIndex: target.dungeonIndex,
                datePoll: built.value,
            });
            if (result.success) {
                toast.success(
                    createMode === "relaunch"
                        ? "Nouveau sondage de dates publié."
                        : "Sondage de dates ajouté au post.",
                );
                setCreateOpen(false);
                setCreateMode("new");
                setCreateDraft(createEmptyDatePollDraft());
                await load();
            } else {
                toast.error(result.error || "Ajout impossible.");
            }
        } finally {
            setBusyKey(null);
        }
    };

    const saveEdit = async () => {
        if (!edit) return;
        setBusyKey(`edit:${edit.pollId}`);
        try {
            const options = edit.options
                .filter((option) => option.startsAt.trim().length > 0)
                .map((option) => ({
                    ...(option.id ? { id: option.id } : {}),
                    startsAt: new Date(option.startsAt),
                    label: option.label.trim() || null,
                }));
            const result = await updatePostDatePollAction(guildId, {
                pollId: edit.pollId,
                options,
                allowMultipleVotes: edit.allowMultipleVotes,
                ...(edit.durationChoice !== "keep" ? { durationHours: Number(edit.durationChoice) } : {}),
            });
            if (result.success) {
                toast.success("Sondage de dates modifié.");
                setEdit(null);
                await load();
            } else {
                toast.error(result.error || "Modification impossible.");
            }
        } finally {
            setBusyKey(null);
        }
    };

    return (
        <div className="space-y-3">
            {canAddPoll && (
                <div className="da-sondages-panel rounded-lg border border-border bg-surface p-4" data-add-post-date-poll>
                    {!createOpen ? (
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="min-w-0 flex-1">
                                <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
                                    <CalendarClock className="h-4 w-4 shrink-0 text-info" />
                                    <span>Sondage de dates</span>
                                </p>
                                <p className="mt-1 text-xs text-muted-foreground">
                                    {visiblePolls.length === 0
                                        ? "Aucun sondage pour ce post. Propose 2 à 6 dates : seuls les inscrits pourront voter."
                                        : data.availableTargets.length > 1 || data.availableTargets[0]?.dungeonIndex != null
                                          ? "Ajoute un sondage pour un autre donjon de ce post."
                                          : "Ajoute un sondage de dates à ce post."}
                                </p>
                            </div>
                            <Button
                                type="button"
                                variant="outline"
                                className="min-h-11 shrink-0"
                                onClick={openCreate}
                                disabled={busyKey !== null}
                            >
                                <Plus className="mr-1 h-4 w-4" />
                                Ajouter un sondage
                            </Button>
                        </div>
                    ) : (
                        <div className="space-y-3">
                            {data.availableTargets.length > 1 && (
                                <div className="space-y-1">
                                    <Label className="text-xs text-muted-foreground">Donjon concerné</Label>
                                    <Select value={createTarget} onValueChange={setCreateTarget}>
                                        <SelectTrigger className="min-h-11">
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            {data.availableTargets.map((target) => (
                                                <SelectItem
                                                    key={target.dungeonIndex == null ? "__mono" : String(target.dungeonIndex)}
                                                    value={target.dungeonIndex == null ? "__mono" : String(target.dungeonIndex)}
                                                >
                                                    {target.label || `Donjon ${(target.dungeonIndex ?? 0) + 1}`}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </div>
                            )}
                            <DatePollFields
                                idPrefix={`add-datepoll-${sourceId}`}
                                value={createDraft}
                                onChange={setCreateDraft}
                                title={createMode === "relaunch" ? "Relancer le sondage de dates" : "Nouveau sondage de dates"}
                                description={
                                    createMode === "relaunch"
                                        ? "Les créneaux futurs du sondage précédent sont repris (modifiables). Publie un nouveau message Discord."
                                        : "Le sondage sera publié dans le fil Discord du post s'il est déjà publié."
                                }
                            />
                            <div className="flex flex-wrap justify-end gap-2">
                                <Button
                                    type="button"
                                    variant="outline"
                                    className="min-h-11"
                                    onClick={() => {
                                        setCreateOpen(false);
                                        setCreateMode("new");
                                        setCreateDraft(createEmptyDatePollDraft());
                                    }}
                                    disabled={busyKey !== null}
                                >
                                    <X className="mr-1 h-4 w-4" />
                                    Annuler
                                </Button>
                                <Button
                                    type="button"
                                    className="min-h-11"
                                    onClick={() => void handleCreate()}
                                    disabled={busyKey !== null}
                                >
                                    {busyKey === "create" ? (
                                        <Loader2 className="h-4 w-4 animate-spin" />
                                    ) : (
                                        "Créer le sondage"
                                    )}
                                </Button>
                            </div>
                        </div>
                    )}
                </div>
            )}
            {visiblePolls.map((poll) => {
                const expired = poll.status === "ACTIVE" && new Date(poll.expiresAt).getTime() <= now;
                const active = poll.status === "ACTIVE" && !expired;
                const isClosed = poll.status === "CLOSED";
                const isCancelled = poll.status === "CANCELLED";
                const topCount = Math.max(0, ...poll.options.map((option) => option.votes.length));
                const winners =
                    isClosed && topCount > 0
                        ? poll.options.filter((option) => option.votes.length === topCount)
                        : [];
                const canVote = active && data.sourceOpen && poll.eligible;
                const editing = edit?.pollId === poll.id;
                const appliedOption = poll.appliedOptionId
                    ? poll.options.find((option) => option.id === poll.appliedOptionId)
                    : null;

                return (
                    <div
                        key={poll.id}
                        className="da-sondages-panel rounded-lg border border-border bg-surface p-4"
                        data-post-date-poll={poll.id}
                    >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0">
                                <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-foreground">
                                    <CalendarClock className="h-4 w-4 shrink-0 text-info" />
                                    <span>Sondage de dates{poll.label ? ` — ${poll.label}` : ""}</span>
                                    <span className="rounded-md border border-border bg-background px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                                        {isCancelled
                                            ? "Annulé"
                                            : isClosed
                                              ? poll.appliedAt
                                                  ? "Date appliquée"
                                                  : "Clôturé"
                                              : expired
                                                ? "Expiré"
                                                : "En cours"}
                                    </span>
                                </p>
                                <p className="mt-1 text-xs text-muted-foreground">
                                    {active
                                        ? `Fin du vote : ${formatLocalDateTime(poll.expiresAt)}`
                                        : poll.closedAt
                                          ? `Clôturé le ${formatLocalDateTime(poll.closedAt)}`
                                          : null}
                                    {" · "}
                                    {poll.allowMultipleVotes ? "Votes multiples" : "Vote unique"}
                                    {" · "}
                                    Réservé aux inscrits
                                    {poll.mentionParticipants ? " · Inscrits mentionnés" : ""}
                                </p>
                            </div>
                            {!editing && (
                                <div className="flex flex-wrap items-center gap-2">
                                    {data.canManage && poll.status === "ACTIVE" && (
                                        <>
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="sm"
                                                className="min-h-11"
                                                onClick={() => openEdit(poll)}
                                                disabled={busyKey !== null}
                                            >
                                                <Pencil className="mr-1 h-4 w-4" />
                                                Modifier
                                            </Button>
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="sm"
                                                className="min-h-11"
                                                onClick={() => void handleClose(poll.id)}
                                                disabled={busyKey !== null}
                                            >
                                                Clôturer
                                            </Button>
                                        </>
                                    )}
                                    {!active && canRelaunch(poll) && (
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            className="min-h-11"
                                            onClick={() => openRelaunch(poll)}
                                            disabled={busyKey !== null}
                                            title="Créer un nouveau sondage sur les mêmes inscrits"
                                        >
                                            <RefreshCw className="mr-1 h-4 w-4" />
                                            Relancer
                                        </Button>
                                    )}
                                </div>
                            )}
                        </div>

                        {appliedOption && (
                            <p className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-background/60 px-3 py-2 text-sm text-foreground">
                                <Check className="h-4 w-4 shrink-0 text-success" />
                                Date retenue : <strong>{formatLocalDateTime(appliedOption.startsAt)}</strong>
                                {appliedOption.label ? ` — ${appliedOption.label}` : ""}
                            </p>
                        )}

                        {!editing && (
                            <div className="mt-3 space-y-2">
                                {poll.options.map((option) => {
                                    const count = option.votes.length;
                                    const pct = poll.totalVotes > 0 ? Math.round((count / poll.totalVotes) * 100) : 0;
                                    const mine = data.viewerProfileId
                                        ? option.votes.some((vote) => vote.voterId === data.viewerProfileId)
                                        : false;
                                    const isWinner = isClosed && winners.some((winner) => winner.id === option.id);
                                    return (
                                        <div
                                            key={option.id}
                                            className="rounded-lg border border-border bg-background/60 p-3"
                                        >
                                            <div className="flex flex-wrap items-start justify-between gap-2">
                                                <div className="min-w-0 flex-1">
                                                    <p className="text-sm font-medium text-foreground">
                                                        {isWinner && <Trophy className="mr-1 inline h-4 w-4 text-warning" />}
                                                        {formatLocalDateTime(option.startsAt)}
                                                        {option.label ? ` — ${option.label}` : ""}
                                                    </p>
                                                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                                                        <span className="inline-block h-1.5 w-24 overflow-hidden rounded-full bg-border">
                                                            <span
                                                                className="block h-full rounded-full bg-info"
                                                                style={{ width: `${pct}%` }}
                                                            />
                                                        </span>
                                                        <span>
                                                            {count} vote{count !== 1 ? "s" : ""} · {pct}%
                                                        </span>
                                                    </div>
                                                    {count > 0 && (
                                                        <p className="mt-1 flex items-start gap-1.5 break-words text-xs text-muted-foreground">
                                                            <Users className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                                            <span>{option.votes.map((vote) => vote.voterName).join(", ")}</span>
                                                        </p>
                                                    )}
                                                </div>
                                                <div className="flex shrink-0 flex-wrap items-center gap-2">
                                                    {canVote && (
                                                        <Button
                                                            type="button"
                                                            size="sm"
                                                            variant={mine ? "default" : "outline"}
                                                            className="min-h-11"
                                                            disabled={busyKey !== null}
                                                            onClick={() => void handleVote(poll.id, option.id)}
                                                        >
                                                            {busyKey === `vote:${poll.id}:${option.id}` ? (
                                                                <Loader2 className="h-4 w-4 animate-spin" />
                                                            ) : mine ? (
                                                                "Retirer mon vote"
                                                            ) : (
                                                                "Voter"
                                                            )}
                                                        </Button>
                                                    )}
                                                    {data.canManage && isClosed && !poll.appliedAt && isWinner && (
                                                        <Button
                                                            type="button"
                                                            size="sm"
                                                            className="min-h-11"
                                                            disabled={busyKey !== null}
                                                            onClick={() => void handleApply(poll.id, option.id)}
                                                        >
                                                            {busyKey === `apply:${poll.id}:${option.id}` ? (
                                                                <Loader2 className="h-4 w-4 animate-spin" />
                                                            ) : (
                                                                "Appliquer cette date"
                                                            )}
                                                        </Button>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                                {poll.totalVotes === 0 && isClosed && (
                                    <p className="text-xs text-muted-foreground">Aucun vote enregistré.</p>
                                )}
                                {!canVote && active && data.sourceOpen && !poll.eligible && (
                                    <p className="text-xs text-muted-foreground">
                                        Seuls les inscrits au post (et le créateur) peuvent voter.
                                    </p>
                                )}
                            </div>
                        )}

                        {editing && edit && (
                            <div className="mt-3 space-y-3 rounded-lg border border-border bg-background/60 p-3">
                                <div className="space-y-2">
                                    {edit.options.map((option, index) => (
                                        <div
                                            key={option.id ?? `new-${index}`}
                                            className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end"
                                        >
                                            <div className="min-w-0 space-y-1">
                                                <Label className="text-xs text-muted-foreground">Date {index + 1}</Label>
                                                <DateTimePicker
                                                    value={option.startsAt}
                                                    onChange={(next) =>
                                                        setEdit((prev) =>
                                                            prev
                                                                ? {
                                                                      ...prev,
                                                                      options: prev.options.map((o, i) =>
                                                                          i === index ? { ...o, startsAt: next } : o,
                                                                      ),
                                                                  }
                                                                : prev,
                                                        )
                                                    }
                                                    minDate={new Date()}
                                                    placeholder="Choisir une date et heure"
                                                />
                                                {option.hasVotes && (
                                                    <p className="text-[11px] text-muted-foreground">
                                                        Déjà votée : l&apos;horaire ne peut plus changer.
                                                    </p>
                                                )}
                                            </div>
                                            <div className="min-w-0 space-y-1">
                                                <Label className="text-xs text-muted-foreground">Libellé (optionnel)</Label>
                                                <Input
                                                    value={option.label}
                                                    maxLength={60}
                                                    onChange={(event) =>
                                                        setEdit((prev) =>
                                                            prev
                                                                ? {
                                                                      ...prev,
                                                                      options: prev.options.map((o, i) =>
                                                                          i === index
                                                                              ? { ...o, label: event.target.value }
                                                                              : o,
                                                                      ),
                                                                  }
                                                                : prev,
                                                        )
                                                    }
                                                />
                                            </div>
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="icon"
                                                aria-label={`Retirer la date ${index + 1}`}
                                                className="h-11 w-11 shrink-0"
                                                disabled={
                                                    edit.options.length <= POST_DATE_POLL_MIN_OPTIONS || option.hasVotes
                                                }
                                                onClick={() =>
                                                    setEdit((prev) =>
                                                        prev
                                                            ? { ...prev, options: prev.options.filter((_, i) => i !== index) }
                                                            : prev,
                                                    )
                                                }
                                            >
                                                <Trash2 className="h-4 w-4" />
                                            </Button>
                                        </div>
                                    ))}
                                </div>
                                <div className="flex flex-wrap items-center gap-3">
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        className="min-h-11"
                                        disabled={edit.options.length >= POST_DATE_POLL_MAX_OPTIONS}
                                        onClick={() =>
                                            setEdit((prev) =>
                                                prev
                                                    ? {
                                                          ...prev,
                                                          options: [...prev.options, { startsAt: "", label: "", hasVotes: false }],
                                                      }
                                                    : prev,
                                            )
                                        }
                                    >
                                        <Plus className="mr-1 h-4 w-4" />
                                        Ajouter une date
                                    </Button>
                                    <span className="text-xs text-muted-foreground">
                                        {edit.options.length}/{POST_DATE_POLL_MAX_OPTIONS}
                                    </span>
                                </div>
                                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                    <div className="min-w-0 space-y-1">
                                        <Label className="text-xs text-muted-foreground">Fin du vote</Label>
                                        <Select
                                            value={edit.durationChoice}
                                            onValueChange={(next) =>
                                                setEdit((prev) => (prev ? { ...prev, durationChoice: next } : prev))
                                            }
                                        >
                                            <SelectTrigger className="min-h-11">
                                                <SelectValue />
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectItem value="keep">Conserver la fin actuelle</SelectItem>
                                                {POST_DATE_POLL_DURATION_PRESETS.map((preset) => (
                                                    <SelectItem key={preset.hours} value={String(preset.hours)}>
                                                        {preset.label} (depuis maintenant)
                                                    </SelectItem>
                                                ))}
                                            </SelectContent>
                                        </Select>
                                    </div>
                                    <div className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-border bg-surface/60 px-3 py-2">
                                        <div className="min-w-0">
                                            <Label className="text-xs font-medium text-foreground">Votes multiples</Label>
                                            {edit.hasVotes && (
                                                <p className="text-[11px] text-muted-foreground">
                                                    Figé : des votes existent déjà.
                                                </p>
                                            )}
                                        </div>
                                        <Switch
                                            checked={edit.allowMultipleVotes}
                                            disabled={edit.hasVotes}
                                            onCheckedChange={(checked) =>
                                                setEdit((prev) => (prev ? { ...prev, allowMultipleVotes: checked } : prev))
                                            }
                                        />
                                    </div>
                                </div>
                                <div className="flex flex-wrap items-center justify-end gap-2">
                                    <Button
                                        type="button"
                                        variant="outline"
                                        className="min-h-11"
                                        onClick={() => setEdit(null)}
                                        disabled={busyKey !== null}
                                    >
                                        <X className="mr-1 h-4 w-4" />
                                        Annuler
                                    </Button>
                                    <Button
                                        type="button"
                                        className="min-h-11"
                                        onClick={() => void saveEdit()}
                                        disabled={busyKey !== null}
                                    >
                                        {busyKey === `edit:${poll.id}` ? (
                                            <Loader2 className="h-4 w-4 animate-spin" />
                                        ) : (
                                            "Enregistrer"
                                        )}
                                    </Button>
                                </div>
                            </div>
                        )}
                    </div>
                );
            })}
        </div>
    );
}
