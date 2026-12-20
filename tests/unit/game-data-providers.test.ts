/**
 * Lot 0 — socle providers game-data : contrat de sources, capacités et bascule désactivable.
 *
 * Ce qui est verrouillé ici :
 *  · la curation God est toujours en tête de chaîne (jamais écrasée) ;
 *  · le client est la source primaire, DofusDB/Dofensive l'enrichissement/secours ;
 *  · un provider désactivé par variable d'environnement sort de la chaîne, et un
 *    siphon qui en dépend échoue explicitement (fail-closed, jamais de repli muet).
 */

import { describe, expect, it } from "vitest";
import {
    GAME_DATA_PROVIDERS,
    assertGameDataProviderEnabled,
    isGameDataProviderEnabled,
    resolveGameDataProviderChain,
    type GameDataCapability,
} from "@/lib/game-data-providers";

describe("game-data providers — contrat de sources", () => {
    it("déclare la curation God en tête de chaîne, pour toute capacité", () => {
        const chain = resolveGameDataProviderChain("items", { env: {} });
        expect(chain[0]).toBe("god-curation");
    });

    it("client = source primaire, DofusDB puis Dofensive = enrichissement/secours", () => {
        expect(resolveGameDataProviderChain("items", { env: {} })).toEqual([
            "god-curation",
            "client",
            "dofusdb",
        ]);
        expect(resolveGameDataProviderChain("monsters", { env: {} })).toEqual([
            "god-curation",
            "client",
            "dofusdb",
            "dofensive",
        ]);
    });

    it("ne renvoie que les providers qui déclarent la capacité demandée", () => {
        const recipes = resolveGameDataProviderChain("recipes", { env: {} });
        expect(recipes).toContain("client");
        expect(recipes).toContain("dofusdb");
        expect(recipes).not.toContain("dofensive");
    });

    it("toute capacité déclarée a au moins un provider en dehors de la curation", () => {
        const capabilities: GameDataCapability[] = [
            "items",
            "item_sets",
            "recipes",
            "effects",
            "characteristics",
            "monsters",
            "spells",
            "dungeons",
            "quests",
            "achievements",
            "images",
        ];
        for (const capability of capabilities) {
            const chain = resolveGameDataProviderChain(capability, { env: {} });
            expect(chain.length).toBeGreaterThan(1);
        }
    });

    it("chaque provider a un rôle et des capacités bornées (registre fermé)", () => {
        const ids = GAME_DATA_PROVIDERS.map((p) => p.id);
        expect(new Set(ids).size).toBe(ids.length);
        for (const provider of GAME_DATA_PROVIDERS) {
            expect(provider.capabilities.length).toBeGreaterThan(0);
            if (provider.id === "god-curation") expect(provider.role).toBe("curation");
            if (provider.id === "client") expect(provider.role).toBe("primary");
            if (provider.id === "dofusdb" || provider.id === "dofensive") {
                expect(provider.role).toBe("enrichment-fallback");
            }
        }
    });
});

describe("game-data providers — bascule désactivable", () => {
    it("désactive un provider avec off/false/0/disabled, insensible à la casse", () => {
        for (const value of ["off", "OFF", "false", "0", "disabled"]) {
            expect(isGameDataProviderEnabled("dofusdb", { GAME_DATA_PROVIDER_DOFUSDB: value })).toBe(false);
        }
        expect(isGameDataProviderEnabled("dofusdb", {})).toBe(true);
        expect(isGameDataProviderEnabled("dofusdb", { GAME_DATA_PROVIDER_DOFUSDB: "on" })).toBe(true);
    });

    it("retire un provider désactivé de la chaîne de résolution", () => {
        expect(
            resolveGameDataProviderChain("items", { env: { GAME_DATA_PROVIDER_DOFUSDB: "off" } }),
        ).toEqual(["god-curation", "client"]);
        expect(
            resolveGameDataProviderChain("dungeons", { env: { GAME_DATA_PROVIDER_CLIENT: "off" } }),
        ).toEqual(["god-curation", "dofusdb", "dofensive"]);
    });

    it("la curation God n'est jamais désactivable", () => {
        expect(isGameDataProviderEnabled("god-curation", {})).toBe(true);
        expect(resolveGameDataProviderChain("items", { disabled: ["god-curation"] })[0]).toBe(
            "god-curation",
        );
    });

    it("un siphon qui dépend d'un provider désactivé échoue explicitement", () => {
        expect(() =>
            assertGameDataProviderEnabled("dofusdb", { GAME_DATA_PROVIDER_DOFUSDB: "off" }),
        ).toThrow(/DOFUSDB.*désactivé/i);
        expect(() => assertGameDataProviderEnabled("dofusdb", {})).not.toThrow();
    });
});
