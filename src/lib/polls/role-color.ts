/**
 * Couleur d'un rôle Discord — **normalisée pour l'UI** (source unique).
 *
 * Discord renvoie la couleur d'un rôle en hexadécimal ; `#000000` signifie
 * « aucune couleur ». Les écrans Sondages ne doivent manipuler aucune couleur
 * en dur : on valide strictement la donnée reçue, et le repli neutre vient du
 * jeton CSS (`--da-muted` sous la portée Gouache, `--muted-foreground` sinon).
 */

import type { CSSProperties } from "react";

const HEX6 = /^#[0-9a-f]{6}$/i;
const NEUTRAL_BLACK = /^#0{6}$/i;

/** Retourne la couleur hexadécimale à 6 chiffres si elle est exploitable, sinon `null`. */
export function normalizeRoleColor(color?: string | null): string | null {
    if (typeof color !== "string") return null;
    const value = color.trim();
    if (!HEX6.test(value) || NEUTRAL_BLACK.test(value)) return null;
    return value;
}

/** Pastille de rôle : couleur Discord validée, sinon jeton texte secondaire. */
export function roleDotColor(color?: string | null): string {
    return normalizeRoleColor(color) ?? "var(--da-muted, var(--muted-foreground))";
}

/** Style d'une puce de rôle (fond et filet translucides dérivés de la couleur validée). */
export function roleChipStyle(color?: string | null): CSSProperties | undefined {
    const safe = normalizeRoleColor(color);
    if (!safe) return undefined;
    return {
        backgroundColor: `${safe}22`,
        borderColor: `${safe}66`,
        color: safe,
    };
}
