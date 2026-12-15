/**
 * Progression des Dofus « spéciaux » (Ocre, Dokille, Dolmanax) — règles pures.
 *
 * - Dolmanax : pages du livre (0..365) stockées dans `notes = "PAGES:X"` / `completionPercent`.
 * - Dokille : archimonstres Vulkania capturés (0..20) dans `notes = "KROKILLES:[...]"`.
 * - Ocre : progression Metamob (`ocreProgressSnapshot.stats.progressPercent`), uniquement
 *   si le compte Metamob est lié et la quête lancée ; sinon aucun pourcentage inventé.
 */
export const DOLMANAX_TOTAL_PAGES = 365;
export const DOKILLE_TOTAL_ARCHIS = 20;

export interface SpecialProgress {
    percent: number;
    label: string;
    /** Vrai si une progression réelle existe (à compter comme « en cours »). */
    active: boolean;
}

function clampPercent(value: number): number {
    if (!Number.isFinite(value)) return 0;
    return Math.min(100, Math.max(0, Math.round(value)));
}

export function parseDolmanaxProgress(input: {
    notes?: string | null;
    completionPercent?: number | null;
    isObtained?: boolean;
}): SpecialProgress {
    let pages: number | null = null;
    const match = typeof input.notes === "string" ? input.notes.match(/^PAGES:(\d+)/) : null;
    if (match) pages = Number(match[1]);
    else if (input.isObtained) pages = DOLMANAX_TOTAL_PAGES;
    else if (typeof input.completionPercent === "number" && input.completionPercent > 0) {
        pages = Math.round((input.completionPercent / 100) * DOLMANAX_TOTAL_PAGES);
    }
    const safePages = Math.min(DOLMANAX_TOTAL_PAGES, Math.max(0, Math.round(pages ?? 0)));
    const percent = input.isObtained ? 100 : clampPercent((safePages / DOLMANAX_TOTAL_PAGES) * 100);
    return {
        percent,
        label: `${safePages}/${DOLMANAX_TOTAL_PAGES} pages`,
        active: !input.isObtained && safePages > 0,
    };
}

export function parseDokilleProgress(input: {
    notes?: string | null;
    completionPercent?: number | null;
    isObtained?: boolean;
}): SpecialProgress {
    let count: number | null = null;
    if (typeof input.notes === "string" && input.notes.startsWith("KROKILLES:")) {
        try {
            const parsed = JSON.parse(input.notes.slice("KROKILLES:".length));
            if (Array.isArray(parsed)) count = new Set(parsed.filter((x) => typeof x === "string")).size;
        } catch {
            count = null;
        }
    }
    if (count === null) {
        if (input.isObtained) count = DOKILLE_TOTAL_ARCHIS;
        else if (typeof input.completionPercent === "number" && input.completionPercent > 0) {
            count = Math.round((input.completionPercent / 100) * DOKILLE_TOTAL_ARCHIS);
        } else count = 0;
    }
    const safeCount = Math.min(DOKILLE_TOTAL_ARCHIS, Math.max(0, count));
    const percent = input.isObtained ? 100 : clampPercent((safeCount / DOKILLE_TOTAL_ARCHIS) * 100);
    return {
        percent,
        label: `${safeCount}/${DOKILLE_TOTAL_ARCHIS} archis Vulkania`,
        active: !input.isObtained && safeCount > 0,
    };
}

export function parseOcreProgress(input: {
    snapshot?: unknown;
    metamobPseudo?: string | null;
    isObtained?: boolean;
}): SpecialProgress {
    if (input.isObtained) {
        return { percent: 100, label: "Quête Ocre terminée", active: false };
    }
    const snap = input.snapshot as { stats?: { progressPercent?: unknown } } | null | undefined;
    const raw = snap?.stats?.progressPercent;
    const percent = typeof raw === "number" && Number.isFinite(raw) ? clampPercent(raw) : 0;
    if (percent > 0) {
        return {
            percent,
            label: `Quête Ocre · ${percent} % (Metamob)`,
            active: true,
        };
    }
    const linked = !!input.metamobPseudo;
    return {
        percent: 0,
        label: linked ? "Metamob lié · quête Ocre non lancée" : "Metamob non lié",
        active: false,
    };
}
