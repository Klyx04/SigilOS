"use client";

/**
 * Panneau latéral « Avis de recherche » de la carte du monde (public + interne).
 *
 * Liste les avis (`getBountiesForMap`) avec recherche locale ; un clic recentre
 * la carte sur la zone de traque, l'encadre (rendu du bouton « Zones ») et fait
 * clignoter l'icône de l'avis au milieu de la zone.
 */
import { AnimatePresence, motion } from "framer-motion";
import { Target } from "lucide-react";
import { cn } from "@/lib/utils";
import {
    MapOverlayEmpty,
    MapOverlayHeader,
    MapOverlaySearch,
} from "./map-overlay-panel";

export interface BountyMapEntry {
    id: string;
    name: string;
    imageUrl: string | null;
    level: number;
    zoneName: string | null;
    subAreaIds: number[];
    centerX: number | null;
    centerY: number | null;
    worldMapId: number;
    dpnlUrl: string | null;
}

interface BountyMapPanelProps {
    isOpen: boolean;
    onClose: () => void;
    bounties: BountyMapEntry[];
    loading: boolean;
    query: string;
    onQueryChange: (value: string) => void;
    activeBountyId: string | null;
    onSelect: (bounty: BountyMapEntry) => void;
}

export function BountyMapPanel({
    isOpen,
    onClose,
    bounties,
    loading,
    query,
    onQueryChange,
    activeBountyId,
    onSelect,
}: BountyMapPanelProps) {
    return (
        <AnimatePresence>
            {isOpen && (
                <motion.div
                    data-da="wakfu"
                    data-block="emeraude"
                    initial={{ opacity: 0, x: -16 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -16 }}
                    transition={{ duration: 0.15 }}
                    className="da-portal da-map-panel fixed left-2 top-16 z-[1000] flex max-h-[calc(100dvh-90px)] w-[min(310px,calc(100vw-16px))] flex-col overflow-hidden text-xs sm:left-4 sm:top-20"
                >
                    <MapOverlayHeader
                        iconSrc="/assets/nav/archimonster.png"
                        title="Avis de recherche"
                        count={bounties.length}
                        onClose={onClose}
                        closeLabel="Fermer le panneau"
                    />

                    <div className="da-map-tools">
                        <MapOverlaySearch
                            value={query}
                            onChange={onQueryChange}
                            placeholder="Rechercher un avis..."
                            loading={loading}
                            ariaLabel="Rechercher un avis de recherche"
                        />
                        <p className="da-map-hint">
                            Un clic recentre la carte sur la zone de traque et encadre la zone.
                        </p>
                    </div>

                    <div className="da-map-list">
                        {bounties.length === 0 ? (
                            <MapOverlayEmpty loading={loading}>
                                {loading ? "Chargement des avis..." : "Aucun avis de recherche"}
                            </MapOverlayEmpty>
                        ) : (
                            bounties.map((bounty) => (
                                <button
                                    key={bounty.id}
                                    type="button"
                                    onClick={() => onSelect(bounty)}
                                    title={bounty.zoneName || bounty.name}
                                    aria-current={activeBountyId === bounty.id ? "true" : undefined}
                                    className={cn("da-map-row")}
                                    data-active={activeBountyId === bounty.id ? "true" : undefined}
                                >
                                    {bounty.imageUrl ? (
                                        // eslint-disable-next-line @next/next/no-img-element
                                        <img
                                            src={bounty.imageUrl}
                                            alt=""
                                            loading="lazy"
                                            className="da-map-thumb"
                                        />
                                    ) : (
                                        <span className="da-map-thumb-fallback">
                                            <Target size={14} aria-hidden="true" />
                                        </span>
                                    )}
                                    <span className="da-map-row-body">
                                        <span className="da-map-row-title">{bounty.name}</span>
                                        <span className="da-map-row-meta">
                                            {bounty.zoneName || "Zone inconnue"}
                                        </span>
                                    </span>
                                </button>
                            ))
                        )}
                    </div>
                </motion.div>
            )}
        </AnimatePresence>
    );
}
