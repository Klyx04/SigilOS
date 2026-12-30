/**
 * Helper partagé Almanax : validation stricte des dates et récupération d'un
 * jour précis sur l'hôte fixe de la source (aucune URL fournie par l'appelant).
 *
 * Les écritures restent dans l'action historique `almanax-actions.ts`, qui n'est
 * pas modifiée : ce module ne fait que fournir une lecture bornée au copilote.
 */
import { logger } from "@/lib/logger";
import { parisCivilDate } from "@/lib/slash-command-helpers";

export type AlmanaxData = {
    bonus: {
        description: string;
        type: {
            name: string;
            id: string;
        };
    };
    tribute: {
        item: {
            name: string;
            image_urls?: {
                icon?: string;
            };
        };
        quantity: number;
    };
    date: string;
};

export type AlmanaxDateResolution =
    | { ok: true; date: string }
    | { ok: false; error: "invalid" | "out_of_range" };

/** Fenêtre maximale acceptée autour du jour courant (environ un an). */
export const ALMANAX_MAX_OFFSET_DAYS = 366;

const ALMANAX_API_ORIGIN = "https://api.dofusdu.de";
const ALMANAX_FETCH_TIMEOUT_MS = 3_500;

/** Date calendaire réelle au format strict `AAAA-MM-JJ` (sans tolérance). */
export function parseStrictIsoDate(value: unknown): string | null {
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
    const date = new Date(Date.UTC(year, month - 1, day));
    if (
        Number.isNaN(date.getTime()) ||
        date.getUTCFullYear() !== year ||
        date.getUTCMonth() !== month - 1 ||
        date.getUTCDate() !== day
    ) {
        return null;
    }
    return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function isoToUtcMs(iso: string): number {
    const [year, month, day] = iso.split("-").map(Number);
    return Date.UTC(year, month - 1, day);
}

function shiftIsoDate(iso: string, days: number): string {
    const shifted = new Date(isoToUtcMs(iso) + days * 86_400_000);
    return shifted.toISOString().slice(0, 10);
}

/**
 * Résout la date d'Almanax depuis le filtre `dateFrom` (ou aujourd'hui Europe/Paris).
 * Accepte aussi les mots relatifs simples (`aujourd'hui`, `demain`, `hier`).
 * Refuse toute date invalide ou hors de ± `ALMANAX_MAX_OFFSET_DAYS`.
 */
export function resolveAlmanaxDateInput(
    rawDateFrom: string | null | undefined,
    now: Date = new Date(),
): AlmanaxDateResolution {
    const today = parisCivilDate(now);
    const raw = typeof rawDateFrom === "string" ? rawDateFrom.trim() : "";
    const folded = raw
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[’']/g, " ")
        .replace(/\s+/g, " ")
        .trim();

    let candidate: string | null;
    if (!folded || folded === "aujourd hui" || folded === "aujourdhui" || folded === "today") {
        candidate = today;
    } else if (folded === "demain" || folded === "tomorrow") {
        candidate = shiftIsoDate(today, 1);
    } else if (folded === "hier" || folded === "yesterday") {
        candidate = shiftIsoDate(today, -1);
    } else {
        candidate = parseStrictIsoDate(raw);
    }

    if (!candidate) return { ok: false, error: "invalid" };
    const diffDays = Math.round((isoToUtcMs(candidate) - isoToUtcMs(today)) / 86_400_000);
    if (Math.abs(diffDays) > ALMANAX_MAX_OFFSET_DAYS) return { ok: false, error: "out_of_range" };
    return { ok: true, date: candidate };
}

/** Récupère l'Almanax d'un jour validé. Ne jette jamais, retourne un échec typé. */
export async function fetchAlmanaxForDate(
    date: string,
    options: { signal?: AbortSignal } = {},
): Promise<{ success: boolean; data?: AlmanaxData; error?: string }> {
    const safeDate = parseStrictIsoDate(date);
    if (!safeDate) return { success: false, error: "Date invalide" };

    const url = `${ALMANAX_API_ORIGIN}/dofus2/fr/almanax/${safeDate}`;
    try {
        const signal = options.signal ?? AbortSignal.timeout(ALMANAX_FETCH_TIMEOUT_MS);
        const res = await fetch(url, {
            headers: {
                Accept: "application/json",
                "User-Agent": "SigilOS/1.0",
            },
            signal,
            next: { revalidate: 3600 },
        });
        if (!res.ok) {
            logger.warn("[Almanax] réponse en erreur", { status: res.status });
            return { success: false, error: "Impossible de charger l'Almanax" };
        }
        const payload: unknown = await res.json();
        if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
            return { success: false, error: "Réponse Almanax invalide" };
        }
        return { success: true, data: payload as AlmanaxData };
    } catch (error) {
        logger.warn("[Almanax] échec de récupération", {
            error: error instanceof Error ? error.message : "Erreur inconnue",
        });
        return { success: false, error: "Impossible de charger l'Almanax" };
    }
}
