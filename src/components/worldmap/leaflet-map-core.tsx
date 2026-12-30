'use client';

import React, { useEffect, useMemo, useRef, useCallback, useState } from 'react';
import { MapContainer, Rectangle, Marker, Tooltip, useMap, useMapEvents, Polyline } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Plus, Minus, Copy, Flag, CornerUpRight, Rocket, Smartphone, Layers, Compass, Pin, X } from 'lucide-react';
import { toast } from 'sonner';
import { mergeCellEdges } from '@/lib/map-utils';
import { resolveTileBank, findNearestMap, MAP_OCEAN_TONE, WORLDMAP_TILE_SIZE } from '@/lib/worldmap-tiles';
import { findNearestZaap, type ZaapEntry } from '@/lib/nearest-zaap';
import { resolveZoneLabelFrame, zoneNameKey } from '@/lib/zone-label';
import {
    clampBadgeRect,
    computeEdgeIndicator,
    placeBadgeAvoiding,
    type OverlayPoint,
    type OverlayRect,
} from '@/lib/guess-map-overlay';
import { HarvestRouteOverlay } from './harvest-route-overlay';
import { SecretPassagesOverlay } from './secret-passages-overlay';
import { cn } from '@/lib/utils';

// -------------------------------------------------------------------------------------
// CRS sur mesure : mappe les zooms Leaflet sur les échelles Dofus (1, 0.8, 0.6...)
// -------------------------------------------------------------------------------------
const getActiveWorld = () => (typeof window !== 'undefined' ? (window as any)._activeWorld_for_crs : null);

const sigilCRS = L.extend({}, L.CRS.Simple, {
    scale: function (zoom: number) {
        const w = getActiveWorld();
        const scales = w?.zoom || [1];
        if (zoom > 0) return Math.pow(2, zoom);
        const idx = -Math.round(zoom);
        if (idx >= 0 && idx < scales.length) return scales[idx];
        return scales[scales.length - 1] * Math.pow(2, zoom + (scales.length - 1));
    },
    zoom: function (scale: number) {
        const w = getActiveWorld();
        const scales = w?.zoom || [1];
        if (scale > 1) return Math.log2(scale);
        for (let i = 0; i < scales.length; i++) {
            if (Math.abs(scales[i] - scale) < 0.01) return -i;
        }
        return Math.log2(scale / scales[scales.length - 1]) - (scales.length - 1);
    }
});

const CUSTOM_DUNGEON_OFFSETS: Record<number, { dx: number, dy: number }> = {};

// Cache d'icônes donjons : évite `new L.DivIcon` à chaque render React
// (Monde des Douze = ~100 marqueurs recréés à chaque survol/re-render).
const dungeonIconCache = new Map<string, L.DivIcon>();
function getDungeonIcon(isOcre: boolean, dCount: number): L.DivIcon {
    const key = `${isOcre ? 1 : 0}:${dCount > 1 ? dCount : 1}`;
    let icon = dungeonIconCache.get(key);
    if (!icon) {
        icon = new L.DivIcon({
            html: `
            <div class="da-map-dungeon-marker">
                <img src="/assets/worldmap/dungeon-boss.png" alt="Donjon" class="da-map-dungeon-icon" draggable="false" />
                ${isOcre ? `<img src="/module-dofus/Dofus_Ocre.png" alt="Quête Ocre" class="da-map-dungeon-ocre" title="Donjon Quête Ocre" />` : ''}
                ${dCount > 1 ? `<div class="da-map-dungeon-count">${dCount}</div>` : ''}
            </div>`,
            className: 'dungeon-icon-marker',
            iconSize: [28, 28],
            iconAnchor: [14, 14]
        });
        dungeonIconCache.set(key, icon);
    }
    return icon;
}

/** Jetons Gouache lus sur le conteneur Leaflet (le canvas ne connaît pas le CSS). */
function readLeafletTokens(map: L.Map) {
    const style = getComputedStyle(map.getContainer());
    const read = (token: string, fallback: string) =>
        style.getPropertyValue(token).trim() || style.getPropertyValue(fallback).trim() || style.color;
    return {
        ink: read('--da-ink', '--da-ink'),
        outline: read('--da-outline', '--da-ink'),
        acc: read('--da-acc', '--da-ink'),
        acc2: read('--da-acc2', '--da-acc'),
        amber: read('--da-amber', '--da-ink'),
        ok: read('--da-ok', '--da-ink'),
        warn: read('--da-warn', '--da-ink'),
        bg: read('--da-bg', '--da-ink'),
        field: read('--da-field', '--da-bg'),
        panel: read('--da-panel', '--da-bg'),
        muted: read('--da-muted', '--da-ink'),
    };
}

/** Ajoute une opacité à une couleur de jeton (hex ou rgb), sans couleur en dur. */
function withAlpha(color: string, alpha: number): string {
    const value = color.trim();
    const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value);
    if (hex) {
        let h = hex[1];
        if (h.length === 3) h = h.split('').map((c) => c + c).join('');
        const n = parseInt(h, 16);
        return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
    }
    const rgb = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(value);
    if (rgb) {
        return `rgba(${rgb[1]}, ${rgb[2]}, ${rgb[3]}, ${alpha})`;
    }
    return value;
}

// -------------------------------------------------------------------------------------
// TileLayer optimisé
// -------------------------------------------------------------------------------------
function SigilTilesLayer({ activeWorld, selectedWorldId }: any) {
    const map = useMap();

    useEffect(() => {
        if (!activeWorld) return;

        const customTileLayer = L.TileLayer.extend({
            getTileUrl: function (coords: any) {
                // Lib testée (worldmap-tiles.ts) : arrondit le zoom et borne sur
                // une échelle connue — jamais de banque undefined = jamais de
                // tuiles transparentes (carrés noirs). Le snap décimal de la
                // grille est appliqué plus bas (gridScale).
                const { scale, bank } = resolveTileBank(activeWorld.zoom || [1], coords.z);

                const tileSize = WORLDMAP_TILE_SIZE;
                // Grille TOUJOURS au ceil, sur échelle SNAPPÉE (4 décimales) : le
                // générateur de tuiles émet la rangée/colonne partielle (ex: w1/0.2 =
                // 8×7=56 tuiles, pas 8×6 — avec Math.round la dernière rangée était
                // déclarée hors-limites → trou noir permanent au dézoom). Le snap est
                // obligatoire car worlds.json stocke des floats bruités (0.8000000119…) :
                // sans lui, 10000*0.8000000119/250 = 32.0000004… et ceil ajoute une
                // colonne fantôme (404 → trou noir au bord droit).
                const gridScale = parseFloat(scale.toFixed(4));
                const apiCols = Math.ceil((activeWorld.totalWidth * gridScale) / tileSize);
                const apiRows = Math.ceil((activeWorld.totalHeight * gridScale) / tileSize);
                
                if (coords.x < 0 || coords.x >= apiCols || coords.y < 0 || coords.y >= apiRows) {
                    return 'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=';
                }
                const index = coords.y * apiCols + coords.x + 1;
                return `/game-data/tiles/w${selectedWorldId}/${bank}/${index}.webp`;
            }
        });

        const bounds: L.LatLngBoundsExpression = [[-activeWorld.totalHeight, 0], [0, activeWorld.totalWidth]];
        const scales = activeWorld.zoom || [1];
        const minZ = -(scales.length - 1);

        const layerSize = WORLDMAP_TILE_SIZE;

        // @ts-expect-error Leaflet extended classes don't inherit constructor typings
        const layer = new customTileLayer('', {
            tileSize: layerSize,
            minNativeZoom: minZ,
            maxNativeZoom: 0,
            minZoom: minZ - 1,
            maxZoom: 3,
            noWrap: true,
            bounds: bounds,
            errorTileUrl: 'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=',
            // ──── PERF / ANTI-FLICKER (Chromium, Opera GX) ────
            // updateWhenZooming:true → les tuiles suivent le zoom au lieu de laisser
            // le fond noir pendant l'animation. keepBuffer:2 (défaut) au lieu de 6 :
            // 6 anneaux = centaines d'images/GPU textures → le compositeur (surtout
            // avec le limiteur RAM/VRAM d'Opera GX) droppe des textures = tuiles noires.
            // updateWhenIdle:false (défaut desktop Leaflet) → les tuiles sont demandées
            // PENDANT le pan (et non au moveend) : plus de bandes océan/bleues au bord
            // d'attaque quand on déplace la carte.
            updateWhenIdle: false,
            updateWhenZooming: true,
            updateInterval: 200,
            keepBuffer: 2
        });

        map.addLayer(layer);
        map.setMaxBounds(bounds);

        return () => {
            map.removeLayer(layer);
            map.setMaxBounds(null as any);
        };
    }, [map, activeWorld, selectedWorldId]);

    return null;
}

// -------------------------------------------------------------------------------------
// Grille DofusDB : Canvas overlay attaché au CONTAINER (pas au pane)
// Dessine un contour par position de map existante, highlight sur hover
// -------------------------------------------------------------------------------------
const TOOLTIP_THROTTLE_MS = 100;

/**
 * Icônes de cible dessinées DANS le canvas (recherche « avis ») — chargées une
 * fois puis re-dessinées via `onLoad` (le canvas pulse déjà à 4 Hz).
 * Seuls les chemins internes sont acceptés : une image distante « teindrait »
 * le canvas (plus aucun échantillonnage possible ensuite).
 */
const mapMarkerImageCache = new Map<string, HTMLImageElement | null>();

function getMapMarkerImage(url: string, onLoad: () => void): HTMLImageElement | null {
    if (typeof window === 'undefined' || !url.startsWith('/')) return null;
    const cached = mapMarkerImageCache.get(url);
    if (cached !== undefined) return cached;
    mapMarkerImageCache.set(url, null); // réservation : un seul chargement par URL
    const image = new window.Image();
    image.onload = () => {
        mapMarkerImageCache.set(url, image);
        onLoad();
    };
    image.onerror = () => mapMarkerImageCache.set(url, null);
    image.src = url;
    return null;
}

function MapGridOverlay({ activeWorld, mapsByCoords, mapsBySubAreaId, subAreasById, showDebugGrid, isMiniMap, guessResult, selectedPosition, participants, currentUserId, zoneHighlight, pinnedSubareaId, highlightMarker, showGameOverlays = false, zaaps, onOpenZoneDetails, setSelectedPosition, isOverHudRef, mouseoutTimerRef, hiddenZoneLabels }: any) {
    const map = useMap();
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const hoveredCellRef = useRef<string | null>(null);
    const hoveredSubAreaIdRef = useRef<number | null>(null);
    const rafRef = useRef<number>(0);

    /**
     * Libellés de zone (nom + niveau) : une boîte englobante **précalculée** par
     * sous-zone (union des sommets du tracé officiel). Le rendu ne projette que
     * 2 coins par zone et par frame — les tracés peuvent compter des milliers de
     * points, on ne les reparcourt jamais pendant un pan/zoom.
     *
     * La portée est celle du **monde affiché** : `mapsBySubAreaId` ne contient que
     * les sous-zones qui possèdent au moins une map dans ce monde (les `shape` d'un
     * autre monde seraient posées dans un espace de coordonnées différent).
     */
    const zoneLabelBoxes = useMemo(() => {
        const boxes: { minX: number; minY: number; maxX: number; maxY: number; anchorX: number; anchorY: number; name: string; level: number; area: number }[] = [];
        if (!subAreasById || !mapsBySubAreaId) return boxes;
        // Libellés retirés à la main depuis God (`/game-data/hidden-map-zones.json`) : on
        // compare avec `zoneNameKey` (casse/accents/ponctuation ignorés), la MÊME clé que
        // l'action God — sinon un retrait resterait silencieusement sans effet.
        const hidden = new Set<string>((hiddenZoneLabels ?? []).map(zoneNameKey));
        for (const subAreaId of mapsBySubAreaId.keys()) {
            const subArea = subAreasById.get(subAreaId);
            const name = typeof subArea?.name === 'string' ? subArea.name : subArea?.name?.fr;
            if (!name) continue;
            if (hidden.has(zoneNameKey(name))) continue;
            // Emprise + ancre RÉELLES : le plus grand polygone du tracé officiel, jamais
            // l'union des polygones (le centre d'une union d'archipel tombait en pleine
            // mer — mesuré sur le monde 1 : 80 % des libellés dans leur tracé avec l'union,
            // 91 % avec le centroïde du plus grand polygone ; Éphedrya 15/−43.5 → 27.8/−85.5,
            // Rives iridescentes −5.5 → −54). `null` = rien à nommer : pas de tracé
            // exploitable, ou tracé replié à l'origine du monde (`Destin du Monde`).
            const frame = resolveZoneLabelFrame(subArea?.shape);
            if (!frame) continue;
            const { minX, minY, maxX, maxY } = frame.bounds;
            const level = Number(subArea?.level);
            boxes.push({
                minX, minY, maxX, maxY,
                anchorX: frame.anchor.x,
                anchorY: frame.anchor.y,
                name,
                level: Number.isFinite(level) ? level : 0,
                area: (maxX - minX) * (maxY - minY),
            });
        }
        // Les plus grandes zones posent leur libellé en premier : en cas de
        // chevauchement, c'est la plus lisible (et la plus structurante) qui gagne.
        boxes.sort((a, b) => b.area - a.area);
        return boxes;
    }, [subAreasById, mapsBySubAreaId, hiddenZoneLabels]);

    // ────────────────────────────────────────────────────────────────
    // Attache le canvas DIRECTEMENT sur le container du map (position fixe)
    // ────────────────────────────────────────────────────────────────
    useEffect(() => {
        if (!activeWorld) return;

        const container = map.getContainer();
        const canvas = document.createElement('canvas');
        canvas.className = 'sigil-grid-canvas';
        canvas.style.position = 'absolute';
        canvas.style.top = '0';
        canvas.style.left = '0';
        canvas.style.width = '100%';
        canvas.style.height = '100%';
        canvas.style.pointerEvents = 'none';
        canvas.style.zIndex = '450';
        container.appendChild(canvas);
        canvasRef.current = canvas;

        return () => {
            if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
            canvasRef.current = null;
        };
    }, [map, activeWorld]);

    // ────────────────────────────────────────────────────────────────
    // Rendu canvas — système de coordonnées unique : containerPoint
    // Le canvas est fixe sur le container, donc containerPoint = coordonnées canvas
    // ────────────────────────────────────────────────────────────────
    const drawGrid = useCallback(() => {
        const canvas = canvasRef.current;
        const world = activeWorld;
        if (!canvas || !world) return;
        const tokens = readLeafletTokens(map);
        // POC : le shape officiel de la sous-zone 76 (Village des Brigandins) est décalé →
        // on force le fallback "cellules des maps" pour couvrir toutes les maps.
        const forceCellFallback = world?.id === 38;

        const size = map.getSize();
        // DPR plafonné à 2 : en 4K (dpr 2-3) le canvas plein écran réalloué à chaque
        // frame sature l'upload GPU → saccades + clignotement global (navbar incluse
        // sur Opera GX). On ne réalloue QUE si la taille a réellement changé :
        // assigner canvas.width/height vide le canvas et recrée la texture GPU.
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const targetW = Math.max(1, Math.round(size.x * dpr));
        const targetH = Math.max(1, Math.round(size.y * dpr));
        if (canvas.width !== targetW || canvas.height !== targetH) {
            canvas.width = targetW;
            canvas.height = targetH;
        }
        canvas.style.width = size.x + 'px';
        canvas.style.height = size.y + 'px';

        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, size.x, size.y);

        const mw = world.mapWidth;
        const mh = world.mapHeight;
        const ox = world.origineX;
        const oy = world.origineY;

        // ── Helper : coordonnées logiques (gx, gy) → point canvas ──
        const toCP = (gx: number, gy: number) =>
            map.latLngToContainerPoint(L.latLng(-(oy + gy * mh), ox + gx * mw));

        // ── 1. Hover SubArea (surbrillance de zone au survol) ──
        // Zone encadrée : uniquement quand le calque « Zones » est actif. La zone
        // épinglée (avis de recherche / archimonstre sélectionné) NE passe pas
        // outre ce calque : le bouton « Zones » reste maître de l'affichage (on
        // l'active à la sélection si besoin, côté carte), sinon la bascule devenait
        // sans effet dès qu'une cible était posée.
        const subAreaId = pinnedSubareaId ?? hoveredSubAreaIdRef.current;
        const cellKey = hoveredCellRef.current;
        const activeSubArea = subAreaId ? subAreasById?.get(subAreaId) : null;

        if (zoneHighlight && subAreaId !== null && mapsBySubAreaId && subAreasById) {
            const subArea = subAreasById.get(subAreaId);
            const mapsInZone = mapsBySubAreaId.get(subAreaId);
            
            ctx.save();
            // Rendu clean style Dofus / Duffus : voile sombre transparent + contour franc
            ctx.fillStyle = withAlpha(tokens.outline, 0.32);
            ctx.strokeStyle = withAlpha(tokens.outline, 0.95);
            ctx.lineWidth = 2;
            ctx.lineJoin = 'round';
            ctx.shadowBlur = 0;
            ctx.shadowColor = 'transparent';

            if (!forceCellFallback && subArea && subArea.shape && subArea.shape.length > 2) {
                // Rendu Doflex Pixel-Perfect via Shape officielle
                const shape = subArea.shape;
                let isFirstPoint = true;
                
                ctx.beginPath();
                for (let i = 0; i < shape.length; i += 2) {
                    const gx = shape[i];
                    const gy = shape[i+1];
                    
                    // Délimitation de nouveau polygone si header massif
                    if (Math.abs(gx) > 1000 || Math.abs(gy) > 1000) {
                        if (!isFirstPoint) {
                            ctx.closePath();
                            ctx.fill();
                            ctx.stroke();
                        }
                        ctx.beginPath();
                        isFirstPoint = true;
                        continue;
                    }
                    
                    const pt = toCP(gx, gy);
                    if (isFirstPoint) {
                        ctx.moveTo(pt.x, pt.y);
                        isFirstPoint = false;
                    } else {
                        ctx.lineTo(pt.x, pt.y);
                    }
                }
                if (!isFirstPoint) {
                    ctx.closePath();
                    ctx.fill();
                    ctx.stroke();
                }
            } else {
                // Fallback polygons
                if (mapsInZone) {
                    const polygons = mergeCellEdges(mapsInZone);
                    polygons.forEach(poly => {
                        if (poly.length < 3) return;
                        ctx.beginPath();
                        const first = toCP(poly[0].x, poly[0].y);
                        ctx.moveTo(first.x, first.y);
                        for (let i = 1; i < poly.length; i++) {
                            const pt = toCP(poly[i].x, poly[i].y);
                            ctx.lineTo(pt.x, pt.y);
                        }
                        ctx.closePath();
                        ctx.fill();
                        ctx.stroke();
                    });
                }
            }

            // Quadrillage fin interne à la zone (exactement comme le concurrent Duffus)
            if (mapsInZone && mapsInZone.length > 0) {
                ctx.beginPath();
                ctx.strokeStyle = withAlpha(tokens.outline, 0.25);
                ctx.lineWidth = 1;
                for (const m of mapsInZone) {
                    const ctl = toCP(m.x, m.y);
                    const cbr = toCP(m.x + 1, m.y + 1);
                    ctx.strokeRect(Math.round(ctl.x), Math.round(ctl.y), Math.round(cbr.x - ctl.x), Math.round(cbr.y - ctl.y));
                }
            }

            ctx.restore();
        }

        // ── 1b. Sélection d'une cible (avis / archimonstre) ──
        // L'ancien « aplat orange pulsé » a été retiré : il recouvrait la zone d'un
        // bloc orangé (tracé en escalier) au lieu de l'encadrer. La cible est
        // désormais rendue par la surbrillance 1 (voile + contour, identique au
        // survol) et par l'icône clignotante 1c ci-dessous.

        // ── 1b-bis. Libellés de zone (nom + niveau) ──
        // Toujours visibles (comme la carte de référence), mais fortement écrémés :
        // on ne pose un libellé que si la zone occupe une surface lisible à l'écran
        // et que le texte tient dans sa boîte. À dézoom fort presque aucune zone ne
        // passe le filtre (aucun amas de texte) ; en zoom rapproché, les zones
        // affichées s'espacent naturellement. Jamais sur la mini-carte.
        if (!isMiniMap && zoneLabelBoxes.length > 0) {
            ctx.save();
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.lineJoin = 'round';
            const taken: { x1: number; y1: number; x2: number; y2: number }[] = [];
            for (const zone of zoneLabelBoxes) {
                const tl = toCP(zone.minX, zone.minY);
                const br = toCP(zone.maxX, zone.maxY);
                const boxW = Math.abs(br.x - tl.x);
                const boxH = Math.abs(br.y - tl.y);
                if (boxW < 52 || boxH < 34) continue;              // zone trop petite à l'écran
                // Ancre = centroïde du plus grand polygone (dans le tracé), pas le centre de
                // l'emprise : sur une zone en L ou en archipel, ce dernier tombait hors zone.
                const anchor = toCP(zone.anchorX, zone.anchorY);
                const cx = anchor.x;
                const cy = anchor.y;
                if (cx < -80 || cy < -40 || cx > size.x + 80 || cy > size.y + 40) continue;

                const levelLabel = `niv. ${zone.level}`;
                ctx.font = 'bold 11px Inter, sans-serif';
                const labelW = Math.max(ctx.measureText(zone.name).width, ctx.measureText(levelLabel).width) + 12;
                if (labelW > boxW) continue;                      // le libellé ne tient pas dans la zone

                const rect = { x1: cx - labelW / 2, y1: cy - 15, x2: cx + labelW / 2, y2: cy + 15 };
                if (taken.some((r) => !(rect.x2 < r.x1 || rect.x1 > r.x2 || rect.y2 < r.y1 || rect.y1 > r.y2))) continue;
                taken.push(rect);

                // Halo de fond sous le texte : lisible sur les tuiles comme sur l'océan.
                ctx.strokeStyle = withAlpha(tokens.bg, 0.9);
                ctx.lineWidth = 3;
                ctx.strokeText(zone.name, cx, cy - 6);
                ctx.fillStyle = withAlpha(tokens.ink, 0.95);
                ctx.fillText(zone.name, cx, cy - 6);

                ctx.font = 'bold 10px Inter, sans-serif';
                ctx.strokeText(levelLabel, cx, cy + 8);
                ctx.fillStyle = withAlpha(tokens.muted, 0.98);
                ctx.fillText(levelLabel, cx, cy + 8);
            }
            ctx.restore();
        }

        // ── 1c. Cible épinglée (avis / archimonstre) — son icône, au centre de la zone ──
        // Aucun « point » inventé : si l'icône de la cible n'est pas encore chargée, on
        // ne dessine RIEN (l'encadrement de la zone en 1 la situe déjà). L'ancien halo
        // orangé + la pastille orange de repli brouillaient la carte sans rien
        // apprendre : la cible se lit par sa zone, dans son monde.
        if (highlightMarker) {
            const markerWorldId = highlightMarker.worldId;
            if (markerWorldId === undefined || markerWorldId === null || markerWorldId === world?.id) {
                const point = toCP(highlightMarker.gameX, highlightMarker.gameY);
                const size = 44;
                const markerIcon = highlightMarker.iconUrl
                    ? getMapMarkerImage(highlightMarker.iconUrl, drawGrid)
                    : null;
                if (markerIcon) {
                    ctx.save();
                    ctx.drawImage(markerIcon, point.x - size / 2, point.y - size / 2, size, size);
                    ctx.restore();
                }
            }
        }

        // ── 1d. Hover cellule individuelle (crochets + badge coordonnées style Duffus) ──
        if (cellKey) {
            const [hx, hy] = cellKey.split(',').map(Number);
            const tl = toCP(hx, hy);
            const br = toCP(hx + 1, hy + 1);
            
            // Dessin des crochets (brackets) aux 4 coins
            const len = 6;
            ctx.strokeStyle = withAlpha(tokens.outline, 0.95);
            ctx.lineWidth = 3;
            ctx.beginPath();
            
            // Top Left
            ctx.moveTo(tl.x, tl.y + len); ctx.lineTo(tl.x, tl.y); ctx.lineTo(tl.x + len, tl.y);
            // Top Right
            ctx.moveTo(br.x - len, tl.y); ctx.lineTo(br.x, tl.y); ctx.lineTo(br.x, tl.y + len);
            // Bottom Right
            ctx.moveTo(br.x, br.y - len); ctx.lineTo(br.x, br.y); ctx.lineTo(br.x - len, br.y);
            // Bottom Left
            ctx.moveTo(tl.x + len, br.y); ctx.lineTo(tl.x, br.y); ctx.lineTo(tl.x, br.y - len);
            
            ctx.stroke();
            
            // Légère surbrillance intérieure
            ctx.fillStyle = withAlpha(tokens.ink, 0.08);
            ctx.fillRect(Math.round(tl.x), Math.round(tl.y), Math.round(br.x - tl.x), Math.round(br.y - tl.y));

            // Badge de coordonnées noir flottant style Duffus
            const coordLabel = `[${hx}, ${hy}]`;
            ctx.font = 'bold 11px Inter, sans-serif';
            const tw = ctx.measureText(coordLabel).width;
            const badgeW = tw + 12;
            const badgeH = 20;
            const badgeX = Math.round(tl.x + (br.x - tl.x) / 2 - badgeW / 2);
            const badgeY = Math.round(tl.y - badgeH - 6);

            ctx.save();
            ctx.fillStyle = withAlpha(tokens.panel, 0.95);
            ctx.beginPath();
            ctx.roundRect(badgeX, badgeY, badgeW, badgeH, 5);
            ctx.fill();
            ctx.strokeStyle = withAlpha(tokens.ink, 0.25);
            ctx.lineWidth = 1;
            ctx.stroke();
            ctx.fillStyle = tokens.ink;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(coordLabel, badgeX + badgeW / 2, badgeY + badgeH / 2 + 1);
            ctx.restore();
        }

        // ── 2. Selection Highlight ──
        if (selectedPosition) {
            const tl = toCP(selectedPosition.x, selectedPosition.y);
            const br = toCP(selectedPosition.x + 1, selectedPosition.y + 1);
            
            // Dessin des crochets (brackets) aux 4 coins
            const len = 5; // longueur du crochet
            ctx.strokeStyle = withAlpha(tokens.outline, 0.9);
            ctx.lineWidth = 3;
            ctx.beginPath();
            
            // Top Left
            ctx.moveTo(tl.x, tl.y + len); ctx.lineTo(tl.x, tl.y); ctx.lineTo(tl.x + len, tl.y);
            // Top Right
            ctx.moveTo(br.x - len, tl.y); ctx.lineTo(br.x, tl.y); ctx.lineTo(br.x, tl.y + len);
            // Bottom Right
            ctx.moveTo(br.x, br.y - len); ctx.lineTo(br.x, br.y); ctx.lineTo(br.x - len, br.y);
            // Bottom Left
            ctx.moveTo(tl.x + len, br.y); ctx.lineTo(tl.x, br.y); ctx.lineTo(tl.x, br.y - len);
            
            ctx.stroke();

            ctx.fillStyle = withAlpha(tokens.acc2, 0.25);
            ctx.fillRect(Math.round(tl.x), Math.round(tl.y), Math.round(br.x - tl.x), Math.round(br.y - tl.y));
        }

        // ── 3. Guess Results — UNIQUEMENT pendant le mini-jeu ──
        // La cible rouge, la ligne dorée et la pastille verte du devin n'ont aucun sens
        // quand on explore la carte ou qu'on cible un avis : hors onglet « Mini-jeux »,
        // ces calques ne sont plus dessinés (y compris si un résultat traîne encore en
        // mémoire après une partie).
        if (showGameOverlays && guessResult?.target && guessResult.target.worldMap === world.id) {
            const t = guessResult.target;
            const targetTL = toCP(t.x, t.y);
            const targetBR = toCP(t.x + 1, t.y + 1);
            const p1 = { x: (targetTL.x + targetBR.x) / 2, y: (targetTL.y + targetBR.y) / 2 };
            const viewport = { width: size.x, height: size.y };

            // Fallback explicite : si un point sort malgré le cadrage (dézoom minimal
            // atteint), une flèche en bord de carte indique où il se trouve.
            const drawEdgeIndicator = (point: OverlayPoint, color: string) => {
                const indicator = computeEdgeIndicator(point, viewport, 22);
                if (!indicator) return;
                ctx.save();
                ctx.translate(indicator.x, indicator.y);
                ctx.beginPath();
                ctx.arc(0, 0, 12, 0, Math.PI * 2);
                ctx.fillStyle = withAlpha(tokens.panel, 0.96);
                ctx.fill();
                ctx.strokeStyle = color;
                ctx.lineWidth = 3;
                ctx.stroke();
                ctx.rotate(indicator.angle);
                ctx.beginPath();
                ctx.moveTo(7, 0);
                ctx.lineTo(-5, -5);
                ctx.lineTo(-5, 5);
                ctx.closePath();
                ctx.fillStyle = color;
                ctx.fill();
                ctx.restore();
            };

            // Marqueurs à taille écran FIXE (jamais réduits par le dézoom) et halo sombre
            // pour rester lisibles sur les tuiles claires comme sur l'océan.
            const targetRadius = isMiniMap ? 18 : 4;
            ctx.save();
            ctx.shadowBlur = 16;
            ctx.shadowColor = withAlpha(tokens.warn, 0.95);
            const drawTargetMarker = (color: string, lineWidth: number, radius: number) => {
                ctx.strokeStyle = color;
                ctx.lineWidth = lineWidth;
                ctx.beginPath();
                ctx.moveTo(p1.x - radius, p1.y); ctx.lineTo(p1.x + radius, p1.y);
                ctx.moveTo(p1.x, p1.y - radius); ctx.lineTo(p1.x, p1.y + radius);
                ctx.stroke();
                ctx.beginPath();
                ctx.arc(p1.x, p1.y, radius * 0.72, 0, Math.PI * 2);
                ctx.stroke();
            };
            if (isMiniMap) {
                drawTargetMarker(withAlpha(tokens.outline, 0.95), 9, targetRadius);
                drawTargetMarker(tokens.warn, 5, targetRadius);
            } else {
                ctx.strokeRect(Math.round(targetTL.x), Math.round(targetTL.y), Math.round(targetBR.x - targetTL.x), Math.round(targetBR.y - targetTL.y));
                ctx.fillStyle = withAlpha(tokens.warn, 0.2);
                ctx.fillRect(Math.round(targetTL.x), Math.round(targetTL.y), Math.round(targetBR.x - targetTL.x), Math.round(targetBR.y - targetTL.y));
            }
            ctx.restore();
            drawEdgeIndicator(p1, tokens.warn);

            const obstacles: OverlayRect[] = [
                { x: p1.x - targetRadius, y: p1.y - targetRadius, width: targetRadius * 2, height: targetRadius * 2 },
            ];

            const drawCoordinateLabel = (
                anchor: OverlayPoint,
                text: string,
                color: string,
                below: boolean,
            ): OverlayRect => {
                ctx.font = 'bold 11px Inter, sans-serif';
                const tw = ctx.measureText(text).width;
                const labelW = tw + 16;
                const labelH = 22;
                const offsetY = (isMiniMap ? 30 : 14) * (below ? 1 : -1);
                const clamped = clampBadgeRect(
                    { x: anchor.x, y: anchor.y + offsetY },
                    labelW,
                    labelH,
                    viewport,
                    6,
                );
                ctx.save();
                ctx.shadowBlur = 6;
                ctx.shadowColor = tokens.outline;
                ctx.fillStyle = withAlpha(tokens.panel, 0.96);
                ctx.beginPath(); ctx.roundRect(clamped.x, clamped.y, labelW, labelH, 5); ctx.fill();
                ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.stroke();
                ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
                ctx.fillText(text, clamped.x + labelW / 2, clamped.y + labelH / 2 + 1);
                ctx.restore();
                return clamped;
            };

            const targetLabelRect = drawCoordinateLabel(
                p1,
                `(${t.x}, ${t.y})`,
                tokens.warn,
                p1.y <= viewport.height / 2,
            );
            obstacles.push(targetLabelRect);

            const drawGuessLine = (g: any, isMe: boolean, playerName?: string) => {
                const guessWorldId = g.worldId || g.worldMap;
                if (guessWorldId !== undefined && guessWorldId !== world.id && guessWorldId !== world.worldMap) return;

                const guessTL = toCP(g.x, g.y);
                const guessBR = toCP(g.x + 1, g.y + 1);
                const p2 = { x: (guessTL.x + guessBR.x) / 2, y: (guessTL.y + guessBR.y) / 2 };

                if (isMe) {
                    // Ligne dorée (halo sombre + tiret) et badge de distance pour le joueur local.
                    ctx.save();
                    ctx.lineCap = 'round';
                    ctx.beginPath();
                    ctx.strokeStyle = withAlpha(tokens.outline, 0.85);
                    ctx.lineWidth = 10;
                    ctx.moveTo(p1.x, p1.y);
                    ctx.lineTo(p2.x, p2.y);
                    ctx.stroke();
                    ctx.beginPath();
                    ctx.setLineDash([10, 7]);
                    ctx.strokeStyle = tokens.amber;
                    ctx.lineWidth = 5;
                    ctx.moveTo(p1.x, p1.y);
                    ctx.lineTo(p2.x, p2.y);
                    ctx.stroke();
                    ctx.restore();

                    // Point central & marqueur à taille écran fixe, halo sombre + anneau clair
                    const guessRadius = isMiniMap ? 11 : 4;
                    ctx.save();
                    ctx.shadowBlur = 12;
                    ctx.shadowColor = tokens.outline;
                    ctx.beginPath(); ctx.arc(p2.x, p2.y, guessRadius, 0, Math.PI * 2);
                    ctx.fillStyle = tokens.ok; ctx.fill();
                    ctx.strokeStyle = tokens.outline; ctx.lineWidth = 4; ctx.stroke();
                    ctx.beginPath(); ctx.arc(p2.x, p2.y, guessRadius * 0.38, 0, Math.PI * 2);
                    ctx.fillStyle = tokens.ink; ctx.fill();
                    ctx.restore();
                    drawEdgeIndicator(p2, tokens.ok);

                    obstacles.push({
                        x: p2.x - guessRadius,
                        y: p2.y - guessRadius,
                        width: guessRadius * 2,
                        height: guessRadius * 2,
                    });

                    const guessLabelRect = drawCoordinateLabel(
                        p2,
                        `(${g.x}, ${g.y})`,
                        tokens.ok,
                        p2.y <= viewport.height / 2,
                    );
                    obstacles.push(guessLabelRect);

                    // Badge de distance : centré sur la ligne, mais borné au cadre et décalé
                    // s'il chevauche un marqueur ou un libellé de coordonnées.
                    const dist = Math.round(g.distance || 0);
                    const label = `${dist} maps`;
                    ctx.font = 'bold 13px Inter, sans-serif';
                    const tw = ctx.measureText(label).width;
                    const badgeW = tw + 20;
                    const badgeH = 28;
                    const badge = placeBadgeAvoiding(
                        { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 },
                        badgeW,
                        badgeH,
                        viewport,
                        obstacles,
                        8,
                    );
                    ctx.save();
                    ctx.shadowBlur = 10; ctx.shadowColor = tokens.outline;
                    ctx.fillStyle = withAlpha(tokens.panel, 0.97);
                    ctx.beginPath(); ctx.roundRect(badge.x, badge.y, badgeW, badgeH, 7); ctx.fill();
                    ctx.strokeStyle = tokens.amber; ctx.lineWidth = 2; ctx.stroke();
                    ctx.fillStyle = tokens.amber; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
                    ctx.fillText(label, badge.x + badgeW / 2, badge.y + badgeH / 2 + 1);
                    ctx.restore();
                } else {
                    // Autres joueurs : pastille élégante avec nom sans tracer de ligne traversante
                    ctx.save();
                    ctx.fillStyle = withAlpha(tokens.acc2, 0.95);
                    ctx.shadowBlur = 8;
                    ctx.shadowColor = withAlpha(tokens.acc2, 0.6);
                    ctx.beginPath(); ctx.arc(p2.x, p2.y, 6, 0, Math.PI * 2); ctx.fill();
                    ctx.strokeStyle = tokens.outline; ctx.lineWidth = 2; ctx.stroke();
                    ctx.restore();

                    const otherLabel = playerName ? `${playerName} (${g.x}, ${g.y})` : `(${g.x}, ${g.y})`;
                    ctx.font = 'bold 10px Inter, sans-serif';
                    const oTw = ctx.measureText(otherLabel).width;
                    const labelRect = clampBadgeRect(
                        { x: p2.x, y: p2.y - 22 },
                        oTw + 12,
                        20,
                        viewport,
                        6,
                    );
                    ctx.fillStyle = withAlpha(tokens.panel, 0.92);
                    ctx.beginPath(); ctx.roundRect(labelRect.x, labelRect.y, labelRect.width, labelRect.height, 5); ctx.fill();
                    ctx.strokeStyle = withAlpha(tokens.acc2, 0.7); ctx.lineWidth = 1; ctx.stroke();
                    ctx.fillStyle = tokens.acc2; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
                    ctx.fillText(otherLabel, labelRect.x + labelRect.width / 2, labelRect.y + labelRect.height / 2 + 1);
                    drawEdgeIndicator(p2, tokens.acc2);
                }
            };

            if (participants && participants.length > 0) {
                // 1. D'abord les autres joueurs
                participants.forEach((p: any) => {
                    const isMe = String(p.userId) === String(currentUserId);
                    if (!isMe && p.lastGuess && !p.lastGuess.hidden) {
                        drawGuessLine(p.lastGuess, false, p.userName);
                    }
                });
                // 2. Ensuite le joueur local par-dessus
                const me = participants.find((p: any) => String(p.userId) === String(currentUserId));
                if (me?.lastGuess && !me.lastGuess.hidden) {
                    drawGuessLine(me.lastGuess, true, me.userName);
                } else if (guessResult.guess) {
                    drawGuessLine(guessResult.guess, true);
                }
            } else if (guessResult.guess) {
                drawGuessLine(guessResult.guess, true);
            }
        }

        // ── 4. Debug Grid (cases individuelles, seulement si showDebugGrid) ──
        if (!showDebugGrid || isMiniMap) {
            // No grid drawing, but clear has already been done above
            return;
        }

        const geoBounds = map.getBounds();
        const nw = geoBounds.getNorthWest();
        const se = geoBounds.getSouthEast();

        const g1X = (nw.lng - ox) / mw;
        const g2X = (se.lng - ox) / mw;
        const g1Y = (-nw.lat - oy) / mh;
        const g2Y = (-se.lat - oy) / mh;

        const minGX = Math.floor(Math.min(g1X, g2X)) - 1;
        const maxGX = Math.ceil(Math.max(g1X, g2X)) + 1;
        const minGY = Math.floor(Math.min(g1Y, g2Y)) - 1;
        const maxGY = Math.ceil(Math.max(g1Y, g2Y)) + 1;

        ctx.beginPath();
        ctx.strokeStyle = withAlpha(tokens.ink, 0.55);
        ctx.lineWidth = 1.5;

        for (let gx = minGX; gx <= maxGX + 1; gx++) {
            const p = toCP(gx, 0);
            ctx.moveTo(Math.round(p.x), 0);
            ctx.lineTo(Math.round(p.x), size.y);
        }

        for (let gy = minGY; gy <= maxGY + 1; gy++) {
            const p = toCP(0, gy);
            ctx.moveTo(0, Math.round(p.y));
            ctx.lineTo(size.x, Math.round(p.y));
        }
        ctx.stroke();

        // Labels de coordonnées sur la grille debug
        ctx.font = 'bold 9px Inter, sans-serif';
        // L'affichage du texte des coordonnées en mode debug a été supprimé à la demande de l'utilisateur.
    }, [map, activeWorld, mapsByCoords, mapsBySubAreaId, subAreasById, showDebugGrid, isMiniMap, guessResult, selectedPosition, participants, currentUserId, zoneHighlight, pinnedSubareaId, highlightMarker, zoneLabelBoxes]);



    // Redessine sur les mouvements de carte — UN SEUL handler rAF-throttled.
    // (Avant : deux useMapEvents move/zoom en parallèle, dont un synchrone →
    // 2-3 drawGrid par frame pendant pan/zoom + réallocation canvas à chaque fois,
    // ce qui affamait le compositeur et faisait clignoter toute la page sur Opera GX.)
    const scheduleDraw = useCallback(() => {
        if (rafRef.current) cancelAnimationFrame(rafRef.current);
        rafRef.current = requestAnimationFrame(() => {
            rafRef.current = 0;
            drawGrid();
        });
    }, [drawGrid]);

    // Annule le rAF pendant à la sortie (anti-fuite + anti-dessin sur canvas détaché)
    useEffect(() => {
        return () => {
            if (rafRef.current) cancelAnimationFrame(rafRef.current);
        };
    }, []);

    useEffect(() => {
        drawGrid();
    }, [showDebugGrid, drawGrid, selectedPosition, guessResult, participants, currentUserId]);

    useMapEvents({
        move: scheduleDraw,
        zoom: scheduleDraw,
        resize: scheduleDraw,
        moveend: () => drawGrid(),
        zoomend: () => drawGrid(),
    });

    // Helper Zaap le plus proche — version DURCIE partagée (`findNearestZaap`) :
    // on cherche dans le monde AFFICHÉ. L'ancien calcul (tous mondes confondus)
    // proposait un zaap du Monde des Douze à 800 maps dans une dimension, présenté
    // comme « le plus proche ». Ici, hors monde → on le DIT au lieu de mentir.
    const getClosestZaap = useCallback((gx: number, gy: number) => {
        const worldId = Number(activeWorld?.id ?? activeWorld?.m_id);
        const nearest = findNearestZaap(zaaps as ZaapEntry[], {
            x: gx,
            y: gy,
            worldId: Number.isFinite(worldId) ? worldId : null,
        });
        return nearest
            ? { ...nearest.zaap, dist: nearest.distance, sameWorld: nearest.sameWorld }
            : null;
    }, [zaaps, activeWorld]);

    // Mise à jour directe du HUD DOM (zéro re-render React pour les perfs)
    const updateHudDOM = useCallback((mapData: any, subArea: any, gx: number, gy: number, isPinned: boolean) => {
        const zoneName = subArea ? (subArea.name?.fr || subArea.name || 'Zone Inconnue') : 'Zone Inconnue';

        // ── Support Overlay HUD (composant discret centré en bas) ──
        const overlayHud = document.getElementById('sigil-overlay-hover-hud');
        if (overlayHud) {
            const overlayZone = document.getElementById('sigil-overlay-hover-zone');
            const overlayCoords = document.getElementById('sigil-overlay-hover-coords');
            const overlayPin = document.getElementById('sigil-overlay-hover-pin');
            if (overlayZone) overlayZone.innerText = zoneName;
            if (overlayCoords) overlayCoords.innerText = `[${gx}, ${gy}]`;
            if (overlayPin) overlayPin.style.display = isPinned ? 'inline' : 'none';
            overlayHud.style.display = 'flex';
        }

        // ── Support Mode Normal : Grand bandeau HD centré en bas ──
        const hud = document.getElementById('sigil-map-hover-hud');
        if (!hud) return;

        const zoneSpan = document.getElementById('sigil-map-hover-zone');
        const coordsSpan = document.getElementById('sigil-map-hover-coords');
        const worldSpan = document.getElementById('sigil-map-hover-world');
        const imgEl = document.getElementById('sigil-map-hover-img') as HTMLImageElement | null;
        const zaapContainer = document.getElementById('sigil-map-hover-zaap-container');
        const zaapNameEl = document.getElementById('sigil-map-hover-zaap-name');
        const zaapDistEl = document.getElementById('sigil-map-hover-zaap-dist');
        const zaapBtn = document.getElementById('sigil-map-hover-zaap-btn') as HTMLButtonElement | null;
        const analyzeBtn = document.getElementById('sigil-map-hover-analyze-btn') as HTMLButtonElement | null;
        const pinnedBadge = document.getElementById('sigil-map-hover-pinned-badge');
        const closeBtn = document.getElementById('sigil-map-hover-close-btn');

        // 1. Textes de zone et coordonnées
        if (zoneSpan) zoneSpan.innerText = zoneName;
        if (worldSpan) worldSpan.innerText = activeWorld?.name?.fr || activeWorld?.name || 'Monde des Douze';
        if (coordsSpan) coordsSpan.innerText = `[${gx}, ${gy}]`;

        // 2. Miniature HD
        if (imgEl && mapData?.id) {
            imgEl.src = `/game-data/hd_maps/${mapData.id}.webp`;
        }

        // 3. Zaap le plus proche (dans le monde affiché)
        const closestZaap = getClosestZaap(gx, gy);
        if (closestZaap && zaapContainer && zaapNameEl && zaapDistEl && zaapBtn) {
            zaapContainer.style.display = 'flex';
            if (closestZaap.sameWorld) {
                zaapNameEl.innerText = `${closestZaap.name} [${closestZaap.x}, ${closestZaap.y}]`;
                zaapDistEl.innerText = `(${closestZaap.dist} ${closestZaap.dist <= 1 ? 'map' : 'maps'})`;
                zaapBtn.style.display = '';
            } else {
                // Aucun zaap dans ce monde : on l'affiche, on ne propose pas un
                // faux « plus proche » (le bouton de trajet est retiré).
                zaapNameEl.innerText = 'Aucun zaap dans ce monde';
                zaapDistEl.innerText = `(le plus proche : ${closestZaap.name} [${closestZaap.x}, ${closestZaap.y}], autre monde)`;
                zaapBtn.style.display = 'none';
            }
            zaapBtn.dataset.zaapX = String(closestZaap.x);
            zaapBtn.dataset.zaapY = String(closestZaap.y);
        } else if (zaapContainer) {
            zaapContainer.style.display = 'none';
        }

        // 4. Bouton Analyser (stockage des coordonnées pour le clic)
        if (analyzeBtn) {
            analyzeBtn.dataset.x = String(gx);
            analyzeBtn.dataset.y = String(gy);
            analyzeBtn.dataset.mapId = String(mapData?.id || '');
            analyzeBtn.dataset.subAreaId = String(mapData?.subAreaId || '');
        }

        // 5. Badge "Case fixée" & Bouton Détacher (✕)
        if (pinnedBadge) {
            pinnedBadge.style.display = isPinned ? 'inline-flex' : 'none';
        }
        if (closeBtn) {
            closeBtn.style.display = isPinned ? 'flex' : 'none';
        }

        hud.style.display = 'flex';
    }, [activeWorld, getClosestZaap]);

    // Ref pour éviter les re-renders pendant le survol
    const selectedPositionRef = useRef(selectedPosition);
    useEffect(() => {
        selectedPositionRef.current = selectedPosition;
        if (selectedPosition && !isMiniMap) {
            const exactMap = selectedPosition.mapId
                ? (mapsByCoords?.get(`${selectedPosition.x},${selectedPosition.y}`) || { id: selectedPosition.mapId, subAreaId: selectedPosition.subAreaId })
                : mapsByCoords?.get(`${selectedPosition.x},${selectedPosition.y}`);
            const subArea = exactMap?.subAreaId ? subAreasById?.get(exactMap.subAreaId) : null;
            updateHudDOM(exactMap, subArea, selectedPosition.x, selectedPosition.y, true);
        } else {
            const pinnedBadge = document.getElementById('sigil-map-hover-pinned-badge');
            const closeBtn = document.getElementById('sigil-map-hover-close-btn');
            if (pinnedBadge) pinnedBadge.style.display = 'none';
            if (closeBtn) closeBtn.style.display = 'none';
            const overlayPin = document.getElementById('sigil-overlay-hover-pin');
            if (overlayPin) overlayPin.style.display = 'none';
            if (!hoveredCellRef.current && (!isOverHudRef || !isOverHudRef.current)) {
                const hud = document.getElementById('sigil-map-hover-hud');
                if (hud) hud.style.display = 'none';
                const overlayHud = document.getElementById('sigil-overlay-hover-hud');
                if (overlayHud) overlayHud.style.display = 'none';
            }
        }
        drawGrid();
    }, [selectedPosition, isMiniMap, mapsByCoords, subAreasById, updateHudDOM, isOverHudRef, drawGrid]);

    // Raccourci Échap pour déverrouiller la case sélectionnée
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && selectedPositionRef.current) {
                if (setSelectedPosition) setSelectedPosition(null);
                const hud = document.getElementById('sigil-map-hover-hud');
                if (hud && (!isOverHudRef || !isOverHudRef.current)) hud.style.display = 'none';
                const overlayHud = document.getElementById('sigil-overlay-hover-hud');
                if (overlayHud && (!isOverHudRef || !isOverHudRef.current)) overlayHud.style.display = 'none';
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [setSelectedPosition, isOverHudRef]);

    // Survol (HUD DOM direct, zéro setState React)
    useMapEvents({
        mousemove: (e) => {
            // Si un timer de masquage était en cours suite à une sortie de map, on l'annule immédiatement
            if (mouseoutTimerRef.current) {
                clearTimeout(mouseoutTimerRef.current);
                mouseoutTimerRef.current = null;
            }

            // Si la souris est au-dessus du bandeau HUD lui-même : NE RIEN ÉCRASER
            if (isOverHudRef && isOverHudRef.current) return;

            const world = activeWorld;
            if (!world) return;
            const gx0 = Math.floor((e.latlng.lng - world.origineX) / world.mapWidth);
            const gy0 = Math.floor((-e.latlng.lat - world.origineY) / world.mapHeight);

            // Sur la carte normale (exploration), aucun snap dans le vide ! On teste la case exacte.
            // En minimap (Geoguesser), tolérance courte (maxR = 2).
            const mapData = isMiniMap
                ? findNearestMap(mapsByCoords, gx0, gy0, 2).foundMap
                : mapsByCoords?.get(`${gx0},${gy0}`);

            const subArea = mapData?.subAreaId ? subAreasById?.get(mapData.subAreaId) : null;
            const isValidZone = !!mapData && !!subArea;

            const mapContainer = map.getContainer();

            // Si hors zone identifiée (océan, vide, hors map)
            if (!isValidZone) {
                if (hoveredCellRef.current !== null) {
                    hoveredCellRef.current = null;
                    hoveredSubAreaIdRef.current = null;
                    drawGrid();
                }
                // Si aucune case n'est fixée et qu'on n'est pas sur le HUD, on masque
                if (!selectedPositionRef.current && (!isOverHudRef || !isOverHudRef.current)) {
                    const hud = document.getElementById('sigil-map-hover-hud');
                    if (hud) hud.style.display = 'none';
                    const overlayHud = document.getElementById('sigil-overlay-hover-hud');
                    if (overlayHud) overlayHud.style.display = 'none';
                }
                if (mapContainer && !isMiniMap) {
                    mapContainer.style.cursor = '';
                }
                return;
            }

            if (mapContainer && !isMiniMap) {
                mapContainer.style.cursor = 'pointer';
            }

            const gx = gx0;
            const gy = gy0;
            const key = `${gx},${gy}`;
            const subAreaId = mapData.subAreaId;

            if (key !== hoveredCellRef.current || subAreaId !== hoveredSubAreaIdRef.current) {
                hoveredCellRef.current = key;
                hoveredSubAreaIdRef.current = subAreaId;
                if (rafRef.current) cancelAnimationFrame(rafRef.current);
                rafRef.current = requestAnimationFrame(drawGrid);
                
                // IMPORTANT : Si une case est verrouillée / sélectionnée, le HUD reste fixé dessus
                // pour permettre à l'utilisateur de déplacer sa souris tranquillement jusqu'au bouton Analyser !
                if (selectedPositionRef.current) return;

                // Mode survol libre
                updateHudDOM(mapData, subArea, gx, gy, false);
            }
        },
        mouseout: () => {
            // Débounce de 180ms pour éviter le clignotement / disparition quand le curseur
            // transite de la carte vers le bandeau HUD ou franchit les bordures
            if (mouseoutTimerRef.current) clearTimeout(mouseoutTimerRef.current);
            mouseoutTimerRef.current = setTimeout(() => {
                mouseoutTimerRef.current = null;
                // Ne pas masquer si la souris est en train de survoler le bandeau HUD !
                if (isOverHudRef && isOverHudRef.current) return;
                // Ne pas masquer si une case est fixée !
                if (selectedPositionRef.current) return;

                if (hoveredCellRef.current !== null) {
                    hoveredCellRef.current = null;
                    hoveredSubAreaIdRef.current = null;
                    drawGrid();
                }
                const hud = document.getElementById('sigil-map-hover-hud');
                if (hud) hud.style.display = 'none';
                const overlayHud = document.getElementById('sigil-overlay-hover-hud');
                if (overlayHud) overlayHud.style.display = 'none';
                const mapContainer = map.getContainer();
                if (mapContainer && !isMiniMap) {
                    mapContainer.style.cursor = '';
                }
            }, 180);
        }
    });

    // Initial draw + redraw on world change
    useEffect(() => {
        const t = setTimeout(drawGrid, 100);
        return () => clearTimeout(t);
    }, [drawGrid]);

    return null;
}

function MapNarrativeGPS({ activeWorld, triggerCoords, triggerWorldId, currentWorldId }: any) {
    const map = useMap();
    if (!triggerCoords || !activeWorld) return null;
    
    // Only show pulse if we are on the correct world for this trigger
    if (triggerWorldId !== undefined && triggerWorldId !== currentWorldId) return null;

    const lat = -(activeWorld.origineY + triggerCoords.y * activeWorld.mapHeight + activeWorld.mapHeight / 2);
    const lng = activeWorld.origineX + triggerCoords.x * activeWorld.mapWidth + activeWorld.mapWidth / 2;

    const icon = L.divIcon({
        className: 'da-map-gps-pulse',
        html: `<div class="da-map-gps-pulse"><div class="da-map-gps-pulse-core"></div></div>`,
        iconSize: [48, 48],
        iconAnchor: [24, 24]
    });

    return <Marker position={[lat, lng]} icon={icon} interactive={false} />;
}

// -------------------------------------------------------------------------------------
// Fix Resize Issue & Autocenter Result
// -------------------------------------------------------------------------------------
/**
 * Zoom de cadrage d'une cible (zone d'un avis, étape de quête) : à cette
 * échelle (~0,8) une zone de ~16 cases tient entièrement à l'écran avec sa
 * marge. Source unique : le montage (`initialZoom`) ET le vol
 * (`ExternalController`) l'utilisent, sinon la bascule de monde chargeait les
 * tuiles deux fois (zoom de montage ≠ zoom de vol).
 */
const ZONE_FOCUS_ZOOM = -1;

function MapViewHandler({ isMiniMap, guessResult, activeWorld, minimapZoomLevel, minimapRecenterTrigger, resultRecenterTrigger, participants, triggerCenterPosition }: any) {
    const map = useMap();

    const lastFittedKeyRef = useRef<string>("");

    useEffect(() => {
        const handleResize = () => map.invalidateSize();
        const t1 = setTimeout(handleResize, 100);
        const t2 = setTimeout(handleResize, 450);
        window.addEventListener('resize', handleResize);

        // ResizeObserver : recalcule la taille de la carte dès que son conteneur change de
        // dimensions (bascule plein écran  mode normal de #worldmap-page, panneau latéral
        // Opti-Farm qui s'ouvre/ferme, etc.). Sans cela, Leaflet conserve les tuiles
        // dimensionnées pour l'ancien conteneur → fragments « micro aperçu » / tuiles
        // décalées après avoir quitté le plein écran.
        const container = map.getContainer();
        let raf = 0;
        const ro = typeof ResizeObserver !== 'undefined'
            ? new ResizeObserver(() => {
                cancelAnimationFrame(raf);
                raf = requestAnimationFrame(() => map.invalidateSize());
            })
            : null;
        if (ro && container) ro.observe(container);

        return () => {
            clearTimeout(t1);
            clearTimeout(t2);
            window.removeEventListener('resize', handleResize);
            if (ro) {
                ro.disconnect();
                cancelAnimationFrame(raf);
            }
        };
    }, [map]);

    // Recenter map automatically when the active world changes
    // BUT only if we don't have a specific quest/trigger position to focus on
    useEffect(() => {
        if (activeWorld && map && !participants) { 
            // Une cible explicite (avis, quête, recherche) a déjà cadré le montage
            // (`initialCenter` + `initialZoom`) : recentrer ici sur le milieu du monde
            // ferait charger un écran entier de tuiles pour rien, puis sauter à la cible.
            if (triggerCenterPosition) return;

            const world = activeWorld;
            const targetLat = -(world.totalHeight / 2);
            const targetLng = world.totalWidth / 2;

            // SetView is immediate which feels better when switching worlds than flyTo
            map.setView([targetLat, targetLng], isMiniMap ? -3 : 0, { animate: false });
        }
    }, [activeWorld, map, isMiniMap, participants, triggerCenterPosition]);

    // Manual Zoom Control for MiniMap
    useEffect(() => {
        if (isMiniMap && minimapZoomLevel !== undefined) {
            map.setZoom(minimapZoomLevel);
        }
    }, [isMiniMap, minimapZoomLevel, map]);

    // Recenter (Home) logic
    useEffect(() => {
        if (minimapRecenterTrigger && activeWorld) {
            const world = activeWorld;
            // Recenter on target if exists, else on origin
            if (guessResult?.target) {
                const { target } = guessResult;
                map.flyTo([-(world.origineY + target.y * world.mapHeight + world.mapHeight / 2), world.origineX + target.x * world.mapWidth + world.mapWidth / 2], -2);
            } else {
                // Correct center: absolute middle of the world image
                map.flyTo([-world.totalHeight / 2, world.totalWidth / 2], -3);
            }
        }
    }, [minimapRecenterTrigger, map, activeWorld, guessResult]);

    useEffect(() => {
        if (!isMiniMap || !activeWorld || !map) return;
        
        const world = activeWorld;
        const target = guessResult?.target;
        if (!target) return;

        // Clé unique pour n'ajuster la vue qu'une seule fois par round (évite le clignotement noir répétitif).
        // `resultRecenterTrigger` force un nouveau cadrage quand le joueur clique « Recentrer ».
        const guessKey = guessResult?.guess
            ? `${guessResult.guess.x},${guessResult.guess.y},${Math.round(Number(guessResult.guess.distance) || 0)}`
            : 'none';
        const participantsKey = (participants || [])
            .map((p: any) => (p.lastGuess && !p.lastGuess.hidden ? `${p.lastGuess.x},${p.lastGuess.y}` : '-'))
            .join('|');
        const fitKey = `${target.worldMap || world.id}_${target.x}_${target.y}_${guessKey}_${participantsKey}_${resultRecenterTrigger || 0}`;
        if (lastFittedKeyRef.current === fitKey) return;
        lastFittedKeyRef.current = fitKey;

        const points: L.LatLng[] = [];
        points.push(L.latLng(-(world.origineY + target.y * world.mapHeight + world.mapHeight / 2), world.origineX + target.x * world.mapWidth + world.mapWidth / 2));

        if (participants && participants.length > 0) {
            participants.forEach((p: any) => {
                if (p.lastGuess && !p.lastGuess.hidden) {
                    points.push(L.latLng(-(world.origineY + p.lastGuess.y * world.mapHeight + world.mapHeight / 2), world.origineX + p.lastGuess.x * world.mapWidth + world.mapWidth / 2));
                }
            });
        } else if (guessResult?.guess) {
            points.push(L.latLng(-(world.origineY + guessResult.guess.y * world.mapHeight + world.mapHeight / 2), world.origineX + guessResult.guess.x * world.mapWidth + world.mapWidth / 2));
        }

        if (points.length >= 2) {
            const bounds = L.latLngBounds(points);
            // #182 fix: centrer d'abord sur la cible pour pré-charger les tiles,
            // puis ajuster la vue. Sans ça, un fitBounds sur grande distance
            // dézoome trop → fond noir car tiles non chargées.
            const targetLatLng = L.latLng(-(world.origineY + target.y * world.mapHeight + world.mapHeight / 2), world.origineX + target.x * world.mapWidth + world.mapWidth / 2);
            map.setView(targetLatLng, -2, { animate: false });
            setTimeout(() => {
                if (isMiniMap) {
                    // Cadrage réel des DEUX points : on calcule le zoom nécessaire et on
                    // le borne au [minZoom, maxZoom] de la carte, sans jamais forcer un
                    // zoom plancher arbitraire qui coupait un des points (ex. 79 maps).
                    // Si même `minZoom` ne suffit pas, le canvas dessine une flèche en
                    // bord de carte vers le point sorti du cadre.
                    const size = map.getSize();
                    const pad = Math.max(24, Math.min(52, Math.floor(Math.min(size.x, size.y) * 0.14)));
                    const desiredZoom = map.getBoundsZoom(bounds, false, L.point(pad, pad));
                    const minZoom = map.getMinZoom();
                    const maxZoom = Math.min(map.getMaxZoom(), -1);
                    const zoom = Math.min(maxZoom, Math.max(minZoom, desiredZoom));
                    map.setView(bounds.getCenter(), zoom, { animate: false });
                } else {
                    map.flyToBounds(bounds, { padding: [100, 100], duration: 1.2, easeLinearity: 0.25, maxZoom: -1 });
                }
            }, 80);
        } else if (points.length === 1) {
            // Seul point (pas de guess) : centrer sur la cible avec zoom fixe
            setTimeout(() => {
                map.setView(points[0], -2, { animate: false });
            }, 50);
        }
    }, [guessResult, isMiniMap, map, activeWorld, participants, resultRecenterTrigger]);

    return null;
}

// Tooltip + click interactions (throttled)
// -------------------------------------------------------------------------------------
function MapInteractionHandler({ activeWorld, mapsByCoords, subAreasById, dungeonsByMapId, setSelectedPosition, isMiniMap, isSpectator, hideUI, interactive = true, autoCopyTravel = false, isOverlay = false, onHoverMap, activeCircuit, onOpenZoneDetails }: any) {
    const map = useMap();
    const lastTooltipTime = useRef(0);

    useMapEvents(!interactive ? {} : {
        dblclick: (e) => {
            if (isSpectator || hideUI) return; 
            const world = activeWorld;
            if (!world) return;
            const mapX = e.latlng.lng;
            const mapY = -e.latlng.lat;
            const gameX0 = Math.floor((mapX - world.origineX) / world.mapWidth);
            const gameY0 = Math.floor((mapY - world.origineY) / world.mapHeight);

            const exactMap = mapsByCoords?.get(`${gameX0},${gameY0}`);
            const subArea = exactMap?.subAreaId ? subAreasById?.get(exactMap.subAreaId) : null;
            if (exactMap && subArea && onOpenZoneDetails) {
                onOpenZoneDetails({
                    x: gameX0,
                    y: gameY0,
                    mapId: exactMap.id,
                    subAreaId: exactMap.subAreaId
                });
            }
        },
        mousemove: (e) => {
            if (!activeWorld) return; 

            const now = performance.now();
            if (now - lastTooltipTime.current < TOOLTIP_THROTTLE_MS) {
                return;
            }
            lastTooltipTime.current = now;

            const world = activeWorld;
            const mapX = e.latlng.lng;
            const mapY = -e.latlng.lat;
            const gameX0 = Math.floor((mapX - world.origineX) / world.mapWidth);
            const gameY0 = Math.floor((mapY - world.origineY) / world.mapHeight);

            const mapData = isMiniMap
                ? findNearestMap(mapsByCoords, gameX0, gameY0, 2).foundMap
                : mapsByCoords?.get(`${gameX0},${gameY0}`);
            const subArea = mapData?.subAreaId ? subAreasById?.get(mapData.subAreaId) : null;
            const isValid = !!mapData && !!subArea;

            // Dispatch specifically for HUD if callback exists
            if (onHoverMap) {
                onHoverMap(isValid ? { x: gameX0, y: gameY0, found: true } : null);
            }

            if (!isValid) return;
        },
        mouseout: () => {
            if (onHoverMap) onHoverMap(null);
        },
        click: (e) => {
            if (isSpectator || hideUI) return; 

            const world = activeWorld;
            if (!world) return;
            const mapX = e.latlng.lng;
            const mapY = -e.latlng.lat;
            const gameX0 = Math.floor((mapX - world.origineX) / world.mapWidth);
            const gameY0 = Math.floor((mapY - world.origineY) / world.mapHeight);

            // ── En mode MiniMap (Geoguesser) : snap court (rayon 3) ──
            if (isMiniMap) {
                const { foundMap, gx: gameX, gy: gameY } = findNearestMap(mapsByCoords, gameX0, gameY0, 3);
                if (!foundMap) {
                    toast.error("Position hors carte — Veuillez viser une zone valide du monde !", {
                        id: "geoguesser-void-click",
                        duration: 2000,
                        icon: <Flag className="w-4 h-4 text-danger" />
                    });
                    return;
                }
                if (setSelectedPosition) {
                    setSelectedPosition({ x: gameX, y: gameY, displayX: gameX, displayY: gameY, mapId: foundMap.id });
                }
                return;
            }

            // ── En mode Exploration normale : AUCUN clic hors zone identifiée ! ──
            const exactMap = mapsByCoords?.get(`${gameX0},${gameY0}`);
            const subArea = exactMap?.subAreaId ? subAreasById?.get(exactMap.subAreaId) : null;
            const isIdentifiedZone = !!exactMap && !!subArea;

            if (!isIdentifiedZone) {
                // Clic sur l'océan ou zone vide non identifiée : on ferme la sélection si ouverte
                if (setSelectedPosition) {
                    setSelectedPosition(null);
                }
                return;
            }

            // ── Fixer la case pour analyse HD et Zaap dans le bandeau ──
            if (setSelectedPosition) {
                setSelectedPosition({
                    x: gameX0,
                    y: gameY0,
                    displayX: gameX0,
                    displayY: gameY0,
                    mapId: exactMap.id,
                    subAreaId: exactMap.subAreaId
                });
            }

            // ── Copie de la commande /travel si activée ──
            if (activeCircuit || autoCopyTravel) {
                const command = `/travel ${gameX0} ${gameY0}`;
                navigator.clipboard.writeText(command)
                    .then(() => {
                        if (isOverlay) {
                            toast.success(`${command}`, {
                                duration: 1200,
                                position: 'bottom-right',
                                className: 'text-xs !py-2 !px-3 !min-h-0',
                                description: undefined,
                            });
                        } else {
                            toast.success(`${command} copié !`, {
                                duration: 1500
                            });
                        }
                    })
                    .catch(() => {
                        toast.error("Échec de la copie au presse-papier.");
                    });
            }
        }
    });

    return null;
}

function ExternalController({ triggerCenterPosition, activeWorld, minimapRecenterTrigger, interactive, initialZoom }: any) {
    const map = useMap();
    const prevTrigger = useRef(minimapRecenterTrigger);

    /**
     * Cadre la carte sur une cible : **même zoom que le montage** (`initialZoom`,
     * sinon le zoom de cadrage de zone) et **aucune animation** quand la carte y
     * est déjà. Sans cela, une bascule de monde chargeait les tuiles deux fois
     * (montage à un zoom, vol à un autre) avec un saut visible au milieu.
     */
    const frameOn = useCallback((x: number, y: number) => {
        if (!activeWorld) return;
        const px = activeWorld.origineX + x * activeWorld.mapWidth + activeWorld.mapWidth / 2;
        const py = activeWorld.origineY + y * activeWorld.mapHeight + activeWorld.mapHeight / 2;
        const zoom = initialZoom !== undefined ? initialZoom : ZONE_FOCUS_ZOOM;

        if (interactive === false) {
            // Mode photo/rendu : setView immédiat sans animation
            map.setView([-py, px], zoom, { animate: false });
            return;
        }
        // Déjà cadré (montage sur la cible) : rien à animer, rien à recharger.
        if (map.getZoom() === zoom && map.getCenter().equals(L.latLng(-py, px), 0.5)) return;
        map.flyTo([-py, px], zoom, { duration: 0.5 });
    }, [activeWorld, initialZoom, interactive, map]);

    useEffect(() => {
        if (!triggerCenterPosition) return;
        frameOn(triggerCenterPosition.x, triggerCenterPosition.y);
    }, [triggerCenterPosition, frameOn]);

    useEffect(() => {
        if (minimapRecenterTrigger !== undefined && minimapRecenterTrigger !== prevTrigger.current) {
            const diff = minimapRecenterTrigger - (prevTrigger.current || 0);
            prevTrigger.current = minimapRecenterTrigger;
            
            if (activeWorld) {
                if (Math.abs(diff) > 500) {
                    // It's a zoom command
                    if (diff > 0) {
                        map.setZoom(Math.min(map.getZoom() + 1, map.getMaxZoom()), { animate: true });
                    } else {
                        map.setZoom(Math.max(map.getZoom() - 1, map.getMinZoom()), { animate: true });
                    }
                } else if (triggerCenterPosition) {
                    // Recenter command
                    frameOn(triggerCenterPosition.x, triggerCenterPosition.y);
                }
            }
        }
    }, [minimapRecenterTrigger, map, frameOn]);

    return null;
}

function ZoomControls() {
    const map = useMap();
    
    return (
        <div className="absolute bottom-6 right-6 z-[1000] flex flex-col gap-2">
            <button 
                type="button"
                onClick={(e) => {
                    e.stopPropagation();
                    map.setZoom(Math.min(map.getZoom() + 1, map.getMaxZoom()), { animate: true });
                }}
                aria-label="Zoomer (x2)"
                className="da-map-icon-btn pointer-events-auto"
                title="Zoomer (x2)"
            >
                <Plus size={18} className="transition-transform" aria-hidden="true" />
            </button>
            <button 
                type="button"
                onClick={(e) => {
                    e.stopPropagation();
                    map.setZoom(Math.max(map.getZoom() - 1, map.getMinZoom()), { animate: true });
                }}
                aria-label="Dézoomer (/2)"
                className="da-map-icon-btn pointer-events-auto"
                title="Dézoomer (/2)"
            >
                <Minus size={18} className="transition-transform" aria-hidden="true" />
            </button>
        </div>
    );
}

// -------------------------------------------------------------------------------------
// Main Component
// -------------------------------------------------------------------------------------
interface LeafletMapCoreProps {
    activeWorld: any | null;
    selectedWorldId: number;
    activeMaps: any[];
    mapsByCoords: Map<string, any>;
    subAreasById: Map<number, any>;
    dungeonsByMapId: Map<number, any[]>;
    groupedDungeons: any[];
    showDebugGrid: boolean;
    selectedPosition: any;
    setSelectedPosition: (pos: any) => void;
    setSelectedDungeon: (dungeons: any[] | null) => void;
    triggerCenterPosition?: { x: number, y: number } | null;
    triggerWorldId?: number;
    isMiniMap?: boolean;
    guessResult?: { target: any, guess: any } | null;
    mapsBySubAreaId?: Map<number, any[]>;
    minimapZoomLevel?: number;
    minimapRecenterTrigger?: number;
    participants?: any[];
    currentUserId?: string;
    isSpectator?: boolean;
    hideUI?: boolean;
    interactive?: boolean;
    initialZoom?: number;
    autoCopyTravel?: boolean;
    onHoverMap?: (pos: { x: number, y: number, found: boolean } | null) => void;
    zoneHighlight?: boolean;
    /** Cible + tracés du devin (mini-jeu) : dessinés uniquement dans l'onglet des jeux. */
    showGameOverlays?: boolean;
    /** Zone encadrée même sans survol (avis sélectionné dans le panneau latéral). */
    pinnedSubareaId?: number | null;
    /** Cible (avis) dessinée au centre de sa zone, clignotante. */
    highlightMarker?: { gameX: number; gameY: number; iconUrl?: string | null; worldId?: number | null } | null;
    minZoom?: number;
    zaaps?: any[];
    showZaaps?: boolean;
    selectedHarvestResources?: any[];
    activeCircuit?: any;
    completedHarvestSteps?: Set<number>;
    onToggleHarvestStep?: (stepIdx: number) => void;
    showPassages?: boolean;
    onOpenZoneDetails?: (pos?: { x: number; y: number; mapId?: number; subAreaId?: number }) => void;
    isOverlay?: boolean;
    /**
     * Noms de zones dont le libellé (nom + niveau) ne doit PAS être dessiné —
     * liste tenue à la main depuis God (`/game-data/hidden-map-zones.json`).
     */
    hiddenZoneLabels?: string[];
}
export default function LeafletMapCore(props: LeafletMapCoreProps) {
    // Note : le survol met à jour le HUD via DOM direct (pas de setState ici —
    // un état à 10 Hz re-rendait tous les marqueurs donjons à chaque mousemove).

    const {
        activeWorld, selectedWorldId, activeMaps, mapsByCoords, subAreasById,
        dungeonsByMapId, groupedDungeons, showDebugGrid, selectedPosition,
        mapsBySubAreaId, setSelectedPosition, setSelectedDungeon, triggerCenterPosition,
        triggerWorldId, isMiniMap, guessResult, minimapZoomLevel, minimapRecenterTrigger,
         participants, currentUserId, isSpectator, hideUI, interactive = true, 
        autoCopyTravel = false, initialZoom: initialZoomProp, zoneHighlight, showGameOverlays = false,
        pinnedSubareaId = null, highlightMarker = null,
        zaaps, showZaaps, selectedHarvestResources, activeCircuit, completedHarvestSteps, onToggleHarvestStep,
        showPassages = false, onOpenZoneDetails, isOverlay = false, hiddenZoneLabels = []
    } = props;

    const [resultRecenterTrigger, setResultRecenterTrigger] = useState(0);

    if (!activeWorld) return null;

    // Coordonnées du monde **telles quelles** : le fond de carte est pavé de tuiles
    // de `WORLDMAP_TILE_SIZE` (250 px) et une banque couvre exactement
    // `totalWidth x totalHeight` (mesuré sur les fichiers servis : monde 1 = 40x32,
    // 32x26, 24x20, 16x13, 8x7 en 1 / 0,8 / 0,6 / 0,4 / 0,2). Le facteur x1.024
    // appliqué autrefois au Monde des Douze (« tuiles affichées en 256 px ») étirait
    // la carte de 2,4 % par rapport à l'espace des coordonnées, donc TOUT ce qui est
    // placé par coordonnées dérivait (marqueurs, tracés de zone, encarts) — et depuis
    // que les tuiles sont lues à leur taille réelle, la grille de demandes devenait
    // 41x33 : une colonne fantôme décalait chaque rangée d'une tuile. Le monde 1 suit
    // désormais la même règle que les 35 autres (cf. `WORLDMAP_TILE_SIZE`).
    if (typeof window !== 'undefined') {
        (window as any)._activeWorld_for_crs = activeWorld;
    }

    // Dimension des tuiles du monde en cours pour combler parfaitement les trous
    const tileSize = WORLDMAP_TILE_SIZE;

    // Calculate initial center: quest target if exists, else world center
    const initialCenter = useMemo(() => {
        if (triggerCenterPosition && activeWorld) {
            const lat = -(activeWorld.origineY + triggerCenterPosition.y * activeWorld.mapHeight + activeWorld.mapHeight / 2);
            const lng = activeWorld.origineX + triggerCenterPosition.x * activeWorld.mapWidth + activeWorld.mapWidth / 2;
            return [lat, lng] as [number, number];
        }
        return [-activeWorld.totalHeight / 2, activeWorld.totalWidth / 2] as [number, number];
    }, [triggerCenterPosition, activeWorld]);

    const initialZoom = useMemo(() => {
        if (initialZoomProp !== undefined) return initialZoomProp;
        // Une cible est cadrée (avis, quête) : on monte DIRECTEMENT au zoom de vol
        // (`ExternalController` utilise le même) — deux zooms différents pour la
        // même bascule = deux chargements de tuiles, donc la transition qui rame.
        if (triggerCenterPosition) return ZONE_FOCUS_ZOOM;
        return isMiniMap ? -3 : 0;
    }, [triggerCenterPosition, isMiniMap, initialZoomProp]);

    const isOverHudRef = useRef(false);
    const mouseoutTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    return (
        <div
            data-da="wakfu"
            data-block="emeraude"
            className={cn("da-portal da-map-root map-core-wrapper relative h-full w-full", isMiniMap && "cursor-crosshair")}
        >
            {/* L'UI de la zone survolée / fixée est mise à jour manuellement pour des raisons de perfs absolues sans re-render */}
            {/* Grand bandeau HD centré en bas : aperçu tuile HD + Zaap proche + infos + Analyser */}
            {!isMiniMap && !hideUI && !isOverlay && (
                <div 
                    id="sigil-map-hover-hud"
                    style={{ display: 'none' }}
                    onMouseEnter={(e) => {
                        e.stopPropagation();
                        isOverHudRef.current = true;
                        if (mouseoutTimerRef.current) {
                            clearTimeout(mouseoutTimerRef.current);
                            mouseoutTimerRef.current = null;
                        }
                    }}
                    onMouseMove={(e) => {
                        e.stopPropagation();
                        isOverHudRef.current = true;
                        if (mouseoutTimerRef.current) {
                            clearTimeout(mouseoutTimerRef.current);
                            mouseoutTimerRef.current = null;
                        }
                    }}
                    onMouseLeave={() => {
                        isOverHudRef.current = false;
                        if (!selectedPosition) {
                            const hud = document.getElementById('sigil-map-hover-hud');
                            if (hud) hud.style.display = 'none';
                        }
                    }}
                    className="da-map-panel pointer-events-auto absolute bottom-5 left-1/2 z-[1000] flex max-w-[96vw] -translate-x-1/2 items-center gap-2.5 p-2.5"
                >
                    {/* 1. Aperçu HD de la tuile survolée (clic = Analyser) */}
                    <div
                        className="relative h-24 w-36 shrink-0 cursor-pointer overflow-hidden rounded-lg border border-border/10 bg-background/60 hover:border-border/25 sm:h-28 sm:w-44"
                        title="Cliquer pour analyser cette tuile"
                        onClick={() => {
                            const btn = document.getElementById('sigil-map-hover-analyze-btn') as HTMLButtonElement | null;
                            if (btn) btn.click();
                        }}
                    >
                        <img
                            id="sigil-map-hover-img"
                            alt="Aperçu HD"
                            className="h-full w-full object-cover"
                            onError={(e) => {
                                (e.target as HTMLImageElement).src = '/assets/dofus/map-layers/icon-dungeon-bright.png';
                            }}
                        />
                        <span className="absolute bottom-1 left-1 rounded bg-background/70 px-1.5 py-0.5 text-[10px] font-medium text-foreground/70">
                            Aperçu HD
                        </span>
                    </div>

                    <div className="h-8 w-px shrink-0 bg-surface/10" />

                    {/* 2. Une seule rangée : zone, monde, coordonnées, case fixée, Zaap */}
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <span id="sigil-map-hover-zone" className="max-w-[220px] truncate text-sm font-semibold text-foreground" />
                        <span className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-border/10 bg-surface/5 px-2 text-[11px] font-medium text-foreground/60">
                            <Compass size={11} className="shrink-0 opacity-70" />
                            <span id="sigil-map-hover-world" />
                        </span>
                        <span className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-border/10 bg-surface/5 px-2 text-[11px] font-medium text-foreground/60">
                            <Rocket size={11} className="shrink-0 opacity-70" />
                            <span id="sigil-map-hover-coords" className="font-mono text-foreground/90" />
                        </span>
                        <span
                            id="sigil-map-hover-pinned-badge"
                            style={{ display: 'none' }}
                            className="h-7 shrink-0 items-center gap-1 rounded-md border border-border/15 bg-surface/10 px-2 text-[11px] font-medium text-foreground/80"
                        >
                            <Pin size={11} className="shrink-0" />
                            Case fixée
                        </span>
                        <div id="sigil-map-hover-zaap-container" className="flex shrink-0 items-center gap-1.5">
                            <span className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border/10 bg-surface/5 px-2 text-[11px] font-medium text-foreground/60">
                                <img src="/assets/dofus/map-layers/icon-zaap-bright.png" alt="Zaap" className="h-3.5 w-3.5 shrink-0 object-contain" />
                                <span className="text-foreground/45">Zaap</span>
                                <span id="sigil-map-hover-zaap-name" className="max-w-[160px] truncate text-foreground/90" />
                                <span id="sigil-map-hover-zaap-dist" className="text-foreground/45" />
                            </span>
                            <button
                                id="sigil-map-hover-zaap-btn"
                                type="button"
                                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-border/10 bg-surface/5 px-2 text-[11px] font-medium text-foreground/70 transition-colors hover:bg-surface/10 hover:text-foreground cursor-pointer"
                                title="Copier la commande /travel vers ce Zaap"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    const btn = e.currentTarget as HTMLButtonElement;
                                    const zx = btn.dataset.zaapX;
                                    const zy = btn.dataset.zaapY;
                                    if (zx && zy) {
                                        const cmd = `/travel ${zx} ${zy}`;
                                        navigator.clipboard.writeText(cmd);
                                        toast.success(`${cmd} copié !`);
                                    }
                                }}
                            >
                                <Copy size={11} />
                                /travel
                            </button>
                        </div>
                    </div>

                    <div className="h-8 w-px shrink-0 bg-surface/10" />

                    {/* 3. Action primaire : la seule couleur de l'encart */}
                    <button
                        id="sigil-map-hover-analyze-btn"
                        type="button"
                        className="da-map-cta shrink-0"
                        data-variant="amber"
                        title="Analyser les détails de la zone"
                        onClick={(e) => {
                            e.stopPropagation();
                            const btn = e.currentTarget as HTMLButtonElement;
                            const x = Number(btn.dataset.x);
                            const y = Number(btn.dataset.y);
                            const mapId = Number(btn.dataset.mapId);
                            const subAreaId = Number(btn.dataset.subAreaId);
                            if (onOpenZoneDetails) {
                                onOpenZoneDetails({ x, y, mapId, subAreaId });
                            }
                        }}
                    >
                        <Layers size={14} />
                        Analyser
                    </button>

                    {/* 4. Fermer / détacher la case fixée */}
                    <button
                        id="sigil-map-hover-close-btn"
                        type="button"
                        style={{ display: 'none' }}
                        title="Déverrouiller la case (ou appuyer sur Échap)"
                        aria-label="Déverrouiller la case (ou appuyer sur Échap)"
                        className="da-map-icon-btn ml-0.5"
                        onClick={(e) => {
                            e.stopPropagation();
                            if (setSelectedPosition) setSelectedPosition(null);
                            const hud = document.getElementById('sigil-map-hover-hud');
                            if (hud) hud.style.display = 'none';
                        }}
                    >
                        <X size={14} />
                    </button>
                </div>
            )}

            {/* Composant discret en mode Overlay : position en temps réel + nom de zone */}
            {!isMiniMap && !hideUI && isOverlay && (
                <div
                    id="sigil-overlay-hover-hud"
                    style={{ display: 'none' }}
                    className="da-map-panel pointer-events-none absolute bottom-3 left-1/2 z-[1000] flex -translate-x-1/2 items-center gap-2 px-3 py-1 select-none transition-all duration-150 animate-in fade-in zoom-in-95"
                >
                    <span id="sigil-overlay-hover-pin" style={{ display: 'none' }} className="text-warning">
                        <Pin size={11} aria-hidden="true" />
                    </span>
                    <span id="sigil-overlay-hover-coords" className="font-mono font-bold text-xs text-success tracking-tight">
                        [0, 0]
                    </span>
                    <span className="text-foreground/30 text-[10px]">•</span>
                    <span id="sigil-overlay-hover-zone" className="text-xs font-semibold text-foreground/90 truncate max-w-[240px]">
                        Zone
                    </span>
                </div>
            )}
            <style>{`
                /* ── Tuiles : taille exacte du monde, sans surcouche GPU ──
                   Pas de will-change / backface-visibility ici : sur Chromium
                   (et Opera GX en particulier) ces propriétés forcent chaque tuile et
                   tout le conteneur sur des layers GPU dédiés. La carte complète
                   (~10k x 8k px) dépasse les budgets textures → tuiles qui disparaissent
                   (flash noir) et navbar qui clignote pendant le compositing.
                   Fond uni teinte océan (merge dézoom + Opera GX) : simple
                   background-color, zéro coût GPU, les tuiles en chargement/erreur
                   héritent de la teinte au lieu du noir. */
                .leaflet-tile {
                    width: ${tileSize}px !important;
                    height: ${tileSize}px !important;
                    background: ${MAP_OCEAN_TONE};
                    image-rendering: auto;
                    /* Supprime les bordures noires/vides entre les images */
                    outline: none !important;
                    border: none !important;
                    box-shadow: none !important;
                }
                .leaflet-container {
                    background: ${MAP_OCEAN_TONE} !important;
                }
                .leaflet-tooltip-left::before, .leaflet-tooltip-right::before { display: none; }
                .dungeon-icon-marker { background: none; border: none; }
                .sigil-grid-canvas { pointer-events: none; }
                /* ── Vue HD des maps (POC monde 38) : recadrage au centre de la cellule ── */
                .sigil-hd-map.leaflet-image-layer {
                    object-fit: cover;
                    object-position: center;
                    border: none !important;
                    image-rendering: auto;
                }
            `}</style>

            <MapContainer
                key={`${selectedWorldId}-${isMiniMap}`}
                crs={sigilCRS}
                center={initialCenter}
                zoom={initialZoom}
                style={{ height: '100%', width: '100%', outline: 'none' }}
                zoomControl={false}
                attributionControl={false}
                minZoom={isMiniMap ? -6 : Math.max(selectedWorldId !== 1 ? -3 : -4, -(activeWorld.zoom?.length || 1) - 1)}
                maxZoom={3}
                maxBoundsViscosity={1.0}
                // Zoom discret (1) : les tuiles n'existent qu'aux échelles natives
                // (1, 0.8, 0.6…). Un zoomSnap fractionnaire (0.1) force un scaling CSS
                // continu des tuiles via le GPU → flou + clignotement sur Chromium/Opera GX.
                zoomSnap={1}
                zoomDelta={1}
                zoomAnimation={true}
                fadeAnimation={true}
                markerZoomAnimation={true}
                preferCanvas={true}
                dragging={interactive}
                touchZoom={interactive}
                doubleClickZoom={false}
                scrollWheelZoom={interactive}
                boxZoom={interactive}
                keyboard={interactive}
            >
                <MapViewHandler
                    isMiniMap={isMiniMap}
                    guessResult={guessResult}
                    activeWorld={activeWorld}
                    minimapZoomLevel={minimapZoomLevel}
                    minimapRecenterTrigger={minimapRecenterTrigger}
                    resultRecenterTrigger={resultRecenterTrigger}
                    participants={participants}
                    triggerCenterPosition={triggerCenterPosition}
                />
                {/* 1. Tuiles officielles continues & multi-résolution */}
                <SigilTilesLayer activeWorld={activeWorld} selectedWorldId={selectedWorldId} />

                {/* 2. Grille DofusDB canvas (contour par position), contrôlée par showDebugGrid */}
                <MapGridOverlay
                    activeWorld={activeWorld}
                    mapsByCoords={mapsByCoords}
                    mapsBySubAreaId={mapsBySubAreaId}
                    subAreasById={subAreasById}
                    showDebugGrid={showDebugGrid}
                    zoneHighlight={zoneHighlight}
                    showGameOverlays={showGameOverlays}
                    pinnedSubareaId={pinnedSubareaId}
                    highlightMarker={highlightMarker}
                    isMiniMap={isMiniMap}
                    guessResult={guessResult}
                    selectedPosition={selectedPosition}
                    setSelectedPosition={setSelectedPosition}
                    participants={participants}
                    currentUserId={currentUserId}
                    hiddenZoneLabels={hiddenZoneLabels}
                    zaaps={zaaps}
                    onOpenZoneDetails={onOpenZoneDetails}
                    isOverHudRef={isOverHudRef}
                    mouseoutTimerRef={mouseoutTimerRef}
                />

                {/* 4. Interactions */}
                <MapInteractionHandler
                    activeWorld={activeWorld}
                    selectedWorldId={selectedWorldId}
                    mapsByCoords={mapsByCoords}
                    subAreasById={subAreasById}
                    dungeonsByMapId={dungeonsByMapId}
                    setSelectedPosition={setSelectedPosition}
                    isMiniMap={isMiniMap}
                    isSpectator={isSpectator}
                    hideUI={hideUI}
                    interactive={interactive}
                    autoCopyTravel={autoCopyTravel}
                    isOverlay={isOverlay}
                    activeCircuit={activeCircuit}
                    onOpenZoneDetails={onOpenZoneDetails}
                />

                {/* 5. GPS Narrative Pulse (Highlight for quests) */}
                <MapNarrativeGPS 
                    activeWorld={activeWorld} 
                    triggerCoords={triggerCenterPosition} 
                    triggerWorldId={triggerWorldId}
                    currentWorldId={selectedWorldId}
                />

                {/* 5bis. Zaaps & GPS Récolte Opti-Farm */}
                {!isMiniMap && (
                    <HarvestRouteOverlay
                        activeWorld={activeWorld}
                        zaaps={zaaps}
                        showZaaps={showZaaps}
                        selectedResources={selectedHarvestResources}
                        activeCircuit={activeCircuit}
                        completedStepIndices={completedHarvestSteps}
                        onToggleStepCompleted={onToggleHarvestStep}
                        mapsByCoords={mapsByCoords}
                        isOverlay={isOverlay}
                    />
                )}

                {/* 5ter. Passages Secrets, Souterrains & Raccourcis */}
                {!isMiniMap && (
                    <SecretPassagesOverlay
                        activeWorld={activeWorld}
                        showPassages={showPassages}
                        zaaps={zaaps}
                        showZaaps={showZaaps}
                        isOverlay={isOverlay}
                    />
                )}

                {/* 5. Highlight overlay (click selection) */}

                {/* 6. Dungeon markers (Uniquement si pas mini-map) */}
                {!isMiniMap && groupedDungeons && groupedDungeons.map((group: any) => {
                    const px = activeWorld.origineX + group.mapNode.x * activeWorld.mapWidth + activeWorld.mapWidth / 2;
                    const py = activeWorld.origineY + group.mapNode.y * activeWorld.mapHeight + activeWorld.mapHeight / 2;
                    const logicalCount = Array.isArray(group.groups) && group.groups.length > 0
                        ? group.groups.length
                        : group.dungeons.length;
                    const dCount = Math.max(1, logicalCount);

                    const isOcre = !!(group as any).isOcreQuest;

                    return (
                        <Marker
                            key={`d-${group.key ?? group.mapId}`}
                            position={[-py, px]}
                            icon={getDungeonIcon(isOcre, dCount)}
                            interactive={interactive}
                            {...(interactive ? { eventHandlers: { click: (e: any) => { e.originalEvent.stopPropagation(); setSelectedDungeon((group.dungeons as any[]).map((d: any) => ({ ...d, __isOcreQuest: isOcre }))); } } } : {})}
                        >
                            {interactive && (
                                <Tooltip direction="top" offset={[0, -10]} opacity={1} className="da-map-leaflet-tooltip">
                                    <div className="text-warning font-bold text-xs">
                                        {logicalCount > 1
                                            ? `${logicalCount} Donjons`
                                            : (() => {
                                                const single = Array.isArray(group.groups) && group.groups.length === 1
                                                    ? group.groups[0]?.baseName
                                                    : null;
                                                if (single) return single;
                                                return typeof group.dungeons[0].name === 'string'
                                                    ? group.dungeons[0].name
                                                    : group.dungeons[0].name?.fr || 'Donjon';
                                            })()}
                                    </div>
                                </Tooltip>
                            )}
                        </Marker>
                    );
                })}

                <ExternalController 
                    triggerCenterPosition={triggerCenterPosition} 
                    activeWorld={activeWorld} 
                    minimapRecenterTrigger={minimapRecenterTrigger} 
                    interactive={interactive}
                    initialZoom={initialZoom}
                />
                
                {/* 7. Contrôles de zoom premium — masqués en overlay */}
                {interactive && !isMiniMap && !isOverlay && <ZoomControls />}
            </MapContainer>

            {/* Écran de résultat explorable : bouton « Recentrer » au-dessus de la carte.
                Affiché uniquement quand la carte de résultat est interactive (pan/zoom).
                Ne concerne jamais la mini-carte de jeu en cours. */}
            {isMiniMap && interactive && showGameOverlays && guessResult?.target && (
                <button
                    type="button"
                    onClick={() => setResultRecenterTrigger((value) => value + 1)}
                    className="da-map-cta absolute right-3 top-3 z-[1000] min-h-[44px]"
                    title="Recentrer la carte sur la solution et ton choix"
                    aria-label="Recentrer la carte sur la solution et le choix"
                >
                    <Compass size={14} aria-hidden="true" />
                    Recentrer
                </button>
            )}
        </div>
    );
}
