"use client";

import { useEffect, useRef, useState } from "react";
import { useMap } from "react-leaflet";
import L from "leaflet";
import { toast } from "sonner";

/** Lit un jeton de la DA Gouache sur le conteneur Leaflet (jamais de couleur en dur). */
function readMapToken(map: L.Map, token: string, fallbackToken: string): string {
    const style = getComputedStyle(map.getContainer());
    return style.getPropertyValue(token).trim() || style.getPropertyValue(fallbackToken).trim() || style.color;
}

export interface ZaapItem {
    id: number;
    name: string;
    x: number;
    y: number;
    worldId: number;
    subArea: string;
}

export interface SecretPassageItem {
    id: string;
    name: string;
    category: 'egouts' | 'foreuse' | 'bateau' | 'diligence' | 'scaeroplane' | 'canon' | 'peniche' | 'brigandin' | 'kart' | 'mine' | 'secret' | 'sous-marin' | 'tunnel' | 'zaap' | 'boss' | 'raid';
    type: string;
    worldId: number;
    x: number;
    y: number;
    description: string;
    destination?: string;
    icon?: string;
    connectedTo?: { x: number; y: number; label?: string }[];
}

interface SecretPassagesOverlayProps {
    activeWorld: {
        id: number;
        origineX: number;
        origineY: number;
        mapWidth: number;
        mapHeight: number;
    } | null;
    showPassages: boolean;
    zaaps?: ZaapItem[];
    showZaaps?: boolean;
    isOverlay?: boolean;
}

export function SecretPassagesOverlay({
    activeWorld,
    showPassages,
    zaaps = [],
    showZaaps = true,
    isOverlay = false
}: SecretPassagesOverlayProps) {
    const map = useMap();
    const layerGroupRef = useRef<L.LayerGroup | null>(null);
    const linksLayerRef = useRef<L.LayerGroup | null>(null);
    const [passages, setPassages] = useState<SecretPassageItem[]>([]);

    // 1. Charger les données une seule fois
    useEffect(() => {
        let isMounted = true;
        fetch('/game-data/secret-passages.json')
            .then(res => {
                if (!res.ok) {
                    throw new Error(`HTTP ${res.status} - ${res.statusText}`);
                }
                return res.json();
            })
            .then((data: SecretPassageItem[]) => {
                if (isMounted) setPassages(data);
            })
            .catch(err => {
                console.error("[SecretPassagesOverlay] Erreur chargement passages:", err);
            });
        return () => {
            isMounted = false;
        };
    }, []);

    // 2. Initialiser les couches Leaflet
    useEffect(() => {
        if (!map) return;
        layerGroupRef.current = L.layerGroup().addTo(map);
        linksLayerRef.current = L.layerGroup().addTo(map);

        return () => {
            layerGroupRef.current?.remove();
            linksLayerRef.current?.remove();
        };
    }, [map]);

    // Conversion [X, Y] -> LatLng
    const coordToLatLng = (x: number, y: number): L.LatLng | null => {
        if (!activeWorld) return null;
        const lat = -(activeWorld.origineY + y * activeWorld.mapHeight + activeWorld.mapHeight / 2);
        const lng = activeWorld.origineX + x * activeWorld.mapWidth + activeWorld.mapWidth / 2;
        return L.latLng(lat, lng);
    };

    // 3. Mise à jour des marqueurs et liaisons
    useEffect(() => {
        if (!map || !layerGroupRef.current || !linksLayerRef.current || !activeWorld) return;

        layerGroupRef.current.clearLayers();
        linksLayerRef.current.clearLayers();

        if (!showPassages) return;

        // Filtrer selon le monde actif
        const currentPassages = passages.filter(p => p.worldId === activeWorld.id);

        // Convertir les zaaps en SecretPassageItem pour les intégrer au clustering
        const zaapItems: SecretPassageItem[] = showZaaps
            ? zaaps
                .filter(z => (z.worldId || 1) === activeWorld.id)
                .map(z => ({
                    id: `zaap-${z.id}`,
                    name: z.name,
                    category: 'zaap' as const,
                    type: z.subArea || 'Zaap',
                    worldId: z.worldId || 1,
                    x: z.x,
                    y: z.y,
                    description: z.subArea || '',
                    icon: '/assets/dofus/zaap.png',
                }))
            : [];

        // Grouper les passages + zaaps par coordonnée [x, y] pour éviter les superpositions
        const grouped = new Map<string, SecretPassageItem[]>();
        [...zaapItems, ...currentPassages].forEach((passage: SecretPassageItem) => {
            const key = `${passage.x},${passage.y}`;
            if (!grouped.has(key)) grouped.set(key, []);
            grouped.get(key)!.push(passage);
        });

        // Icône officielle par catégorie (la teinte vient des jetons de la DA).
        function getDefaultIcon(cat: string): string {
            switch (cat) {
                case 'boss':      return '/assets/dofus/map-layers/icon-boss.png';
                case 'raid':      return '/assets/dofus/map-layers/icon-dungeon-bright.png';
                case 'zaap':      return '/assets/dofus/zaap.png';
                case 'egouts':    return '/assets/dofus/map-layers/icon-egouts.png';
                case 'foreuse':
                case 'mine':      return '/assets/dofus/map-layers/icon-foreuse.png';
                case 'bateau':
                case 'sous-marin':return '/assets/dofus/map-layers/icon-boat.png';
                case 'diligence': return '/assets/dofus/map-layers/icon-diligence.png';
                case 'scaeroplane':return '/assets/dofus/map-layers/icon-scaeroplane.png';
                case 'canon':     return '/assets/dofus/map-layers/icon-canon-moon.png';
                case 'peniche':   return '/assets/dofus/map-layers/icon-peniche.png';
                case 'brigandin': return '/assets/dofus/map-layers/icon-brigandin.png';
                case 'kart':      return '/assets/dofus/map-layers/icon-kart-down.png';
                default:          return '/assets/dofus/map-layers/icon-spiral-off.png';
            }
        }

        grouped.forEach((group, _key) => {
            const first = group[0];
            const latLng = coordToLatLng(first.x, first.y);
            if (!latLng) return;

            // ── Marker : pile d'icônes ──────────────────────────────────────
            // Max 3 icônes affichées; si plus, badge "+N"
            const maxIcons = 3;
            const shown = group.slice(0, maxIcons);
            const extra = group.length - maxIcons;

            const iconsHtml = shown.map((p) => {
                const src = p.icon || getDefaultIcon(p.category);
                return `<div class="da-map-passage-icon"><img src="${src}" alt="" /></div>`;
            }).join('');

            const extraBadge = extra > 0
                ? `<span class="da-map-passage-extra">+${extra}</span>`
                : '';

            const iconHtml = `
                <div class="da-map-marker">
                    <div class="da-map-passage-stack">
                        ${iconsHtml}${extraBadge}
                    </div>
                    <div class="da-map-marker-label">[${first.x}, ${first.y}]</div>
                </div>
            `;

            const icon = L.divIcon({
                html: iconHtml,
                className: 'passage-marker-clean',
                iconSize: [Math.max(36, group.length * 14 + 16), 44],
                iconAnchor: [Math.max(18, group.length * 7 + 8), 22]
            });

            const marker = L.marker(latLng, { icon, zIndexOffset: 650 });

            // ── Popup : liste de tous les transports disponibles ──────────
            const groupId = `grp-${first.x}-${first.y}`.replace(/[^a-zA-Z0-9-]/g, '_');

            const itemsHtml = group.map((p, idx) => {
                const src = p.icon || getDefaultIcon(p.category);
                return `
                    <div class="da-map-popup-row">
                        <div class="da-map-passage-icon"><img src="${src}" alt="" /></div>
                        <div class="da-map-row-body">
                            <div class="da-map-popup-name">${p.name}</div>
                            <div class="da-map-popup-meta">${p.type}</div>
                        </div>
                        <button
                            type="button"
                            id="btn-travel-${groupId}-${idx}"
                            data-cmd="/travel ${p.x} ${p.y}"
                            class="da-map-popup-btn"
                        >/travel</button>
                    </div>
                `;
            }).join('');

            const popupContent = `
                <div class="da-map-popup-list">
                    <div class="da-map-popup-head">
                        <span class="da-map-popup-title">${group.length > 1 ? group.length + ' transports disponibles' : group[0].name}</span>
                        <span class="da-map-popup-coords">[${first.x}, ${first.y}]</span>
                    </div>
                    ${itemsHtml}
                </div>
            `;

            marker.bindPopup(popupContent, {
                className: 'da-map-passage-popup',
                maxWidth: 310
            });

            marker.on('popupopen', () => {
                group.forEach((p, idx) => {
                    const btn = document.getElementById(`btn-travel-${groupId}-${idx}`);
                    if (btn) {
                        btn.onclick = () => {
                            const cmd = btn.getAttribute('data-cmd') || `/travel ${p.x} ${p.y}`;
                            navigator.clipboard.writeText(cmd);
                            if (isOverlay) {
                                toast.success(cmd, {
                                    duration: 1200,
                                    position: 'bottom-right',
                                    className: 'text-xs !py-2 !px-3 !min-h-0'
                                });
                            } else {
                                toast.success(`${cmd} copié !`, { duration: 2000 });
                            }
                        };
                    }
                });

                // Lignes de connexion du premier passage (si connectedTo)
                const withLinks = group.find(p => p.connectedTo && p.connectedTo.length > 0);
                if (withLinks && linksLayerRef.current) {
                    linksLayerRef.current.clearLayers();
                    withLinks.connectedTo!.forEach(conn => {
                        const targetLatLng = coordToLatLng(conn.x, conn.y);
                        if (targetLatLng) {
                            L.polyline([latLng, targetLatLng], {
                                color: readMapToken(map, "--da-acc2", "--da-ink"),
                                weight: 2,
                                opacity: 0.8,
                                dashArray: '5, 8'
                            }).addTo(linksLayerRef.current!);
                        }
                    });
                }
            });

            marker.on('popupclose', () => {
                linksLayerRef.current?.clearLayers();
            });

            marker.addTo(layerGroupRef.current!);
        });

    }, [map, showPassages, passages, zaaps, showZaaps, activeWorld, isOverlay]);

    return null;
}
