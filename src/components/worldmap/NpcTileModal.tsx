'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Loader2, Search, Users, Rocket, MapPin } from 'lucide-react';
import { toast } from 'sonner';
import { MapOverlayHeader } from './map-overlay-panel';
import { NpcBadge } from '@/components/dofus-quests/rush/NpcBadge';
import { getMapTileNpcs } from '@/server/actions/worldmap-npc-actions';
import { NPC_QUEST_ROLE_LABEL, type NpcQuestRole } from '@/lib/npc-catalog';

export interface NpcTileTarget {
    x: number;
    y: number;
    worldId: number;
    mapId?: number | null;
    subAreaId?: number | null;
    zoneName?: string | null;
}

interface NpcTileEntry {
    id: number;
    name: string;
    roles: NpcQuestRole[];
    hasShop: boolean;
    questCount: number;
}

interface NpcTileModalProps {
    isOpen: boolean;
    onClose: () => void;
    tile: NpcTileTarget | null;
    guildId?: string;
    isPublic?: boolean;
}

/**
 * Panneau **PNJ** d'une tuile de la carte du monde : portraits locaux (`NpcBadge`),
 * rôles de quête, marchands et copie `/travel x y`. Les données viennent de
 * `getMapTileNpcs` (annuaire client local, aucune requête réseau).
 */
export function NpcTileModal({ isOpen, onClose, tile, guildId, isPublic = false }: NpcTileModalProps) {
    const [npcs, setNpcs] = useState<NpcTileEntry[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [query, setQuery] = useState('');
    const [resolvedZoneName, setResolvedZoneName] = useState<string | null>(null);

    const zoneName = tile?.zoneName?.trim() || resolvedZoneName || 'Zone inconnue';

    useEffect(() => {
        if (!isOpen || !tile) return;
        let cancelled = false;
        setLoading(true);
        setError(null);
        setNpcs([]);
        setQuery('');
        setResolvedZoneName(null);
        getMapTileNpcs({
            worldId: tile.worldId,
            posX: tile.x,
            posY: tile.y,
            mapId: tile.mapId ?? undefined,
            subAreaId: tile.subAreaId ?? undefined,
            guildId: !isPublic && guildId ? guildId : undefined,
            isPublic: isPublic || !guildId,
        })
            .then((res) => {
                if (cancelled) return;
                if (res.success && res.data) {
                    setNpcs(res.data.npcs as NpcTileEntry[]);
                    setResolvedZoneName(res.data.tile?.zoneName ?? null);
                } else {
                    setError(res.error || 'Erreur lors du chargement des PNJ');
                }
                setLoading(false);
            })
            .catch(() => {
                if (cancelled) return;
                setError('Erreur de connexion');
                setLoading(false);
            });
        return () => { cancelled = true; };
    }, [isOpen, tile, guildId, isPublic]);

    const filtered = useMemo(() => {
        const needle = query.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        if (!needle) return npcs;
        return npcs.filter((npc) =>
            npc.name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes(needle),
        );
    }, [npcs, query]);

    const copyTravel = () => {
        if (!tile) return;
        const command = `/travel ${tile.x} ${tile.y}`;
        if (typeof navigator === 'undefined' || !navigator.clipboard) {
            toast.error('Presse-papiers indisponible');
            return;
        }
        navigator.clipboard.writeText(command)
            .then(() => toast.success('Position copiée !', { description: command }))
            .catch(() => toast.error('Impossible de copier la position'));
    };

    return (
        <Dialog open={isOpen} onOpenChange={(open) => { if (!open) onClose(); }}>
            <DialogContent
                showCloseButton={false}
                overlayClassName="da-map-scrim"
                data-da="wakfu"
                data-block="emeraude"
                className="da-portal da-map-panel flex max-h-[min(760px,88dvh)] w-[95vw] max-w-2xl flex-col overflow-hidden p-0 text-foreground"
            >
                <MapOverlayHeader
                    icon={<Users size={18} aria-hidden="true" />}
                    title={zoneName}
                    subtitle={tile ? `PNJ de la tuile [${tile.x}, ${tile.y}]` : 'PNJ de la tuile'}
                    onClose={onClose}
                    closeLabel="Fermer la liste des PNJ"
                />

                <div className="flex-1 overflow-y-auto custom-scrollbar px-5 py-4 md:px-6">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-2 text-xs font-semibold text-muted-foreground">
                            <MapPin size={13} className="shrink-0" aria-hidden="true" />
                            {loading ? 'Chargement…' : `${npcs.length} PNJ sur cette tuile`}
                        </span>
                        {tile && (
                            <button
                                type="button"
                                onClick={copyTravel}
                                className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-success/30 bg-success/15 px-3 text-xs font-bold text-success transition-colors hover:bg-success/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                title={`Copier /travel ${tile.x} ${tile.y}`}
                            >
                                <Rocket size={12} aria-hidden="true" />
                                Copier /travel {tile.x} {tile.y}
                            </button>
                        )}
                    </div>

                    {!loading && !error && npcs.length > 0 && (
                        <div className="relative mb-3">
                            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                            <input
                                type="search"
                                value={query}
                                onChange={(event) => setQuery(event.target.value)}
                                placeholder="Rechercher un PNJ…"
                                aria-label="Rechercher un PNJ sur cette tuile"
                                className="h-10 w-full rounded-xl border border-border bg-background/60 pl-9 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            />
                        </div>
                    )}

                    {loading ? (
                        <div className="flex items-center justify-center gap-2 py-12 text-xs text-muted-foreground">
                            <Loader2 size={16} className="animate-spin" /> Chargement des PNJ…
                        </div>
                    ) : error ? (
                        <div className="rounded-lg border border-dashed border-border px-4 py-10 text-center text-xs text-muted-foreground">
                            {error}
                        </div>
                    ) : npcs.length === 0 ? (
                        <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border px-4 py-12 text-center">
                            <Users size={20} className="text-muted-foreground/60" aria-hidden="true" />
                            <p className="text-sm font-semibold text-foreground">Aucun PNJ référencé sur cette tuile</p>
                            <p className="max-w-md text-xs text-muted-foreground">
                                Seuls les PNJ du référentiel client dont la carte est localisée sur cette tuile apparaissent ici.
                            </p>
                        </div>
                    ) : filtered.length === 0 ? (
                        <div className="rounded-lg border border-dashed border-border px-4 py-10 text-center text-xs text-muted-foreground">
                            Aucun PNJ ne correspond à la recherche.
                        </div>
                    ) : (
                        <ul className="space-y-2">
                            {filtered.map((npc) => (
                                <li
                                    key={npc.id}
                                    className="flex flex-col gap-2 rounded-xl border border-border/60 bg-surface/50 p-3 sm:flex-row sm:items-center sm:justify-between"
                                >
                                    <NpcBadge npcId={npc.id} name={npc.name} size="md" showName className="max-w-full" />
                                    <div className="flex flex-wrap items-center gap-1.5">
                                        {npc.hasShop && (
                                            <span className="rounded border border-warning/30 bg-warning/10 px-1.5 py-0.5 text-[10px] font-semibold text-warning">
                                                Marchand
                                            </span>
                                        )}
                                        {npc.roles.map((role) => (
                                            <span
                                                key={`${npc.id}-${role}`}
                                                className="rounded border border-border/60 bg-background/40 px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground"
                                            >
                                                {NPC_QUEST_ROLE_LABEL[role]}
                                            </span>
                                        ))}
                                        {npc.questCount > 0 && (
                                            <span className="text-[10px] text-muted-foreground">
                                                {npc.questCount} quête{npc.questCount > 1 ? 's' : ''}
                                            </span>
                                        )}
                                    </div>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            </DialogContent>
        </Dialog>
    );
}
