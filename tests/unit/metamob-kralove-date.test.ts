/**
 * 🔗 Metamob `/v1/kralove` — le paramètre `from` n'accepte que `YYYY-MM-DD`
 * (doc officielle `help/api` : « Start date in `YYYY-MM-DD` format (`400` if the
 * format or the date is invalid) »).
 *
 * Constat bêta du 20/12/2026 : le dashboard envoyait `now.toISOString()` complet
 * (`2026-12-20T19:23:04.283Z`) → 400 à chaque chargement, loggé en `error`
 * (bruit Sentry). Ce filet verrouille la normalisation + le niveau de log.
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { toKralamoureDateOnly } from "@/lib/metamob-client";

const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
const codeOnly = (source: string) =>
    source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

describe("Metamob Kralove — date `from` au format YYYY-MM-DD", () => {
    it("normalise un Date ou un ISO complet en date UTC seule", () => {
        expect(toKralamoureDateOnly(new Date("2026-12-20T19:23:04.283Z"))).toBe("2026-12-20");
        expect(toKralamoureDateOnly("2026-12-20T19:23:04.283Z")).toBe("2026-12-20");
        expect(toKralamoureDateOnly("2026-12-20")).toBe("2026-12-20");
        expect(toKralamoureDateOnly("2026-01-01T00:30:00+02:00")).toBe("2025-12-31");
    });

    it("refuse une valeur illisible (le client n'envoie alors pas de `from`)", () => {
        expect(toKralamoureDateOnly("pas-une-date")).toBeUndefined();
        expect(toKralamoureDateOnly("")).toBeUndefined();
        expect(toKralamoureDateOnly(null)).toBeUndefined();
        expect(toKralamoureDateOnly(undefined)).toBeUndefined();
    });

    it("le client n'envoie jamais un `from` brut non normalisé", () => {
        const code = codeOnly(read("src/lib/metamob-client.ts"));
        expect(code).toContain("toKralamoureDateOnly(options?.from)");
        const start = code.indexOf("export async function getKralamoureEvents");
        const body = code.slice(start, start + 900);
        expect(body).not.toContain('params.set("from", options.from)');
        expect(body).toContain("fromDate");
    });

    it("les appelants passent une date simple et le dashboard ne logge plus en `error`", () => {
        const eventActions = codeOnly(read("src/server/actions/event-actions.ts"));
        expect(eventActions).toContain("toISOString().slice(0, 10)");
        expect(eventActions).not.toContain('logger.error("[getUpcomingGuildEvents] Failed to fetch Kralamoure events:"');
        expect(eventActions).toContain('logger.warn("[getUpcomingGuildEvents] Failed to fetch Kralamoure events:"');
        const calendar = codeOnly(read("src/server/actions/calendar-actions.ts"));
        expect(calendar).toContain("from: start.toISOString().slice(0, 10)");
    });

    it("la référence documente la route Kralove et le format de `from`", () => {
        const doc = read("docs/reference/METAMOB-API.md");
        expect(doc).toContain("GET /v1/kralove");
        expect(doc).toContain("YYYY-MM-DD");
    });
});
