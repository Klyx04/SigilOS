"use client";

import { useState, useMemo, useTransition } from "react";
import { UnsavedChangesGuard, isDirty } from "@/components/ui/unsaved-changes-guard";
import { motion, AnimatePresence } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { Pencil, CheckCircle2, CalendarClock, MessageSquare, Users, Swords, ScrollText, Link2, Layers } from "lucide-react";
import { updateDjPost } from "@/server/actions/dungeon-finder-actions";
import { CreatorClassSelector } from "@/components/shared/creator-class-selector";
import { getDjCreatorClass } from "@/lib/dungeon-finder-utils";
import { DOFUS_CLASSES } from "@/lib/dofus-assets";
import { AchievementIcon } from "@/components/ui/achievement-icon";
import type { DjPostWithDetails } from "@/server/actions/dungeon-finder-actions";
import { DateTimePicker } from "@/components/ui/date-time-picker";
import { getMultiDungeons, formatDjDateLabel } from "@/lib/dungeon-finder-utils";
import { toLocalDateTimeInput } from "@/lib/date-utils";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";

interface DjEditModalProps {
    isOpen: boolean;
    post: DjPostWithDetails;
    guildId: string;
    onClose: () => void;
    onSaved: () => void;
}

export function DjEditModal({ isOpen, post, guildId, onClose, onSaved }: DjEditModalProps) {
    const [isPending, startTransition] = useTransition();

    // Pre-fill from existing post
    const [maxMembers, setMaxMembers] = useState(post.maxMembers);
    const [message, setMessage] = useState(post.message ?? "");
    // Heure LOCALE : `toISOString()` (ancien code) décalait l'heure et changeait de
    // jour près de minuit (« le jour et l'heure se figent à minuit »).
    const [targetDate, setTargetDate] = useState(toLocalDateTimeInput(post.targetDate));
    // #26 — un post multi porte une date PAR donjon : sans ça, le créateur ne
    // pouvait pas ajouter d'heure après la création (le champ n'existait qu'à la
    // création, et l'édition forçait `targetDate: null`).
    const multiDungeons = useMemo(() => getMultiDungeons(post.dungeonsJson), [post.dungeonsJson]);
    const [multiDates, setMultiDates] = useState<string[]>(() =>
        multiDungeons.map((d) => toLocalDateTimeInput(d.targetDate))
    );
    const [selectedAchievements, setSelectedAchievements] = useState<string[]>(
        post.wantedAchievementIds ?? []
    );
    const [requiredClasses, setRequiredClasses] = useState<string[]>(
        post.requiredClasses ?? []
    );

    // Quête manuelle = pas de questId valide
    const isManualQuest = post.mode === "QUETE" && (!post.questId || post.questId <= 0);
    // Classe du créateur : valeur DÉJÀ stockée dans l'enveloppe (jamais un défaut). Elle
    // n'est envoyée que si elle change : sinon, une mule retirée du profil ferait échouer
    // l'édition d'un autre champ (le serveur refuse une classe non possédée).
    const initialCreatorClass = useMemo(() => getDjCreatorClass(post.dungeonsJson), [post.dungeonsJson]);
    const [creatorClass, setCreatorClass] = useState<string | null>(initialCreatorClass);
    const [questName, setQuestName] = useState(post.questName ?? "");
    const [questUrl, setQuestUrl] = useState(post.questUrl ?? "");

    // #228 — Snapshot initial (post) pour la garde anti-navigation.
    const initialSnapshot = useMemo(() => ({
        maxMembers: post.maxMembers,
        message: post.message ?? "",
        targetDate: toLocalDateTimeInput(post.targetDate),
        multiDates: getMultiDungeons(post.dungeonsJson).map((d) => toLocalDateTimeInput(d.targetDate)),
        selectedAchievements: post.wantedAchievementIds ?? [],
        requiredClasses: post.requiredClasses ?? [],
        questName: post.questName ?? "",
        questUrl: post.questUrl ?? "",
    }), [post]);

    const dirty = isDirty({
        maxMembers,
        message,
        targetDate,
        multiDates,
        selectedAchievements,
        requiredClasses,
        questName,
        questUrl,
    }, initialSnapshot);

    function toggleAchievement(id: string) {
        setSelectedAchievements(prev =>
            prev.includes(id) ? prev.filter(a => a !== id) : [...prev, id]
        );
    }

    function toggleClass(className: string) {
        setRequiredClasses(prev =>
            prev.includes(className) ? prev.filter(c => c !== className) : [...prev, className]
        );
    }

    function handleSave() {
        startTransition(async () => {
            const res = await updateDjPost(guildId, post.id, {
                maxMembers,
                message: message.trim() || null,
                // Date OPTIONNELLE : champ vide = aucune date prévue (jamais une date
                // invalide fabriquée à partir de "").
                targetDate: isMulti || !targetDate ? null : new Date(targetDate),
                wantedAchievementIds: selectedAchievements,
                // #26 — classes recherchées : **par donjon** en multi (réglées à la création,
                // chaque donjon porte les siennes). Sur un multi, on renvoie la valeur **déjà en
                // base** (aucun changement, aucun écrasement) ; sur un post simple, la sélection.
                requiredClasses: isMulti ? (post.requiredClasses ?? []) : requiredClasses,
                // Classe du créateur (main ou mule) — indépendante des classes recherchées.
                // Envoyée SEULEMENT si elle change (voir `initialCreatorClass`).
                ...(creatorClass !== initialCreatorClass ? { creatorClass } : {}),
                // #26 — dates prévues PAR donjon du post multi (max 5, bornage serveur).
                ...(isMulti && {
                    multiDungeonDates: multiDungeons.map((_, idx) => ({
                        targetDate: multiDates[idx] ? new Date(multiDates[idx]) : null,
                    })),
                }),
                ...(isManualQuest && {
                    questName: questName.trim() || null,
                    questUrl: questUrl.trim() || null,
                }),
            });
            if (res.success) {
                toast.success("Post mis à jour !");
                onSaved();
                onClose();
            } else {
                toast.error(res.error ?? "Erreur lors de la modification.");
            }
        });
    }

    // Enveloppe (`{_items, _creatorClass…}`) OU tableau : `getMultiDungeons` couvre les deux.
    // Lire `post.dungeonsJson.length` affichait « Multi-donjons — undefined » dès qu'une
    // enveloppe existait (rappels H-1, classe du créateur).
    const isMulti = multiDungeons.length > 0;
    const title = isMulti
        ? `Multi-donjons — ${multiDungeons.length}`
        : (post.mode === "DONJON" ? post.dungeon?.name : post.mode === "DEFI" ? (post.defiName || "Défi") : post.mode === "TITAN" ? (post.titanName || "Titan") : post.questName);
    const achievements = post.dungeon?.achievements ?? [];

    return (
        <Dialog open={isOpen} onOpenChange={onClose}>
            <DialogContent
                {...DA_DASHBOARD_SCOPE}
                overlayClassName="da-modal-scrim"
                className="da-modal da-portal w-[min(95vw,32rem)] max-w-lg max-h-[90dvh] gap-0 p-0"
            >
                {/* Header */}
                <div className="da-modal-head">
                    <DialogTitle className="da-modal-title flex items-center gap-3 pr-8">
                        <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-border bg-background">
                            <Pencil className="w-4 h-4 text-info" strokeWidth={2} />
                        </div>
                        <div>
                            <span className="text-foreground">Modifier le groupe</span>
                            <p className="da-modal-sub mt-0.5 truncate max-w-[300px] normal-case">{title}</p>
                        </div>
                    </DialogTitle>
                </div>

                {/* Body */}
                <div className="da-modal-body space-y-6">
                    {/* Multi-donjons : liste en lecture seule */}
                    {isMulti && (
                        <div className="space-y-2">
                            <p className="mb-1.5 flex items-center gap-1.5 text-caption font-bold text-muted-foreground">
                                <Layers className="w-3.5 h-3.5 text-info" /> Donjons de la session
                            </p>
                            {multiDungeons.map((d: any, idx: number) => (
                                <div key={d.dungeonId ?? idx} className="flex items-center gap-2.5 rounded-lg border border-border bg-surface/60 p-2.5">
                                    {d.imageUrl ? (
                                        <img src={d.imageUrl} alt="" className="h-9 w-9 shrink-0 rounded-lg border border-border bg-background object-contain p-0.5" />
                                    ) : (
                                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-background text-muted-foreground">
                                            <Swords className="w-4 h-4" />
                                        </span>
                                    )}
                                    <div className="min-w-0 flex-1">
                                        <p className="text-xs font-bold text-foreground truncate">{d.name}</p>
                                        <p className="text-caption text-muted-foreground">
                                            Lvl {d.level}
                                            {(d.wantedAchievementIds?.length ?? 0) > 0 && ` · ${d.wantedAchievementIds.length} succès`}
                                            {d.targetDate ? ` · ${formatDjDateLabel(d.targetDate, { shortMonth: true }) ?? ""}` : ""}
                                        </p>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}

                    {/* Date (simple) — OPTIONNELLE, heure optionnelle */}
                    {!isMulti && (
                    <div className="space-y-2">
                        <label className="mb-1.5 flex items-center gap-1.5 text-caption font-bold text-muted-foreground">
                            <CalendarClock className="w-3.5 h-3.5 text-info" />
                            Date prévue
                            <span className="text-muted-foreground font-normal text-caption normal-case ml-1">(optionnel — pas de date = groupe à caler)</span>
                        </label>
                        <DateTimePicker
                            value={targetDate}
                            onChange={setTargetDate}
                            minDate={new Date()}
                            timeOptional={true}
                        />
                    </div>
                    )}

                    {/* #26 — une date/heure PAR donjon : le créateur peut enfin en ajouter une
                        après la création (avant, le champ n'existait qu'à la création). */}
                    {isMulti && (
                    <div className="space-y-3">
                        <label className="flex items-center gap-1.5 text-caption font-bold text-muted-foreground">
                            <CalendarClock className="w-3.5 h-3.5 text-info" />
                            Dates prévues par donjon
                            <span className="text-muted-foreground font-normal text-caption normal-case ml-1">(optionnel — heure optionnelle)</span>
                        </label>
                        {multiDungeons.map((d, idx) => (
                            <div key={d.dungeonId ?? idx} className="space-y-1.5">
                                <p className="text-caption font-bold text-muted-foreground truncate">
                                    #{idx + 1} — {d.name}
                                </p>
                                <DateTimePicker
                                    value={multiDates[idx] ?? ""}
                                    onChange={(v) => setMultiDates((prev) => {
                                        const next = [...prev];
                                        while (next.length < multiDungeons.length) next.push("");
                                        next[idx] = v;
                                        return next;
                                    })}
                                    minDate={new Date()}
                                    timeOptional={true}
                                />
                            </div>
                        ))}
                    </div>
                    )}

                    {/* Nom et lien quête manuelle */}
                    {isManualQuest && (
                        <div className="space-y-4 rounded-lg border border-border bg-surface/60 p-4">
                            <div className="space-y-2">
                                <label className="mb-1.5 flex items-center gap-1.5 text-caption font-bold text-muted-foreground">
                                    <ScrollText className="w-3.5 h-3.5 text-info" />
                                    Nom de la quête
                                </label>
                                <input
                                    type="text"
                                    value={questName}
                                    onChange={(e) => setQuestName(e.target.value)}
                                    maxLength={100}
                                    placeholder="Ex : Bijoux de famille"
                                    className="w-full rounded-lg border border-border bg-surface px-4 py-3 text-sm text-foreground transition-all focus:outline-none focus:ring-1 focus:ring-info/50"
                                />
                            </div>
                            <div className="space-y-2">
                                <label className="mb-1.5 flex items-center gap-1.5 text-caption font-bold text-muted-foreground">
                                    <Link2 className="w-3.5 h-3.5 text-warning" />
                                    Tutoriel Noobs
                                    <span className="text-caption font-normal text-muted-foreground">(optionnel)</span>
                                </label>
                                <input
                                    type="url"
                                    value={questUrl}
                                    onChange={(e) => setQuestUrl(e.target.value)}
                                    placeholder="https://dofuspourlesnoobs.com/quetes/..."
                                    className="w-full rounded-lg border border-border bg-surface px-4 py-3 text-sm text-foreground transition-all focus:outline-none focus:ring-1 focus:ring-info/50"
                                />
                                {questUrl && !questUrl.includes("dofuspourlesnoobs") && (
                                    <p className="text-xs text-warning font-medium">⚠️ Seuls les liens dofuspourlesnoobs.com sont affichés.</p>
                                )}
                            </div>
                        </div>
                    )}

                    {/* Group size */}
                    <div className="space-y-2">
                        <label className="mb-1.5 flex items-center gap-1.5 text-caption font-bold text-muted-foreground">
                            <Users className="w-3.5 h-3.5 text-info" />
                            Taille du groupe
                        </label>
                        <div className="flex h-12 items-center rounded-lg border border-border bg-surface p-1">
                            {[2, 3, 4, 5, 6, 7, 8].map((n) => (
                                <button
                                    key={n}
                                    onClick={() => setMaxMembers(n)}
                                    className={`flex h-full flex-1 items-center justify-center rounded-lg text-sm font-bold transition-all ${maxMembers === n ? "border border-border bg-elevated text-foreground" : "text-muted-foreground hover:bg-surface hover:text-foreground"}`}
                                >
                                    {n}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Achievements */}
                    {post.mode === "DONJON" && achievements.length > 0 && (
                        <div className="space-y-2">
                            <label className="mb-1.5 flex items-center gap-1.5 text-caption font-bold text-muted-foreground">
                                <Swords className="w-3.5 h-3.5 text-warning" />
                                Succès visés
                            </label>
                            <div className="flex flex-wrap gap-2">
                                {achievements.map((a) => {
                                    const selected = selectedAchievements.includes(a.id);
                                    return (
                                        <button
                                            key={a.id}
                                            onClick={() => toggleAchievement(a.id)}
                                            className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-caption font-bold transition-all ${selected
                                                ? "border-warning/40 bg-warning/10 text-warning"
                                                : "border-border bg-surface/50 hover:bg-elevated text-muted-foreground hover:text-foreground"
                                                }`}
                                        >
                                            <AchievementIcon iconUrl={a.challenge.iconUrl} slug={a.challenge.slug ?? null} size={16} />
                                            {a.challenge.name}
                                            {selected && <CheckCircle2 className="w-3.5 h-3.5 text-warning ml-1" />}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    {/* Ma classe (créateur) — indépendante des classes recherchées */}
                    <CreatorClassSelector
                        guildId={guildId}
                        value={creatorClass}
                        onChange={setCreatorClass}
                        label="Ma classe pour ce groupe"
                        description="Ton personnage principal et tes mules du profil SigilOS."
                    />

                    {/* Required Classes — post SIMPLE : en multi, les classes sont **par donjon**
                        (réglées à la création, chacune dans son bloc). Un sélecteur global ici
                        ferait croire qu'il pilote tous les donjons. */}
                    {!isMulti && (
                    <div className="space-y-2">
                        <label className="mb-1.5 flex items-center justify-between text-caption font-bold text-muted-foreground">
                            Classes demandées
                            <span className="text-caption font-normal text-muted-foreground">{requiredClasses.length} sélec.</span>
                        </label>
                        <div className="grid grid-cols-9 gap-1.5 rounded-lg border border-border bg-surface p-3 sm:grid-cols-10">
                            {DOFUS_CLASSES.map((c) => {
                                const isSelected = requiredClasses.includes(c.name);
                                return (
                                    <button
                                        key={c.id}
                                        title={c.name}
                                        onClick={() => toggleClass(c.name)}
                                        className={`flex aspect-square items-center justify-center rounded-lg border transition-all ${isSelected
                                            ? "border-info/40 bg-info/10"
                                            : "border-transparent opacity-40 hover:bg-surface hover:opacity-100"
                                            }`}
                                    >
                                        <img
                                            src={c.icon}
                                            alt={c.name}
                                            className="h-6 w-6 object-contain"
                                            onError={(e) => (e.currentTarget.style.display = "none")}
                                        />
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                    )}

                    {/* Message */}
                    <div className="space-y-2">
                        <label className="mb-1.5 flex items-center gap-1.5 text-caption font-bold text-muted-foreground">
                            <MessageSquare className="w-3.5 h-3.5 text-muted-foreground" />
                            Message (optionnel)
                        </label>
                        <textarea
                            value={message}
                            onChange={(e) => setMessage(e.target.value.slice(0, 200))}
                            rows={2}
                            maxLength={200}
                            placeholder="Ex : Je cherche des gens stuffs pour clean vite…"
                            className="w-full resize-none rounded-lg border border-border bg-surface px-4 py-3 text-sm text-foreground transition-all focus:outline-none focus:ring-1 focus:ring-ring/50"
                        />
                        <p className="text-right text-caption font-medium text-muted-foreground">{message.length}/200</p>
                    </div>
                </div>

                {/* Footer */}
                <div className="da-modal-foot">
                    <Button
                        variant="ghost"
                        onClick={onClose}
                        disabled={isPending}
                        className="h-12 flex-1 border border-border bg-surface font-bold text-foreground transition-all hover:bg-surface hover:text-foreground"
                    >
                        Annuler
                    </Button>
                    <Button
                        onClick={handleSave}
                        disabled={isPending}
                        className="h-12 flex-1 bg-accent font-bold text-accent-foreground hover:bg-accent/90"
                    >
                        {isPending ? "Sauvegarde…" : "Enregistrer"}
                    </Button>
                </div>
            </DialogContent>

            {/* #228 — Garde anti-navigation (perte de modifications de l'édition). */}
            <UnsavedChangesGuard hasUnsavedChanges={dirty} />
        </Dialog>
    );
}
