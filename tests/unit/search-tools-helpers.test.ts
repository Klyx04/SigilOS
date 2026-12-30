import { describe, expect, it } from "vitest";
import {
    clampToolLimit,
    formatDateFr,
    isSignalAborted,
    matchesSearchText,
    normalizeForSearch,
    resolveEventPeriodWindow,
    stripHtmlToText,
    truncateText,
} from "@/lib/search/tool-helpers";

describe("helpers des outils copilote", () => {
    it("borne le plafond de cartes entre 1 et perDomainCards", () => {
        expect(clampToolLimit(50)).toBe(8);
        expect(clampToolLimit(2)).toBe(2);
        expect(clampToolLimit(0)).toBe(1);
        expect(clampToolLimit(Number.NaN)).toBe(8);
    });

    it("normalise accents, casse et ponctuation", () => {
        expect(normalizeForSearch("  Ciré Momoré ! ")).toBe("cire momore");
        expect(normalizeForSearch("Épée du Jugement")).toBe("epee du jugement");
    });

    it("tolère accents et fautes de frappe simples", () => {
        expect(matchesSearchText("cire momore", ["Ciré Momoré"])).toBe(true);
        expect(matchesSearchText("momoire", ["Ciré Momoré"])).toBe(true);
        expect(matchesSearchText("donjon bouftou", ["Donjon du Bouftou Royal"])).toBe(true);
        expect(matchesSearchText("introuvable", ["Ciré Momoré"])).toBe(false);
        expect(matchesSearchText("", ["n'importe quoi"])).toBe(true);
    });

    it("tronque proprement et retire les caractères de contrôle", () => {
        expect(truncateText("abcdefgh", 5)).toBe("abcd…");
        expect(truncateText("a\u0007b", 10)).toBe("ab");
        expect(truncateText(null, 10)).toBe("");
        expect(truncateText("court", 10)).toBe("court");
    });

    it("formate les dates en français", () => {
        const date = new Date("2026-12-30T14:05:00Z");
        expect(formatDateFr(date)).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
        expect(formatDateFr("pas une date")).toBe("");
    });

    it("nettoie le HTML du règlement sans exécuter ni garder les balises", () => {
        const html =
            "<h2>Règles</h2><p>Respect &amp; entraide.</p><style>.x{color:red}</style><script>alert('x')</script><p>Fin</p>";
        const text = stripHtmlToText(html, 600);
        expect(text).toContain("Règles");
        expect(text).toContain("Respect & entraide.");
        expect(text).toContain("Fin");
        expect(text).not.toContain("<");
        expect(text).not.toContain("alert");
        expect(text).not.toContain("color:red");
        expect(stripHtmlToText(`<p>${"a".repeat(1000)}</p>`, 50).length).toBeLessThanOrEqual(50);
        expect(stripHtmlToText("<p> </p>", 600)).toBe("");
    });

    it("calcule les fenêtres de période des événements", () => {
        const now = new Date(2026, 11, 30, 12, 0, 0); // mercredi 30/12/2026

        const today = resolveEventPeriodWindow("today", null, null, now);
        expect(today.endGte?.getHours()).toBe(0);
        expect(today.startLte?.getHours()).toBe(23);

        const tomorrow = resolveEventPeriodWindow("tomorrow", null, null, now);
        expect(tomorrow.endGte?.getDate()).toBe(31);

        const weekend = resolveEventPeriodWindow("weekend", null, null, now);
        // Samedi 2 janvier 2027 → dimanche 3 janvier 2027
        expect(weekend.endGte?.getDay()).toBe(6);
        expect(weekend.startLte?.getDay()).toBe(0);

        const past = resolveEventPeriodWindow("past", null, null, now);
        expect(past.order).toBe("desc");
        expect(past.endLte).toEqual(now);

        const upcoming = resolveEventPeriodWindow("upcoming", null, null, now);
        expect(upcoming.endGte).toEqual(now);
        expect(upcoming.order).toBe("asc");

        const bounded = resolveEventPeriodWindow("upcoming", "2026-12-30", "2026-12-31", now);
        expect(bounded.endGte).toBeTruthy();
        expect(bounded.startLte?.getDate()).toBe(31);
        expect(bounded.startLte?.getHours()).toBe(23);
    });

    it("détecte un signal AbortSignal annulé", () => {
        const controller = new AbortController();
        expect(isSignalAborted(controller.signal)).toBe(false);
        controller.abort();
        expect(isSignalAborted(controller.signal)).toBe(true);
        expect(isSignalAborted(undefined)).toBe(false);
    });
});
