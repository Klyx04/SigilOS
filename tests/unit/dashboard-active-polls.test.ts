/**
 * Dashboard — compteur de sondages actifs sans charger tout le module.
 *
 * `getPolls` chargeait tous les sondages, leurs options et les compteurs de
 * votes pour n'afficher qu'un nombre dans « Aujourd'hui ». Le verrou exige un
 * comptage dédié, gardé côté serveur, qui ne lit jamais la liste complète.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const POLL_ACTIONS = "src/server/actions/poll-actions.ts";
const source = () => readFileSync(POLL_ACTIONS, "utf8");

function slice(code: string, start: string): string {
    const from = code.indexOf(start);
    expect(from, `fonction absente : ${start}`).toBeGreaterThan(-1);
    const to = code.indexOf("export async function", from + start.length);
    return to > from ? code.slice(from, to) : code.slice(from);
}

describe("getActivePollsCount — compteur léger", () => {
    it("garde l'authentification et la permission avant de compter", () => {
        const fn = slice(source(), "export async function getActivePollsCount");
        expect(fn).toContain("await auth()");
        expect(fn).toContain("checkGuildPermission");
        expect(fn).toContain("ctx.canViewPolls");
        expect(fn).toContain('status: "ACTIVE"');
    });

    it("ne charge jamais la liste complète des sondages", () => {
        const fn = slice(source(), "export async function getActivePollsCount");
        expect(fn).toContain("db.poll.count");
        expect(fn).not.toContain("db.poll.findMany");
        expect(fn).not.toContain("options:");
    });

    it("clôt les sondages expirés avant de compter", () => {
        const fn = slice(source(), "export async function getActivePollsCount");
        expect(fn).toContain("lazyClosePollsForGuild");
        expect(fn).toContain("guildId: internalGuildId");
    });
});
