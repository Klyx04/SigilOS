/**
 * Lot 2 — authentification machine de l'ingestion (secret dédié, temps constant, fail-closed).
 */

import { describe, expect, it } from "vitest";
import {
    GAME_DATA_INGEST_SECRET_ENV,
    GAME_DATA_INGEST_SECRET_HEADER,
    verifyGameDataIngestSecret,
} from "@/lib/game-data-ingest-auth";

function req(header: string | null) {
    return {
        headers: {
            get(name: string) {
                return name.toLowerCase() === GAME_DATA_INGEST_SECRET_HEADER ? header : null;
            },
        },
    };
}

const SECRET = "0123456789abcdef0123456789abcdef";

describe("verifyGameDataIngestSecret", () => {
    it("accepte le secret exact (en-tête dédié)", () => {
        expect(verifyGameDataIngestSecret(req(SECRET), { [GAME_DATA_INGEST_SECRET_ENV]: SECRET })).toBe(true);
    });

    it("refuse sans secret configuré côté serveur (fail-closed)", () => {
        expect(verifyGameDataIngestSecret(req(SECRET), {})).toBe(false);
        expect(verifyGameDataIngestSecret(req(SECRET), { [GAME_DATA_INGEST_SECRET_ENV]: "" })).toBe(false);
    });

    it("refuse un secret serveur trop court", () => {
        expect(verifyGameDataIngestSecret(req("court"), { [GAME_DATA_INGEST_SECRET_ENV]: "court" })).toBe(false);
    });

    it("refuse un en-tête absent, faux ou de longueur différente", () => {
        const env = { [GAME_DATA_INGEST_SECRET_ENV]: SECRET };
        expect(verifyGameDataIngestSecret(req(null), env)).toBe(false);
        expect(verifyGameDataIngestSecret(req(""), env)).toBe(false);
        expect(verifyGameDataIngestSecret(req(SECRET.slice(0, -1) + "x"), env)).toBe(false);
        expect(verifyGameDataIngestSecret(req(SECRET + "x"), env)).toBe(false);
        // un CRON_SECRET ne doit jamais ouvrir l'ingestion
        expect(verifyGameDataIngestSecret(req(SECRET), { CRON_SECRET: SECRET })).toBe(false);
    });
});
