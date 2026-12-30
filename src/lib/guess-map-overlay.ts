/**
 * Géométrie pure de l'écran de résultat Sigil-Guesser (canvas Leaflet).
 *
 * Les deux points (solution / choix) peuvent être très éloignés (ex. 79 maps).
 * Même quand la carte ne peut pas assez dézoomer, le badge de distance et les
 * libellés restent dans le cadre, et un indicateur en bord de carte signale le
 * point sorti de l'écran. Fonctions déterministes, sans I/O ni dépendance DOM.
 */

export interface OverlayPoint {
    x: number;
    y: number;
}

export interface OverlayViewport {
    width: number;
    height: number;
}

export interface OverlayRect {
    x: number;
    y: number;
    width: number;
    height: number;
}

export interface OverlayEdgeIndicator {
    x: number;
    y: number;
    /** Direction (radians) à suivre depuis le bord vers le point hors champ. */
    angle: number;
}

function clamp(value: number, min: number, max: number): number {
    if (max < min) return min;
    return Math.min(max, Math.max(min, value));
}

function safeMargin(viewport: OverlayViewport, margin: number): number {
    const limit = Math.max(0, Math.floor(Math.min(viewport.width, viewport.height) / 2) - 1);
    return Math.max(0, Math.min(margin, limit));
}

/** Rectangle d'un badge centré sur `center`, borné dans le cadre visible. */
export function clampBadgeRect(
    center: OverlayPoint,
    width: number,
    height: number,
    viewport: OverlayViewport,
    margin = 8,
): OverlayRect {
    const m = safeMargin(viewport, margin);
    const maxX = Math.max(m, viewport.width - width - m);
    const maxY = Math.max(m, viewport.height - height - m);
    return {
        x: clamp(center.x - width / 2, m, maxX),
        y: clamp(center.y - height / 2, m, maxY),
        width,
        height,
    };
}

export function rectsIntersect(a: OverlayRect, b: OverlayRect): boolean {
    return !(
        a.x + a.width <= b.x ||
        b.x + b.width <= a.x ||
        a.y + a.height <= b.y ||
        b.y + b.height <= a.y
    );
}

/**
 * Place un badge (ex. « 79 maps ») en évitant les obstacles (marqueurs,
 * libellés de coordonnées) dont le badge ne doit pas couvrir la lecture.
 * Tente le centre puis un décalage autour ; retombe sur le centre borné.
 */
export function placeBadgeAvoiding(
    center: OverlayPoint,
    width: number,
    height: number,
    viewport: OverlayViewport,
    obstacles: OverlayRect[] = [],
    margin = 8,
): OverlayRect {
    const offsets: Array<[number, number]> = [
        [0, 0],
        [0, -(height / 2 + 12)],
        [0, height / 2 + 12],
        [-(width / 2 + 12), 0],
        [width / 2 + 12, 0],
        [0, -(height + 26)],
        [0, height + 26],
    ];
    let fallback: OverlayRect | null = null;
    for (const [dx, dy] of offsets) {
        const candidate = clampBadgeRect(
            { x: center.x + dx, y: center.y + dy },
            width,
            height,
            viewport,
            margin,
        );
        if (!fallback) fallback = candidate;
        if (!obstacles.some((obstacle) => rectsIntersect(candidate, obstacle))) {
            return candidate;
        }
    }
    return fallback ?? clampBadgeRect(center, width, height, viewport, margin);
}

/**
 * Indique si un point projeté sort du cadre utile. Si oui, renvoie le point
 * d'accroche sur le bord (borné avec `margin`) et l'angle vers le point réel.
 */
export function computeEdgeIndicator(
    point: OverlayPoint,
    viewport: OverlayViewport,
    margin = 22,
): OverlayEdgeIndicator | null {
    const m = safeMargin(viewport, margin);
    const minX = m;
    const maxX = Math.max(m, viewport.width - m);
    const minY = m;
    const maxY = Math.max(m, viewport.height - m);
    if (point.x >= minX && point.x <= maxX && point.y >= minY && point.y <= maxY) {
        return null;
    }
    const x = clamp(point.x, minX, maxX);
    const y = clamp(point.y, minY, maxY);
    return {
        x,
        y,
        angle: Math.atan2(point.y - y, point.x - x),
    };
}
