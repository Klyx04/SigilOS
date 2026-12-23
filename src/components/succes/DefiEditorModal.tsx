"use client";

import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { Calendar, Check, Loader2, Plus, Search, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { DOFUS_CLASSES } from "@/lib/dofus-assets";
import {
    DEFI_ICON_ASSETS,
    DEFI_TARGET_TYPES,
    DEFI_TARGET_TYPE_LABELS,
    DEFI_TURNS_SCOPES,
    DEFI_TURNS_SCOPE_LABELS,
    EMPTY_DEFI_CRITERIA,
    safeParseDefiCriteria,
    type DefiCriteria,
    type DefiTargetType,
    type DefiTurnsScope,
} from "@/lib/defi-criteria";
import { DEFI_PRESETS, applyDefiPreset, type DefiPreset } from "@/lib/defi-presets";
import { defiWriteSchema, type DefiWriteInput } from "@/lib/defi-form";
import {
    createGuildDefi,
    searchDefiItemsAction,
    searchMonstersForDefi,
    updateGuildDefi,
    type SerializedGuildDefi,
} from "@/server/actions/defi-actions";
import { getDungeonsWithAchievements } from "@/server/actions/game-data-actions";

type BossRef = { name: string; dofusdbId?: number | null; imageUrl?: string | null };

type DungeonOption = {
    id: string;
    name: string;
    bossName: string;
    level: number;
    imageUrl?: string | null;
    achievements: { id: string; name: string }[];
};

type DefiFormState = {
    name: string;
    description: string;
    iconUrl: string;
    imageUrl: string;
    zone: string;
    level: number | null;
    dofensiveUrl: string;
    dpnlUrl: string;
    dofuspourlesnoobsUrl: string;
    bosses: BossRef[];
    isPermanent: boolean;
    startDate: string;
    endDate: string;
    criteria: DefiCriteria;
};

type ItemSearchResults = {
    items: { id: number; name: string; level: number; iconUrl: string | null; category: string }[];
    sets: { id: number; name: string; itemCount: number }[];
};

type MonsterOption = { value: string; label: string; subLabel?: string; imageUrl?: string | null };

function toDateTimeLocal(v: string | null | undefined): string {
    if (!v) return "";
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) return "";
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function buildInitialState(defi: SerializedGuildDefi | null): DefiFormState {
    if (!defi) {
        return {
            name: "",
            description: "",
            iconUrl: "",
            imageUrl: "",
            zone: "",
            level: 200,
            dofensiveUrl: "",
            dpnlUrl: "",
            dofuspourlesnoobsUrl: "",
            bosses: [],
            isPermanent: true,
            startDate: "",
            endDate: "",
            criteria: EMPTY_DEFI_CRITERIA,
        };
    }
    return {
        name: defi.name || "",
        description: defi.description || "",
        iconUrl: defi.iconUrl || "",
        imageUrl: defi.imageUrl || "",
        zone: defi.zone || "",
        level: defi.level ?? null,
        dofensiveUrl: defi.dofensiveUrl || "",
        dpnlUrl: defi.dpnlUrl || "",
        dofuspourlesnoobsUrl: defi.dofuspourlesnoobsUrl || "",
        bosses: Array.isArray(defi.bossNames) ? (defi.bossNames as BossRef[]) : [],
        isPermanent: defi.isPermanent ?? true,
        startDate: toDateTimeLocal(defi.startDate),
        endDate: toDateTimeLocal(defi.endDate),
        criteria: safeParseDefiCriteria(defi.criteria),
    };
}

function fieldLabel(text: string) {
    return <span className="text-xs font-semibold text-muted-foreground">{text}</span>;
}

const INPUT_CLASS =
    "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:border-warning/50 focus:outline-none";

export function DefiEditorModal({
    guildId,
    open,
    onOpenChange,
    defi,
    onSaved,
}: {
    guildId: string;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    defi: SerializedGuildDefi | null;
    onSaved: () => void;
}) {
    const [form, setForm] = useState<DefiFormState>(() => buildInitialState(defi));
    const [dungeons, setDungeons] = useState<DungeonOption[]>([]);
    const [loadingDungeons, setLoadingDungeons] = useState(false);
    const [dungeonQuery, setDungeonQuery] = useState("");
    const [monsterQuery, setMonsterQuery] = useState("");
    const [monsterResults, setMonsterResults] = useState<MonsterOption[]>([]);
    const [itemQuery, setItemQuery] = useState("");
    const [itemResults, setItemResults] = useState<ItemSearchResults>({ items: [], sets: [] });
    const [searchingItems, setSearchingItems] = useState(false);
    const [bossInput, setBossInput] = useState("");
    const [isPending, startTransition] = useTransition();

    useEffect(() => {
        if (!open) return;
        setForm(buildInitialState(defi));
        setDungeonQuery("");
        setMonsterQuery("");
        setMonsterResults([]);
        setItemQuery("");
        setItemResults({ items: [], sets: [] });
        setBossInput("");
    }, [open, defi]);

    useEffect(() => {
        if (!open || dungeons.length > 0) return;
        let cancelled = false;
        setLoadingDungeons(true);
        getDungeonsWithAchievements()
            .then((res) => {
                if (cancelled || !res.success || !Array.isArray(res.data)) return;
                setDungeons(
                    (res.data as any[]).map((d) => ({
                        id: d.id,
                        name: d.name,
                        bossName: d.bossName,
                        level: d.level,
                        imageUrl: d.imageUrl ?? null,
                        achievements: (Array.isArray(d.achievements) ? d.achievements : [])
                            .map((a: any) => ({
                                id: a.id,
                                name: a?.challenge?.name || a?.name || "Succès",
                            }))
                            .slice(0, 40),
                    })),
                );
            })
            .catch(() => {
                if (!cancelled) toast.error("Impossible de charger les donjons");
            })
            .finally(() => {
                if (!cancelled) setLoadingDungeons(false);
            });
        return () => {
            cancelled = true;
        };
    }, [open, dungeons.length]);

    useEffect(() => {
        if (!open) return;
        const q = monsterQuery.trim();
        if (q.length < 2) {
            setMonsterResults([]);
            return;
        }
        let cancelled = false;
        const timer = setTimeout(() => {
            searchMonstersForDefi(q)
                .then((res) => {
                    if (!cancelled && res.success && Array.isArray(res.data)) {
                        setMonsterResults(res.data as MonsterOption[]);
                    }
                })
                .catch(() => {
                    if (!cancelled) setMonsterResults([]);
                });
        }, 300);
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [monsterQuery, open]);

    useEffect(() => {
        if (!open) return;
        const q = itemQuery.trim();
        if (q.length < 2) {
            setItemResults({ items: [], sets: [] });
            return;
        }
        let cancelled = false;
        setSearchingItems(true);
        const timer = setTimeout(() => {
            searchDefiItemsAction(guildId, q)
                .then((res) => {
                    if (!cancelled && res.success && res.data) setItemResults(res.data);
                })
                .catch(() => {
                    if (!cancelled) setItemResults({ items: [], sets: [] });
                })
                .finally(() => {
                    if (!cancelled) setSearchingItems(false);
                });
        }, 300);
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [itemQuery, open, guildId]);

    const updateCriteria = useCallback((patch: Partial<DefiCriteria>) => {
        setForm((prev) => ({ ...prev, criteria: { ...prev.criteria, ...patch } }));
    }, []);

    function applyPreset(preset: DefiPreset) {
        setForm((prev) => ({
            ...prev,
            name: prev.name.trim() ? prev.name : preset.suggestedName,
            description: prev.description.trim() ? prev.description : preset.suggestedDescription,
            criteria: applyDefiPreset(prev.criteria, preset),
        }));
        toast.success(`Modèle « ${preset.label} » appliqué`);
    }

    function toggleDungeon(dungeon: DungeonOption) {
        setForm((prev) => {
            const existing = prev.criteria.dungeons.some((d) => d.dungeonId === dungeon.id);
            if (existing) {
                return {
                    ...prev,
                    criteria: {
                        ...prev.criteria,
                        dungeons: prev.criteria.dungeons.filter((d) => d.dungeonId !== dungeon.id),
                    },
                };
            }
            if (prev.criteria.dungeons.length >= 12) return prev;
            return {
                ...prev,
                criteria: {
                    ...prev.criteria,
                    dungeons: [
                        ...prev.criteria.dungeons,
                        { dungeonId: dungeon.id, dungeonName: dungeon.name, achievements: [] },
                    ],
                },
            };
        });
    }

    function toggleDungeonAchievement(dungeonId: string, achievement: { id: string; name: string }) {
        setForm((prev) => ({
            ...prev,
            criteria: {
                ...prev.criteria,
                dungeons: prev.criteria.dungeons.map((d) => {
                    if (d.dungeonId !== dungeonId) return d;
                    const has = d.achievements.some((a) => a.id === achievement.id);
                    return {
                        ...d,
                        achievements: has
                            ? d.achievements.filter((a) => a.id !== achievement.id)
                            : [...d.achievements, achievement],
                    };
                }),
            },
        }));
    }

    function toggleClassList(field: "requiredClasses" | "forbiddenClasses" | "recommendedClasses", name: string) {
        setForm((prev) => {
            const list = prev.criteria[field];
            const next = list.includes(name) ? list.filter((c) => c !== name) : [...list, name];
            return { ...prev, criteria: { ...prev.criteria, [field]: next } };
        });
    }

    function addComposition(classe: string) {
        setForm((prev) => {
            if (prev.criteria.classComposition.some((c) => c.classe === classe)) return prev;
            const total = prev.criteria.classComposition.reduce((sum, c) => sum + c.count, 0);
            if (total >= prev.criteria.groupSizeMax) return prev;
            return {
                ...prev,
                criteria: {
                    ...prev.criteria,
                    classComposition: [...prev.criteria.classComposition, { classe, count: 1 }],
                },
            };
        });
    }

    function setCompositionCount(classe: string, count: number) {
        setForm((prev) => {
            const totalWithout = prev.criteria.classComposition
                .filter((c) => c.classe !== classe)
                .reduce((sum, c) => sum + c.count, 0);
            const maxAllowed = Math.max(1, prev.criteria.groupSizeMax - totalWithout);
            const nextCount = Math.min(Math.max(1, count), maxAllowed, 8);
            return {
                ...prev,
                criteria: {
                    ...prev.criteria,
                    classComposition: prev.criteria.classComposition.map((c) =>
                        c.classe === classe ? { ...c, count: nextCount } : c,
                    ),
                },
            };
        });
    }

    function removeComposition(classe: string) {
        setForm((prev) => ({
            ...prev,
            criteria: {
                ...prev.criteria,
                classComposition: prev.criteria.classComposition.filter((c) => c.classe !== classe),
            },
        }));
    }

    function addMonster(monster: MonsterOption) {
        setForm((prev) => {
            if (prev.criteria.monsters.some((m) => m.name.toLowerCase() === monster.value.toLowerCase())) return prev;
            if (prev.criteria.monsters.length >= 20) return prev;
            return {
                ...prev,
                criteria: {
                    ...prev.criteria,
                    monsters: [
                        ...prev.criteria.monsters,
                        { id: null, name: monster.value, level: null, imageUrl: monster.imageUrl || "" },
                    ],
                },
            };
        });
        setMonsterQuery("");
        setMonsterResults([]);
    }

    function removeMonster(name: string) {
        setForm((prev) => ({
            ...prev,
            criteria: {
                ...prev.criteria,
                monsters: prev.criteria.monsters.filter((m) => m.name !== name),
            },
        }));
    }

    function addItem(item: { id: number; name: string }, panoply?: { id: number; name: string }) {
        setForm((prev) => {
            const exists = prev.criteria.items.some((entry) =>
                panoply
                    ? entry.panoplyId === panoply.id
                    : entry.id === item.id && entry.panoplyId === null,
            );
            if (exists) return prev;
            if (prev.criteria.items.length >= 20) return prev;
            return {
                ...prev,
                criteria: {
                    ...prev.criteria,
                    items: [
                        ...prev.criteria.items,
                        {
                            id: panoply ? null : item.id,
                            name: panoply ? panoply.name : item.name,
                            panoplyId: panoply ? panoply.id : null,
                            panoplyName: panoply ? panoply.name : "",
                            quantity: 1,
                        },
                    ],
                },
            };
        });
        setItemQuery("");
        setItemResults({ items: [], sets: [] });
    }

    function removeItem(id: number | null, panoplyId: number | null) {
        setForm((prev) => ({
            ...prev,
            criteria: {
                ...prev.criteria,
                items: prev.criteria.items.filter((entry) =>
                    panoplyId !== null
                        ? entry.panoplyId !== panoplyId
                        : !(entry.id === id && entry.panoplyId === null),
                ),
            },
        }));
    }

    function setItemQuantity(index: number, quantity: number) {
        setForm((prev) => ({
            ...prev,
            criteria: {
                ...prev.criteria,
                items: prev.criteria.items.map((entry, i) =>
                    i === index ? { ...entry, quantity: Math.min(Math.max(1, quantity), 99) } : entry,
                ),
            },
        }));
    }

    function addBoss() {
        const clean = bossInput.trim();
        if (!clean) return;
        setForm((prev) => {
            if (prev.bosses.some((b) => b.name.toLowerCase() === clean.toLowerCase())) return prev;
            if (prev.bosses.length >= 10) return prev;
            return { ...prev, bosses: [...prev.bosses, { name: clean }] };
        });
        setBossInput("");
    }

    const filteredDungeons = useMemo(() => {
        const q = dungeonQuery.trim().toLowerCase();
        if (!q) return dungeons;
        return dungeons.filter(
            (d) => d.name.toLowerCase().includes(q) || d.bossName.toLowerCase().includes(q),
        );
    }, [dungeons, dungeonQuery]);

    const compositionTotal = form.criteria.classComposition.reduce((sum, entry) => sum + entry.count, 0);

    function handleSubmit(e: React.FormEvent) {
        e.preventDefault();
        const parsed = defiWriteSchema.safeParse({
            name: form.name,
            description: form.description,
            iconUrl: form.iconUrl,
            imageUrl: form.imageUrl,
            zone: form.zone,
            level: form.level,
            dofensiveUrl: form.dofensiveUrl,
            dpnlUrl: form.dpnlUrl,
            dofuspourlesnoobsUrl: form.dofuspourlesnoobsUrl,
            bosses: form.bosses.filter((b) => b.name.trim().length > 0),
            isPermanent: form.isPermanent,
            startDate: form.isPermanent || !form.startDate ? null : new Date(form.startDate),
            endDate: form.isPermanent || !form.endDate ? null : new Date(form.endDate),
            criteria: form.criteria,
        });
        if (!parsed.success) {
            toast.error(parsed.error.issues[0]?.message || "Formulaire invalide");
            return;
        }
        const payload = parsed.data as unknown as DefiWriteInput;
        startTransition(async () => {
            const res = defi
                ? await updateGuildDefi(guildId, defi.id, payload)
                : await createGuildDefi(guildId, payload);
            if (res.success) {
                toast.success(defi ? "Défi mis à jour" : "Défi créé");
                onOpenChange(false);
                onSaved();
            } else {
                toast.error(res.error || "Erreur");
            }
        });
    }

    return (
        <Dialog open={open} onOpenChange={(next) => !isPending && onOpenChange(next)}>
            <DialogContent className="w-[min(96vw,56rem)] sm:max-w-[56rem] max-h-[92dvh] overflow-y-auto p-5 sm:p-6">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <img src="/assets/dofus/icons/challenges.png" alt="" className="h-6 w-6 object-contain" />
                        {defi ? "Modifier le défi PvM" : "Nouveau défi PvM"}
                    </DialogTitle>
                    <DialogDescription>
                        Configure les critères du défi : cibles, succès, groupe, classes, tours, stuff et consignes.
                    </DialogDescription>
                </DialogHeader>

                <form onSubmit={handleSubmit} className="space-y-6">
                    {/* Modèles rapides */}
                    <section className="space-y-2 rounded-xl border border-border bg-surface/50 p-4">
                        <p className="text-xs font-semibold text-muted-foreground">Modèles rapides</p>
                        <div className="flex flex-wrap gap-2">
                            {DEFI_PRESETS.map((preset) => (
                                <button
                                    key={preset.id}
                                    type="button"
                                    title={preset.hint}
                                    onClick={() => applyPreset(preset)}
                                    className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-elevated transition-colors"
                                >
                                    {preset.label}
                                </button>
                            ))}
                        </div>
                    </section>

                    {/* Identité */}
                    <section className="space-y-4">
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                            <label className="space-y-1.5">
                                {fieldLabel("Nom du défi *")}
                                <Input
                                    value={form.name}
                                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                                    placeholder="Ex. One-Turn T1 — Donjon des Rats"
                                    maxLength={150}
                                    required
                                />
                            </label>
                            <label className="space-y-1.5">
                                {fieldLabel("Zone")}
                                <Input
                                    value={form.zone}
                                    onChange={(e) => setForm({ ...form, zone: e.target.value })}
                                    placeholder="Ex. Amakna, Dimensions…"
                                    maxLength={150}
                                />
                            </label>
                            <label className="space-y-1.5">
                                {fieldLabel("Niveau conseillé")}
                                <Input
                                    type="number"
                                    min={0}
                                    max={1000}
                                    value={form.level ?? ""}
                                    onChange={(e) =>
                                        setForm({
                                            ...form,
                                            level: e.target.value === "" ? null : Number(e.target.value),
                                        })
                                    }
                                    placeholder="200"
                                />
                            </label>
                            <div className="space-y-1.5">
                                {fieldLabel("Période")}
                                <div className="flex min-h-10 items-center justify-between gap-3 rounded-lg border border-border bg-background px-3 py-2">
                                    <span className="flex items-center gap-2 text-sm text-foreground">
                                        <Calendar className="h-4 w-4 text-muted-foreground" />
                                        Permanent
                                    </span>
                                    <Switch
                                        checked={form.isPermanent}
                                        onCheckedChange={(checked) => setForm({ ...form, isPermanent: checked })}
                                    />
                                </div>
                            </div>
                        </div>
                        {!form.isPermanent && (
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                <label className="space-y-1.5">
                                    {fieldLabel("Début")}
                                    <Input
                                        type="datetime-local"
                                        value={form.startDate}
                                        onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                                    />
                                </label>
                                <label className="space-y-1.5">
                                    {fieldLabel("Fin")}
                                    <Input
                                        type="datetime-local"
                                        value={form.endDate}
                                        onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                                    />
                                </label>
                            </div>
                        )}
                        <label className="block space-y-1.5">
                            {fieldLabel("Description")}
                            <textarea
                                value={form.description}
                                onChange={(e) => setForm({ ...form, description: e.target.value })}
                                rows={2}
                                maxLength={4000}
                                className={INPUT_CLASS}
                                placeholder="Présentation courte du défi…"
                            />
                        </label>
                    </section>

                    {/* Cibles */}
                    <section className="space-y-4 rounded-xl border border-border bg-surface/50 p-4">
                        <div className="space-y-2">
                            {fieldLabel("Type de cible")}
                            <div className="flex flex-wrap gap-2">
                                {DEFI_TARGET_TYPES.map((type) => (
                                    <button
                                        key={type}
                                        type="button"
                                        onClick={() => updateCriteria({ targetType: type as DefiTargetType })}
                                        className={cn(
                                            "rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors",
                                            form.criteria.targetType === type
                                                ? "border-warning/40 bg-warning/10 text-warning"
                                                : "border-border bg-background text-muted-foreground hover:text-foreground",
                                        )}
                                    >
                                        {DEFI_TARGET_TYPE_LABELS[type]}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div className="space-y-2">
                            {fieldLabel("Donjons & succès visés")}
                            <div className="relative">
                                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                                <input
                                    value={dungeonQuery}
                                    onChange={(e) => setDungeonQuery(e.target.value)}
                                    placeholder="Rechercher un donjon ou un boss…"
                                    className={cn(INPUT_CLASS, "pl-9")}
                                />
                            </div>
                            {loadingDungeons ? (
                                <p className="flex items-center gap-2 py-2 text-xs text-muted-foreground">
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> Chargement des donjons…
                                </p>
                            ) : (
                                <div className="max-h-40 overflow-y-auto rounded-lg border border-border bg-background p-1">
                                    {filteredDungeons.length === 0 ? (
                                        <p className="p-2 text-xs text-muted-foreground">Aucun donjon trouvé.</p>
                                    ) : (
                                        filteredDungeons.slice(0, 60).map((dungeon) => {
                                            const selected = form.criteria.dungeons.some(
                                                (d) => d.dungeonId === dungeon.id,
                                            );
                                            return (
                                                <button
                                                    key={dungeon.id}
                                                    type="button"
                                                    onClick={() => toggleDungeon(dungeon)}
                                                    className={cn(
                                                        "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors",
                                                        selected
                                                            ? "bg-warning/10 text-warning"
                                                            : "text-foreground hover:bg-elevated",
                                                    )}
                                                >
                                                    {dungeon.imageUrl ? (
                                                        <img
                                                            src={dungeon.imageUrl}
                                                            alt=""
                                                            className="h-6 w-6 shrink-0 object-contain"
                                                        />
                                                    ) : null}
                                                    <span className="min-w-0 flex-1 truncate font-medium">
                                                        {dungeon.name}
                                                    </span>
                                                    <span className="shrink-0 text-muted-foreground">
                                                        Niv. {dungeon.level}
                                                    </span>
                                                    {selected ? (
                                                        <Check className="h-3.5 w-3.5 shrink-0" />
                                                    ) : (
                                                        <Plus className="h-3.5 w-3.5 shrink-0 opacity-50" />
                                                    )}
                                                </button>
                                            );
                                        })
                                    )}
                                </div>
                            )}

                            {form.criteria.dungeons.length > 0 && (
                                <div className="space-y-2">
                                    {form.criteria.dungeons.map((target) => {
                                        const option = dungeons.find((d) => d.id === target.dungeonId);
                                        return (
                                            <div
                                                key={target.dungeonId ?? target.dungeonName}
                                                className="rounded-lg border border-border bg-background p-3"
                                            >
                                                <div className="flex items-center justify-between gap-2">
                                                    <p className="text-sm font-semibold text-foreground">
                                                        {target.dungeonName}
                                                    </p>
                                                    <button
                                                        type="button"
                                                        aria-label={`Retirer ${target.dungeonName}`}
                                                        onClick={() =>
                                                            setForm((prev) => ({
                                                                ...prev,
                                                                criteria: {
                                                                    ...prev.criteria,
                                                                    dungeons: prev.criteria.dungeons.filter(
                                                                        (d) =>
                                                                            d.dungeonId !== target.dungeonId ||
                                                                            d.dungeonName !== target.dungeonName,
                                                                    ),
                                                                },
                                                            }))
                                                        }
                                                        className="text-muted-foreground hover:text-danger"
                                                    >
                                                        <X className="h-4 w-4" />
                                                    </button>
                                                </div>
                                                {option && option.achievements.length > 0 && (
                                                    <div className="mt-2 flex flex-wrap gap-1.5">
                                                        {option.achievements.map((achievement) => {
                                                            const checked = target.achievements.some(
                                                                (a) => a.id === achievement.id,
                                                            );
                                                            return (
                                                                <button
                                                                    key={achievement.id}
                                                                    type="button"
                                                                    onClick={() =>
                                                                        toggleDungeonAchievement(
                                                                            target.dungeonId ?? "",
                                                                            achievement,
                                                                        )
                                                                    }
                                                                    className={cn(
                                                                        "rounded-md border px-2 py-1 text-[11px] font-medium transition-colors",
                                                                        checked
                                                                            ? "border-success/40 bg-success/10 text-success"
                                                                            : "border-border text-muted-foreground hover:text-foreground",
                                                                    )}
                                                                >
                                                                    {achievement.name}
                                                                </button>
                                                            );
                                                        })}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                            <p className="text-[11px] text-muted-foreground">
                                Coche les succès du donjon que le défi exige (optionnel).
                            </p>
                        </div>

                        <div className="space-y-2">
                            {fieldLabel("Monstres / bestiaire visés")}
                            <div className="relative">
                                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                                <input
                                    value={monsterQuery}
                                    onChange={(e) => setMonsterQuery(e.target.value)}
                                    placeholder="Rechercher un monstre…"
                                    className={cn(INPUT_CLASS, "pl-9")}
                                />
                            </div>
                            {monsterResults.length > 0 && (
                                <div className="max-h-36 overflow-y-auto rounded-lg border border-border bg-background p-1">
                                    {monsterResults.map((monster) => (
                                        <button
                                            key={monster.value}
                                            type="button"
                                            onClick={() => addMonster(monster)}
                                            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-foreground hover:bg-elevated"
                                        >
                                            {monster.imageUrl ? (
                                                <img
                                                    src={monster.imageUrl}
                                                    alt=""
                                                    className="h-6 w-6 shrink-0 object-contain"
                                                />
                                            ) : null}
                                            <span className="min-w-0 flex-1 truncate font-medium">
                                                {monster.label}
                                            </span>
                                            {monster.subLabel ? (
                                                <span className="shrink-0 text-muted-foreground">
                                                    {monster.subLabel}
                                                </span>
                                            ) : null}
                                        </button>
                                    ))}
                                </div>
                            )}
                            {form.criteria.monsters.length > 0 && (
                                <div className="flex flex-wrap gap-1.5">
                                    {form.criteria.monsters.map((monster) => (
                                        <span
                                            key={monster.name}
                                            className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground"
                                        >
                                            {monster.name}
                                            <button
                                                type="button"
                                                aria-label={`Retirer ${monster.name}`}
                                                onClick={() => removeMonster(monster.name)}
                                                className="text-muted-foreground hover:text-danger"
                                            >
                                                <X className="h-3 w-3" />
                                            </button>
                                        </span>
                                    ))}
                                </div>
                            )}
                        </div>

                        <div className="space-y-2">
                            {fieldLabel("Boss du défi (optionnel)")}
                            <div className="flex gap-2">
                                <input
                                    value={bossInput}
                                    onChange={(e) => setBossInput(e.target.value)}
                                    onKeyDown={(e) => {
                                        if (e.key === "Enter") {
                                            e.preventDefault();
                                            addBoss();
                                        }
                                    }}
                                    placeholder="Nom du boss…"
                                    className={INPUT_CLASS}
                                />
                                <Button type="button" variant="outline" size="sm" onClick={addBoss}>
                                    <Plus className="h-3.5 w-3.5" />
                                    Ajouter
                                </Button>
                            </div>
                            {form.bosses.length > 0 && (
                                <div className="flex flex-wrap gap-1.5">
                                    {form.bosses.map((boss, i) => (
                                        <span
                                            key={`${boss.name}-${i}`}
                                            className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground"
                                        >
                                            {boss.name}
                                            <button
                                                type="button"
                                                aria-label={`Retirer ${boss.name}`}
                                                onClick={() =>
                                                    setForm({
                                                        ...form,
                                                        bosses: form.bosses.filter((_, index) => index !== i),
                                                    })
                                                }
                                                className="text-muted-foreground hover:text-danger"
                                            >
                                                <X className="h-3 w-3" />
                                            </button>
                                        </span>
                                    ))}
                                </div>
                            )}
                        </div>
                    </section>

                    {/* Contraintes de groupe */}
                    <section className="space-y-4 rounded-xl border border-border bg-surface/50 p-4">
                        {fieldLabel("Taille du groupe (butin) et contraintes")}
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                            <div className="space-y-1.5">
                                {fieldLabel("Butin minimum / maximum (1 à 8)")}
                                <div className="flex items-center gap-2">
                                    <Input
                                        type="number"
                                        min={1}
                                        max={8}
                                        value={form.criteria.groupSizeMin}
                                        onChange={(e) =>
                                            updateCriteria({
                                                groupSizeMin: Math.min(
                                                    8,
                                                    Math.max(1, Number(e.target.value) || 1),
                                                ),
                                            })
                                        }
                                        aria-label="Taille minimum du groupe"
                                    />
                                    <span className="text-muted-foreground">à</span>
                                    <Input
                                        type="number"
                                        min={1}
                                        max={8}
                                        value={form.criteria.groupSizeMax}
                                        onChange={(e) =>
                                            updateCriteria({
                                                groupSizeMax: Math.min(
                                                    8,
                                                    Math.max(1, Number(e.target.value) || 1),
                                                ),
                                            })
                                        }
                                        aria-label="Taille maximum du groupe"
                                    />
                                </div>
                            </div>
                            <div className="space-y-1.5">
                                {fieldLabel("Cap de niveau (1 à 200)")}
                                <Input
                                    type="number"
                                    min={1}
                                    max={200}
                                    value={form.criteria.maxLevel ?? ""}
                                    onChange={(e) =>
                                        updateCriteria({
                                            maxLevel: e.target.value === "" ? null : Number(e.target.value),
                                        })
                                    }
                                    placeholder="Aucun cap"
                                />
                            </div>
                        </div>

                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                            <div className="space-y-1.5">
                                {fieldLabel("Nombre de tours maximum")}
                                <Input
                                    type="number"
                                    min={1}
                                    max={99}
                                    value={form.criteria.maxTurns ?? ""}
                                    onChange={(e) =>
                                        updateCriteria({
                                            maxTurns: e.target.value === "" ? null : Number(e.target.value),
                                        })
                                    }
                                    placeholder="Illimité"
                                />
                            </div>
                            <div className="space-y-1.5">
                                {fieldLabel("Portée du compteur de tours")}
                                <div className="flex flex-wrap gap-2">
                                    {DEFI_TURNS_SCOPES.map((scope) => (
                                        <button
                                            key={scope}
                                            type="button"
                                            onClick={() => updateCriteria({ turnsScope: scope as DefiTurnsScope })}
                                            className={cn(
                                                "rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors",
                                                form.criteria.turnsScope === scope
                                                    ? "border-warning/40 bg-warning/10 text-warning"
                                                    : "border-border bg-background text-muted-foreground hover:text-foreground",
                                            )}
                                        >
                                            {DEFI_TURNS_SCOPE_LABELS[scope]}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        </div>

                        <label className="flex items-center justify-between gap-3 rounded-lg border border-border bg-background px-3 py-2">
                            <span className="text-sm text-foreground">Mono-classe (toute l&apos;équipe joue la même classe)</span>
                            <Switch
                                checked={form.criteria.monoClass}
                                onCheckedChange={(checked) => updateCriteria({ monoClass: checked })}
                            />
                        </label>

                        <div className="space-y-2">
                            {fieldLabel("Classes requises")}
                            <div className="flex flex-wrap gap-1.5">
                                {DOFUS_CLASSES.map((classe) => {
                                    const active = form.criteria.requiredClasses.includes(classe.name);
                                    return (
                                        <button
                                            key={classe.id}
                                            type="button"
                                            onClick={() => toggleClassList("requiredClasses", classe.name)}
                                            className={cn(
                                                "inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-xs font-medium transition-colors",
                                                active
                                                    ? "border-success/40 bg-success/10 text-success"
                                                    : "border-border bg-background text-muted-foreground hover:text-foreground",
                                            )}
                                        >
                                            <img src={classe.icon} alt="" className="h-4 w-4 object-contain" />
                                            {classe.name}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>

                        <div className="space-y-2">
                            {fieldLabel("Classes interdites")}
                            <div className="flex flex-wrap gap-1.5">
                                {DOFUS_CLASSES.map((classe) => {
                                    const active = form.criteria.forbiddenClasses.includes(classe.name);
                                    return (
                                        <button
                                            key={classe.id}
                                            type="button"
                                            onClick={() => toggleClassList("forbiddenClasses", classe.name)}
                                            className={cn(
                                                "inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-xs font-medium transition-colors",
                                                active
                                                    ? "border-danger/40 bg-danger/10 text-danger"
                                                    : "border-border bg-background text-muted-foreground hover:text-foreground",
                                            )}
                                        >
                                            <img src={classe.icon} alt="" className="h-4 w-4 object-contain" />
                                            {classe.name}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>

                        <div className="space-y-2">
                            {fieldLabel(
                                `Composition de classe (${compositionTotal}/${form.criteria.groupSizeMax})`,
                            )}
                            {form.criteria.classComposition.length > 0 && (
                                <div className="space-y-1.5">
                                    {form.criteria.classComposition.map((entry) => {
                                        const classe = DOFUS_CLASSES.find(
                                            (c) => c.name === entry.classe || c.id === entry.classe,
                                        );
                                        return (
                                            <div
                                                key={entry.classe}
                                                className="flex items-center gap-2 rounded-lg border border-border bg-background px-2 py-1.5"
                                            >
                                                {classe ? (
                                                    <img
                                                        src={classe.icon}
                                                        alt=""
                                                        className="h-5 w-5 object-contain"
                                                    />
                                                ) : null}
                                                <span className="flex-1 text-sm text-foreground">
                                                    {classe?.name ?? entry.classe}
                                                </span>
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    size="icon"
                                                    className="h-7 w-7"
                                                    aria-label={`Diminuer ${entry.classe}`}
                                                    onClick={() =>
                                                        setCompositionCount(entry.classe, entry.count - 1)
                                                    }
                                                >
                                                    –
                                                </Button>
                                                <span className="w-5 text-center text-sm font-semibold text-foreground">
                                                    {entry.count}
                                                </span>
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    size="icon"
                                                    className="h-7 w-7"
                                                    aria-label={`Augmenter ${entry.classe}`}
                                                    onClick={() =>
                                                        setCompositionCount(entry.classe, entry.count + 1)
                                                    }
                                                >
                                                    +
                                                </Button>
                                                <button
                                                    type="button"
                                                    aria-label={`Retirer ${entry.classe}`}
                                                    onClick={() => removeComposition(entry.classe)}
                                                    className="text-muted-foreground hover:text-danger"
                                                >
                                                    <X className="h-4 w-4" />
                                                </button>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                            <div className="flex flex-wrap gap-1.5">
                                {DOFUS_CLASSES.filter(
                                    (c) =>
                                        !form.criteria.classComposition.some(
                                            (entry) => entry.classe === c.name || entry.classe === c.id,
                                        ),
                                ).map((classe) => (
                                    <button
                                        key={classe.id}
                                        type="button"
                                        disabled={compositionTotal >= form.criteria.groupSizeMax}
                                        onClick={() => addComposition(classe.name)}
                                        className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-border px-2 py-1 text-xs text-muted-foreground hover:text-foreground disabled:opacity-40"
                                    >
                                        <Plus className="h-3 w-3" />
                                        {classe.name}
                                    </button>
                                ))}
                            </div>
                        </div>
                    </section>

                    {/* Items & panoplies */}
                    <section className="space-y-3 rounded-xl border border-border bg-surface/50 p-4">
                        {fieldLabel("Items / panoplies imposés ou recommandés")}
                        <div className="relative">
                            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                            <input
                                value={itemQuery}
                                onChange={(e) => setItemQuery(e.target.value)}
                                placeholder="Rechercher un item ou une panoplie…"
                                className={cn(INPUT_CLASS, "pl-9")}
                            />
                            {searchingItems ? (
                                <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground" />
                            ) : null}
                        </div>
                        {(itemResults.items.length > 0 || itemResults.sets.length > 0) && (
                            <div className="max-h-44 overflow-y-auto rounded-lg border border-border bg-background p-1">
                                {itemResults.sets.map((set) => (
                                    <button
                                        key={`set-${set.id}`}
                                        type="button"
                                        onClick={() => addItem({ id: set.id, name: set.name }, set)}
                                        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-foreground hover:bg-elevated"
                                    >
                                        <span className="rounded border border-border px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                                            Panoplie
                                        </span>
                                        <span className="min-w-0 flex-1 truncate font-medium">{set.name}</span>
                                        <span className="text-muted-foreground">{set.itemCount} pièces</span>
                                    </button>
                                ))}
                                {itemResults.items.map((item) => (
                                    <button
                                        key={`item-${item.id}`}
                                        type="button"
                                        onClick={() => addItem({ id: item.id, name: item.name })}
                                        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-foreground hover:bg-elevated"
                                    >
                                        {item.iconUrl ? (
                                            <img
                                                src={item.iconUrl}
                                                alt=""
                                                className="h-6 w-6 shrink-0 object-contain"
                                            />
                                        ) : null}
                                        <span className="min-w-0 flex-1 truncate font-medium">{item.name}</span>
                                        <span className="shrink-0 text-muted-foreground">Niv. {item.level}</span>
                                    </button>
                                ))}
                            </div>
                        )}
                        {form.criteria.items.length > 0 && (
                            <div className="space-y-1.5">
                                {form.criteria.items.map((entry, index) => (
                                    <div
                                        key={`${entry.panoplyId ?? "item"}-${entry.id ?? entry.name}`}
                                        className="flex items-center gap-2 rounded-lg border border-border bg-background px-2 py-1.5"
                                    >
                                        <span className="flex-1 truncate text-sm text-foreground">
                                            {entry.panoplyId ? `Panoplie : ${entry.name}` : entry.name}
                                        </span>
                                        <Input
                                            type="number"
                                            min={1}
                                            max={99}
                                            value={entry.quantity}
                                            onChange={(e) =>
                                                setItemQuantity(index, Number(e.target.value) || 1)
                                            }
                                            className="h-8 w-16"
                                            aria-label="Quantité"
                                        />
                                        <button
                                            type="button"
                                            aria-label={`Retirer ${entry.name}`}
                                            onClick={() =>
                                                removeItem(entry.id, entry.panoplyId)
                                            }
                                            className="text-muted-foreground hover:text-danger"
                                        >
                                            <Trash2 className="h-4 w-4" />
                                        </button>
                                    </div>
                                ))}
                            </div>
                        )}
                    </section>

                    {/* Consignes libres */}
                    <section className="space-y-4 rounded-xl border border-border bg-surface/50 p-4">
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                            <label className="space-y-1.5">
                                {fieldLabel("Conditions / objectif")}
                                <textarea
                                    value={form.criteria.conditionsText}
                                    onChange={(e) => updateCriteria({ conditionsText: e.target.value })}
                                    rows={3}
                                    maxLength={4000}
                                    className={INPUT_CLASS}
                                    placeholder="Règles imposées, interdictions, ordre…"
                                />
                            </label>
                            <label className="space-y-1.5">
                                {fieldLabel("Stratégie conseillée")}
                                <textarea
                                    value={form.criteria.strategy}
                                    onChange={(e) => updateCriteria({ strategy: e.target.value })}
                                    rows={3}
                                    maxLength={4000}
                                    className={INPUT_CLASS}
                                    placeholder="Plan de run, placement, timings…"
                                />
                            </label>
                            <label className="space-y-1.5">
                                {fieldLabel("Stuff recommandé")}
                                <textarea
                                    value={form.criteria.recommendedStuff}
                                    onChange={(e) => updateCriteria({ recommendedStuff: e.target.value })}
                                    rows={3}
                                    maxLength={4000}
                                    className={INPUT_CLASS}
                                    placeholder="Panoplies, paliers, résistances…"
                                />
                            </label>
                            <label className="space-y-1.5">
                                {fieldLabel("Notes internes / précisions")}
                                <textarea
                                    value={form.criteria.notes}
                                    onChange={(e) => updateCriteria({ notes: e.target.value })}
                                    rows={3}
                                    maxLength={2000}
                                    className={INPUT_CLASS}
                                    placeholder="À savoir pour le staff ou les participants…"
                                />
                            </label>
                        </div>
                        <div className="space-y-2">
                            {fieldLabel("Classes recommandées")}
                            <div className="flex flex-wrap gap-1.5">
                                {DOFUS_CLASSES.map((classe) => {
                                    const active = form.criteria.recommendedClasses.includes(classe.name);
                                    return (
                                        <button
                                            key={classe.id}
                                            type="button"
                                            onClick={() => toggleClassList("recommendedClasses", classe.name)}
                                            className={cn(
                                                "inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-xs font-medium transition-colors",
                                                active
                                                    ? "border-info/40 bg-info/10 text-info"
                                                    : "border-border bg-background text-muted-foreground hover:text-foreground",
                                            )}
                                        >
                                            <img src={classe.icon} alt="" className="h-4 w-4 object-contain" />
                                            {classe.name}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    </section>

                    {/* Visuels & liens */}
                    <section className="space-y-4 rounded-xl border border-border bg-surface/50 p-4">
                        {fieldLabel("Icône du défi")}
                        <div className="flex flex-wrap items-center gap-2">
                            {DEFI_ICON_ASSETS.map((asset) => (
                                <button
                                    key={asset}
                                    type="button"
                                    aria-label={`Icône ${asset.split("/").pop()}`}
                                    onClick={() => setForm({ ...form, iconUrl: asset })}
                                    className={cn(
                                        "grid h-11 w-11 place-items-center rounded-lg border bg-background transition-colors",
                                        form.iconUrl === asset
                                            ? "border-warning/50"
                                            : "border-border hover:border-border-strong",
                                    )}
                                >
                                    <img src={asset} alt="" className="h-7 w-7 object-contain" />
                                </button>
                            ))}
                            <Input
                                value={form.iconUrl}
                                onChange={(e) => setForm({ ...form, iconUrl: e.target.value })}
                                placeholder="URL d'icône personnalisée"
                                className="min-w-40 flex-1"
                            />
                        </div>

                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                            <label className="space-y-1.5">
                                {fieldLabel("Illustration (URL)")}
                                <Input
                                    value={form.imageUrl}
                                    onChange={(e) => setForm({ ...form, imageUrl: e.target.value })}
                                    placeholder="/assets/… ou https://…"
                                />
                            </label>
                            <label className="space-y-1.5">
                                {fieldLabel("Lien DofusPourLesNoobs (optionnel)")}
                                <Input
                                    value={form.dofuspourlesnoobsUrl}
                                    onChange={(e) =>
                                        setForm({ ...form, dofuspourlesnoobsUrl: e.target.value })
                                    }
                                    placeholder="https://www.dofuspourlesnoobs.com/…"
                                />
                            </label>
                        </div>
                    </section>

                    <div className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end">
                        <Button
                            type="button"
                            variant="outline"
                            onClick={() => onOpenChange(false)}
                            disabled={isPending}
                        >
                            Annuler
                        </Button>
                        <Button type="submit" disabled={isPending}>
                            {isPending ? (
                                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                            ) : (
                                <Check className="mr-2 h-4 w-4" />
                            )}
                            {defi ? "Enregistrer" : "Créer le défi"}
                        </Button>
                    </div>
                </form>
            </DialogContent>
        </Dialog>
    );
}
