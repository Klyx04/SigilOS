import { AlertTriangle, Check, RefreshCw, RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";
import type { DofusbookItem, DofusbookPreviewData } from "@/lib/dofusbook-utils";
import type { VariantRefusal } from "@/lib/dofus-variant-utils";
import { Button } from "@/components/ui/button";
import { BUILD_TABS, type BuildTabId } from "@/components/dofus/preview/preview-constants";

/** Barre de navigation des onglets + contrôles de variante + bouton Actualiser. */
export function PreviewToolbar({
    activeTab,
    setActiveTab,
    hasVariant,
    variantShown,
    variants,
    variantResult,
    setVariantView,
    variantStatusTone,
    variantStatusLabel,
    canPersistVariant,
    variantBuildId,
    guildId,
    variantDirty,
    persistVariant,
    savingVariant,
    resetVariant,
    fetchBuild,
    loading,
}: {
    activeTab: BuildTabId;
    setActiveTab: (tab: BuildTabId) => void;
    hasVariant: boolean;
    variantShown: boolean;
    variants: Record<string, DofusbookItem>;
    variantResult: { data: DofusbookPreviewData | null; refusal: VariantRefusal | null };
    setVariantView: (next: boolean) => void;
    variantStatusTone: string;
    variantStatusLabel: string;
    canPersistVariant: boolean;
    variantBuildId?: string;
    guildId?: string;
    variantDirty: boolean;
    persistVariant: () => Promise<void>;
    savingVariant: boolean;
    resetVariant: () => void;
    fetchBuild: (force?: boolean, silent?: boolean) => Promise<void>;
    loading: boolean;
}) {
    return (
        <div className="relative z-10 w-full flex flex-wrap items-center justify-between gap-3 bg-surface p-2 rounded-lg border border-border">
            <div className="flex items-center gap-1.5 flex-1 max-w-2xl">
                {BUILD_TABS.map((tab) => (
                    <button
                        key={tab.id}
                        onClick={() => setActiveTab(tab.id)}
                        className={cn(
                            "flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-[4px] text-label font-bold uppercase tracking-wider transition-colors cursor-pointer",
                            activeTab === tab.id
                                ? "bg-elevated text-foreground border border-border"
                                : "text-muted-foreground hover:text-foreground hover:bg-elevated"
                        )}
                    >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={tab.icon} alt="" aria-hidden="true" className="w-4 h-4 object-contain" loading="lazy" />
                        {tab.label}
                    </button>
                ))}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
                {hasVariant && (
                    <div className="flex flex-wrap items-center gap-2">
                        <div className="inline-flex items-center gap-2">
                            <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                                Affichage
                            </span>
                            {/* Bascule Stuff ⇄ Variante (modale) — même état que la miniature. */}
                            <div className="flex items-center rounded-lg border border-border bg-background p-0.5" role="group" aria-label="Stuff d'origine ou variante proposée">
                                <button
                                    type="button"
                                    aria-pressed={!variantShown}
                                    onClick={() => setVariantView(false)}
                                    className={cn(
                                        "px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors",
                                        !variantShown ? "bg-elevated text-foreground" : "text-muted-foreground hover:text-foreground",
                                    )}
                                >
                                    Stuff
                                </button>
                                <button
                                    type="button"
                                    aria-pressed={variantShown}
                                    onClick={() => setVariantView(true)}
                                    className={cn(
                                        "px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors",
                                        variantShown ? "bg-warning/20 text-warning" : "text-muted-foreground hover:text-foreground",
                                    )}
                                >
                                    Variante ({Object.keys(variants).length})
                                </button>
                            </div>
                        </div>

                        {/* Variante **non calculable** : la cause exacte est affichée
                            (panoplies non chargées / non reconnues / incohérentes). */}
                        {variantShown && variantResult.refusal && (
                            <span
                                role="status"
                                className="inline-flex items-center gap-1.5 rounded-md border border-warning/40 bg-warning/10 px-2 py-1 text-[10px] font-semibold text-warning"
                                title={variantResult.refusal.details}
                            >
                                <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                                {variantResult.refusal.message}
                            </span>
                        )}

                        {/* Un seul état lisible (plus de couple « Enregistré / Enregistrer »). */}
                        <span
                            role="status"
                            className={cn(
                                "inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[10px] font-semibold",
                                variantStatusTone,
                            )}
                            title={
                                variantStatusLabel === "Publiée dans la galerie"
                                    ? "Variante publiée : visible par la guilde (le stuff Dofusbook reste inchangé)"
                                    : variantStatusLabel === "Publication en cours…"
                                        ? "Enregistrement de la variante en cours…"
                                        : "Conservée sur cet appareil, pas encore visible par la guilde"
                            }
                        >
                            <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-current" />
                            {variantStatusLabel}
                        </span>
                        {/* Publication : uniquement quand la variante diffère de la version publiée. */}
                        {canPersistVariant && variantBuildId && guildId && variantDirty && (
                            <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={persistVariant}
                                disabled={savingVariant}
                                className="h-8 gap-1.5 rounded-lg border-warning/40 bg-warning/10 text-caption font-semibold text-warning hover:bg-warning/20 hover:text-warning"
                                title="Publier cette variante dans la galerie (le stuff Dofusbook reste inchangé)"
                            >
                                <Check className="w-3.5 h-3.5" />
                                {savingVariant ? "Publication…" : "Publier la variante"}
                            </Button>
                        )}
                        {canPersistVariant && (
                            <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                onClick={resetVariant}
                                className="h-8 gap-1.5 rounded-lg text-caption font-semibold text-muted-foreground hover:text-foreground"
                                title="Retirer les objets variés et revenir au stuff Dofusbook d'origine"
                            >
                                <RotateCcw className="w-3.5 h-3.5" />
                                Réinitialiser
                            </Button>
                        )}
                    </div>
                )}
                <Button
                    variant="outline"
                    size="sm"
                    onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        fetchBuild(true);
                    }}
                    disabled={loading}
                    className="bg-surface/80 border-border hover:bg-elevated text-muted-foreground hover:text-foreground rounded-lg h-9 px-3 text-caption font-semibold"
                >
                    <RefreshCw className={cn("w-3.5 h-3.5 mr-1.5", loading && "animate-spin")} />
                    Actualiser
                </Button>
            </div>
        </div>
    );
}
