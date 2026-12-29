'use client';

import React, { useState, useRef, useEffect } from 'react';
import { Maximize2, Minimize2, Home, Eye, EyeOff, Plus, Minus, Move } from 'lucide-react';

interface MinimapWrapperProps {
    children: React.ReactNode;
    onZoomIn: () => void;
    onZoomOut: () => void;
    onRecenter: () => void;
    zoomLevel: number;
    onValidate?: () => void;
    canValidate?: boolean;
    validateLabel?: string;
}

export default function MinimapWrapper({
    children,
    onZoomIn,
    onZoomOut,
    onRecenter,
    zoomLevel,
    onValidate,
    canValidate,
    validateLabel = "Valider ma Position"
}: MinimapWrapperProps) {
    const [isHidden, setIsHidden] = useState(false);
    const [isExpanded, setIsExpanded] = useState(false);
    const [position, setPosition] = useState({ x: 0, y: 0 });
    const [isDragging, setIsDragging] = useState(false);
    const dragStartRef = useRef({ x: 0, y: 0 });
    const containerRef = useRef<HTMLDivElement>(null);

    // Initial position: bottom right
    useEffect(() => {
        const updatePosition = () => {
            if (typeof window !== 'undefined') {
                setPosition({ x: window.innerWidth - (isExpanded ? 600 : 400) - 40, y: window.innerHeight - (isExpanded ? 450 : 300) - 40 });
            }
        };
        updatePosition();
        window.addEventListener('resize', updatePosition);
        return () => window.removeEventListener('resize', updatePosition);
    }, [isExpanded]);

    const handleMouseDown = (e: React.MouseEvent) => {
        if ((e.target as HTMLElement).closest('.map-controls')) return;
        setIsDragging(true);
        dragStartRef.current = { x: e.clientX - position.x, y: e.clientY - position.y };
    };

    useEffect(() => {
        const handleMouseMove = (e: MouseEvent) => {
            if (!isDragging) return;
            setPosition({
                x: e.clientX - dragStartRef.current.x,
                y: e.clientY - dragStartRef.current.y
            });
        };
        const handleMouseUp = () => setIsDragging(false);

        if (isDragging) {
            window.addEventListener('mousemove', handleMouseMove);
            window.addEventListener('mouseup', handleMouseUp);
        }
        return () => {
            window.removeEventListener('mousemove', handleMouseMove);
            window.removeEventListener('mouseup', handleMouseUp);
        };
    }, [isDragging]);

    if (isHidden) {
        return (
            <button
                type="button"
                onClick={() => setIsHidden(false)}
                aria-label="Afficher la minimap"
                title="Afficher la minimap"
                data-da="wakfu"
                data-block="emeraude"
                className="da-portal da-map-root fixed bottom-10 right-10 z-[300] flex h-12 w-12 items-center justify-center rounded-lg border border-border bg-surface text-success pointer-events-auto transition-colors hover:border-success animate-in fade-in zoom-in-50"
            >
                <Eye size={22} aria-hidden="true" />
            </button>
        );
    }

    const width = isExpanded ? 600 : 400;
    const height = isExpanded ? 450 : 300;

    return (
        <div
            ref={containerRef}
            data-da="wakfu"
            data-block="emeraude"
            style={{
                left: `${position.x}px`,
                top: `${position.y}px`,
                width: `${width}px`,
                height: `${height + 60}px`, // +60 for the validation button area
            }}
            className={`da-portal da-map-root fixed z-[300] flex flex-col pointer-events-auto ${isDragging ? 'cursor-grabbing' : ''}`}
        >
            {/* Map Area */}
            <div
                className="da-map-panel relative flex-1 overflow-hidden"
                onMouseDown={handleMouseDown}
            >
                <div className="absolute inset-0 z-0">
                    {children}
                </div>

                {/* Controls Overlay */}
                <div className="map-controls absolute right-4 top-4 z-50 flex flex-col gap-2 opacity-0 transition-opacity duration-300 group-hover:opacity-100 focus-within:opacity-100"
                    style={{ opacity: 1 }}
                >
                    <div className="da-map-panel flex overflow-hidden">
                        <button
                            type="button"
                            onClick={onZoomIn}
                            aria-label="Zoomer"
                            title="Zoomer"
                            className="p-2 text-foreground/60 transition-all hover:bg-surface hover:text-foreground"
                        >
                            <Plus size={16} aria-hidden="true" />
                        </button>
                        <div className="da-map-count flex items-center rounded-none border-y-0 px-2">
                            {Math.round((zoomLevel + 4) * 20)}%
                        </div>
                        <button
                            type="button"
                            onClick={onZoomOut}
                            aria-label="Dézoomer"
                            title="Dézoomer"
                            className="p-2 text-foreground/60 transition-all hover:bg-surface hover:text-foreground"
                        >
                            <Minus size={16} aria-hidden="true" />
                        </button>
                    </div>

                    <button
                        type="button"
                        onClick={onRecenter}
                        aria-label="Recentrer la minimap"
                        title="Recentrer la minimap"
                        className="da-map-icon-btn"
                    >
                        <Home size={16} aria-hidden="true" />
                    </button>

                    <button
                        type="button"
                        onClick={() => setIsExpanded(!isExpanded)}
                        aria-label={isExpanded ? "Réduire la minimap" : "Agrandir la minimap"}
                        title={isExpanded ? "Réduire la minimap" : "Agrandir la minimap"}
                        className="da-map-icon-btn"
                    >
                        {isExpanded ? <Minimize2 size={16} aria-hidden="true" /> : <Maximize2 size={16} aria-hidden="true" />}
                    </button>

                    <button
                        type="button"
                        onClick={() => setIsHidden(true)}
                        aria-label="Masquer la minimap"
                        title="Masquer la minimap"
                        className="da-map-icon-btn text-danger hover:border-danger hover:text-danger"
                    >
                        <EyeOff size={16} aria-hidden="true" />
                    </button>
                </div>

                {/* Drag Handle Icon */}
                <div className="pointer-events-none absolute left-1/2 top-4 -translate-x-1/2 opacity-20 transition-opacity group-hover:opacity-60">
                    <Move size={16} className="text-foreground" aria-hidden="true" />
                </div>
            </div>

            {/* Validation Button Area */}
            <div className="h-[60px] overflow-hidden rounded-b-[10px] border border-t-0 border-border bg-surface/10">
                <button
                    type="button"
                    disabled={!canValidate}
                    onClick={onValidate}
                    data-variant={canValidate ? "main" : undefined}
                    className="da-map-cta h-full w-full"
                >
                    {validateLabel}
                </button>
            </div>
        </div>
    );
}
