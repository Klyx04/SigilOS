"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Check, Coins, Copy, Hammer, MapPin, Package, ScrollText, Sparkles, Store, Swords, Trophy, Users } from "lucide-react";
import { formatNpcShopBuyCriterion } from "@/lib/encyclopedia-npc-shops";
import { MemberAvatar } from "@/components/shared/member-avatar";
import { NpcBadge } from "@/components/dofus-quests/rush/NpcBadge";
import { getClass } from "@/lib/dofus-assets";
import { cn } from "@/lib/utils";
import { iconVersionOf, withItemImageVersion } from "@/lib/market/item-image";
import { statIconForEffect } from "@/lib/dofus-stat-icons";
import {
    ENCYCLOPEDIA_CATEGORY_LABELS,
    formatDropPercent,
    type EncyclopediaCategory,
} from "@/lib/ressources/encyclopedia-search";
import {
    buildEncyclopediaDetailTabs,
    type EncyclopediaDetailTabKey,
} from "@/lib/ressources/encyclopedia-detail-tabs";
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

function CopyNpcPositionButton({ x, y }: { x: number; y: number }) {
    const [copied, setCopied] = useState(false);
    const command = `/travel ${x},${y}`;
    const handleCopy = () => {
        if (typeof navigator === "undefined" || !navigator.clipboard) return;
        navigator.clipboard
            .writeText(command)
            .then(() => {
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1500);
            })
            .catch(() => {});
    };
    return (
        <button
            type="button"
            onClick={handleCopy}
            title={`Copier ${command}`}
            aria-label={`Copier la position ${x},${y} (${command})`}
            className="reg-mono inline-flex cursor-pointer items-center gap-1 rounded-[4px] border border-border bg-surface px-1.5 py-0.5 text-caption text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground"
        >
            <MapPin className="h-3 w-3" aria-hidden="true" />
            {x},{y}
            {copied ? (
                <Check className="h-3 w-3 text-foreground" aria-hidden="true" />
            ) : (
                <Copy className="h-3 w-3 opacity-70" aria-hidden="true" />
            )}
        </button>
    );
}

function formatRewardRatio(value: number): string {
    if (Number.isInteger(value)) return String(value);
    const fixed = value.toFixed(3).replace(/\.?0+$/, "");
    const text = fixed === "" || fixed === "0" ? String(value) : fixed;
    return text.replace(".", ",");
}

function RewardRatioChip({ kind, ratio }: { kind: "xp" | "kamas"; ratio: number }) {
    if (!(ratio > 0)) return null;
    const Icon = kind === "xp" ? Sparkles : Coins;
    const label = kind === "xp" ? "XP" : "Kamas";
    const suffix = ratio === 1 ? "" : ` ×${formatRewardRatio(ratio)}`;
    return (
        <span
            className="da-encyclo-reward-chip"
            title={`${label} : coefficient de récompense du client Dofus (le montant final dépend du niveau du personnage).`}
        >
            <Icon className="h-3 w-3" aria-hidden="true" />
            {label}{suffix}
        </span>
    );
}

function QuestObjectiveRow({
    objective,
}: {
    objective: EncyclopediaItemDetail["questRewards"][number]["objectives"][number];
}) {
    return (
        <li className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            {objective.npcId ? <NpcBadge npcId={objective.npcId} size="sm" bare /> : null}
            <span className="break-words">{objective.text}</span>
            {objective.x != null && objective.y != null && (
                <CopyNpcPositionButton x={objective.x} y={objective.y} />
            )}
        </li>
    );
}

function RewardItemLinks({
    guildId,
    items,
}: {
    guildId: string;
    items: { ankamaId: number; name: string; iconUrl: string; quantity: number }[];
}) {
    return (
        <>
            {items.map((item) => (
                <Link
                    key={`${item.ankamaId}-${item.quantity}`}
                    href={`/dashboard/${guildId}/ressources/encyclopedie/${item.ankamaId}`}
                    className="da-encyclo-reward-item"
                >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                        src={item.iconUrl}
                        alt=""
                        width={22}
                        height={22}
                        loading="lazy"
                        decoding="async"
                        className="h-5 w-5 object-contain"
                        onError={(event) => handleIconError(event, FALLBACK_ITEM_ICON)}
                    />
                    <span className="max-w-[160px] truncate">{item.name}</span>
                    <span className="reg-mono text-foreground">×{item.quantity}</span>
                </Link>
            ))}
        </>
    );
}

export function EncyclopediaItemDetail({
    guildId,
    detail,
}: {
    guildId: string;
    detail: EncyclopediaItemDetail;
}) {
    const tabs = buildEncyclopediaDetailTabs({
        hasRecipe: Boolean(detail.recipe),
        usageCount: detail.usage.length,
        npcShopCount: detail.npcShops.length,
    });
    const [activeTab, setActiveTab] = useState<EncyclopediaDetailTabKey>("obtention");
    const currentTab = tabs.some((tab) => tab.key === activeTab) ? activeTab : (tabs[0]?.key ?? "obtention");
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
                                <dd>
                                    {ENCYCLOPEDIA_CATEGORY_LABELS[detail.category as EncyclopediaCategory] ??
                                        detail.category}
                                </dd>
                            </div>
                            <div>
                                <dt>Poids</dt>
                                <dd className="reg-mono">{detail.realWeight != null ? `${detail.realWeight} pods` : "—"}</dd>
                            </div>
                            <div>
                                <dt title="Valeur de base de l'objet dans les données du jeu — ce n'est pas un prix de vente auprès d'un PNJ.">
                                    Prix de base
                                </dt>
                                <dd className="reg-mono">
                                    {detail.priceNpc != null && detail.priceNpc > 0
                                        ? `${detail.priceNpc.toLocaleString("fr-FR")} kamas`
                                        : "—"}
                                </dd>
                            </div>
                            <div>
                                <dt>Fabrication</dt>
                                <dd>{detail.recipe ? "Recette disponible" : "Aucune recette"}</dd>
                            </div>
                            {detail.usage.length > 0 && (
                                <div>
                                    <dt>Utilisée dans</dt>
                                    <dd>
                                        <button
                                            type="button"
                                            onClick={() => setActiveTab("usage")}
                                            className="cursor-pointer underline underline-offset-2 hover:text-foreground"
                                        >
                                            {detail.usage.length} recette{detail.usage.length > 1 ? "s" : ""}
                                        </button>
                                    </dd>
                                </div>
                            )}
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
                            key={tab.key}
                            type="button"
                            role="tab"
                            aria-selected={currentTab === tab.key}
                            onClick={() => setActiveTab(tab.key)}
                            className={cn("da-encyclo-tab", currentTab === tab.key && "da-encyclo-tab-active")}
                        >
                            {tab.label}
                        </button>
                    ))}
                </div>
            </section>

            {currentTab === "obtention" && (
                <section className="da-encyclo-panel p-4 sm:p-5" aria-label="Obtention">
                    <div className="flex items-center justify-between gap-2">
                        <h2 className="da-encyclo-section-title flex items-center gap-2">
                            <Package className="h-4 w-4" aria-hidden="true" />
                            Obtention
                        </h2>
                        <span className="reg-mono text-caption text-muted-foreground">
                            {detail.drops.length} monstre{detail.drops.length > 1 ? "s" : ""}
                            {detail.achievementRewards.length > 0
                                ? ` · ${detail.achievementRewards.length} succès`
                                : ""}
                            {detail.questRewards.length > 0
                                ? ` · ${detail.questRewards.length} quête${detail.questRewards.length > 1 ? "s" : ""}`
                                : ""}
                        </span>
                    </div>
                    {detail.drops.length === 0 &&
                    detail.achievementRewards.length === 0 &&
                    detail.questRewards.length === 0 ? (
                        <p className="mt-3 text-sm text-muted-foreground">
                            Aucune obtention connue pour le moment dans les fiches locales.
                        </p>
                    ) : (
                        <>
                            {detail.drops.length > 0 && (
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

                            {detail.achievementRewards.length > 0 && (
                                <div className="da-encyclo-source-group mt-5">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <h3 className="da-encyclo-subtitle flex items-center gap-2">
                                            <Trophy className="h-4 w-4" aria-hidden="true" />
                                            Récompense de succès
                                        </h3>
                                        <span className="reg-mono text-caption text-muted-foreground">
                                            {detail.achievementRewards.length} succès
                                        </span>
                                    </div>
                                    <p className="mt-1 text-[11px] text-muted-foreground">
                                        XP et Kamas sont les coefficients de récompense du client Dofus ; le montant final dépend du niveau du personnage.
                                    </p>
                                    <ul className="mt-2 space-y-2">
                                        {detail.achievementRewards.map((achievement) => (
                                            <li key={achievement.achievementId} className="da-encyclo-source p-3">
                                                <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                                    <img
                                                        src={achievement.iconUrl || FALLBACK_ITEM_ICON}
                                                        alt=""
                                                        width={44}
                                                        height={44}
                                                        loading="lazy"
                                                        decoding="async"
                                                        className="h-11 w-11 shrink-0 object-contain"
                                                        onError={(event) => handleIconError(event, FALLBACK_ITEM_ICON)}
                                                    />
                                                    <div className="min-w-0 flex-1 space-y-1.5">
                                                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                                            <p className="text-sm font-semibold text-foreground">{achievement.name}</p>
                                                            <span className="text-caption text-muted-foreground">
                                                                {achievement.categoryName ? `${achievement.categoryName} · ` : ""}
                                                                {achievement.points} point{achievement.points > 1 ? "s" : ""}
                                                                {achievement.level ? ` · Niv. ${achievement.level}` : ""}
                                                            </span>
                                                        </div>
                                                        {achievement.description && (
                                                            <p className="text-xs leading-relaxed text-muted-foreground">
                                                                {achievement.description}
                                                            </p>
                                                        )}
                                                        {achievement.objectives.length > 0 && (
                                                            <ul className="space-y-0.5 border-l-2 border-border pl-2.5 text-caption text-muted-foreground">
                                                                {achievement.objectives.map((objective, index) => (
                                                                    <li key={`${achievement.achievementId}-${index}`} className="break-words">
                                                                        {objective.name}
                                                                    </li>
                                                                ))}
                                                            </ul>
                                                        )}
                                                        {(achievement.rewards.items.length > 0 ||
                                                            achievement.rewards.xpRatio > 0 ||
                                                            achievement.rewards.kamasRatio > 0 ||
                                                            achievement.rewards.guildPoints > 0 ||
                                                            achievement.rewards.extraRewards.length > 0) && (
                                                            <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                                                <RewardRatioChip kind="xp" ratio={achievement.rewards.xpRatio} />
                                                                <RewardRatioChip kind="kamas" ratio={achievement.rewards.kamasRatio} />
                                                                {achievement.rewards.guildPoints > 0 && (
                                                                    <span className="da-encyclo-reward-chip">
                                                                        <Trophy className="h-3 w-3" aria-hidden="true" />
                                                                        {achievement.rewards.guildPoints} pts de guilde
                                                                    </span>
                                                                )}
                                                                {achievement.rewards.extraRewards.map((extra) => (
                                                                    <span key={extra} className="da-encyclo-reward-chip">
                                                                        {extra}
                                                                    </span>
                                                                ))}
                                                                {achievement.rewards.items.map((reward) => (
                                                                    <Link
                                                                        key={`${achievement.achievementId}-${reward.ankamaId}`}
                                                                        href={`/dashboard/${guildId}/ressources/encyclopedie/${reward.ankamaId}`}
                                                                        className="da-encyclo-reward-item"
                                                                    >
                                                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                                                        <img
                                                                            src={reward.iconUrl}
                                                                            alt=""
                                                                            width={22}
                                                                            height={22}
                                                                            loading="lazy"
                                                                            decoding="async"
                                                                            className="h-5 w-5 object-contain"
                                                                            onError={(event) => handleIconError(event, FALLBACK_ITEM_ICON)}
                                                                        />
                                                                        <span className="max-w-[160px] truncate">{reward.name}</span>
                                                                        <span className="reg-mono text-foreground">×{reward.quantity}</span>
                                                                    </Link>
                                                                ))}
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            )}

                            {detail.questRewards.length > 0 && (
                                <div className="da-encyclo-source-group mt-5">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <h3 className="da-encyclo-subtitle flex items-center gap-2">
                                            <ScrollText className="h-4 w-4" aria-hidden="true" />
                                            Récompense de quête
                                        </h3>
                                        <span className="reg-mono text-caption text-muted-foreground">
                                            {detail.questRewards.length} quête{detail.questRewards.length > 1 ? "s" : ""}
                                        </span>
                                    </div>
                                    <p className="mt-1 text-[11px] text-muted-foreground">
                                        XP et Kamas sont les coefficients de récompense du client Dofus ; le montant final dépend du niveau du personnage.
                                    </p>
                                    <ul className="mt-2 space-y-2">
                                        {detail.questRewards.map((quest) => (
                                            <li key={quest.questId} className="da-encyclo-source p-3">
                                                <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                                                    <span className="da-encyclo-quest-icon" aria-hidden="true">
                                                        <img
                                                            src={quest.iconUrl}
                                                            alt=""
                                                            width={24}
                                                            height={24}
                                                            loading="lazy"
                                                            decoding="async"
                                                            className="h-6 w-6 object-contain"
                                                            onError={(event) => handleIconError(event, "/assets/dofus/icons/quests.png")}
                                                        />
                                                    </span>
                                                    <div className="min-w-0 flex-1 space-y-1.5">
                                                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                                            <p className="text-sm font-semibold text-foreground">{quest.name}</p>
                                                            <span className="text-caption text-muted-foreground">
                                                                {quest.levelMin
                                                                    ? quest.levelMax && quest.levelMax !== quest.levelMin
                                                                        ? `Niv. ${quest.levelMin}–${quest.levelMax}`
                                                                        : `Niv. ${quest.levelMin}`
                                                                    : ""}
                                                            </span>
                                                        </div>
                                                        {quest.description && (
                                                            <p className="text-xs italic leading-relaxed text-muted-foreground">
                                                                {quest.description}
                                                            </p>
                                                        )}
                                                        {(quest.steps?.length > 0 || quest.objectives.length > 0) && (
                                                            <div className="space-y-2 border-l-2 border-border pl-2.5 text-caption text-muted-foreground">
                                                                {quest.steps?.length > 0 ? (
                                                                    quest.steps.map((step, stepIndex) => (
                                                                        <div
                                                                            key={`${quest.questId}-step-${stepIndex}`}
                                                                            className="space-y-1"
                                                                        >
                                                                            {step.name && (quest.steps.length > 1 || step.name !== quest.name) && (
                                                                                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground/90">
                                                                                    {step.name}
                                                                                </p>
                                                                            )}
                                                                            <ul className="space-y-1">
                                                                                {step.objectives.map((objective, index) => (
                                                                                    <QuestObjectiveRow
                                                                                        key={`${quest.questId}-${stepIndex}-${index}`}
                                                                                        objective={objective}
                                                                                    />
                                                                                ))}
                                                                            </ul>
                                                                        </div>
                                                                    ))
                                                                ) : (
                                                                    <ul className="space-y-1">
                                                                        {quest.objectives.map((objective, index) => (
                                                                            <QuestObjectiveRow
                                                                                key={`${quest.questId}-${index}`}
                                                                                objective={objective}
                                                                            />
                                                                        ))}
                                                                    </ul>
                                                                )}
                                                            </div>
                                                        )}
                                                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                                            <RewardRatioChip kind="xp" ratio={quest.rewards.xpRatio} />
                                                            <RewardRatioChip kind="kamas" ratio={quest.rewards.kamasRatio} />
                                                            {quest.rewards.extraRewards.map((extra) => (
                                                                <span key={extra} className="da-encyclo-reward-chip">
                                                                    {extra}
                                                                </span>
                                                            ))}
                                                            <RewardItemLinks guildId={guildId} items={quest.rewards.items} />
                                                        </div>
                                                    </div>
                                                </div>
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            )}
                        </>
                    )}
                </section>
            )}

            {currentTab === "recipe" && detail.recipe && (
                <section className="da-encyclo-panel p-4 sm:p-5" aria-label="Recette de fabrication">
                    <h2 className="da-encyclo-section-title flex items-center gap-2">
                        <Hammer className="h-4 w-4" aria-hidden="true" />
                        Recette de fabrication
                    </h2>
                        <div className="mt-3 space-y-3">
                            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                                {detail.recipe.jobIconUrl && (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img
                                        src={detail.recipe.jobIconUrl}
                                        alt=""
                                        width={22}
                                        height={22}
                                        loading="lazy"
                                        decoding="async"
                                        className="h-5 w-5 object-contain"
                                        onError={(event) => handleIconError(event, FALLBACK_ITEM_ICON)}
                                    />
                                )}
                                <span className="font-semibold text-foreground">
                                    {detail.recipe.jobName || "Métier inconnu"}
                                </span>
                                {detail.recipe.skillName && (
                                    <span>· {detail.recipe.skillName}</span>
                                )}
                                {detail.recipe.resultLevel != null && (
                                    <span>· Niveau {detail.recipe.resultLevel}</span>
                                )}
                                <span>
                                    · {detail.recipe.ingredients.length} ingrédient
                                    {detail.recipe.ingredients.length > 1 ? "s" : ""}
                                </span>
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

                            <div className="da-encyclo-artisans">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <p className="da-encyclo-subtitle flex items-center gap-2">
                                        <Users className="h-4 w-4" aria-hidden="true" />
                                        Artisans disponibles en guilde
                                    </p>
                                    <span className="reg-mono text-caption text-muted-foreground">
                                        {detail.recipe.artisans.length} membre
                                        {detail.recipe.artisans.length > 1 ? "s" : ""}
                                    </span>
                                </div>
                                {detail.recipe.artisans.length === 0 ? (
                                    <p className="mt-2 text-xs text-muted-foreground">
                                        Aucun membre n&apos;a encore renseigné ce métier dans son profil.
                                    </p>
                                ) : (
                                    <ul className="mt-2 grid gap-1.5 sm:grid-cols-2 xl:grid-cols-3">
                                        {detail.recipe.artisans.map((artisan) => {
                                            const klass = artisan.classe ? getClass(artisan.classe) : null;
                                            return (
                                                <li key={artisan.profileId} className="da-encyclo-artisan">
                                                    <span className="grid h-7 w-7 shrink-0 place-items-center overflow-hidden rounded-full border border-border bg-elevated">
                                                        <MemberAvatar
                                                            src={artisan.avatar ?? undefined}
                                                            name={artisan.name}
                                                            className="h-full w-full"
                                                            fallbackClassName="text-[10px] font-semibold text-muted-foreground"
                                                        />
                                                    </span>
                                                    <span className="min-w-0 flex-1 truncate text-xs font-semibold text-foreground">
                                                        {artisan.name}
                                                    </span>
                                                    {klass && (
                                                        // eslint-disable-next-line @next/next/no-img-element
                                                        <img
                                                            src={klass.icon}
                                                            alt=""
                                                            title={klass.name}
                                                            className="h-4 w-4 shrink-0 object-contain"
                                                        />
                                                    )}
                                                    <span className="reg-mono shrink-0 rounded-[3px] border border-success/40 bg-success/10 px-1.5 py-0.5 text-[10px] font-semibold text-success">
                                                        niv. {artisan.level}
                                                    </span>
                                                </li>
                                            );
                                        })}
                                    </ul>
                                )}
                            </div>
                        </div>
                </section>
            )}

            {currentTab === "npc" && (
                <section className="da-encyclo-panel p-4 sm:p-5" aria-label="Achat ou échange auprès d'un PNJ">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="da-encyclo-section-title flex items-center gap-2">
                            <Store className="h-4 w-4" aria-hidden="true" />
                            Achat / Échange à un PNJ
                        </h2>
                        <span className="reg-mono text-caption text-muted-foreground">
                            {detail.npcShops.length} PNJ
                        </span>
                    </div>
                    {detail.npcShops.length === 0 ? (
                        <p className="mt-3 text-sm text-muted-foreground">
                            Aucun achat ou échange auprès d&apos;un PNJ n&apos;est référencé pour cet objet.
                        </p>
                    ) : (
                        <ul className="mt-3 space-y-2">
                            {detail.npcShops.map((shop, index) => (
                                <li key={`${shop.npcId}-${shop.mapId ?? 0}-${index}`} className="da-encyclo-source p-3">
                                    <div className="flex flex-col gap-1.5">
                                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                            <NpcBadge npcId={shop.npcId} name={shop.npcName} size="md" showName />
                                            {shop.x != null && shop.y != null && (
                                                <CopyNpcPositionButton x={shop.x} y={shop.y} />
                                            )}
                                        </div>
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            {shop.tokenItemId ? (
                                                <Link
                                                    href={`/dashboard/${guildId}/ressources/encyclopedie/${shop.tokenItemId}`}
                                                    className="da-encyclo-reward-item"
                                                >
                                                    {shop.tokenIconUrl && (
                                                        // eslint-disable-next-line @next/next/no-img-element
                                                        <img
                                                            src={shop.tokenIconUrl}
                                                            alt=""
                                                            width={20}
                                                            height={20}
                                                            className="h-5 w-5 object-contain"
                                                            onError={(event) => handleIconError(event, FALLBACK_ITEM_ICON)}
                                                        />
                                                    )}
                                                    <span className="max-w-[160px] truncate">
                                                        {shop.tokenName || `Objet #${shop.tokenItemId}`}
                                                    </span>
                                                    {shop.tokenQuantity != null && (
                                                        <span className="reg-mono text-foreground">
                                                            ×{shop.tokenQuantity}
                                                        </span>
                                                    )}
                                                </Link>
                                            ) : (
                                                <span className="da-encyclo-reward-chip">
                                                    <Coins className="h-3 w-3" aria-hidden="true" />
                                                    {shop.price.toLocaleString("fr-FR")} kamas
                                                </span>
                                            )}
                                            {shop.items.length > 0 && (
                                                <span className="reg-mono text-caption text-muted-foreground">
                                                    → {shop.items.length} objet{shop.items.length > 1 ? "s" : ""} proposé
                                                    {shop.items.length > 1 ? "s" : ""}
                                                </span>
                                            )}
                                        </div>
                                        {shop.items.length > 0 && (
                                            <div className="flex flex-wrap items-center gap-1.5">
                                                <RewardItemLinks guildId={guildId} items={shop.items} />
                                            </div>
                                        )}
                                        {formatNpcShopBuyCriterion(shop.buyCriterion) && (
                                            <p className="break-words text-[11px] text-muted-foreground/80">
                                                Conditions : {formatNpcShopBuyCriterion(shop.buyCriterion)}
                                            </p>
                                        )}
                                    </div>
                                </li>
                            ))}
                        </ul>
                    )}
                </section>
            )}

            {currentTab === "usage" && (
                <section className="da-encyclo-panel p-4 sm:p-5" aria-label="Recettes qui utilisent cet objet">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="da-encyclo-section-title flex items-center gap-2">
                            <Users className="h-4 w-4" aria-hidden="true" />
                            Utilisation — recettes
                        </h2>
                        <span className="reg-mono text-caption text-muted-foreground">
                            {detail.usage.length} recette{detail.usage.length > 1 ? "s" : ""}
                        </span>
                    </div>
                    <p className="mt-2 text-xs text-muted-foreground">
                        Recettes dans lesquelles cet objet entre comme ingrédient.
                    </p>
                    {detail.usage.length === 0 ? (
                        <p className="mt-3 text-sm text-muted-foreground">
                            Aucune recette locale n&apos;utilise cet objet pour le moment.
                        </p>
                    ) : (
                        <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                            {detail.usage.map((entry) => (
                                <li key={entry.ankamaId} className="da-encyclo-source p-2.5">
                                    <div className="flex items-center gap-2.5">
                                        <Link
                                            href={`/dashboard/${guildId}/ressources/encyclopedie/${entry.ankamaId}`}
                                            className="flex min-w-0 flex-1 items-center gap-2.5"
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
                                                <span className="block truncate text-xs font-semibold text-foreground">
                                                    {entry.name}
                                                </span>
                                                <span className="block truncate text-caption text-muted-foreground">
                                                    {entry.jobName ? `${entry.jobName} · ` : ""}
                                                    Niv. {entry.resultLevel ?? entry.level}
                                                </span>
                                            </span>
                                        </Link>
                                        <span className="da-encyclo-reward-chip shrink-0 reg-mono">
                                            ×{entry.quantity}
                                        </span>
                                    </div>
                                    {entry.ingredients.length > 0 && (
                                        <ul className="mt-2 flex flex-wrap items-center gap-1">
                                            {entry.ingredients.map((ingredient) => (
                                                <li
                                                    key={`${entry.ankamaId}-${ingredient.ankamaId}`}
                                                    title={`${ingredient.name} ×${ingredient.quantity}`}
                                                    className={cn(
                                                        "inline-flex items-center gap-0.5 rounded-[4px] border border-border bg-background/60 px-1 py-0.5",
                                                        ingredient.ankamaId === detail.ankamaId &&
                                                            "border-success/50 bg-success/10",
                                                    )}
                                                >
                                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                                    <img
                                                        src={ingredient.iconUrl}
                                                        alt=""
                                                        width={24}
                                                        height={24}
                                                        loading="lazy"
                                                        decoding="async"
                                                        className="h-6 w-6 object-contain"
                                                        onError={(event) => handleIconError(event, FALLBACK_ITEM_ICON)}
                                                    />
                                                    <span className="reg-mono text-[10px] font-semibold text-muted-foreground">
                                                        ×{ingredient.quantity}
                                                    </span>
                                                </li>
                                            ))}
                                        </ul>
                                    )}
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
