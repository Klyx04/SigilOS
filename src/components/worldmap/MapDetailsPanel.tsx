'use client';

import React, { useState, useRef, useMemo } from 'react';
import { motion, AnimatePresence, useDragControls } from 'framer-motion';
import { Maximize2, Minimize2, MapPin, RefreshCw, Swords, Plus, Minus, Layers, Compass, Copy } from 'lucide-react';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import { MapOverlayCloseButton } from './map-overlay-panel';

interface MapDetailsPanelProps {
    position: { x: number; y: number; displayX: number; displayY: number; mapId?: number };
    allLayers?: any[];
    subAreaName?: string;
    guildId: string;
    zaaps?: any[];
    onClose: () => void;
    onOpenZoneDetails?: () => void;
    onSelectMap?: (map: any) => void;
}

export default function MapDetailsPanel({ 
    position, 
    allLayers = [], 
    subAreaName, 
    guildId, 
    zaaps = [],
    onClose, 
    onOpenZoneDetails,
    onSelectMap
}: MapDetailsPanelProps) {
    const [isMaximized, setIsMaximized] = useState(false);
    const [zoom, setZoom] = useState(1);
    const [pan, setPan] = useState({ x: 0, y: 0 });
    const containerRef = useRef<HTMLDivElement>(null);
    const dragControls = useDragControls();

    // ── Smart GPS Zaap : calcul du Zaap le plus proche ──
    const nearestZaap = useMemo(() => {
        if (!zaaps || zaaps.length === 0 || !position) return null;
        let closest: any = null;
        let minDist = Infinity;
        for (const z of zaaps) {
            const dist = Math.abs(z.x - position.x) + Math.abs(z.y - position.y);
            if (dist < minDist) {
                minDist = dist;
                closest = { ...z, dist };
            }
        }
        return closest;
    }, [zaaps, position]);



    // HD Map URL
    const hdMapUrl = position.mapId ? `/game-data/hd_maps/${position.mapId}.webp` : null;

    const handleZoomIn = () => setZoom(prev => Math.min(prev + 0.5, 4));
    const handleZoomOut = () => {
        setZoom(prev => {
            const next = Math.max(prev - 0.5, 1);
            if (next === 1) setPan({ x: 0, y: 0 });
            return next;
        });
    };
    const handleReset = () => {
        setZoom(1);
        setPan({ x: 0, y: 0 });
    };

    const handleWheel = (e: React.WheelEvent) => {
        if (e.deltaY < 0) handleZoomIn();
        else handleZoomOut();
    };

    return (
        <AnimatePresence>
            {/* Backdrop for maximized mode */}
            {isMaximized && (
                <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    onClick={onClose}
                    aria-hidden="true"
                    className="da-map-scrim fixed inset-0 z-[4999]"
                />
            )}

            <motion.div
                data-da="wakfu"
                data-block="emeraude"
                initial={{ 
                    opacity: 0, 
                    scale: 0.9, 
                    x: isMaximized ? '-50%' : 20, 
                    y: isMaximized ? '-50%' : 0,
                    left: isMaximized ? '50%' : 'auto',
                    right: isMaximized ? 'auto' : '2rem',
                    top: isMaximized ? '50%' : 'auto',
                    bottom: isMaximized ? 'auto' : '2rem',
                }}
                animate={{
                    opacity: 1,
                    scale: 1,
                    width: isMaximized ? 'min(1400px, 95vw)' : 'min(440px, 95vw)',
                    height: isMaximized ? 'min(900px, 90dvh)' : 'min(500px, calc(100dvh - 100px))',
                    left: isMaximized ? '50%' : 'auto',
                    top: isMaximized ? '50%' : 'auto',
                    x: isMaximized ? '-50%' : 0,
                    y: isMaximized ? '-50%' : 0,
                    right: isMaximized ? 'auto' : '2rem', 
                    bottom: isMaximized ? 'auto' : '2rem',
                    borderRadius: isMaximized ? '10px' : '8px',
                }}
                transition={{
                    type: 'spring',
                    damping: 25,
                    stiffness: 200,
                    mass: 0.8
                }}
                exit={{ opacity: 0, scale: 0.9 }}
                drag
                dragControls={dragControls}
                dragListener={false}
                dragMomentum={false}
                className={cn(
                    "da-portal da-map-panel flex flex-col overflow-hidden",
                    isMaximized ? "fixed z-[5000]" : "absolute z-[1000]"
                )}
            >
                {/* ─── HEADER ─── */}
                <div 
                    onPointerDown={(e) => dragControls.start(e)}
                    className={cn(
                        "da-map-chrome relative z-[100] flex shrink-0 cursor-grab select-none transition-all active:cursor-grabbing",
                        isMaximized ? "items-center gap-6 px-10 py-6" : "flex-col gap-4 p-4"
                    )}
                >
                    <div className="flex items-center justify-between w-full min-w-0 gap-4">
                        <div className="flex items-center gap-3 min-w-0">
                            <div className={cn(
                                "rounded-lg bg-success/10 border border-success/20 flex items-center justify-center text-success  shrink-0 transition-all",
                                isMaximized ? "w-12 h-12" : "w-10 h-10"
                            )}>
                                <MapPin size={isMaximized ? 24 : 20} />
                            </div>
                            <div className="min-w-0 pr-2">
                                <h3 className="text-caption font-bold uppercase tracking-wide text-foreground/30 mb-1 truncate">Renseignement Satellite</h3>
                                <h2 className={cn(
                                    "font-bold text-foreground uppercase  tracking-tighter leading-tight truncate transition-all",
                                    isMaximized ? "text-xl" : "text-sm"
                                )}>
                                    {subAreaName || "Zone Inconnue"}
                                </h2>
                            </div>
                            {isMaximized && (
                                <div className="ml-4 px-3 py-1.5 rounded-xl bg-success/10 border border-success/20 flex items-center gap-2 shrink-0">
                                    <div className="w-1.5 h-1.5 rounded-full bg-success animate-pulse" />
                                    <span className="text-caption font-bold text-success  tracking-wide">
                                        [ {position.x}, {position.y} ]
                                    </span>
                                </div>
                            )}
                        </div>

                        {/* Top-Right Area */}
                        <div className="flex items-center gap-4 shrink-0">


                            {/* Layer Switcher (Visible on the same line ONLY if maximized) */}
                            {isMaximized && allLayers.length > 1 && (
                                <div 
                                    className="flex items-center gap-1.5 p-1.5 rounded-lg bg-background/40 border border-border" 
                                    onPointerDown={(e) => e.stopPropagation()}
                                >
                                    {allLayers.sort((a, b) => (a.altitude || 0) - (b.altitude || 0)).map((layer) => {
                                        const isActive = position.mapId === layer.id;
                                        const label = (layer.altitude ?? 0) === 0 ? "Sol" : (layer.altitude ?? 0) === 1 ? "Air" : `Z${layer.altitude}`;
                                        return (
                                            <button
                                                key={layer.id}
                                                type="button"
                                                aria-pressed={isActive}
                                                onClick={(e) => { e.stopPropagation(); onSelectMap?.(layer); }}
                                                className={cn(
                                                    "flex h-8 cursor-pointer items-center justify-center whitespace-nowrap rounded-lg border px-4 text-[10px] font-bold uppercase transition-all",
                                                    isActive 
                                                        ? 'border-success bg-success text-success-foreground' 
                                                        : 'border-transparent bg-transparent text-foreground/40 hover:bg-surface hover:text-foreground'
                                                )}
                                            >
                                                {label}
                                            </button>
                                        );
                                    })}
                                </div>
                            )}

                            <div className={cn("flex items-center gap-2", isMaximized && "border-l border-border pl-4")}>
                                <button
                                    type="button"
                                    onPointerDown={e => e.stopPropagation()}
                                    onClick={() => {
                                        setIsMaximized(!isMaximized);
                                        handleReset();
                                    }}
                                    aria-label={isMaximized ? "Réduire le panneau" : "Agrandir le panneau"}
                                    title={isMaximized ? "Réduire le panneau" : "Agrandir le panneau"}
                                    className="da-map-icon-btn"
                                >
                                    {isMaximized ? <Minimize2 size={16} aria-hidden="true" /> : <Maximize2 size={16} aria-hidden="true" />}
                                </button>
                                <MapOverlayCloseButton
                                    onPointerDown={e => e.stopPropagation()}
                                    onClose={onClose}
                                    label="Fermer le panneau"
                                    className="border-danger bg-danger text-danger-foreground hover:border-danger hover:bg-danger hover:text-danger-foreground"
                                />
                            </div>
                        </div>
                    </div>

                    {/* Bottom Area: Layer Switcher (small mode) */}
                    {!isMaximized && allLayers.length > 1 && (
                        <div className="flex items-center gap-2 w-full overflow-x-auto no-scrollbar" onPointerDown={e => e.stopPropagation()}>
                            {/* Layer Switcher */}
                            <div className="flex items-center gap-1 p-1 rounded-lg bg-background/40 border border-border overflow-x-auto no-scrollbar">
                                {allLayers.sort((a, b) => (a.altitude || 0) - (b.altitude || 0)).map((layer) => {
                                    const isActive = position.mapId === layer.id;
                                    const label = (layer.altitude ?? 0) === 0 ? "Sol" : (layer.altitude ?? 0) === 1 ? "Air" : `Z${layer.altitude}`;
                                    return (
                                        <button
                                            key={layer.id}
                                            type="button"
                                            aria-pressed={isActive}
                                            onClick={(e) => { e.stopPropagation(); onSelectMap?.(layer); }}
                                            className={cn(
                                                "flex h-7 cursor-pointer items-center justify-center whitespace-nowrap rounded-md border px-3 text-[10px] font-bold uppercase transition-all",
                                                isActive 
                                                    ? 'border-success bg-success text-success-foreground' 
                                                    : 'border-transparent bg-transparent text-foreground/40 hover:bg-surface hover:text-foreground'
                                            )}
                                        >
                                            {label}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    )}
                </div>

                {/* ─── MAP VIEWPORT (THE CONTENT) ─── */}
                <div className="flex-1 relative bg-background overflow-hidden min-h-[300px] z-10">
                        <div
                            className="absolute inset-0 cursor-move"
                            ref={containerRef}
                            onWheel={isMaximized ? handleWheel : undefined}
                        >
                            {hdMapUrl ? (
                                <motion.div
                                    animate={{ scale: zoom, x: pan.x, y: pan.y }}
                                    transition={{ type: 'spring', damping: 25, stiffness: 200 }}
                                    drag={zoom > 1}
                                    onDragEnd={(e, info) => setPan(prev => ({ x: prev.x + info.offset.x, y: prev.y + info.offset.y }))}
                                    className="w-full h-full flex items-center justify-center"
                                >
                                    <img
                                        src={hdMapUrl}
                                        alt="HD Preview"
                                        className={cn(
                                            "max-w-full max-h-full object-contain pointer-events-none transition-all duration-300",
                                            isMaximized && " ring-1 ring-border/5"
                                        )}
                                        onError={(e) => {
                                            (e.currentTarget as HTMLImageElement).style.display = 'none';
                                        }}
                                    />
                                </motion.div>
                            ) : (
                                <div className="w-full h-full flex flex-col items-center justify-center gap-4 opacity-20">
                                    <Swords size={48} className="text-foreground" />
                                    <span className="text-foreground font-bold uppercase text-caption  tracking-wide text-center leading-loose">
                                        Visualisation Satellite<br/>indisponible
                                    </span>
                                </div>
                            )}
                        </div>

                        {/* Gradient shadow for bottom readability */}
                        <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-background to-transparent pointer-events-none z-[20]" />

                        {/* Left Toolbar (Zoom) */}
                        {hdMapUrl && (
                            <div className="absolute left-6 top-1/2 -translate-y-1/2 flex flex-col gap-3 z-[30]">
                                <button 
                                    type="button"
                                    onPointerDown={(e) => e.stopPropagation()}
                                    onClick={(e) => { e.stopPropagation(); handleZoomIn(); }}
                                    aria-label="Zoomer sur la tuile"
                                    title="Zoomer sur la tuile"
                                    className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg border border-border-strong bg-background text-foreground transition-all active:scale-90"
                                >
                                    <Plus size={18} aria-hidden="true" />
                                </button>
                                <button 
                                    type="button"
                                    onPointerDown={(e) => e.stopPropagation()}
                                    onClick={(e) => { e.stopPropagation(); handleZoomOut(); }}
                                    aria-label="Dézoomer sur la tuile"
                                    title="Dézoomer sur la tuile"
                                    className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg border border-border-strong bg-background text-foreground transition-all active:scale-90"
                                >
                                    <Minus size={18} aria-hidden="true" />
                                </button>
                            </div>
                        )}
                </div>

                {/* ─── OVERLAYS DESKTOP / TOP-LEVEL (Outside Main Content for perfect Z-index) ─── */}
                


                {/* ─── Smart GPS Zaap Banner ─── */}
                {nearestZaap && (
                    <div className={cn(
                        "da-map-panel pointer-events-auto absolute left-8 right-8 z-[2000] flex items-center justify-between gap-2 p-2.5 transition-all",
                        isMaximized ? "bottom-28" : "bottom-28"
                    )}>
                        <div className="flex min-w-0 items-center gap-2">
                            <span className="da-map-head-emblem">
                                <Compass size={14} aria-hidden="true" />
                            </span>
                            <div className="min-w-0">
                                <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Zaap le plus proche</div>
                                <div className="truncate text-xs font-bold text-foreground">
                                    {nearestZaap.name} <span className="font-mono font-bold text-primary">[{nearestZaap.x}, {nearestZaap.y}]</span>
                                    <span className="ml-1 text-[10px] font-normal text-muted-foreground">({nearestZaap.dist} {nearestZaap.dist <= 1 ? 'map' : 'maps'})</span>
                                </div>
                            </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                            <button
                                type="button"
                                onPointerDown={(e) => e.stopPropagation()}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    const cmd = `/travel ${nearestZaap.x} ${nearestZaap.y}`;
                                    navigator.clipboard.writeText(cmd);
                                    toast.success(`${cmd} copié !`);
                                }}
                                title="Copier la commande /travel vers ce Zaap"
                                className="da-map-cta"
                            >
                                <Copy size={12} className="text-primary" aria-hidden="true" />
                                <span>/travel Zaap</span>
                            </button>
                        </div>
                    </div>
                )}

                {/* Bottom Action Area (Always visible, highest Z) */}
                <div className={cn(
                    "absolute left-8 right-8 flex items-center justify-between pointer-events-none z-[2000] transition-all",
                    isMaximized ? "bottom-12" : "bottom-12"
                )}>
                    <div className="flex items-center gap-3 pointer-events-auto">
                        <div className="px-5 py-3 rounded-lg bg-background border border-border-strong text-success font-mono text-sm font-bold  flex items-center gap-3">
                            <div className="w-2.5 h-2.5 rounded-full bg-success animate-pulse " />
                            <span className="tracking-tight">[{position.displayX}, {position.displayY}]</span>
                        </div>
                        
                        <button 
                            type="button"
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                onOpenZoneDetails?.();
                            }}
                            className="da-map-cta relative z-10"
                            data-variant="amber"
                        >
                            <Layers size={16} aria-hidden="true" /> 
                            Analyser
                        </button>
                    </div>

                    {zoom > 1 && (
                        <button 
                            type="button"
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => { e.stopPropagation(); handleReset(); }}
                            aria-label="Réinitialiser le zoom"
                            title="Réinitialiser le zoom"
                            className="pointer-events-auto flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg border border-border-strong bg-surface text-foreground transition-all hover:bg-elevated"
                        >
                            <RefreshCw size={18} aria-hidden="true" />
                        </button>
                    )}
                </div>

                {/* ─── FOOTER ─── */}
                {!isMaximized && (
                    <div className="da-map-footer h-10">
                        <div className="flex items-center gap-4 opacity-60">
                            <div className="flex items-center gap-2">
                                <div className="h-1 w-1 rounded-full bg-foreground" />
                                <span className="text-[10px] font-bold uppercase tracking-wide">Live Feed</span>
                            </div>
                        </div>
                    </div>
                )}
            </motion.div>
        </AnimatePresence>
    );
}
