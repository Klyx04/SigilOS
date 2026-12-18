'use client';

import React from 'react';
import { Eye } from 'lucide-react';
import Image from 'next/image';
import { cn } from '@/lib/utils';
import { CATEGORY_CONFIG, type MissionCategoryType } from '@/lib/mission-config';
import { resolveMissionArtwork } from '@/lib/mission-artwork';
import { describeMissionObjective } from '@/lib/mission-description';
import { expeditionModeLabel } from '@/lib/mission-payloads';
import { MissionCategoryIcon } from '@/components/shared/mission-category-icon';
import { MissionArtworkImage } from './mission-artwork-image';

interface MissionLivePreviewProps {
    category: MissionCategoryType;
    rank: number;
    title: string;
    xpReward: number;
    guildatonsReward: number;
    payload: Record<string, any>;
}

export function MissionLivePreview({
    category,
    rank,
    title,
    xpReward,
    guildatonsReward,
    payload,
}: MissionLivePreviewProps) {
    const config = CATEGORY_CONFIG[category] || CATEGORY_CONFIG.DONJON;
    const expeditionMode = category === 'EXPEDITION' ? expeditionModeLabel(payload?.mode) : null;

    // Détermination de l'illustration — résolveur unique (Songes, Anomalies, familles, proxy donjon)
    const artwork = resolveMissionArtwork({ category, title, payload });

    // Objectif : catalogue frais pour une mission officielle, sinon payload personnalisé.
    const objectiveText = describeMissionObjective(category, payload);

    return (
        <div className="space-y-2">
            <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                <span className="flex items-center gap-1.5">
                    <Eye className="h-3.5 w-3.5 text-info" aria-hidden="true" /> Aperçu en direct
                </span>
                <span className="font-mono text-[10px] font-normal normal-case tracking-normal">
                    Rendu membre
                </span>
            </div>

            {!title ? (
                // État vide explicite : l'ancien aperçu affichait une fausse carte « Titre de la
                // mission… » alors que le slot n'était pas configuré (mesure du 17/11/2026).
                <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-surface/30 px-4 py-8 text-center">
                    <MissionCategoryIcon category={category} className="h-6 w-6" />
                    <p className="text-xs font-medium text-foreground">Aucune mission sélectionnée</p>
                    <p className="max-w-[38ch] text-[11px] text-muted-foreground">
                        Choisissez une mission dans le catalogue ou composez-la en mode personnalisé.
                    </p>
                </div>
            ) : (
                <div className={cn('relative overflow-hidden rounded-xl border bg-surface', config.borderColor)}>
                    <div className="flex items-start gap-3 p-3.5">
                        <div
                            className={cn(
                                'flex h-11 w-11 shrink-0 items-center justify-center rounded-tl-lg rounded-br-lg border border-l-2 border-t-2 bg-elevated/70',
                                config.borderColor
                            )}
                        >
                            <MissionCategoryIcon category={category} className="h-6 w-6" />
                        </div>

                        <div className="min-w-0 flex-1 space-y-1.5">
                            <h4 className="truncate text-sm font-semibold text-foreground">{title}</h4>
                            <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                                <span className="rounded border border-border bg-elevated/70 px-1.5 py-0.5 font-mono font-semibold text-muted-foreground">
                                    Rang {rank}
                                </span>
                                {payload?.level ? (
                                    <span className="font-mono text-muted-foreground">Niv. {payload.level}</span>
                                ) : null}
                                <span className={cn('font-semibold uppercase tracking-wider', config.color)}>
                                    {config.label}
                                </span>
                                {expeditionMode ? (
                                    <span className="font-semibold uppercase tracking-wider text-foreground/70">
                                        {expeditionMode}
                                    </span>
                                ) : null}
                            </div>

                            <div className="flex items-center gap-3">
                                <div className="flex h-16 w-16 shrink-0 items-center justify-center">
                                    <MissionArtworkImage
                                        src={artwork.imageUrl}
                                        fallbackSrc={artwork.fallbackUrl}
                                        alt={title || 'Mission'}
                                        className="h-full w-full object-contain"
                                    >
                                        <MissionCategoryIcon category={category} className="h-6 w-6" />
                                    </MissionArtworkImage>
                                </div>
                                <p className="min-w-0 flex-1 line-clamp-3 text-xs leading-snug text-muted-foreground">
                                    {objectiveText}
                                </p>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                <div className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background/70 px-2 py-1">
                                    <span className="font-mono text-[11px] font-semibold text-foreground">{xpReward}</span>
                                    <Image
                                        src="/assets/icons/pa.png"
                                        alt="XP"
                                        width={13}
                                        height={13}
                                        className="object-contain"
                                        loading="lazy"
                                    />
                                </div>
                                <div className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background/70 px-2 py-1">
                                    <span className="font-mono text-[11px] font-semibold text-foreground">{guildatonsReward}</span>
                                    <Image
                                        src="/assets/icons/guildatons.png"
                                        alt="Guildatons"
                                        width={13}
                                        height={13}
                                        className="object-contain"
                                        loading="lazy"
                                    />
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
