/**
 * `createNotification` — helper serveur interne (plus une Server Action) et borné.
 *
 * Le trou P0 : le helper vivait dans un fichier `"use server"`, donc exposé comme
 * action publique appelable sans auth, avec titre/message/lien non bornés.
 * Ici on verrouille :
 * ① le fichier `src/server/notifications/create.ts` n'est pas une Server Action ;
 * ② `notification-actions.ts` ne l'exporte plus, et aucun import ne pointe encore
 *    vers l'ancien emplacement ;
 * ③ les bornes Zod (titre ≤ 160, message ≤ 1000, lien interne ou https) refusent
 *    les entrées hors limites sans écrire en base.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

vi.mock("@/lib/logger", () => ({
    logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("@/lib/redis", () => ({
    redis: { del: vi.fn().mockResolvedValue(1) },
}));

const { mockDb } = vi.hoisted(() => ({
    mockDb: {
        guildConfig: { findUnique: vi.fn() },
        userProfile: { findUnique: vi.fn() },
        notification: { create: vi.fn() },
    },
}));

vi.mock("@/lib/prisma", () => ({ db: mockDb }));

import { logger } from "@/lib/logger";
import { createNotification } from "@/server/notifications/create";

const mockedWarn = logger.warn as unknown as ReturnType<typeof vi.fn>;

function sourceFiles(dir: string): string[] {
    const out: string[] = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (["node_modules", ".next", ".git"].includes(entry.name)) continue;
        const full = join(dir, entry.name);
        if (entry.isDirectory()) out.push(...sourceFiles(full));
        else if (/\.(ts|tsx|js|mjs)$/.test(entry.name)) out.push(full);
    }
    return out;
}

describe("createNotification — module serveur interne, plus une Server Action", () => {
    const root = process.cwd();

    it("le nouveau module n'est pas marqué `use server`", () => {
        const source = readFileSync(resolve(root, "src/server/notifications/create.ts"), "utf8");
        const hasUseServerDirective = source
            .split("\n")
            .slice(0, 5)
            .some((line) => /^\s*["']use server["']\s*;?\s*$/.test(line));
        expect(hasUseServerDirective).toBe(false);
        expect(source).toContain("export async function createNotification");
    });

    it("notification-actions.ts n'exporte plus createNotification", () => {
        const source = readFileSync(
            resolve(root, "src/server/actions/notification-actions.ts"),
            "utf8",
        );
        expect(source).not.toMatch(/export\s+async\s+function\s+createNotification/);
    });

    it("aucun fichier de src n'importe encore createNotification depuis notification-actions", () => {
        const files = sourceFiles(resolve(root, "src"));
        const staticImport = /import\s*\{[^}]*\bcreateNotification\b[^}]*\}\s*from\s*["'][^"']*notification-actions["']/;
        const dynamicImport = /const\s*\{[^}]*\bcreateNotification\b[^}]*\}\s*=\s*await\s+import\(\s*["'][^"']*notification-actions["']\s*\)/;

        const offenders = files.filter((file) => {
            const source = readFileSync(file, "utf8");
            return staticImport.test(source) || dynamicImport.test(source);
        });

        expect(offenders).toEqual([]);
    });
});

describe("createNotification — validation Zod bornée", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockDb.guildConfig.findUnique.mockResolvedValue(null);
        mockDb.userProfile.findUnique.mockResolvedValue(null);
        mockDb.notification.create.mockResolvedValue({ id: "n1" });
    });

    it("écrit une notification valide (lien interne)", async () => {
        await createNotification(
            "user-1",
            "SYSTEM_INFO",
            "Titre",
            "Message",
            "/dashboard/guild-1",
            "guild-1",
        );

        expect(mockDb.notification.create).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    userId: "user-1",
                    title: "Titre",
                    message: "Message",
                    link: "/dashboard/guild-1",
                    guildId: "guild-1",
                }),
            }),
        );
    });

    it("accepte une URL https (cas réel : lien de sondage construit avec getAppBaseUrl)", async () => {
        await createNotification(
            "user-1",
            "SYSTEM_INFO",
            "Sondage",
            "Décision prise",
            "https://sigilos.fr/dashboard/guild-1/sondages/p1",
            "guild-1",
        );

        expect(mockDb.notification.create).toHaveBeenCalledTimes(1);
    });

    it("refuse un titre de plus de 160 caractères", async () => {
        await createNotification(
            "user-1",
            "SYSTEM_INFO",
            "x".repeat(161),
            "Message",
            "/lien",
            "guild-1",
        );

        expect(mockDb.notification.create).not.toHaveBeenCalled();
        expect(mockedWarn).toHaveBeenCalled();
    });

    it("refuse un message de plus de 1000 caractères", async () => {
        await createNotification(
            "user-1",
            "SYSTEM_INFO",
            "Titre",
            "x".repeat(1001),
            "/lien",
            "guild-1",
        );

        expect(mockDb.notification.create).not.toHaveBeenCalled();
        expect(mockedWarn).toHaveBeenCalled();
    });

    it("refuse les liens hors politique (javascript, http, protocol-relative)", async () => {
        for (const link of [
            "javascript:alert(1)",
            "http://exemple.test/x",
            "//exemple.test/x",
            "/../secret",
        ]) {
            vi.clearAllMocks();
            mockDb.guildConfig.findUnique.mockResolvedValue(null);
            mockDb.userProfile.findUnique.mockResolvedValue(null);

            await createNotification("user-1", "SYSTEM_INFO", "Titre", "Message", link, "guild-1");

            expect(mockDb.notification.create, link).not.toHaveBeenCalled();
        }
    });
});
