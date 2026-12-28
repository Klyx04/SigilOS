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
    { left: 4, delay: 0, duration: 15, sway: 18, scale: 1.0, dot: false },
    { left: 10, delay: -5, duration: 19, sway: -16, scale: 0.85, dot: true },
    { left: 16, delay: -10, duration: 14, sway: 22, scale: 1.15, dot: false },
    { left: 23, delay: -3, duration: 21, sway: -18, scale: 0.9, dot: true },
    { left: 30, delay: -8, duration: 16, sway: 14, scale: 0.95, dot: false },
    { left: 37, delay: -13, duration: 20, sway: -20, scale: 1.05, dot: true },
    { left: 44, delay: -4, duration: 14, sway: 16, scale: 0.85, dot: false },
    { left: 51, delay: -11, duration: 18, sway: -14, scale: 1.0, dot: true },
    { left: 58, delay: -2, duration: 17, sway: 20, scale: 0.95, dot: false },
    { left: 65, delay: -7, duration: 22, sway: -12, scale: 0.9, dot: true },
    { left: 72, delay: -14, duration: 15, sway: 15, scale: 0.85, dot: false },
    { left: 79, delay: -4, duration: 19, sway: -18, scale: 1.1, dot: true },
    { left: 85, delay: -9, duration: 17, sway: 12, scale: 0.8, dot: false },
    { left: 91, delay: -15, duration: 23, sway: -15, scale: 0.95, dot: true },
    { left: 96, delay: -6, duration: 16, sway: -22, scale: 0.85, dot: false },
    { left: 13, delay: -12, duration: 21, sway: 16, scale: 0.78, dot: true },
    { left: 48, delay: -1, duration: 15, sway: 18, scale: 0.82, dot: true },
    { left: 75, delay: -10, duration: 20, sway: -14, scale: 0.92, dot: false },
] as const;

function NowelCap() {
    return (
        <svg
            className="sigil-seasonal-cap"
            viewBox="0 0 40 32"
            fill="none"
            aria-hidden="true"
        >
            <path
                d="M7 22C9 10 19 4 30 9C33 10.5 34.5 13 34 15.5C30 12.5 24 12.5 18 17C14.5 19.5 11.5 21 7 22Z"
                fill="#b91c1c"
                stroke="#7f1d1d"
                strokeWidth="1.2"
            />
            <rect
                x="4"
                y="19"
                width="24"
                height="7.5"
                rx="3.75"
                fill="#f8fafc"
                stroke="#cbd5e1"
                strokeWidth="1.1"
            />
            <circle
                cx="34"
                cy="15.5"
                r="4"
                fill="#f8fafc"
                stroke="#cbd5e1"
                strokeWidth="1.1"
            />
        </svg>
    );
}

export function SeasonalDecor({ config }: SeasonalDecorProps) {
    const pathname = usePathname();
    const surface = resolveSeasonalSurface(pathname);
    const active = resolveActiveSeasonalTheme(config, surface);

    if (!active) return null;

    const meta = SEASONAL_PRESETS.find((p) => p.id === active.preset);
    if (!meta || meta.id === "none") return null;

    const count = active.intensity === "ambient" ? PARTICLE_SLOTS.length : 10;
    const alpha = active.intensity === "ambient" ? "0.78" : "0.52";

    return (
        <div
            className="sigil-seasonal-layer"
            data-preset={active.preset}
            data-intensity={active.intensity}
            aria-hidden="true"
        >
            <div className="sigil-seasonal-ribbon" />
            <div className="sigil-seasonal-ledge" />
            <div className="sigil-seasonal-glow" />
            {active.preset === "nowel" ? <NowelCap /> : null}
            {PARTICLE_SLOTS.slice(0, count).map((slot, index) => {
                const style = {
                    left: `${slot.left}%`,
                    animationDelay: `${slot.delay}s`,
                    animationDuration: `${slot.duration}s`,
                    "--sigil-seasonal-scale": `${slot.scale}`,
                    "--sigil-seasonal-sway": `${slot.sway}px`,
                    "--sigil-seasonal-alpha": alpha,
                } as CSSProperties;

                if (slot.dot) {
                    return (
                        <span
                            key={index}
                            className="sigil-seasonal-particle sigil-seasonal-particle-dot"
                            style={style}
                        />
                    );
                }

                return (
                    <span key={index} className="sigil-seasonal-particle" style={style}>
                        {meta.symbol}
                    </span>
                );
            })}
        </div>
    );
}
