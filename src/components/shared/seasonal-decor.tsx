"use client";

import type { CSSProperties } from "react";
import { usePathname } from "next/navigation";
import {
    SEASONAL_PRESETS,
    resolveActiveSeasonalTheme,
    resolveSeasonalSurface,
    type SeasonalThemeConfig,
} from "@/lib/seasonal-theme";
import "./seasonal-decor.css";

interface SeasonalDecorProps {
    config: SeasonalThemeConfig | null | undefined;
}

const PARTICLE_SLOTS = [
    { left: 4, delay: 0, duration: 18, sway: 18, scale: 0.9 },
    { left: 11, delay: -6, duration: 22, sway: -14, scale: 0.75 },
    { left: 19, delay: -11, duration: 17, sway: 22, scale: 1.0 },
    { left: 27, delay: -3, duration: 24, sway: -18, scale: 0.8 },
    { left: 36, delay: -9, duration: 19, sway: 14, scale: 0.85 },
    { left: 45, delay: -14, duration: 23, sway: -20, scale: 0.95 },
    { left: 54, delay: -5, duration: 16, sway: 16, scale: 0.78 },
    { left: 63, delay: -12, duration: 21, sway: -16, scale: 0.92 },
    { left: 72, delay: -2, duration: 20, sway: 20, scale: 0.84 },
    { left: 82, delay: -8, duration: 25, sway: -12, scale: 0.88 },
    { left: 91, delay: -15, duration: 18, sway: 15, scale: 0.76 },
    { left: 96, delay: -4, duration: 22, sway: -18, scale: 0.9 },
    { left: 8, delay: -10, duration: 20, sway: 12, scale: 0.7 },
    { left: 23, delay: -16, duration: 26, sway: -15, scale: 0.82 },
    { left: 41, delay: -7, duration: 19, sway: 24, scale: 0.72 },
    { left: 59, delay: -13, duration: 24, sway: -22, scale: 0.86 },
    { left: 77, delay: -1, duration: 17, sway: 18, scale: 0.74 },
    { left: 88, delay: -11, duration: 23, sway: -14, scale: 0.8 },
] as const;

export function SeasonalDecor({ config }: SeasonalDecorProps) {
    const pathname = usePathname();
    const surface = resolveSeasonalSurface(pathname);
    const active = resolveActiveSeasonalTheme(config, surface);

    if (!active) return null;

    const meta = SEASONAL_PRESETS.find((p) => p.id === active.preset);
    if (!meta || meta.id === "none") return null;

    const count = active.intensity === "ambient" ? PARTICLE_SLOTS.length : 10;
    const alpha = active.intensity === "ambient" ? "0.52" : "0.34";

    return (
        <div
            className="sigil-seasonal-layer"
            data-preset={active.preset}
            data-intensity={active.intensity}
            aria-hidden="true"
        >
            <div className="sigil-seasonal-ribbon" />
            <div className="sigil-seasonal-glow" />
            {PARTICLE_SLOTS.slice(0, count).map((slot, index) => {
                const style = {
                    left: `${slot.left}%`,
                    animationDelay: `${slot.delay}s`,
                    animationDuration: `${slot.duration}s`,
                    transform: `scale(${slot.scale})`,
                    "--sigil-seasonal-sway": `${slot.sway}px`,
                    "--sigil-seasonal-alpha": alpha,
                } as CSSProperties;

                return (
                    <span key={index} className="sigil-seasonal-particle" style={style}>
                        {meta.symbol}
                    </span>
                );
            })}
        </div>
    );
}
