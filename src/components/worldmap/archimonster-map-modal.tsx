"use client";

/**
 * Modale « Archimonstres » de la carte du monde (public + interne).
 *
 * Recherche texte **et** filtres (archimonstres / boss / monstres / Quête Ocre) sur
 * les entités géolocalisées, puis un clic **ouvre la zone** de la cible : le
 * comportement de carte (recentrage, encadrement, icône clignotante) est délégué à
 * l'appelant via `onSelect` — aucune logique de carte n'est dupliquée ici, donc le
 * panneau « Avis de recherche » et cette modale se comportent exactement pareil.
 */
import { useEffect, useState } from "react";
import { ChevronDown, MapPin } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
    getArchimonstresByFilter,
    searchArchimonstresForMap,
    type MapSearchFilter,
} from "@/server/actions/game-data-actions";
import {
    MapOverlayEmpty,
    MapOverlayHeader,
    MapOverlaySearch,
} from "./map-overlay-panel";

export interface ArchimonsterMapEntry {
    id: string;
    name: string;
    type: string;
    isOcre: boolean;
    imageUrl: string | null;
    level: number;
    zoneName: string | null;
    subAreaIds: number[];
    centerX: number | null;
    centerY: number | null;
    worldMapId: number;
    /** Toutes les zones RÉELLES de la cible (dataset souverain) — dropdown « chaque zone ». */
    zones?: Array<{ subAreaId: number; name: string; centerX: number | null; centerY: number | null; worldMapId: number }>;
}

interface ArchimonsterMapModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSelect: (entry: ArchimonsterMapEntry) => void;
    /** Monde affiché : sert uniquement à signaler les cibles d'un autre monde. */
    currentWorldId?: number;
}

/** Filtres proposés — « tout » et « zones » n'ont pas de sens pour une entité. */
const FILTERS: { id: MapSearchFilter; label: string; icon: string }[] = [
    { id: "archis", label: "Archimonstres", icon: "/assets/nav/archimonster.png" },
    { id: "boss", label: "Boss", icon: "/assets/dofus/game-icons/crown.png" },
    { id: "mobs", label: "Monstres", icon: "/assets/dofus/game-icons/crossed-swords.png" },
    { id: "ocre", label: "Quête Ocre", icon: "/assets/icons/ocre.png" },
];

export function ArchimonsterMapModal({ isOpen, onClose, onSelect, currentWorldId }: ArchimonsterMapModalProps) {
    const [query, setQuery] = useState("");
    const [filter, setFilter] = useState<MapSearchFilter>("archis");
    const [results, setResults] = useState<ArchimonsterMapEntry[]>([]);
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        if (!isOpen) return;
        let cancelled = false;
        const term = query.trim();
        const timer = setTimeout(async () => {
            setLoading(true);
            try {
                const res = term.length >= 2
                    ? await searchArchimonstresForMap(term, filter)
                    : await getArchimonstresByFilter(filter);
                if (!cancelled) setResults(res.success && res.data ? (res.data as ArchimonsterMapEntry[]) : []);
            } catch {
                if (!cancelled) setResults([]);
            } finally {
                if (!cancelled) setLoading(false);
            }
        }, term.length >= 2 ? 300 : 0);
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [isOpen, query, filter]);


    return (
        <Dialog open={isOpen} onOpenChange={(open) => { if (!open) onClose(); }}>
            <DialogContent
                showCloseButton={false}
                overlayClassName="da-map-scrim"
                data-da="wakfu"
                data-block="emeraude"
                className="da-portal da-map-panel w-[95vw] max-w-2xl overflow-hidden p-0 text-xs"
            >
                <MapOverlayHeader
                    iconSrc="/assets/nav/archimonster.png"
                    title={
                        <DialogTitle asChild>
                            <h2 className="da-map-title">Archimonstres</h2>
                        </DialogTitle>
                    }
                    count={results.length}
                    onClose={onClose}
                    closeLabel="Fermer la modale des archimonstres"
                />

                <div className="da-map-tools">
                    <MapOverlaySearch
                        value={query}
                        onChange={setQuery}
                        placeholder="Rechercher un archimonstre, un boss, un monstre…"
                        loading={loading}
                        autoFocus
                        ariaLabel="Rechercher une cible géolocalisée"
                    />
                    <div className="da-map-filters" role="group" aria-label="Filtrer les cibles">
                        {FILTERS.map((f) => (
                            <button
                                key={f.id}
                                type="button"
                                onClick={() => setFilter(f.id)}
                                aria-pressed={filter === f.id}
                                className="da-map-chip"
                            >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={f.icon} alt="" className="da-map-chip-icon" />
                                {f.label}
                            </button>
                        ))}
                    </div>
                    <p className="da-map-hint">
                        Un clic ouvre la zone de la cible sur la carte (encadrée, avec son icône clignotante).
                    </p>
                </div>

                <div className="da-map-list max-h-[55dvh]">
                    {results.length === 0 ? (
                        <MapOverlayEmpty loading={loading}>
                            {loading ? "Chargement…" : "Aucune cible géolocalisée pour cette recherche"}
                        </MapOverlayEmpty>
                    ) : (
                        results.map((entry) => (
                            <div key={entry.id} className="da-map-row">
                                <button
                                    type="button"
                                    onClick={() => { onSelect(entry); onClose(); }}
                                    className="da-map-row-main"
                                >
                                    {entry.imageUrl ? (
                                        // eslint-disable-next-line @next/next/no-img-element
                                        <img src={entry.imageUrl} alt="" loading="lazy" className="da-map-thumb" />
                                    ) : (
                                        <span className="da-map-thumb-fallback">
                                            {/* eslint-disable-next-line @next/next/no-img-element */}
                                            <img src="/assets/nav/archimonster.png" alt="" className="h-4 w-4 object-contain opacity-70" />
                                        </span>
                                    )}
                                    <span className="da-map-row-body">
                                        <span className="da-map-row-title">{entry.name}</span>
                                        <span className="da-map-row-meta">
                                            {entry.zoneName || "Zone inconnue"}
                                            {entry.level > 0 ? ` · niv. ${entry.level}` : ""}
                                        </span>
                                    </span>
                                </button>
                                <span className="flex shrink-0 flex-col items-end gap-0.5">
                                    {/* Un archimonstre apparaît souvent dans PLUSIEURS zones
                                        (donnée de jeu, `subareas` DofusDB) : on propose chaque
                                        zone pour ouvrir précisément la bonne. */}
                                    {Array.isArray(entry.zones) && entry.zones.length > 1 && (
                                        <DropdownMenu>
                                            <DropdownMenuTrigger asChild>
                                                <button type="button" className="da-map-chip">
                                                    {entry.zones.length} zones <ChevronDown size={10} aria-hidden="true" />
                                                </button>
                                            </DropdownMenuTrigger>
                                            <DropdownMenuContent
                                                align="end"
                                                className="da-portal da-map-panel max-h-72 overflow-y-auto"
                                                data-da="wakfu"
                                                data-block="emeraude"
                                            >
                                                {entry.zones.map((zone) => (
                                                    <DropdownMenuItem
                                                        key={zone.subAreaId}
                                                        onSelect={() => {
                                                            onSelect({
                                                                ...entry,
                                                                subAreaIds: [zone.subAreaId],
                                                                centerX: zone.centerX,
                                                                centerY: zone.centerY,
                                                                worldMapId: zone.worldMapId,
                                                            });
                                                            onClose();
                                                        }}
                                                    >
                                                        {zone.name}
                                                    </DropdownMenuItem>
                                                ))}
                                            </DropdownMenuContent>
                                        </DropdownMenu>
                                    )}
                                    {entry.isOcre && (
                                        <span className="da-map-badge" data-tone="amber">
                                            Ocre
                                        </span>
                                    )}
                                    {entry.worldMapId > 0 && currentWorldId !== undefined && entry.worldMapId !== currentWorldId && (
                                        <span className="da-map-badge" data-tone="acc">
                                            <MapPin size={9} aria-hidden="true" /> Monde {entry.worldMapId}
                                        </span>
                                    )}
                                </span>
                            </div>
                        ))
                    )}
                </div>
            </DialogContent>
        </Dialog>
    );
}
