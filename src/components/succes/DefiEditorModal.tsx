"use client";

import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { BookOpen, Calendar, Check, Info, Loader2, Plus, Search, SlidersHorizontal, Target, Trash2, Users, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { AchievementIcon } from "@/components/ui/achievement-icon";
import { MonsterImage } from "@/components/succes/BountyFicheView";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";
import { DOFUS_CLASSES } from "@/lib/dofus-assets";
import {
    DEFI_GROUP_SIZE_TONE_LABELS,
    DEFI_ICON_ASSETS,
    DEFI_TARGET_TYPES,
    DEFI_TARGET_TYPE_LABELS,
    DEFI_TURNS_SCOPES,
    DEFI_TURNS_SCOPE_LABELS,
    EMPTY_DEFI_CRITERIA,
    defiGroupSizeLabel,
    defiGroupSizeTone,
    normalizeDefiText,
    safeParseDefiCriteria,
    type DefiCriteria,
    type DefiTargetType,
    type DefiTurnsScope,
} from "@/lib/defi-criteria";
import { GROUP_SIZE_TONE_CLASS } from "@/components/succes/defi-tone";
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

type BossRef = {
    name: string;
    dofusdbId?: number | null;
    imageUrl?: string | null;
    /** Donjon d'origine (lien vers la fiche boss de l'Encyclopédie). */
    dungeonId?: string | null;
};

type DungeonOption = {
    id: string;
    name: string;
    bossName: string;
    level: number;
    imageUrl?: string | null;
    achievements: { id: string; name: string; iconUrl?: string | null; slug?: string | null }[];
};

type BossSuggestion = {
    name: string;
    dungeonId: string;
    dungeonName: string;
    imageUrl: string | null;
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

type EditorTab = "identity" | "targets" | "constraints" | "guidance";

const TABS: { id: EditorTab; label: string; icon: typeof Info }[] = [
    { id: "identity", label: "Informations", icon: Info },
    { id: "targets", label: "Cibles & succès", icon: Target },
    { id: "constraints", label: "Contraintes", icon: SlidersHorizontal },
    { id: "guidance", label: "Équipement & consignes", icon: BookOpen },
];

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

function FieldLabel({ children }: { children: React.ReactNode }) {
    return <span className="block text-[11px] font-semibold text-muted-foreground">{children}</span>;
}

const INPUT_CLASS =
    "h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground focus:border-warning/50 focus:outline-none";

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
    const [activeTab, setActiveTab] = useState<EditorTab>("identity");
    const [showPresets, setShowPresets] = useState(false);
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
        setActiveTab("identity");
        setShowPresets(false);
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
                    (res.data as any[]).map((dungeon) => ({
                        id: dungeon.id,
                        name: dungeon.name,
                        bossName: dungeon.bossName,
                        level: dungeon.level,
                        imageUrl: dungeon.imageUrl ?? null,
                        achievements: (Array.isArray(dungeon.achievements) ? dungeon.achievements : [])
                            .map((achievement: any) => ({
                                id: achievement.id,
                                name: achievement?.challenge?.name || achievement?.name || "Succès",
                                iconUrl: achievement?.challenge?.iconUrl ?? achievement?.imageUrl ?? null,
                                slug: achievement?.challenge?.slug ?? null,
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
        setShowPresets(false);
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
                dungeons: prev.criteria.dungeons.map((dungeon) => {
                    if (dungeon.dungeonId !== dungeonId) return dungeon;
                    const has = dungeon.achievements.some((entry) => entry.id === achievement.id);
                    return {
                        ...dungeon,
                        achievements: has
                            ? dungeon.achievements.filter((entry) => entry.id !== achievement.id)
                            : [...dungeon.achievements, achievement],
                    };
                }),
            },
        }));
    }

    function toggleClassList(field: "requiredClasses" | "forbiddenClasses" | "recommendedClasses", name: string) {
        setForm((prev) => {
            const list = prev.criteria[field];
            const next = list.includes(name) ? list.filter((item) => item !== name) : [...list, name];
            return { ...prev, criteria: { ...prev.criteria, [field]: next } };
        });
    }

    function addComposition(classe: string) {
        setForm((prev) => {
            if (prev.criteria.classComposition.some((entry) => entry.classe === classe)) return prev;
            const total = prev.criteria.classComposition.reduce((sum, entry) => sum + entry.count, 0);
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
                .filter((entry) => entry.classe !== classe)
                .reduce((sum, entry) => sum + entry.count, 0);
            const maxAllowed = Math.max(1, prev.criteria.groupSizeMax - totalWithout);
            const nextCount = Math.min(Math.max(1, count), maxAllowed, 8);
            return {
                ...prev,
                criteria: {
                    ...prev.criteria,
                    classComposition: prev.criteria.classComposition.map((entry) =>
                        entry.classe === classe ? { ...entry, count: nextCount } : entry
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
                classComposition: prev.criteria.classComposition.filter((entry) => entry.classe !== classe),
            },
        }));
    }

    function addMonster(monster: MonsterOption) {
        setForm((prev) => {
            if (prev.criteria.monsters.some((entry) => entry.name.toLowerCase() === monster.value.toLowerCase())) {
                return prev;
            }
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
            criteria: { ...prev.criteria, monsters: prev.criteria.monsters.filter((entry) => entry.name !== name) },
        }));
    }

    function addItem(item: { id: number; name: string }, panoply?: { id: number; name: string }) {
        setForm((prev) => {
            const exists = prev.criteria.items.some((entry) =>
                panoply
                    ? entry.panoplyId === panoply.id
                    : entry.id === item.id && entry.panoplyId === null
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
                    panoplyId !== null ? entry.panoplyId !== panoplyId : !(entry.id === id && entry.panoplyId === null)
                ),
            },
        }));
    }

    function setItemQuantity(index: number, quantity: number) {
        setForm((prev) => ({
            ...prev,
            criteria: {
                ...prev.criteria,
                items: prev.criteria.items.map((entry, entryIndex) =>
                    entryIndex === index ? { ...entry, quantity: Math.min(Math.max(1, quantity), 99) } : entry
                ),
            },
        }));
    }

    function addBossRef(boss: BossRef) {
        const clean = boss.name.trim();
        if (!clean) return;
        setForm((prev) => {
            if (prev.bosses.some((existing) => normalizeDefiText(existing.name) === normalizeDefiText(clean))) return prev;
            if (prev.bosses.length >= 10) return prev;
            return { ...prev, bosses: [...prev.bosses, { ...boss, name: clean }] };
        });
        setBossInput("");
    }

    function addBoss() {
        const clean = bossInput.trim();
        if (!clean) return;
        // Nom libre : enrichi automatiquement s'il correspond à un boss de l'Encyclopédie.
        const match = bossSuggestions.find(
            (suggestion) => normalizeDefiText(suggestion.name) === normalizeDefiText(clean)
        );
        addBossRef(
            match
                ? { name: match.name, imageUrl: match.imageUrl, dungeonId: match.dungeonId }
                : { name: clean }
        );
    }

    const bossSuggestions: BossSuggestion[] = (() => {
        const byName = new Map<string, BossSuggestion>();
        // Les doublons « (Aventure) » partagent le même boss : on garde le donjon de plus haut niveau.
        const ordered = [...dungeons].sort((a, b) => (b.level ?? 0) - (a.level ?? 0));
        for (const dungeon of ordered) {
            const name = dungeon.bossName?.trim();
            if (!name) continue;
            const key = normalizeDefiText(name);
            if (byName.has(key)) continue;
            byName.set(key, {
                name,
                dungeonId: dungeon.id,
                dungeonName: dungeon.name,
                imageUrl: dungeon.imageUrl ?? null,
            });
        }
        return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name, "fr"));
    })();

    const filteredBossSuggestions = (() => {
        const q = normalizeDefiText(bossInput);
        if (!q) return bossSuggestions.slice(0, 8);
        return bossSuggestions
            .filter(
                (suggestion) =>
                    normalizeDefiText(suggestion.name).includes(q) ||
                    normalizeDefiText(suggestion.dungeonName).includes(q)
            )
            .slice(0, 12);
    })();

    const filteredDungeons = useMemo(() => {
        const q = dungeonQuery.trim().toLowerCase();
        if (!q) return dungeons;
        return dungeons.filter(
            (dungeon) =>
                dungeon.name.toLowerCase().includes(q) || dungeon.bossName.toLowerCase().includes(q)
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
            bosses: form.bosses.filter((boss) => boss.name.trim().length > 0),
            isPermanent: form.isPermanent,
            startDate: form.isPermanent || !form.startDate ? null : new Date(form.startDate),
            endDate: form.isPermanent || !form.endDate ? null : new Date(form.endDate),
            criteria: form.criteria,
        });
        if (!parsed.success) {
            toast.error(parsed.error.issues[0]?.message || "Formulaire invalide");
            setActiveTab("identity");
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
            <DialogContent
                {...DA_DASHBOARD_SCOPE}
                overlayClassName="da-modal-scrim"
                className="da-modal da-portal flex max-h-[92dvh] w-[min(96vw,56rem)] max-w-[56rem] flex-col gap-0 overflow-hidden p-0"
            >
                <div className="da-modal-head shrink-0 border-b border-border p-5 pr-12">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2 text-base font-bold text-foreground">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src="/assets/dofus/icons/challenges.png" alt="" className="h-6 w-6 object-contain" />
                            {defi ? "Modifier le défi PvM" : "Nouveau défi PvM"}
                        </DialogTitle>
                        <DialogDescription className="text-xs text-muted-foreground">
                            Configure les critères du défi : cibles, succès, groupe, classes, tours, stuff et consignes.
                        </DialogDescription>
                    </DialogHeader>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-border bg-background/40 px-4 py-2">
                    {TABS.map((tab) => (
                        <button
                            key={tab.id}
                            type="button"
                            aria-pressed={activeTab === tab.id}
                            onClick={() => setActiveTab(tab.id)}
                            className={cn(
                                "inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors",
                                activeTab === tab.id
                                    ? "border-border-strong bg-elevated text-foreground"
                                    : "border-transparent text-muted-foreground hover:bg-elevated hover:text-foreground"
                            )}
                        >
                            <tab.icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            {tab.label}
                        </button>
                    ))}
                    <button
                        type="button"
                        onClick={() => setShowPresets((value) => !value)}
                        aria-expanded={showPresets}
                        className="ml-auto min-h-11 rounded-lg border border-border bg-background/60 px-3 text-xs font-semibold text-muted-foreground hover:bg-elevated hover:text-foreground"
                    >
                        Modèles rapides
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
                    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
                        {showPresets && (
                            <section className="space-y-2 rounded-xl border border-border bg-surface/50 p-4">
                                <FieldLabel>Modèles rapides — remplit les critères à titre de point de départ</FieldLabel>
                                <div className="flex flex-wrap gap-2">
                                    {DEFI_PRESETS.map((preset) => (
                                        <button
                                            key={preset.id}
                                            type="button"
                                            title={preset.hint}
                                            onClick={() => applyPreset(preset)}
                                            className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-elevated"
                                        >
                                            {preset.label}
                                        </button>
                                    ))}
                                </div>
                            </section>
                        )}

                        {activeTab === "identity" && (
                            <div className="space-y-4">
                                <section className="space-y-4 rounded-xl border border-border bg-surface/50 p-4">
                                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                        <label className="space-y-1.5">
                                            <FieldLabel>Nom du défi *</FieldLabel>
                                            <Input
                                                value={form.name}
                                                onChange={(e) => setForm({ ...form, name: e.target.value })}
                                                placeholder="Ex. One-Turn T1 — Donjon des Rats"
                                                maxLength={150}
                                                required
                                            />
                                        </label>
                                        <label className="space-y-1.5">
                                            <FieldLabel>Zone</FieldLabel>
                                            <Input
                                                value={form.zone}
                                                onChange={(e) => setForm({ ...form, zone: e.target.value })}
                                                placeholder="Ex. Amakna, Dimensions…"
                                                maxLength={150}
                                            />
                                        </label>
                                        <label className="space-y-1.5">
                                            <FieldLabel>Niveau conseillé</FieldLabel>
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
                                            <FieldLabel>Période</FieldLabel>
                                            <div className="flex min-h-10 items-center justify-between gap-3 rounded-lg border border-border bg-background px-3 py-2">
                                                <span className="flex items-center gap-2 text-sm text-foreground">
                                                    <Calendar className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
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
                                                <FieldLabel>Début</FieldLabel>
                                                <Input
                                                    type="datetime-local"
                                                    value={form.startDate}
                                                    onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                                                />
                                            </label>
                                            <label className="space-y-1.5">
                                                <FieldLabel>Fin</FieldLabel>
                                                <Input
                                                    type="datetime-local"
                                                    value={form.endDate}
                                                    onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                                                />
                                            </label>
                                        </div>
                                    )}
                                    <label className="block space-y-1.5">
                                        <FieldLabel>Description</FieldLabel>
                                        <textarea
                                            value={form.description}
                                            onChange={(e) => setForm({ ...form, description: e.target.value })}
                                            rows={3}
                                            maxLength={4000}
                                            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:border-warning/50 focus:outline-none"
                                            placeholder="Présentation courte du défi…"
                                        />
                                    </label>
                                </section>

                                <section className="space-y-3 rounded-xl border border-border bg-surface/50 p-4">
                                    <FieldLabel>Visuels & liens</FieldLabel>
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
                                                        : "border-border hover:border-border-strong"
                                                )}
                                            >
                                                {/* eslint-disable-next-line @next/next/no-img-element */}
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
                                            <FieldLabel>Illustration (URL)</FieldLabel>
                                            <Input
                                                value={form.imageUrl}
                                                onChange={(e) => setForm({ ...form, imageUrl: e.target.value })}
                                                placeholder="/assets/… ou https://…"
                                            />
                                        </label>
                                        <label className="space-y-1.5">
                                            <FieldLabel>Lien DofusPourLesNoobs (optionnel)</FieldLabel>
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
                            </div>
                        )}

                        {activeTab === "targets" && (
                            <div className="space-y-4">
                                <section className="space-y-3 rounded-xl border border-border bg-surface/50 p-4">
                                    <FieldLabel>Type de cible</FieldLabel>
                                    <div className="flex flex-wrap gap-2">
                                        {DEFI_TARGET_TYPES.map((type) => (
                                            <button
                                                key={type}
                                                type="button"
                                                aria-pressed={form.criteria.targetType === type}
                                                onClick={() => updateCriteria({ targetType: type as DefiTargetType })}
                                                className={cn(
                                                    "min-h-11 rounded-lg border px-3 text-xs font-semibold transition-colors",
                                                    form.criteria.targetType === type
                                                        ? "border-warning/40 bg-warning/10 text-foreground"
                                                        : "border-border bg-background text-muted-foreground hover:text-foreground"
                                                )}
                                            >
                                                {DEFI_TARGET_TYPE_LABELS[type]}
                                            </button>
                                        ))}
                                    </div>
                                </section>

                                <section className="space-y-3 rounded-xl border border-border bg-surface/50 p-4">
                                    <FieldLabel>Donjons & succès visés</FieldLabel>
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
                                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                            Chargement des donjons…
                                        </p>
                                    ) : (
                                        <div className="max-h-48 overflow-y-auto rounded-lg border border-border bg-background p-1">
                                            {filteredDungeons.length === 0 ? (
                                                <p className="p-2 text-xs text-muted-foreground">Aucun donjon trouvé.</p>
                                            ) : (
                                                filteredDungeons.slice(0, 60).map((dungeon) => {
                                                    const selected = form.criteria.dungeons.some(
                                                        (d) => d.dungeonId === dungeon.id
                                                    );
                                                    return (
                                                        <button
                                                            key={dungeon.id}
                                                            type="button"
                                                            onClick={() => toggleDungeon(dungeon)}
                                                            className={cn(
                                                                "flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-xs transition-colors",
                                                                selected
                                                                    ? "bg-warning/10 text-foreground"
                                                                    : "text-foreground hover:bg-elevated"
                                                            )}
                                                        >
                                                            <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-background/70 p-0.5">
                                                                <MonsterImage
                                                                    src={dungeon.imageUrl}
                                                                    alt=""
                                                                    className="h-full w-full object-contain"
                                                                />
                                                            </span>
                                                            <span className="min-w-0 flex-1">
                                                                <span className="block truncate font-medium">
                                                                    {dungeon.name}
                                                                </span>
                                                                <span className="block truncate text-[10px] text-muted-foreground">
                                                                    {dungeon.bossName} · Niv. {dungeon.level}
                                                                </span>
                                                            </span>
                                                            {selected ? (
                                                                <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                                            ) : (
                                                                <Plus className="h-3.5 w-3.5 shrink-0 opacity-50" aria-hidden="true" />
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
                                                const encyclopediaHref = target.dungeonId
                                                    ? `/dashboard/${guildId}/encyclopedie?onglet=boss&dungeon=${encodeURIComponent(target.dungeonId)}`
                                                    : null;
                                                return (
                                                    <div
                                                        key={target.dungeonId ?? target.dungeonName}
                                                        className="rounded-lg border border-border bg-background p-3"
                                                    >
                                                        <div className="flex items-start gap-3">
                                                            <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-surface/40 p-1">
                                                                <MonsterImage
                                                                    src={option?.imageUrl}
                                                                    alt={option?.bossName ?? target.dungeonName}
                                                                    className="h-full w-full object-contain"
                                                                />
                                                            </div>
                                                            <div className="min-w-0 flex-1">
                                                                <div className="flex items-start justify-between gap-2">
                                                                    <div className="min-w-0">
                                                                        <p className="truncate text-sm font-semibold text-foreground">
                                                                            {target.dungeonName}
                                                                        </p>
                                                                        {option && (
                                                                            <p className="truncate text-[11px] text-muted-foreground">
                                                                                {option.bossName} · Niv. {option.level}
                                                                            </p>
                                                                        )}
                                                                    </div>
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
                                                                                            d.dungeonName !== target.dungeonName
                                                                                    ),
                                                                                },
                                                                            }))
                                                                        }
                                                                        className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-muted-foreground hover:text-danger"
                                                                    >
                                                                        <X className="h-4 w-4" aria-hidden="true" />
                                                                    </button>
                                                                </div>
                                                                {encyclopediaHref && (
                                                                    <Link
                                                                        href={encyclopediaHref}
                                                                        target="_blank"
                                                                        className="mt-1 inline-flex min-h-8 items-center gap-1.5 rounded-md border border-border bg-surface/60 px-2 py-1 text-[11px] font-semibold text-muted-foreground transition-colors hover:bg-elevated hover:text-foreground"
                                                                    >
                                                                        <BookOpen className="h-3 w-3" aria-hidden="true" />
                                                                        Encyclopédie
                                                                    </Link>
                                                                )}
                                                            </div>
                                                        </div>
                                                        {option && option.achievements.length > 0 && (
                                                            <div className="mt-2 flex max-h-28 flex-wrap gap-1.5 overflow-y-auto pr-1">
                                                                {option.achievements.map((achievement) => {
                                                                    const checked = target.achievements.some(
                                                                        (a) => a.id === achievement.id
                                                                    );
                                                                    return (
                                                                        <button
                                                                            key={achievement.id}
                                                                            type="button"
                                                                            onClick={() =>
                                                                                toggleDungeonAchievement(
                                                                                    target.dungeonId ?? "",
                                                                                    achievement
                                                                                )
                                                                            }
                                                                            className={cn(
                                                                                "inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors",
                                                                                checked
                                                                                    ? "border-success/40 bg-success/10 text-success"
                                                                                    : "border-border text-muted-foreground hover:text-foreground"
                                                                            )}
                                                                        >
                                                                            <AchievementIcon
                                                                                iconUrl={achievement.iconUrl ?? null}
                                                                                slug={achievement.slug ?? null}
                                                                                size={16}
                                                                            />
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
                                </section>

                                <section className="space-y-3 rounded-xl border border-border bg-surface/50 p-4">
                                    <FieldLabel>Monstres / bestiaire visés</FieldLabel>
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
                                                        // eslint-disable-next-line @next/next/no-img-element
                                                        <img
                                                            src={monster.imageUrl}
                                                            alt=""
                                                            className="h-6 w-6 shrink-0 object-contain"
                                                            loading="lazy"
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
                                                        <X className="h-3 w-3" aria-hidden="true" />
                                                    </button>
                                                </span>
                                            ))}
                                        </div>
                                    )}
                                </section>

                                <section className="space-y-3 rounded-xl border border-border bg-surface/50 p-4">
                                    <div>
                                        <FieldLabel>Boss du défi (optionnel)</FieldLabel>
                                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                                            Choisis un boss de l&apos;Encyclopédie (image + fiche) ou saisis un nom libre.
                                        </p>
                                    </div>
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
                                            placeholder="Rechercher un boss ou saisir un nom libre…"
                                            className={INPUT_CLASS}
                                        />
                                        <Button type="button" variant="outline" size="sm" onClick={addBoss} className="min-h-10 shrink-0">
                                            <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Ajouter
                                        </Button>
                                    </div>
                                    {bossSuggestions.length > 0 && (
                                        <div className="max-h-48 overflow-y-auto rounded-lg border border-border bg-background p-1">
                                            {filteredBossSuggestions.length === 0 ? (
                                                <p className="p-2 text-xs text-muted-foreground">
                                                    Aucun boss de l&apos;Encyclopédie ne correspond — « Ajouter » crée un nom libre.
                                                </p>
                                            ) : (
                                                filteredBossSuggestions.map((suggestion) => (
                                                    <button
                                                        key={`${suggestion.dungeonId}-${suggestion.name}`}
                                                        type="button"
                                                        onClick={() =>
                                                            addBossRef({
                                                                name: suggestion.name,
                                                                imageUrl: suggestion.imageUrl,
                                                                dungeonId: suggestion.dungeonId,
                                                            })
                                                        }
                                                        className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-xs text-foreground hover:bg-elevated"
                                                    >
                                                        <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-surface/50 p-0.5">
                                                            <MonsterImage
                                                                src={suggestion.imageUrl}
                                                                alt=""
                                                                className="h-full w-full object-contain"
                                                            />
                                                        </span>
                                                        <span className="min-w-0 flex-1">
                                                            <span className="block truncate font-medium">{suggestion.name}</span>
                                                            <span className="block truncate text-[10px] text-muted-foreground">
                                                                {suggestion.dungeonName}
                                                            </span>
                                                        </span>
                                                        <Plus className="h-3.5 w-3.5 shrink-0 opacity-50" aria-hidden="true" />
                                                    </button>
                                                ))
                                            )}
                                        </div>
                                    )}
                                    {form.bosses.length > 0 && (
                                        <div className="flex flex-wrap gap-1.5">
                                            {form.bosses.map((boss, index) => {
                                                const fallback = bossSuggestions.find(
                                                    (suggestion) =>
                                                        normalizeDefiText(suggestion.name) === normalizeDefiText(boss.name)
                                                );
                                                const dungeon = boss.dungeonId
                                                    ? dungeons.find((d) => d.id === boss.dungeonId)
                                                    : undefined;
                                                const encyclopediaDungeonId = boss.dungeonId ?? fallback?.dungeonId ?? null;
                                                const bossImage =
                                                    boss.imageUrl ?? dungeon?.imageUrl ?? fallback?.imageUrl ?? null;
                                                return (
                                                    <span
                                                        key={`${boss.name}-${index}`}
                                                        className="inline-flex max-w-full flex-wrap items-center gap-1.5 rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground"
                                                    >
                                                        <MonsterImage
                                                            src={bossImage}
                                                            alt=""
                                                            className="h-5 w-5 shrink-0 object-contain"
                                                        />
                                                        <span className="min-w-0 break-words">{boss.name}</span>
                                                        {encyclopediaDungeonId && (
                                                            <Link
                                                                href={`/dashboard/${guildId}/encyclopedie?onglet=boss&dungeon=${encodeURIComponent(encyclopediaDungeonId)}`}
                                                                target="_blank"
                                                                title="Voir la fiche du boss dans l'Encyclopédie"
                                                                className="inline-flex shrink-0 items-center gap-1 rounded border border-border bg-surface/60 px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground hover:text-warning"
                                                            >
                                                                <BookOpen className="h-3 w-3" aria-hidden="true" />
                                                                Encyclopédie
                                                            </Link>
                                                        )}
                                                        <button
                                                            type="button"
                                                            aria-label={`Retirer ${boss.name}`}
                                                            onClick={() =>
                                                                setForm({
                                                                    ...form,
                                                                    bosses: form.bosses.filter((_, i) => i !== index),
                                                                })
                                                            }
                                                            className="text-muted-foreground hover:text-danger"
                                                        >
                                                            <X className="h-3 w-3" aria-hidden="true" />
                                                        </button>
                                                    </span>
                                                );
                                            })}
                                        </div>
                                    )}
                                </section>
                            </div>
                        )}

                        {activeTab === "constraints" && (
                            <div className="space-y-4">
                                <section className="space-y-3 rounded-xl border border-border bg-surface/50 p-4">
                                    <FieldLabel>Taille du groupe et limites</FieldLabel>
                                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                        <div className="space-y-1.5">
                                            <FieldLabel>Butin minimum / maximum (1 à 8)</FieldLabel>
                                            <div className="flex items-center gap-2">
                                                <Input
                                                    type="number"
                                                    min={1}
                                                    max={8}
                                                    value={form.criteria.groupSizeMin}
                                                    onChange={(e) =>
                                                        updateCriteria({
                                                            groupSizeMin: Math.min(8, Math.max(1, Number(e.target.value) || 1)),
                                                        })
                                                    }
                                                    aria-label="Taille minimum du groupe"
                                                />
                                                <span className="text-muted-foreground">–</span>
                                                <Input
                                                    type="number"
                                                    min={1}
                                                    max={8}
                                                    value={form.criteria.groupSizeMax}
                                                    onChange={(e) =>
                                                        updateCriteria({
                                                            groupSizeMax: Math.min(8, Math.max(1, Number(e.target.value) || 1)),
                                                        })
                                                    }
                                                    aria-label="Taille maximum du groupe"
                                                />
                                            </div>
                                            {(() => {
                                                const tone = defiGroupSizeTone(
                                                    form.criteria.groupSizeMin,
                                                    form.criteria.groupSizeMax
                                                );
                                                return (
                                                    <span className="inline-flex items-center gap-1.5">
                                                        <span
                                                            className={cn(
                                                                "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold",
                                                                GROUP_SIZE_TONE_CLASS[tone]
                                                            )}
                                                        >
                                                            <Users className="h-3 w-3" aria-hidden="true" />
                                                            {defiGroupSizeLabel(
                                                                form.criteria.groupSizeMin,
                                                                form.criteria.groupSizeMax
                                                            )}
                                                        </span>
                                                        <span className="text-[11px] text-muted-foreground">
                                                            {DEFI_GROUP_SIZE_TONE_LABELS[tone]}
                                                        </span>
                                                    </span>
                                                );
                                            })()}
                                        </div>
                                        <label className="space-y-1.5">
                                            <FieldLabel>Cap de niveau (1 à 200)</FieldLabel>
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
                                        </label>
                                        <label className="space-y-1.5">
                                            <FieldLabel>Nombre de tours maximum</FieldLabel>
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
                                        </label>
                                        <div className="space-y-1.5">
                                            <FieldLabel>Portée du compteur de tours</FieldLabel>
                                            <div className="flex flex-wrap gap-2">
                                                {DEFI_TURNS_SCOPES.map((scope) => (
                                                    <button
                                                        key={scope}
                                                        type="button"
                                                        aria-pressed={form.criteria.turnsScope === scope}
                                                        onClick={() => updateCriteria({ turnsScope: scope as DefiTurnsScope })}
                                                        className={cn(
                                                            "min-h-10 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors",
                                                            form.criteria.turnsScope === scope
                                                                ? "border-warning/40 bg-warning/10 text-foreground"
                                                                : "border-border bg-background text-muted-foreground hover:text-foreground"
                                                        )}
                                                    >
                                                        {DEFI_TURNS_SCOPE_LABELS[scope]}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                    </div>
                                    <label className="flex items-center justify-between gap-3 rounded-lg border border-border bg-background px-3 py-2">
                                        <span className="text-xs text-foreground">
                                            Mono-classe (toute l&apos;équipe joue la même classe)
                                        </span>
                                        <Switch
                                            checked={form.criteria.monoClass}
                                            onCheckedChange={(checked) => updateCriteria({ monoClass: checked })}
                                        />
                                    </label>
                                </section>

                                <section className="space-y-3 rounded-xl border border-border bg-surface/50 p-4">
                                    <FieldLabel>Classes</FieldLabel>
                                    {(
                                        [
                                            { field: "requiredClasses", label: "Classes requises" },
                                            { field: "forbiddenClasses", label: "Classes interdites" },
                                        ] as const
                                    ).map(({ field, label }) => (
                                        <div key={field} className="space-y-1.5">
                                            <span className="text-[11px] font-medium text-muted-foreground">{label}</span>
                                            <div className="flex flex-wrap gap-1.5">
                                                {DOFUS_CLASSES.map((classe) => {
                                                    const active = form.criteria[field].includes(classe.name);
                                                    return (
                                                        <button
                                                            key={classe.id}
                                                            type="button"
                                                            aria-pressed={active}
                                                            onClick={() => toggleClassList(field, classe.name)}
                                                            className={cn(
                                                                "inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-xs font-medium transition-colors",
                                                                active
                                                                    ? field === "forbiddenClasses"
                                                                        ? "border-danger/40 bg-danger/10 text-danger"
                                                                        : "border-success/40 bg-success/10 text-success"
                                                                    : "border-border bg-background text-muted-foreground hover:text-foreground"
                                                            )}
                                                        >
                                                            {/* eslint-disable-next-line @next/next/no-img-element */}
                                                            <img src={classe.icon} alt="" className="h-4 w-4 object-contain" />
                                                            {classe.name}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    ))}
                                </section>

                                <section className="space-y-3 rounded-xl border border-border bg-surface/50 p-4">
                                    <FieldLabel>
                                        Composition de classe ({compositionTotal}/{form.criteria.groupSizeMax})
                                    </FieldLabel>
                                    {form.criteria.classComposition.length > 0 && (
                                        <div className="space-y-1.5">
                                            {form.criteria.classComposition.map((entry) => {
                                                const classe = DOFUS_CLASSES.find(
                                                    (c) => c.name === entry.classe || c.id === entry.classe
                                                );
                                                return (
                                                    <div
                                                        key={entry.classe}
                                                        className="flex items-center gap-2 rounded-lg border border-border bg-background px-2 py-1.5"
                                                    >
                                                        {classe ? (
                                                            // eslint-disable-next-line @next/next/no-img-element
                                                            <img src={classe.icon} alt="" className="h-5 w-5 object-contain" />
                                                        ) : null}
                                                        <span className="flex-1 text-xs text-foreground">
                                                            {classe?.name ?? entry.classe}
                                                        </span>
                                                        <Button
                                                            type="button"
                                                            variant="ghost"
                                                            size="icon"
                                                            className="h-8 w-8"
                                                            aria-label={`Diminuer ${entry.classe}`}
                                                            onClick={() => setCompositionCount(entry.classe, entry.count - 1)}
                                                        >
                                                            –
                                                        </Button>
                                                        <span className="w-5 text-center text-xs font-semibold text-foreground">
                                                            {entry.count}
                                                        </span>
                                                        <Button
                                                            type="button"
                                                            variant="ghost"
                                                            size="icon"
                                                            className="h-8 w-8"
                                                            aria-label={`Augmenter ${entry.classe}`}
                                                            onClick={() => setCompositionCount(entry.classe, entry.count + 1)}
                                                        >
                                                            +
                                                        </Button>
                                                        <button
                                                            type="button"
                                                            aria-label={`Retirer ${entry.classe}`}
                                                            onClick={() => removeComposition(entry.classe)}
                                                            className="text-muted-foreground hover:text-danger"
                                                        >
                                                            <X className="h-4 w-4" aria-hidden="true" />
                                                        </button>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}
                                    <div className="flex flex-wrap gap-1.5">
                                        {DOFUS_CLASSES.filter(
                                            (classe) =>
                                                !form.criteria.classComposition.some(
                                                    (entry) => entry.classe === classe.name || entry.classe === classe.id
                                                )
                                        ).map((classe) => (
                                            <button
                                                key={classe.id}
                                                type="button"
                                                disabled={compositionTotal >= form.criteria.groupSizeMax}
                                                onClick={() => addComposition(classe.name)}
                                                className="inline-flex items-center gap-1 rounded-lg border border-dashed border-border px-2 py-1 text-xs text-muted-foreground hover:text-foreground disabled:opacity-40"
                                            >
                                                <Plus className="h-3 w-3" aria-hidden="true" />
                                                {classe.name}
                                            </button>
                                        ))}
                                    </div>
                                </section>
                            </div>
                        )}

                        {activeTab === "guidance" && (
                            <div className="space-y-4">
                                <section className="space-y-3 rounded-xl border border-border bg-surface/50 p-4">
                                    <FieldLabel>Items / panoplies imposés ou recommandés</FieldLabel>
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
                                        <div className="max-h-40 overflow-y-auto rounded-lg border border-border bg-background p-1">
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
                                                        // eslint-disable-next-line @next/next/no-img-element
                                                        <img
                                                            src={item.iconUrl}
                                                            alt=""
                                                            className="h-6 w-6 shrink-0 object-contain"
                                                            loading="lazy"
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
                                                    <span className="flex-1 truncate text-xs text-foreground">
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
                                                        onClick={() => removeItem(entry.id, entry.panoplyId)}
                                                        className="inline-flex min-h-9 min-w-9 items-center justify-center text-muted-foreground hover:text-danger"
                                                    >
                                                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                                                    </button>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </section>

                                <section className="space-y-3 rounded-xl border border-border bg-surface/50 p-4">
                                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                        {(
                                            [
                                                {
                                                    key: "conditionsText",
                                                    label: "Conditions / objectif",
                                                    placeholder: "Règles imposées, interdictions, ordre…",
                                                    maxLength: 4000,
                                                },
                                                {
                                                    key: "strategy",
                                                    label: "Stratégie conseillée",
                                                    placeholder: "Plan de run, placement, timings…",
                                                    maxLength: 4000,
                                                },
                                                {
                                                    key: "recommendedStuff",
                                                    label: "Stuff recommandé",
                                                    placeholder: "Panoplies, paliers, résistances…",
                                                    maxLength: 4000,
                                                },
                                                {
                                                    key: "notes",
                                                    label: "Notes internes / précisions",
                                                    placeholder: "À savoir pour le staff ou les participants…",
                                                    maxLength: 2000,
                                                },
                                            ] as const
                                        ).map(({ key, label, placeholder, maxLength }) => (
                                            <label key={key} className="space-y-1.5">
                                                <FieldLabel>{label}</FieldLabel>
                                                <textarea
                                                    value={form.criteria[key]}
                                                    onChange={(e) =>
                                                        updateCriteria({ [key]: e.target.value } as Partial<DefiCriteria>)
                                                    }
                                                    rows={3}
                                                    maxLength={maxLength}
                                                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:border-warning/50 focus:outline-none"
                                                    placeholder={placeholder}
                                                />
                                            </label>
                                        ))}
                                    </div>
                                    <div className="space-y-1.5">
                                        <span className="text-[11px] font-medium text-muted-foreground">
                                            Classes recommandées
                                        </span>
                                        <div className="flex flex-wrap gap-1.5">
                                            {DOFUS_CLASSES.map((classe) => {
                                                const active = form.criteria.recommendedClasses.includes(classe.name);
                                                return (
                                                    <button
                                                        key={classe.id}
                                                        type="button"
                                                        aria-pressed={active}
                                                        onClick={() => toggleClassList("recommendedClasses", classe.name)}
                                                        className={cn(
                                                            "inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-xs font-medium transition-colors",
                                                            active
                                                                ? "border-info/40 bg-info/10 text-foreground"
                                                                : "border-border bg-background text-muted-foreground hover:text-foreground"
                                                        )}
                                                    >
                                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                                        <img src={classe.icon} alt="" className="h-4 w-4 object-contain" />
                                                        {classe.name}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                </section>
                            </div>
                        )}
                    </div>

                    <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-border bg-background/40 p-4 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex items-center gap-2">
                            {activeTab !== "identity" && (
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    onClick={() =>
                                        setActiveTab((current) => {
                                            const index = TABS.findIndex((tab) => tab.id === current);
                                            return TABS[Math.max(0, index - 1)]?.id ?? "identity";
                                        })
                                    }
                                >
                                    Précédent
                                </Button>
                            )}
                            {activeTab !== "guidance" && (
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    onClick={() =>
                                        setActiveTab((current) => {
                                            const index = TABS.findIndex((tab) => tab.id === current);
                                            return TABS[Math.min(TABS.length - 1, index + 1)]?.id ?? "identity";
                                        })
                                    }
                                >
                                    Suivant
                                </Button>
                            )}
                        </div>
                        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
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
                    </div>
                </form>
            </DialogContent>
        </Dialog>
    );
}
