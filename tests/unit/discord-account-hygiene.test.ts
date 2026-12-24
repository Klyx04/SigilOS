/**
 * #223 P3.2 — Révocation de session Auth.js sur APPLICATION_DEAUTHORIZED.
 *
 * Comportement corrigé (audit 24/12/2026) : un simple retrait de l'autorisation
 * SigilOS dans Discord ne doit PAS archiver les profils (ce n'est pas un départ
 * de guilde) ni supprimer la ligne `Account` (sinon la reconnexion recrée un
 * second `User`). On efface les tokens, on révoque les sessions (DB + marqueur
 * JWT), et on garde le lien Discord → User pour retrouver le même compte.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

const mockAccountFindFirst = vi.fn();
const mockAccountUpdateMany = vi.fn();
const mockAccountDeleteMany = vi.fn();
const mockSessionDeleteMany = vi.fn();
const mockProfileUpdateMany = vi.fn();
const mockRevokeUserSessions = vi.fn();
vi.mock("@/lib/prisma", () => ({
    db: {
        account: {
            findFirst: (...args: any[]) => mockAccountFindFirst(...args),
            updateMany: (...args: any[]) => mockAccountUpdateMany(...args),
            deleteMany: (...args: any[]) => mockAccountDeleteMany(...args),
        },
        session: {
            deleteMany: (...args: any[]) => mockSessionDeleteMany(...args),
        },
        userProfile: {
            updateMany: (...args: any[]) => mockProfileUpdateMany(...args),
        },
    },
}));
vi.mock("@/lib/session-revocation", () => ({
    revokeUserSessions: (...args: any[]) => mockRevokeUserSessions(...args),
}));

import { revokeDiscordAccountSession } from "@/lib/discord-account-hygiene";

beforeEach(() => {
    vi.clearAllMocks();
});

describe("revokeDiscordAccountSession (APPLICATION_DEAUTHORIZED)", () => {
    it("refuse un discordUserId invalide (fail-closed, aucun appel DB)", async () => {
        const result = await revokeDiscordAccountSession("not-a-snowflake");
        expect(result).toEqual({ revoked: false, reason: "invalid-discord-id" });
        expect(mockAccountFindFirst).not.toHaveBeenCalled();
        expect(mockAccountUpdateMany).not.toHaveBeenCalled();
    });

    it("no-op si aucun compte SigilOS n'est lié à ce discordId", async () => {
        mockAccountFindFirst.mockResolvedValue(null);
        const result = await revokeDiscordAccountSession("123456789012345678");
        expect(result).toEqual({ revoked: false, reason: "no-account" });
        expect(mockAccountUpdateMany).not.toHaveBeenCalled();
        expect(mockSessionDeleteMany).not.toHaveBeenCalled();
        expect(mockRevokeUserSessions).not.toHaveBeenCalled();
    });

    it("efface les tokens sans supprimer le lien compte, n'archive pas les profils et révoque les sessions", async () => {
        mockAccountFindFirst.mockResolvedValue({ userId: "user-42" });
        mockAccountUpdateMany.mockResolvedValue({ count: 1 });
        mockSessionDeleteMany.mockResolvedValue({ count: 3 });

        const result = await revokeDiscordAccountSession("123456789012345678");

        expect(result).toEqual({ revoked: true, userId: "user-42" });
        expect(mockAccountUpdateMany).toHaveBeenCalledWith({
            where: { userId: "user-42", provider: "discord" },
            data: expect.objectContaining({
                access_token: null,
                refresh_token: null,
                expires_at: null,
                scope: null,
            }),
        });
        expect(mockAccountDeleteMany).not.toHaveBeenCalled();
        expect(mockProfileUpdateMany).not.toHaveBeenCalled();
        expect(mockSessionDeleteMany).toHaveBeenCalledWith({ where: { userId: "user-42" } });
        expect(mockRevokeUserSessions).toHaveBeenCalledWith("user-42");
    });

    it("best-effort : une erreur DB ne throw JAMAIS (revoked=false, reason=error)", async () => {
        mockAccountFindFirst.mockRejectedValue(new Error("DB down"));
        const result = await revokeDiscordAccountSession("123456789012345678");
        expect(result).toEqual({ revoked: false, reason: "error" });
    });
});
