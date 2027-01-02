/**
 * Normalisation tonale des rendus de classe (sprites entiers H/F, animés + statiques).
 *
 * Problème mesuré : les 80 WebP de `public/assets/dofus/classes/renders/` ont une
 * luminance moyenne des pixels opaques de 36 à 82/255, contre 116–136 pour les icônes
 * de classe ; affichés sur le fond sombre `--da-field` (#0e120f) de la galerie, les
 * personnages disparaissent presque.
 *
 * Règle pure (aucun état, aucune I/O) :
 *   1. Cible : luminance moyenne (Rec. 709 sur sRGB) des pixels **opaques** (alpha ≥ 250)
 *      = 108/255 (plage 100–130 demandée, moitié basse pour ne pas délaver).
 *   2. Courbe : point noir `blackPoint` (14) qui préserve/crée les vrais noirs, puis
 *      gamma `γ` résolu par dichotomie pour atteindre la cible. On applique la courbe
 *      au **luma** du pixel puis on multiplie R/V/B par le même facteur (`ny / y`) :
 *      la teinte et la saturation HSV d'origine sont conservées (pas de délavage),
 *      avec écrêtage doux aux bornes.
 *   3. Alpha **strictement inchangé**. Pour les pixels semi-transparents, l'effet est
 *      pondéré par `alpha / 250` afin qu'une frange déjà sombre ne devienne pas un halo
 *      clair sur fond sombre (et une frange claire existante — ailes d'Eniripsa — reste
 *      stable).
 *
 * Le même `γ` est résolu sur le statique (1re frame) et appliqué au couple statique +
 * animé pour que les deux fichiers d'une même classe/genre aient exactement le même
 * étalonnage.
 */

export const RENDER_NORMALIZATION = Object.freeze({
    /** Luminance moyenne cible des pixels opaques (0–255). */
    targetLuma: 108,
    /** Point noir de la courbe : en dessous, le pixel est ramené à un noir franc. */
    blackPoint: 14,
    /** Seuil « opaque » pour la mesure et le plein effet de la courbe. */
    opaqueAlpha: 250,
    /** Bornes de la résolution du gamma (1 = identité, < 1 = éclaircit). */
    gammaMin: 0.15,
    gammaMax: 1.5,
    /** Budgets `tests/unit/galerie-sprites.test.ts` (avec marge de sécurité). */
    staticBudget: 30_000,
    animatedBudget: 600_000,
    staticLimit: 29_000,
    animatedLimit: 590_000,
    /** Qualité WebP de départ puis plancher si le budget serre. */
    qualityStart: 80,
    qualityMin: 46,
    alphaQuality: 100,
});

export function luma(r, g, b) {
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Courbe de luma f(y) indexée sur 0..255 (point noir + gamma). */
export function buildLumaCurve(gamma, blackPoint = RENDER_NORMALIZATION.blackPoint) {
    const curve = new Float32Array(256);
    const span = 255 - blackPoint;
    for (let y = 0; y < 256; y++) {
        curve[y] = y <= blackPoint ? 0 : 255 * Math.pow((y - blackPoint) / span, gamma);
    }
    return curve;
}

/**
 * Mappeur RGB -> RGB pour une courbe de luma donnée.
 * Multiplie les canaux par `ny / y` (saturation HSV conservée), écrête à 255.
 */
export function buildToneMapper(gamma, blackPoint = RENDER_NORMALIZATION.blackPoint) {
    const curve = buildLumaCurve(gamma, blackPoint);
    return (r, g, b) => {
        const y = luma(r, g, b);
        if (y < 0.001) return [0, 0, 0];
        const ny = curve[Math.min(255, Math.round(y))];
        if (ny <= 0) return [0, 0, 0];
        const scale = ny / y;
        return [
            Math.min(255, r * scale),
            Math.min(255, g * scale),
            Math.min(255, b * scale),
        ];
    };
}

/** Statistiques des pixels opaques (alpha ≥ 250) : moyenne, écart-type, part de noirs. */
export function measureOpaqueStats(data, opaqueAlpha = RENDER_NORMALIZATION.opaqueAlpha) {
    let n = 0;
    let sum = 0;
    let sumSq = 0;
    let dark = 0;
    for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < opaqueAlpha) continue;
        const y = luma(data[i], data[i + 1], data[i + 2]);
        sum += y;
        sumSq += y * y;
        if (y < 32) dark++;
        n++;
    }
    const mean = n ? sum / n : 0;
    return {
        mean,
        std: n ? Math.sqrt(Math.max(0, sumSq / n - mean * mean)) : 0,
        darkShare: n ? dark / n : 0,
        opaquePixels: n,
    };
}

/**
 * Résout le gamma pour que la moyenne des pixels opaques après mappage atteigne
 * `targetLuma`. Échantillonne 1 pixel sur 4 (déterministe) pour rester rapide.
 */
export function solveGamma(data, options = {}) {
    const { targetLuma, blackPoint, opaqueAlpha, gammaMin, gammaMax } = {
        ...RENDER_NORMALIZATION,
        ...options,
    };
    const samples = [];
    for (let i = 0; i < data.length; i += 16) {
        if (data[i + 3] < opaqueAlpha) continue;
        samples.push([data[i], data[i + 1], data[i + 2]]);
    }
    if (samples.length === 0) return 1;

    const meanFor = (gamma) => {
        const curve = buildLumaCurve(gamma, blackPoint);
        let sum = 0;
        for (const [r, g, b] of samples) {
            const y = luma(r, g, b);
            if (y < 0.001) continue;
            const ny = curve[Math.min(255, Math.round(y))];
            if (ny <= 0) continue;
            const scale = ny / y;
            sum += luma(
                Math.min(255, r * scale),
                Math.min(255, g * scale),
                Math.min(255, b * scale),
            );
        }
        return sum / samples.length;
    };

    // La moyenne croît quand gamma décroît : dichotomie classique.
    let lo = gammaMin;
    let hi = gammaMax;
    for (let k = 0; k < 24; k++) {
        const mid = (lo + hi) / 2;
        if (meanFor(mid) < targetLuma) hi = mid;
        else lo = mid;
    }
    return (lo + hi) / 2;
}

/**
 * Applique la normalisation en place sur un buffer RGBA.
 * - R/V/B modifiés, alpha JAMAIS modifié.
 * - Pixels semi-transparents : effet pondéré par alpha / opaqueAlpha.
 */
export function applyToneNormalization(data, gamma, options = {}) {
    const { blackPoint, opaqueAlpha } = { ...RENDER_NORMALIZATION, ...options };
    const map = buildToneMapper(gamma, blackPoint);
    for (let i = 0; i < data.length; i += 4) {
        const a = data[i + 3];
        if (a === 0) continue;
        const weight = a >= opaqueAlpha ? 1 : a / opaqueAlpha;
        const [nr, ng, nb] = map(data[i], data[i + 1], data[i + 2]);
        if (weight === 1) {
            data[i] = Math.round(nr);
            data[i + 1] = Math.round(ng);
            data[i + 2] = Math.round(nb);
        } else {
            data[i] = Math.round(data[i] + (nr - data[i]) * weight);
            data[i + 1] = Math.round(data[i + 1] + (ng - data[i + 1]) * weight);
            data[i + 2] = Math.round(data[i + 2] + (nb - data[i + 2]) * weight);
        }
    }
    return data;
}
