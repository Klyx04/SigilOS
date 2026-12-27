"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Check, Hammer, Package, ScrollText, Sparkles, Swords, Users } from "lucide-react";
import { GameIcon } from "@/components/shared/game-icon";
import { cn } from "@/lib/utils";
import { iconVersionOf, withItemImageVersion } from "@/lib/market/item-image";
import { statIconForEffect } from "@/lib/dofus-stat-icons";
import { formatDropPercent } from "@/lib/ressources/encyclopedia-search";
import type { EncyclopediaItemDetail } from "@/server/actions/encyclopedia-actions";

const FALLBACK_ITEM_ICON = "/assets/dofus/game-icons/dofus.png";
const FALLBACK_STAT_ICON = "/assets/dofus/game-icons/crossed-swords.png";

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

function handleIconError(event: React.SyntheticEvent<HTMLImageElement>, fallback: string) {
    const img = event.currentTarget;
    if (img.dataset.fallback === "1") return;
    img.dataset.fallback = "1";
    img.src = fallback;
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
        <div className="da-encyclo-detail space-y-4">
            {/* En-tête pleine largeur : icône, identité, faits clés, description */}
            <section className="da-encyclo-panel da-encyclo-hero p-4 sm:p-5" aria-label="Présentation de l'objet">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
                    <span className="da-encyclo-card-icon da-encyclo-hero-icon h-20 w-20 sm:h-24 sm:w-24 shrink-0">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                            src={withItemImageVersion(detail.iconUrl, iconVersionOf(detail.updatedAt)) ?? detail.iconUrl}
                            alt=""
                            width={80}
                            height={80}
                            decoding="async"
                            className="h-16 w-16 sm:h-20 sm:w-20 object-contain"
                            onError={(event) => handleIconError(event, FALLBACK_ITEM_ICON)}
                        />
                    </span>

                    <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                            <h1 className="da-encyclo-item-title">{detail.name}</h1>
                            {detail.isLegendary && (
                                <span className="da-encyclo-badge">
                                    <Sparkles className="h-3 w-3" aria-hidden="true" />
                                    Légendaire
                                </span>
                            )}
                            {detail.twoHanded && <span className="da-encyclo-badge">Deux mains</span>}
                        </div>
                        <p className="mt-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                            Niveau {detail.level} · {detail.typeName}
                        </p>
                        {detail.description && (
                            <p className="mt-2 max-w-[75ch] border-l-2 border-border pl-3 text-xs italic leading-relaxed text-muted-foreground">
                                {detail.description}
                            </p>
                        )}

                        <dl className="da-encyclo-facts mt-4">
                            <div>
                                <dt>Catégorie</dt>
                                <dd>{detail.category}</dd>
                            </div>
                            <div>
                                <dt>Poids</dt>
                                <dd className="reg-mono">{detail.realWeight != null ? `${detail.realWeight} pods` : "—"}</dd>
                            </div>
                            <div>
                                <dt>Prix PNJ</dt>
                                <dd className="reg-mono">{detail.priceNpc != null ? `${detail.priceNpc.toLocaleString("fr-FR")} kamas` : "—"}</dd>
                            </div>
                            <div>
                                <dt>Butin / craft</dt>
                                <dd>{detail.hasRecipe ? "Recette connue" : "Pas de recette"}</dd>
                            </div>
                            {detail.itemSet && (
                                <div>
                                    <dt>Panoplie</dt>
                                    <dd className="truncate">{detail.itemSet.name}</dd>
                                </div>
                            )}
                            <div>
                                <dt>Échange</dt>
                                <dd>{detail.isSaleable ? "Échangeable" : "Lié au personnage"}</dd>
                            </div>
                            {detail.criterions && (
                                <div className="da-encyclo-fact-wide">
                                    <dt>Conditions</dt>
                                    <dd className="break-words font-mono text-[11px]">{detail.criterions}</dd>
                                </div>
                            )}
                        </dl>
                    </div>
                </div>
            </section>

            {/* Effets & bonus : pleine largeur, deux colonnes sur desktop, icône officielle par stat */}
            <section className="da-encyclo-panel p-4 sm:p-5" aria-labelledby="encyclo-effets-titre">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 id="encyclo-effets-titre" className="da-encyclo-section-title flex items-center gap-2">
                        <Swords className="h-4 w-4" aria-hidden="true" />
                        Effets &amp; bonus
                    </h2>
                    <span className="reg-mono text-caption text-muted-foreground">
                        {effects.length} effet{effects.length > 1 ? "s" : ""}
                    </span>
                </div>
                {effects.length > 0 ? (
                    <ul className="da-encyclo-effects mt-3">
                        {effects.map((effect, index) => {
                            const negative = effect.isNegative === true || Number(effect.isNegativeValue) === 1;
                            const iconUrl = statIconForEffect(effect) ?? FALLBACK_STAT_ICON;
                            return (
                                <li
                                    key={`${String(effect.effectId ?? "x")}-${index}`}
                                    className="da-encyclo-effect"
                                >
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img
                                        src={iconUrl}
                                        alt=""
                                        width={22}
                                        height={22}
                                        loading="lazy"
                                        decoding="async"
                                        className="h-5 w-5 shrink-0 object-contain"
                                        onError={(event) => handleIconError(event, FALLBACK_STAT_ICON)}
                                    />
                                    <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                                        {String(effect.label ?? "Effet")}
                                    </span>
                                    <span
                                        className={cn(
                                            "reg-mono shrink-0 text-xs font-semibold",
                                            negative ? "text-danger" : "text-success",
                                        )}
                                    >
                                        {effectValue(effect)}
                                    </span>
                                </li>
                            );
                        })}
                    </ul>
                ) : (
                    <p className="mt-2 text-xs text-muted-foreground">Aucun effet statistique renseigné.</p>
                )}
            </section>

            {/* Onglets Obtention / Recette / Utilisation */}
            <section className="da-encyclo-panel p-2" aria-label="Détails de l'objet">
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
            </section>

            {activeTab === "Obtention" && (
                <section className="da-encyclo-panel p-4 sm:p-5" aria-label="Obtention">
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
                                        decoding="async"
                                        className="h-11 w-11 shrink-0 rounded-md border border-border object-contain"
                                        onError={(event) => handleIconError(event, FALLBACK_ITEM_ICON)}
                                    />
                                    <div className="min-w-0 flex-1">
                                        <p className="truncate text-sm font-semibold text-foreground">{drop.monsterName}</p>
                                        <p className="truncate text-caption text-muted-foreground">
                                            {drop.dungeonName || "Monde"}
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
                <section className="da-encyclo-panel p-4 sm:p-5" aria-label="Recette">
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
                            <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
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
                                                width={36}
                                                height={36}
                                                loading="lazy"
                                                decoding="async"
                                                className="h-9 w-9 shrink-0 object-contain"
                                                onError={(event) => handleIconError(event, FALLBACK_ITEM_ICON)}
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
                <section className="da-encyclo-panel p-4 sm:p-5" aria-label="Utilisation">
                    <h2 className="da-encyclo-section-title flex items-center gap-2">
                        <Users className="h-4 w-4" aria-hidden="true" />
                        Utilisation
                    </h2>
                    {detail.usage.length === 0 ? (
                        <p className="mt-3 text-sm text-muted-foreground">
                            Aucune recette locale n&apos;utilise cet objet pour le moment.
                        </p>
                    ) : (
                        <ul className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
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
                                            width={36}
                                            height={36}
                                            loading="lazy"
                                            decoding="async"
                                            className="h-9 w-9 shrink-0 object-contain"
                                            onError={(event) => handleIconError(event, FALLBACK_ITEM_ICON)}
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
                <section className="da-encyclo-panel p-4 sm:p-5" aria-label="Panoplie">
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
                        <ul className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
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
                                            width={36}
                                            height={36}
                                            loading="lazy"
                                            decoding="async"
                                            className="h-9 w-9 shrink-0 object-contain"
                                            onError={(event) => handleIconError(event, FALLBACK_ITEM_ICON)}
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
    );
}
