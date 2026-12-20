/**
 * Dashboard — gardes d'accès des actions appelées par les sections.
 *
 * Les sections serveur sont streamées indépendamment : chaque action qu'elles
 * appellent doit rester fail-closed pour elle-même (RBAC dans l'action, jamais
 * seulement dans la page).
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const read = (rel: string) => readFileSync(rel, "utf8");

function sliceFrom(code: string, start: string): string {
    const from = code.indexOf(start);
    expect(from, `fonction absente : ${start}`).toBeGreaterThan(-1);
    const to = code.indexOf("export async function", from + start.length);
    const toConst = code.indexOf("export const", from + start.length);
    const candidates = [to, toConst].filter((index) => index > from);
    const end = candidates.length > 0 ? Math.min(...candidates) : code.length;
    return code.slice(from, end);
}

describe("dashboard — gardes RBAC des lectures", () => {
    it("le calendrier du dashboard exige l'accès calendrier avant de lire", () => {
        const fn = sliceFrom(read("src/server/actions/calendar-actions.ts"), "export async function getDashboardCalendar");
        expect(fn).toMatch(/ctx\.canViewCalendar/);
    });

    it("la présence exige l'appartenance à la guilde avant Redis", () => {
        const fn = sliceFrom(read("src/server/actions/presence-actions.ts"), "export const getActivePresence");
        expect(fn).toContain("assertGuildMemberAccess(guildId)");
        expect(fn.indexOf("assertGuildMemberAccess(guildId)")).toBeLessThan(fn.indexOf("PresenceManager.getActiveUserIds"));
    });

    it("le flux d'activité refuse un non-membre avant de lire le cache", () => {
        const fn = sliceFrom(read("src/server/actions/unified-activity-actions.ts"), "export async function getUnifiedGuildActivity");
        expect(fn).toContain("if (!user.isAuthenticated || !user.isMember) return [];");
        expect(fn.indexOf("!user.isMember")).toBeLessThan(fn.indexOf("redis.get(cacheKey)"));
    });

    it("le compteur de sondages vérifie le module polls", () => {
        const fn = sliceFrom(read("src/server/actions/poll-actions.ts"), "export async function getActivePollsCount");
        expect(fn).toContain("!ctx.isMember || !ctx.canViewPolls");
    });
});
