"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, Sword } from "lucide-react";
import {
    dofusbookItemIconId,
    dofusbookItemIconUrl,
    type DofusbookItem,
} from "@/lib/dofusbook-utils";
import { computeWeaponDamage } from "@/lib/dofus-weapons";
import { formatDamageRange, type BuildStatsForSpells, type SpellElementKey } from "@/lib/dofus-spells";
import { cn } from "@/lib/utils";

const ELEMENT_META: Record<SpellElementKey, { label: string; icon: string; tone: string }> = {
    terre: { label: "Terre", icon: "/assets/module-succes/terre.png", tone: "text-warning" },
    feu: { label: "Feu", icon: "/assets/module-succes/Intelligence.png", tone: "text-danger" },
    eau: { label: "Eau", icon: "/assets/module-succes/eau.png", tone: "text-info" },
    air: { label: "Air", icon: "/assets/module-succes/Agility.png", tone: "text-success" },
    neutre: { label: "Neutre", icon: "/assets/module-succes/neutre.png", tone: "text-foreground" },
};

function WeaponIcon({ weapon }: { weapon: DofusbookItem }) {
    const [failed, setFailed] = useState(false);
    const localIcon = typeof weapon.iconUrl === "string" && weapon.iconUrl.startsWith("/") ? weapon.iconUrl : null;
    const iconId = dofusbookItemIconId(weapon);
    const src = localIcon ?? (iconId ? dofusbookItemIconUrl(iconId) : null);

    if (!src || failed) {
        return <Sword className="w-8 h-8 text-muted-foreground" aria-hidden="true" />;
    }

    return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
            src={src}
            alt={weapon.name}
            width={64}
            height={64}
            loading="lazy"
            onError={() => setFailed(true)}
            className="object-contain max-w-full max-h-full"
        />
    );
}

interface DofusWeaponTabProps {
    weapon: DofusbookItem | null | undefined;
    /** Stats du build (même source que l'onglet Sorts, `buildForSpells`). */
    stats: BuildStatsForSpells;
}

export function DofusWeaponTab({ weapon, stats }: DofusWeaponTabProps) {
    const result = useMemo(() => computeWeaponDamage(weapon, stats), [weapon, stats]);

    if (!weapon) {
        return (
            <section aria-labelledby="weapon-tab-title" className="flex flex-col gap-4">
                <div className="flex flex-col gap-1 border-b border-border pb-4">
                    <h3 id="weapon-tab-title" className="text-xl font-bold text-foreground tracking-tight">
                        Arme & dégâts
                    </h3>
                    <p className="text-caption text-muted-foreground">
                        Dégâts théoriques calculés selon les statistiques du stuff (hors résistances de la cible).
                    </p>
                </div>
                <div className="bg-surface border border-border rounded-[4px] p-6 flex flex-col items-center gap-2 text-center">
                    <Sword className="w-8 h-8 text-muted-foreground" aria-hidden="true" />
                    <p className="text-label font-semibold text-foreground">Aucune arme équipée sur ce build.</p>
                    <p className="text-caption text-muted-foreground max-w-md">
                        Équipez une arme dans le stuff Dofusbook pour afficher ses jets de base et ses dégâts calculés.
                    </p>
                </div>
            </section>
        );
    }

    return (
        <section aria-labelledby="weapon-tab-title" className="flex flex-col gap-4">
            <div className="flex flex-col gap-1 border-b border-border pb-4">
                <h3 id="weapon-tab-title" className="text-xl font-bold text-foreground tracking-tight">
                    Arme & dégâts
                </h3>
                <p className="text-caption text-muted-foreground">
                    Dégâts théoriques calculés selon les statistiques du stuff (hors résistances de la cible).
                </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
                <div className="bg-surface border border-border rounded-[4px] p-4 sm:p-5 flex flex-col gap-4 min-w-0">
                    <div className="flex items-start gap-3 min-w-0">
                        <div className="w-16 h-16 shrink-0 rounded-[4px] bg-elevated border border-border flex items-center justify-center overflow-hidden">
                            <WeaponIcon weapon={weapon} />
                        </div>
                        <div className="min-w-0 flex-1">
                            <p className="text-[11px] font-semibold text-muted-foreground">Arme équipée</p>
                            <h4 className="text-base font-bold text-foreground leading-tight break-words">{weapon.name}</h4>
                            <p className="text-caption text-muted-foreground mt-0.5">
                                {[weapon.typeName, typeof weapon.level === "number" && weapon.level > 0 ? `Niv. ${weapon.level}` : null]
                                    .filter(Boolean)
                                    .join(" · ") || "Équipement du build"}
                            </p>
                        </div>
                    </div>

                    {result ? (
                        <>
                            <div className="flex flex-col gap-1.5 border-t border-border pt-3">
                                <p className="text-caption font-semibold text-foreground">Jet de base</p>
                                <ul className="flex flex-col gap-1">
                                    {result.lines.map((line, index) => {
                                        const meta = ELEMENT_META[line.element];
                                        return (
                                            <li
                                                key={`${line.element}-${line.steal ? "vol" : "degats"}-${index}`}
                                                className="flex flex-wrap items-center justify-between gap-2 text-caption"
                                            >
                                                <span className="inline-flex items-center gap-1.5 text-muted-foreground min-w-0">
                                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                                    <img
                                                        src={meta.icon}
                                                        alt=""
                                                        aria-hidden="true"
                                                        className="w-3.5 h-3.5 object-contain shrink-0"
                                                        loading="lazy"
                                                    />
                                                    <span className="truncate">
                                                        {line.isBestElement ? `Meilleur élément (${meta.label})` : meta.label}
                                                        {line.steal ? " · vol" : ""}
                                                    </span>
                                                </span>
                                                <span className="font-bold tabular-nums text-foreground whitespace-nowrap">
                                                    {formatDamageRange(line.baseMin, line.baseMax)}
                                                </span>
                                            </li>
                                        );
                                    })}
                                </ul>
                                {result.critBonus > 0 && (
                                    <p className="text-[11px] text-muted-foreground">
                                        Coup critique : +{result.critBonus} aux jets de base
                                        {result.critChance > 0 ? ` · ${result.critChance}% CC arme` : ""}
                                    </p>
                                )}
                            </div>
                            <p className="text-[11px] text-muted-foreground border-t border-border pt-3">
                                % Do Armes{result.kind !== "unknown" ? ` + % Do ${result.kind === "melee" ? "Mêlée" : "Distance"}` : ""} appliqués : +{result.percent}%
                            </p>
                        </>
                    ) : (
                        <p className="text-caption text-muted-foreground border-t border-border pt-3">
                            Les jets de base de cette arme ne sont pas exposés par ce build.
                        </p>
                    )}
                </div>

                <div className="bg-surface border border-border rounded-[4px] p-4 sm:p-5 flex flex-col gap-4 min-w-0">
                    {result ? (
                        <>
                            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <div className="rounded-[4px] border border-border bg-background/40 px-3 py-2 min-w-0">
                                    <dt className="text-[11px] font-semibold text-muted-foreground">Dégâts normaux</dt>
                                    <dd className="text-base font-bold tabular-nums text-foreground">
                                        {formatDamageRange(result.min, result.max)}
                                    </dd>
                                </div>
                                <div className="rounded-[4px] border border-border bg-background/40 px-3 py-2 min-w-0">
                                    <dt className="text-[11px] font-semibold text-muted-foreground">Dégâts critiques</dt>
                                    <dd className="text-base font-bold tabular-nums text-danger">
                                        {formatDamageRange(result.critMin, result.critMax)}
                                    </dd>
                                </div>
                            </dl>

                            {result.lines.length > 1 && (
                                <div className="flex flex-col gap-2 border-t border-border pt-3">
                                    <p className="text-caption font-semibold text-foreground">Détail par ligne</p>
                                    <ul className="flex flex-col gap-1.5">
                                        {result.lines.map((line, index) => {
                                            const meta = ELEMENT_META[line.element];
                                            return (
                                                <li
                                                    key={`detail-${line.element}-${line.steal ? "vol" : "degats"}-${index}`}
                                                    className="flex flex-wrap items-center justify-between gap-2 text-caption"
                                                >
                                                    <span className="inline-flex items-center gap-1.5 text-muted-foreground min-w-0">
                                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                                        <img
                                                            src={meta.icon}
                                                            alt=""
                                                            aria-hidden="true"
                                                            className="w-3.5 h-3.5 object-contain shrink-0"
                                                            loading="lazy"
                                                        />
                                                        <span className={cn("truncate font-semibold", meta.tone)}>
                                                            {line.isBestElement ? `Meilleur élément (${meta.label})` : meta.label}
                                                            {line.steal ? " (vol)" : ""}
                                                        </span>
                                                    </span>
                                                    <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-0.5 tabular-nums">
                                                        <span className="text-foreground font-bold">
                                                            {formatDamageRange(line.min, line.max)}
                                                        </span>
                                                        <span className="text-danger font-semibold">
                                                            {formatDamageRange(line.critMin, line.critMax)} CC
                                                        </span>
                                                    </span>
                                                </li>
                                            );
                                        })}
                                    </ul>
                                </div>
                            )}

                            <p className="text-[11px] text-muted-foreground border-t border-border pt-3">
                                Statistique élémentaire et Puissance, dommages fixes, % de dommages puis coup critique de l'arme.
                            </p>
                        </>
                    ) : (
                        <div role="status" className="flex items-start gap-2 text-caption text-muted-foreground">
                            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-warning" aria-hidden="true" />
                            <span>
                                Dégâts d'arme indisponibles : ce build n'expose pas de jet de base reconnu pour cette arme.
                            </span>
                        </div>
                    )}
                </div>
            </div>
        </section>
    );
}
