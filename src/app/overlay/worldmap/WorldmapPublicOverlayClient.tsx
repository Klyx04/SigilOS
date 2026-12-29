"use client";

import React, { useEffect, useState } from "react";
import { Compass } from "lucide-react";
import { MapViewer } from "@/components/worldmap/map-viewer";

interface WorldmapPublicOverlayClientProps {
  initialX?: number;
  initialY?: number;
  initialZoom?: number;
  initialWorldId?: number;
}

export function WorldmapPublicOverlayClient({
  initialX,
  initialY,
  initialZoom,
  initialWorldId,
}: WorldmapPublicOverlayClientProps) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) {
    return (
      <div
        data-da="wakfu"
        data-block="emeraude"
        className="da-portal da-map-overlay-root items-center justify-center"
      >
        <p className="da-map-empty">Chargement de l&apos;overlay...</p>
      </div>
    );
  }

  return (
    <div
      data-da="wakfu"
      data-block="emeraude"
      className="da-portal da-map-overlay-root da-map-root select-none"
    >
      {/* Header Overlay Compact */}
      <header className="da-map-overlay-head z-30 select-none">
        <div className="da-map-overlay-brand">
          <div className="da-map-overlay-emblem">
            <Compass size={12} aria-hidden="true" />
          </div>
          <span className="da-map-overlay-title">
            Carte du Monde — Overlay
          </span>
          {initialX !== undefined && initialY !== undefined && (
            <span className="da-map-overlay-coords">
              [{initialX}, {initialY}]
            </span>
          )}
        </div>
      </header>

      {/* Carte interactive plein écran autonome — mode public */}
      <main className="da-map-overlay-body">
        <MapViewer
          initialTab="map"
          initialX={initialX}
          initialY={initialY}
          initialZoom={initialZoom}
          initialWorldId={initialWorldId}
          startFullscreen={false}
          hideUI={false}
          isOverlay={true}
          isPublic={true}
        />
      </main>
    </div>
  );
}
