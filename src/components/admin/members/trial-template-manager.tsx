"use client";

import { useEffect, useState, useTransition } from "react";
import { ArrowDown, ArrowUp, Loader2, Plus, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { FilterDropdown } from "@/components/ui/filter-dropdown";
import { TrialTargetPicker, type TrialTargetOption } from "./trial-target-picker";
import {
    getTrialTemplates,
    saveTrialTemplate,
    deleteTrialTemplate,
    type TrialTemplateView,
    type TrialCatalogDungeon,
    type TrialCatalogTitan,
} from "@/server/actions/trial-checklist-actions";
import {
    TRIAL_CRITERION_KINDS,
    TRIAL_TEMPLATE_PRESETS,
    clearTrialTargetFields,
    reorderTrialItems,
    type TrialCriterionKind,
    type TrialTemplatePreset,
} from "@/lib/trial-checklist";
import { cn } from "@/lib/utils";

type EditableItem = {
    key: string;
    kind: TrialCriterionKind;
    label: string;
    description: string;
    required: boolean;
    targetId: string | null;
    targetName: string | null;
    targetImageUrl: string | null;
};

function newItemKey(): string {
    return `item-${Math.random().toString(36).slice(2, 9)}`;
}

function toEditable(template: TrialTemplateView | null): EditableItem[] {
    if (!template) return [];
    return template.items.map((item) => ({
        key: item.id || newItemKey(),
        kind: item.kind,
        label: item.label,
        description: item.description || "",
        required: item.required,
        targetId: item.targetId,
        targetName: item.targetName,
        targetImageUrl: item.targetImageUrl,
    }));
}

export function TrialTemplateManager({ guildId }: { guildId: string }) {
    const [loading, setLoading] = useState(true);
    const [templates, setTemplates] = useState<TrialTemplateView[]>([]);
    const [dungeons, setDungeons] = useState<TrialCatalogDungeon[]>([]);
    const [titans, setTitans] = useState<TrialCatalogTitan[]>([]);
    const [selectedId, setSelectedId] = useState<string>("new");
    const [name, setName] = useState("");
    const [description, setDescription] = useState("");
    const [durationDays, setDurationDays] = useState<string>("");
    const [isDefault, setIsDefault] = useState(false);
    const [autoValidate, setAutoValidate] = useState(false);
    const [items, setItems] = useState<EditableItem[]>([]);
    const [isPending, startTransition] = useTransition();

    async function reload(selectId?: string) {
        const res = await getTrialTemplates(guildId);
        if (!res.success || !res.data) {
            toast.error(res.error || "Modèles indisponibles");
            setLoading(false);
            return;
        }
        setTemplates(res.data.templates);
        setDungeons(res.data.catalog.dungeons);
        setTitans(res.data.catalog.titans);
        const targetId = selectId ?? selectedId;
        const selected = res.data.templates.find((template) => template.id === targetId) ?? null;
        if (selected) {
            setSelectedId(selected.id);
            setName(selected.name);
            setDescription(selected.description || "");
            setDurationDays(selected.durationDays ? String(selected.durationDays) : "");
            setIsDefault(selected.isDefault);
            setAutoValidate(selected.autoValidate);
            setItems(toEditable(selected));
        } else if (selectId === "new") {
            setSelectedId("new");
        }
        setLoading(false);
    }

    useEffect(() => {
        let active = true;
        (async () => {
            const res = await getTrialTemplates(guildId);
            if (!active) return;
            if (!res.success || !res.data) {
                toast.error(res.error || "Modèles indisponibles");
                setLoading(false);
                return;
            }
            setTemplates(res.data.templates);
            setDungeons(res.data.catalog.dungeons);
            setTitans(res.data.catalog.titans);
            const first = res.data.templates[0] ?? null;
            if (first) {
                setSelectedId(first.id);
                setName(first.name);
                setDescription(first.description || "");
                setDurationDays(first.durationDays ? String(first.durationDays) : "");
                setIsDefault(first.isDefault);
                setAutoValidate(first.autoValidate);
                setItems(toEditable(first));
            }
            setLoading(false);
        })();
        return () => {
            active = false;
        };
    }, [guildId]);

    function selectTemplate(template: TrialTemplateView) {
        setSelectedId(template.id);
        setName(template.name);
        setDescription(template.description || "");
        setDurationDays(template.durationDays ? String(template.durationDays) : "");
        setIsDefault(template.isDefault);
        setAutoValidate(template.autoValidate);
        setItems(toEditable(template));
    }

    function startNew() {
        setSelectedId("new");
        setName("");
        setDescription("");
        setDurationDays("");
        setIsDefault(templates.length === 0);
        setAutoValidate(false);
        setItems([]);
    }

    function startFromPreset(preset: TrialTemplatePreset) {
        // Toujours créer un nouveau brouillon — n'écrase jamais un modèle existant.
        setSelectedId("new");
        setName(preset.name);
        setDescription(preset.description);
        setDurationDays(String(preset.durationDays));
        setIsDefault(templates.length === 0);
        setAutoValidate(preset.autoValidate);
        setItems(
            preset.items.map((item) => ({
                key: newItemKey(),
                kind: item.kind,
                label: item.label,
                description: item.description || "",
                required: item.required,
                targetId: null,
                targetName: null,
                targetImageUrl: null,
            })),
        );
    }

    function moveItem(index: number, direction: "up" | "down") {
        setItems((prev) => reorderTrialItems(prev, index, direction));
    }

    function addItem() {
        setItems((prev) => [
            ...prev,
            {
                key: newItemKey(),
                kind: "CUSTOM",
                label: "",
                description: "",
                required: true,
                targetId: null,
                targetName: null,
                targetImageUrl: null,
            },
        ]);
    }

    function patchItem(key: string, patch: Partial<EditableItem>) {
        setItems((prev) => prev.map((item) => (item.key === key ? { ...item, ...patch } : item)));
    }

    function pickTarget(key: string, kind: "DUNGEON" | "BOSS", targetId: string) {
        if (kind === "DUNGEON") {
            const dungeon = dungeons.find((entry) => entry.id === targetId);
            patchItem(key, {
                targetId: dungeon?.id ?? null,
                targetName: dungeon?.name ?? null,
                targetImageUrl: dungeon?.imageUrl ?? null,
                label: dungeon ? `Faire : ${dungeon.name}` : "",
                description: dungeon ? `Niveau ${dungeon.level} · Boss : ${dungeon.bossName}` : "",
            });
        } else {
            const titan = titans.find((entry) => entry.id === targetId);
            patchItem(key, {
                targetId: titan?.id ?? null,
                targetName: titan?.name ?? null,
                targetImageUrl: titan?.imageUrl ?? null,
                label: titan ? `Vaincre : ${titan.name}` : "",
                description: titan ? `Titan niveau ${titan.level}` : "",
            });
        }
    }

    function handleSave() {
        const cleanName = name.trim();
        if (cleanName.length < 2) {
            toast.error("Donne un nom au modèle (2 caractères minimum).");
            return;
        }
        if (items.length === 0) {
            toast.error("Ajoute au moins un critère.");
            return;
        }
        if (items.some((item) => item.label.trim().length < 2)) {
            toast.error("Chaque critère doit avoir un libellé.");
            return;
        }
        const parsedDuration = durationDays.trim() ? Number.parseInt(durationDays.trim(), 10) : null;
        if (parsedDuration !== null && (!Number.isFinite(parsedDuration) || parsedDuration < 1 || parsedDuration > 180)) {
            toast.error("La durée par défaut doit être comprise entre 1 et 180 jours.");
            return;
        }
        startTransition(async () => {
            const res = await saveTrialTemplate(guildId, {
                ...(selectedId !== "new" ? { id: selectedId } : {}),
                name: cleanName,
                description: description.trim() || null,
                durationDays: parsedDuration,
                isDefault,
                autoValidate,
                items: items.map((item) => ({
                    kind: item.kind,
                    label: item.label.trim(),
                    description: item.description.trim() || null,
                    required: item.required,
                    targetId: item.targetId,
                    targetName: item.targetName,
                    targetImageUrl: item.targetImageUrl,
                    targetMeta: null,
                })),
            });
            if (!res.success) {
                toast.error(res.error || "Enregistrement impossible");
                return;
            }
            toast.success("Modèle d'essai enregistré");
            await reload(res.id);
        });
    }

    function handleDelete(template: TrialTemplateView) {
        if (!window.confirm(`Supprimer le modèle « ${template.name} » ? Les essais déjà affectés gardent leur copie.`)) {
            return;
        }
        startTransition(async () => {
            const res = await deleteTrialTemplate(guildId, template.id);
            if (!res.success) {
                toast.error(res.error || "Suppression impossible");
                return;
            }
            toast.success("Modèle supprimé");
            startNew();
            await reload("new");
        });
    }

    if (loading) {
        return (
            <div className="flex items-center justify-center py-12">
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
        );
    }

    const kindOptions = TRIAL_CRITERION_KINDS.map((kind) => ({ value: kind.id, label: kind.label }));
    const dungeonOptions: TrialTargetOption[] = dungeons.map((dungeon) => ({
        id: dungeon.id,
        name: dungeon.name,
        subLabel: `Niv. ${dungeon.level} · Boss : ${dungeon.bossName}`,
        imageUrl: dungeon.imageUrl,
        level: dungeon.level,
    }));
    const titanOptions: TrialTargetOption[] = titans.map((titan) => ({
        id: titan.id,
        name: titan.name,
        subLabel: `Titan niveau ${titan.level}`,
        imageUrl: titan.imageUrl,
        level: titan.level,
    }));

    return (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]">
            <aside className="space-y-2 rounded-lg border border-border bg-surface p-3">
                <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Modèles</p>
                    <Button size="sm" variant="outline" onClick={startNew} className="h-8 gap-1.5">
                        <Plus className="h-3.5 w-3.5" />
                        Nouveau
                    </Button>
                </div>
                <ul className="space-y-1">
                    {templates.map((template) => (
                        <li key={template.id}>
                            <button
                                type="button"
                                onClick={() => selectTemplate(template)}
                                className={cn(
                                    "w-full rounded-md border px-2.5 py-2 text-left text-sm transition-colors",
                                    selectedId === template.id
                                        ? "border-border-strong bg-elevated text-foreground"
                                        : "border-transparent text-muted-foreground hover:border-border hover:text-foreground",
                                )}
                            >
                                <span className="flex items-center justify-between gap-2">
                                    <span className="truncate font-semibold">{template.name}</span>
                                    {template.isDefault && <span className="shrink-0 text-caption text-success">Défaut</span>}
                                </span>
                                <span className="mt-0.5 block text-caption text-muted-foreground">
                                    {template.items.length} critère{template.items.length > 1 ? "s" : ""}
                                    {template.durationDays ? ` · ${template.durationDays} j` : ""}
                                    {template.autoValidate ? " · auto" : ""}
                                </span>
                            </button>
                        </li>
                    ))}
                    {templates.length === 0 && (
                        <li className="px-2 py-3 text-xs text-muted-foreground">Aucun modèle pour l&apos;instant.</li>
                    )}
                </ul>
                <div className="space-y-1.5 border-t border-border pt-2.5">
                    <p className="text-caption uppercase tracking-wide text-muted-foreground">
                        Modèles prêts à l&apos;emploi
                    </p>
                    <div className="grid grid-cols-1 gap-1.5">
                        {TRIAL_TEMPLATE_PRESETS.map((preset) => (
                            <Button
                                key={preset.id}
                                size="sm"
                                variant="outline"
                                onClick={() => startFromPreset(preset)}
                                className="h-8 justify-between px-2.5 text-xs font-normal"
                            >
                                <span className="truncate">{preset.label}</span>
                                <span className="shrink-0 tabular-nums text-caption text-muted-foreground">
                                    {preset.durationDays} j
                                </span>
                            </Button>
                        ))}
                    </div>
                </div>
            </aside>

            <section className="space-y-4 rounded-lg border border-border bg-surface p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                        <h3 className="text-sm font-semibold text-foreground">
                            {selectedId === "new" ? "Nouveau modèle d'essai" : "Modifier le modèle"}
                        </h3>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                            Chaque membre reçoit une copie à l&apos;affectation : modifier ce modèle ne change pas les essais en cours.
                        </p>
                    </div>
                    {selectedId !== "new" && (
                        <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                                const current = templates.find((template) => template.id === selectedId);
                                if (current) handleDelete(current);
                            }}
                            disabled={isPending}
                            className="gap-1.5 text-danger"
                        >
                            <Trash2 className="h-3.5 w-3.5" />
                            Supprimer
                        </Button>
                    )}
                </div>

                <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,9rem)]">
                    <label className="space-y-1">
                        <span className="text-xs font-medium text-muted-foreground">Nom du modèle</span>
                        <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Parcours d'intégration" />
                    </label>
                    <label className="space-y-1">
                        <span className="text-xs font-medium text-muted-foreground">Description (optionnelle)</span>
                        <Input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} placeholder="À quoi sert ce modèle ?" />
                    </label>
                    <label className="space-y-1">
                        <span className="text-xs font-medium text-muted-foreground">Durée (jours)</span>
                        <Input
                            type="number"
                            min={1}
                            max={180}
                            value={durationDays}
                            onChange={(e) => setDurationDays(e.target.value)}
                            placeholder="14"
                            className="tabular-nums"
                        />
                    </label>
                </div>

                <div className="flex flex-wrap gap-4">
                    <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-foreground">
                        <Checkbox checked={isDefault} onCheckedChange={(checked) => setIsDefault(checked === true)} />
                        Modèle par défaut des nouveaux essais
                    </label>
                    <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-foreground">
                        <Checkbox checked={autoValidate} onCheckedChange={(checked) => setAutoValidate(checked === true)} />
                        Valider l&apos;essai automatiquement quand tous les critères obligatoires sont cochés
                    </label>
                </div>

                <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                            Critères ({items.length})
                        </p>
                        <Button size="sm" variant="outline" onClick={addItem} className="h-8 gap-1.5">
                            <Plus className="h-3.5 w-3.5" />
                            Ajouter un critère
                        </Button>
                    </div>

                    {items.length === 0 && (
                        <p className="rounded-md border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                            Aucun critère. Ajoute un donjon, une activité ou un critère libre.
                        </p>
                    )}

                    <ol className="space-y-2">
                        {items.map((item, index) => {
                            const isDungeon = item.kind === "DUNGEON";
                            const isTitan = item.kind === "BOSS";
                            return (
                                <li key={item.key} className="rounded-md border border-border bg-background/40 p-3">
                                    <div className="flex items-start gap-2">
                                        <div className="mt-0.5 flex flex-col items-center gap-0.5">
                                            <button
                                                type="button"
                                                onClick={() => moveItem(index, "up")}
                                                disabled={index === 0}
                                                aria-label={`Monter le critère ${index + 1}`}
                                                className="rounded p-0.5 text-muted-foreground hover:bg-surface hover:text-foreground disabled:opacity-30"
                                            >
                                                <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                                            </button>
                                            <span className="tabular-nums text-caption text-muted-foreground">
                                                {index + 1}
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() => moveItem(index, "down")}
                                                disabled={index === items.length - 1}
                                                aria-label={`Descendre le critère ${index + 1}`}
                                                className="rounded p-0.5 text-muted-foreground hover:bg-surface hover:text-foreground disabled:opacity-30"
                                            >
                                                <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                                            </button>
                                        </div>
                                        <div className="min-w-0 flex-1 space-y-2">
                                            <div className="grid gap-2 sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)]">
                                                <div className="min-w-0 space-y-1">
                                                    <span className="sr-only">Type de critère</span>
                                                    <FilterDropdown
                                                        value={item.kind}
                                                        onChange={(nextKind) => {
                                                            const kind = nextKind as TrialCriterionKind;
                                                            const wasTarget = item.kind === "DUNGEON" || item.kind === "BOSS";
                                                            const isTarget = kind === "DUNGEON" || kind === "BOSS";
                                                            patchItem(item.key, {
                                                                kind,
                                                                ...(wasTarget || isTarget ? clearTrialTargetFields() : {}),
                                                            });
                                                        }}
                                                        options={kindOptions}
                                                        ariaLabel="Type de critère"
                                                    />
                                                </div>
                                                <label className="space-y-1">
                                                    <span className="sr-only">Libellé du critère</span>
                                                    <Input
                                                        value={item.label}
                                                        onChange={(e) => patchItem(item.key, { label: e.target.value })}
                                                        maxLength={160}
                                                        placeholder={isDungeon || isTitan ? "Choisis une cible ci-dessous" : "Libellé du critère"}
                                                        className="h-9 text-sm"
                                                    />
                                                </label>
                                            </div>

                                            {(isDungeon || isTitan) && (
                                                <div className="space-y-1">
                                                    <span className="sr-only">{isDungeon ? "Donjon" : "Titan"}</span>
                                                    <TrialTargetPicker
                                                        kind={isDungeon ? "DUNGEON" : "BOSS"}
                                                        options={isDungeon ? dungeonOptions : titanOptions}
                                                        value={item.targetId}
                                                        selectedLabel={item.targetName}
                                                        selectedImageUrl={item.targetImageUrl}
                                                        onSelect={(option) => {
                                                            if (!option) {
                                                                patchItem(item.key, clearTrialTargetFields());
                                                                return;
                                                            }
                                                            pickTarget(item.key, isDungeon ? "DUNGEON" : "BOSS", option.id);
                                                        }}
                                                        placeholder={isDungeon ? "Choisir un donjon…" : "Choisir un titan…"}
                                                        ariaLabel={isDungeon ? "Choisir un donjon" : "Choisir un titan"}
                                                        emptyText={isDungeon ? "Aucun donjon pour ces filtres." : "Aucun titan pour ces filtres."}
                                                    />
                                                </div>
                                            )}

                                            <Input
                                                value={item.description}
                                                onChange={(e) => patchItem(item.key, { description: e.target.value })}
                                                maxLength={600}
                                                placeholder="Détail / consigne (optionnel)"
                                                className="h-9 text-sm"
                                            />

                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-foreground">
                                                    <Checkbox
                                                        checked={item.required}
                                                        onCheckedChange={(checked) => patchItem(item.key, { required: checked === true })}
                                                    />
                                                    Obligatoire pour valider l&apos;essai
                                                </label>
                                                <Button
                                                    size="sm"
                                                    variant="ghost"
                                                    onClick={() => setItems((prev) => prev.filter((entry) => entry.key !== item.key))}
                                                    className="h-8 gap-1.5 text-muted-foreground hover:text-danger"
                                                >
                                                    <Trash2 className="h-3.5 w-3.5" />
                                                    Retirer
                                                </Button>
                                            </div>
                                        </div>
                                    </div>
                                </li>
                            );
                        })}
                    </ol>
                </div>

                <div className="flex justify-end">
                    <Button onClick={handleSave} disabled={isPending} className="gap-2">
                        {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                        Enregistrer le modèle
                    </Button>
                </div>
            </section>
        </div>
    );
}
