"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Check, ExternalLink, Hammer, Package, ScrollText, Swords, Users } from "lucide-react";
import { GameIcon } from "@/components/shared/game-icon";
import { cn } from "@/lib/utils";
import { formatDropPercent } from "@/lib/ressources/encyclopedia-search";
import type { EncyclopediaItemDetail } from "@/server/actions/encyclopedia-actions";

function effectValue(effect: Record<string, unknown>): string {
    const from = Number(effect.from ?? effect.min ?? effect.value ?? 0);
    const to = Number(effect.to ?? effect.max ?? from);
    const negative = effect.isNegative === true || Number(effect.isNegativeValue) === 1;
    const sign = (n: number) => (n > 0 ? `+${n}` : `${n}`);
    let label: string;
    if (from === to || !Number.isFinite(to)) label = sign(from);
    else if (from < 0 && to < 0) label = `${to} à ${from}`;
    else label = `${sign(Math.min(from, to))} à ${Math.max(from, to)}`;
    return negative && !label.startsWith("-") ? `-${label.replace(/^\+/, "")}` : label;
}

export function EncyclopediaItemDetail({
    guildId,
    detail,
    tabs,
}: {
    guildId: string;
    detail: EncyclopediaItemDetail;
    tabs: readonly string[];
}) {
    const [activeTab, setActiveTab] = useState(tabs[0] || "Obtention");
    const effects = Array.isArray(detail.nativeEffects) ? (detail.nativeEffects as Record<string, unknown>[]) : [];

    return (
        <div className="da-encyclo-detail grid gap-4 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] lg:items-start">
            {/* Panneau stats — fixe sur desktop */}
            <aside className="da-encyclo-panel p-4 lg:sticky lg:top-20">
                <div className="flex items-start gap-3">
                    <span className="da-encyclo-card-icon h-16 w-16 shrink-0">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                            src={detail.iconUrl}
                            alt=""
                            className="h-14 w-14 object-contain"
                            onError={(event) => {
                                event.currentTarget.src = "/assets/dofus/game-icons/dofus.png";
                            }}
                        />
                    </span>
                    <div className="min-w-0">
                        <h1 className="da-encyclo-item-title">{detail.name}</h1>
                        <p className="mt-1 text-xs text-muted-foreground">
                            Niveau {detail.level} · {detail.typeName}
                        </p>
                    </div>
                </div>

                {detail.description && (
                    <p className="mt-3 border-l-2 border-border pl-3 text-xs italic leading-relaxed text-muted-foreground">
                        {detail.description}
                    </p>
                )}

                <dl className="mt-4 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2 border-b border-border py-1.5">
                        <dt className="text-muted-foreground">Catégorie</dt>
                        <dd className="font-medium text-foreground">{detail.category}</dd>
                    </div>
                    <div className="flex items-center justify-between gap-2 border-b border-border py-1.5">
                        <dt className="text-muted-foreground">Poids</dt>
                        <dd className="reg-mono font-medium text-foreground">{detail.realWeight != null ? `${detail.realWeight} pods` : "—"}</dd>
                    </div>
                    <div className="flex items-center justify-between gap-2 border-b border-border py-1.5">
                        <dt className="text-muted-foreground">Prix PNJ</dt>
                        <dd className="reg-mono font-medium text-foreground">{detail.priceNpc != null ? `${detail.priceNpc} kamas` : "—"}</dd>
                    </div>
                    <div className="flex items-center justify-between gap-2 border-b border-border py-1.5">
                        <dt className="text-muted-foreground">Butin / craft</dt>
                        <dd className="flex items-center gap-1.5 font-medium text-foreground">
                            {detail.hasRecipe ? "Recette connue" : "Pas de recette"}
                        </dd>
                    </div>
                    {detail.criterions && (
                        <div className="border-b border-border py-1.5">
                            <dt className="text-muted-foreground">Conditions</dt>
                            <dd className="mt-0.5 break-words font-mono text-[11px] text-foreground">{detail.criterions}</dd>
                        </div>
                    )}
                    {detail.itemSet && (
                        <div className="flex items-center justify-between gap-2 border-b border-border py-1.5">
                            <dt className="text-muted-foreground">Panoplie</dt>
                            <dd className="truncate font-medium text-foreground">{detail.itemSet.name}</dd>
                        </div>
                    )}
                </dl>

                <div className="mt-4">
                    <h2 className="reg-eyebrow flex items-center gap-2">
                        <Swords className="h-3.5 w-3.5" aria-hidden="true" />
                        Effets &amp; bonus
                    </h2>
                    {effects.length > 0 ? (
                        <ul className="mt-2 space-y-1">
                            {effects.map((effect, index) => (
                                <li
                                    key={`${String(effect.effectId ?? "x")}-${index}`}
                                    className="flex items-start justify-between gap-3 border-b border-border/60 py-1.5 text-xs last:border-b-0"
                                >
                                    <span className="flex min-w-0 items-start gap-2 text-muted-foreground">
                                        <GameIcon src="crossed-swords.png" className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-60" />
                                        <span className="break-words">{String(effect.label ?? "Effet")}</span>
                                    </span>
                                    <span
                                        className={cn(
                                            "reg-mono shrink-0 font-semibold",
                                            effect.isNegative || Number(effect.isNegativeValue) === 1 ? "text-danger" : "text-success",
                                        )}
                                    >
                                        {effectValue(effect)}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <p className="mt-2 text-xs text-muted-foreground">Aucun effet statistique renseigné.</p>
                    )}
                </div>
            </aside>

            {/* Colonne droite : onglets façon DofusDB */}
            <div className="min-w-0 space-y-4">
                <div className="da-encyclo-panel p-2">
                    <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Détail de l'objet">
                        {tabs.map((tab) => (
                            <button
                                key={tab}
                                type="button"
                                role="tab"
                                aria-selected={activeTab === tab}
                                onClick={() => setActiveTab(tab)}
                                className={cn("da-encyclo-tab", activeTab === tab && "da-encyclo-tab-active")}
                            >
                                {tab}
                            </button>
                        ))}
                    </div>
                </div>

                {activeTab === "Obtention" && (
                    <section className="da-encyclo-panel p-4" aria-label="Obtention">
                        <div className="flex items-center justify-between gap-2">
                            <h2 className="da-encyclo-section-title flex items-center gap-2">
                                <Package className="h-4 w-4" aria-hidden="true" />
                                Obtention
                            </h2>
                            <span className="reg-mono text-caption text-muted-foreground">
                                {detail.drops.length} monstre{detail.drops.length > 1 ? "s" : ""}
                            </span>
                        </div>
                        {detail.drops.length === 0 ? (
                            <p className="mt-3 text-sm text-muted-foreground">
                                Aucune obtention connue pour le moment dans les fiches locales.
                            </p>
                        ) : (
                            <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                                {detail.drops.map((drop) => (
                                    <li
                                        key={`${drop.monsterId}-${drop.monsterName}`}
                                        className="da-encyclo-drop flex items-center gap-3 p-2.5"
                                    >
                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                        <img
                                            src={drop.imageUrl || `/api/assets-dofus/monsters/${drop.monsterId}`}
                                            alt=""
                                            loading="lazy"
                                            className="h-11 w-11 shrink-0 rounded-md border border-border object-contain"
                                            onError={(event) => {
                                                event.currentTarget.src = "/assets/dofus/game-icons/dofus.png";
                                            }}
                                        />
                                        <div className="min-w-0 flex-1">
                                            <p className="truncate text-sm font-semibold text-foreground">{drop.monsterName}</p>
                                            <p className="truncate text-caption text-muted-foreground">
                                                {drop.dungeonName || "Monde"} · Niv. {drop.monsterId}
                                            </p>
                                        </div>
                                        <span className="reg-mono shrink-0 text-right text-xs font-semibold text-success">
                                            {formatDropPercent(drop.percent) || "—"}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </section>
                )}

                {activeTab === "Recette" && (
                    <section className="da-encyclo-panel p-4" aria-label="Recette">
                        <h2 className="da-encyclo-section-title flex items-center gap-2">
                            <Hammer className="h-4 w-4" aria-hidden="true" />
                            Recette
                        </h2>
                        {detail.recipe ? (
                            <div className="mt-3 space-y-3">
                                <p className="text-xs text-muted-foreground">
                                    {detail.recipe.jobName || "Métier inconnu"}
                                    {detail.recipe.resultLevel != null ? ` · Niveau ${detail.recipe.resultLevel}` : ""}
                                    {" · "}
                                    {detail.recipe.ingredients.length} ingrédient{detail.recipe.ingredients.length > 1 ? "s" : ""}
                                </p>
                                <ul className="grid gap-2 sm:grid-cols-2">
                                    {detail.recipe.ingredients.map((ingredient) => (
                                        <li key={`${ingredient.ankamaId}-${ingredient.quantity}`}>
                                            <Link
                                                href={`/dashboard/${guildId}/ressources/encyclopedie/${ingredient.ankamaId}`}
                                                className="da-encyclo-ingredient flex items-center gap-2.5 p-2"
                                            >
                                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                                <img
                                                    src={ingredient.iconUrl}
                                                    alt=""
                                                    loading="lazy"
                                                    className="h-9 w-9 shrink-0 object-contain"
                                                    onError={(event) => {
                                                        event.currentTarget.src = "/assets/dofus/game-icons/dofus.png";
                                                    }}
                                                />
                                                <span className="min-w-0 flex-1">
                                                    <span className="block truncate text-xs font-semibold text-foreground">
                                                        {ingredient.name}
                                                    </span>
                                                    {ingredient.level != null && (
                                                        <span className="block text-caption text-muted-foreground">
                                                            Niv. {ingredient.level}
                                                        </span>
                                                    )}
                                                </span>
                                                <span className="reg-mono shrink-0 text-xs font-semibold text-foreground">
                                                    ×{ingredient.quantity}
                                                </span>
                                            </Link>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        ) : (
                            <p className="mt-3 text-sm text-muted-foreground">
                                Aucune recette connue pour cet objet.
                            </p>
                        )}
                    </section>
                )}

                {activeTab === "Utilisation" && (
                    <section className="da-encyclo-panel p-4" aria-label="Utilisation">
                        <h2 className="da-encyclo-section-title flex items-center gap-2">
                            <Users className="h-4 w-4" aria-hidden="true" />
                            Utilisation
                        </h2>
                        {detail.usage.length === 0 ? (
                            <p className="mt-3 text-sm text-muted-foreground">
                                Aucune recette locale n&apos;utilise cet objet pour le moment.
                            </p>
                        ) : (
                            <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                                {detail.usage.map((entry) => (
                                    <li key={entry.ankamaId}>
                                        <Link
                                            href={`/dashboard/${guildId}/ressources/encyclopedie/${entry.ankamaId}`}
                                            className="da-encyclo-ingredient flex items-center gap-2.5 p-2"
                                        >
                                            {/* eslint-disable-next-line @next/next/no-img-element */}
                                            <img
                                                src={entry.iconUrl}
                                                alt=""
                                                loading="lazy"
                                                className="h-9 w-9 shrink-0 object-contain"
                                                onError={(event) => {
                                                    event.currentTarget.src = "/assets/dofus/game-icons/dofus.png";
                                                }}
                                            />
                                            <span className="min-w-0 flex-1">
                                                <span className="block truncate text-xs font-semibold text-foreground">{entry.name}</span>
                                                <span className="block text-caption text-muted-foreground">Niv. {entry.level}</span>
                                            </span>
                                            <span className="reg-mono shrink-0 text-xs font-semibold text-foreground">
                                                ×{entry.quantity}
                                            </span>
                                        </Link>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </section>
                )}

                {detail.itemSet && (
                    <section className="da-encyclo-panel p-4" aria-label="Panoplie">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <h2 className="da-encyclo-section-title flex items-center gap-2">
                                <ScrollText className="h-4 w-4" aria-hidden="true" />
                                Panoplie · {detail.itemSet.name}
                            </h2>
                            <span className="reg-mono text-caption text-muted-foreground">
                                {detail.itemSet.pieces.length}/{detail.itemSet.itemCount} pièces
                            </span>
                        </div>
                        {detail.itemSet.pieces.length > 0 && (
                            <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                                {detail.itemSet.pieces.map((piece) => (
                                    <li key={piece.ankamaId}>
                                        <Link
                                            href={`/dashboard/${guildId}/ressources/encyclopedie/${piece.ankamaId}`}
                                            className={cn(
                                                "da-encyclo-ingredient flex items-center gap-2.5 p-2",
                                                piece.ankamaId === detail.ankamaId && "border-border-strong bg-elevated",
                                            )}
                                        >
                                            {/* eslint-disable-next-line @next/next/no-img-element */}
                                            <img
                                                src={piece.iconUrl}
                                                alt=""
                                                loading="lazy"
                                                className="h-9 w-9 shrink-0 object-contain"
                                                onError={(event) => {
                                                    event.currentTarget.src = "/assets/dofus/game-icons/dofus.png";
                                                }}
                                            />
                                            <span className="min-w-0 flex-1">
                                                <span className="block truncate text-xs font-semibold text-foreground">{piece.name}</span>
                                                <span className="block text-caption text-muted-foreground">
                                                    {piece.typeName} · Niv. {piece.level}
                                                </span>
                                            </span>
                                            {piece.ankamaId === detail.ankamaId && <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />}
                                        </Link>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </section>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                    <Link
                        href={`/dashboard/${guildId}/ressources?tab=encyclopedia`}
                        className="da-encyclo-btn h-10 gap-1.5"
                    >
                        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                        Retour à l&apos;encyclopédie
                    </Link>
                    {detail.updatedAt && (
                        <span className="text-caption text-muted-foreground">
                            Données locales · mises à jour le{" "}
                            {new Date(detail.updatedAt).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" })}
                        </span>
                    )}
                </div>
            </div>
        </div>
    );
}

export function EncyclopediaItemBackLink({ guildId }: { guildId: string }) {
    return (
        <Link href={`/dashboard/${guildId}/ressources?tab=encyclopedia`} className="da-ressources-back inline-flex items-center gap-1.5 text-xs">
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            Encyclopédie
        </Link>
    );
}
