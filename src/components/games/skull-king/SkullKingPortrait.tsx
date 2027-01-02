"use client";

import React from "react";

/**
 * Portraits des sièges du Chouque : avatars Discord pour les humains, portraits
 * originaux peints pour les bots (Mousse, Capitaine, Amiral), repli initiales.
 * Aucun artwork externe : les trois SVG vivent dans `public/assets/games/skull-king/portraits/`.
 */
export function botPortraitUrl(level: string | null | undefined): string {
    const key = level === "amiral" ? "amiral" : level === "capitaine" ? "capitaine" : "mousse";
    return `/assets/games/skull-king/portraits/bot-${key}.svg`;
}

export function portraitInitials(name: string): string {
    const words = name
        .trim()
        .split(/\s+/)
        .filter(Boolean);
    if (words.length === 0) return "?";
    if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
    return `${words[0][0] ?? ""}${words[1][0] ?? ""}`.toUpperCase();
}

export function SkullKingPortraitFace({
    name,
    avatar,
    isBot,
    botLevel,
    loading = "lazy",
}: {
    name: string;
    avatar?: string | null;
    isBot: boolean;
    botLevel?: string | null;
    loading?: "eager" | "lazy";
}) {
    if (isBot) {
        const level = botLevel === "amiral" ? "amiral" : botLevel === "capitaine" ? "capitaine" : "mousse";
        return (
            <img
                className="da-sk-portrait-img"
                src={botPortraitUrl(level)}
                alt=""
                loading={loading}
                decoding="async"
                draggable={false}
                data-sk-portrait="bot"
                data-bot-level={level}
            />
        );
    }
    if (avatar) {
        return (
            <img
                className="da-sk-portrait-img"
                src={avatar}
                alt=""
                loading={loading}
                decoding="async"
                draggable={false}
                data-sk-portrait="avatar"
            />
        );
    }
    return (
        <span className="da-sk-portrait-initials" data-sk-portrait="initials" aria-hidden="true">
            {portraitInitials(name)}
        </span>
    );
}
