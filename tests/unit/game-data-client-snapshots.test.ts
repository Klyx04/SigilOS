/**
 * Lot 2 — contrat pur des snapshots du client Dofus (outil privé `client-siphon`).
 * Bornes du manifeste, datasets allowlist, rétention et chemins de stockage.
 */

import { describe, expect, it } from "vitest";
import {
    GAME_DATA_CLIENT_DATASET_LABEL,
    GAME_DATA_CLIENT_DATASET_NAMES,
    GAME_DATA_SNAPSHOT_MAX_DATASET_GZIP_BYTES,
    GAME_DATA_SNAPSHOT_MAX_MANIFEST_BYTES,
    GAME_DATA_SNAPSHOT_RETENTION_COUNT,
    clientSnapshotDatasetFilename,
    clientSnapshotDiffHasChanges,
    clientSnapshotStorageSegments,
    clientSnapshotTransportManifestSchema,
    isGameDataClientDatasetName,
    selectClientSnapshotsToPrune,
    summarizeClientSnapshotManifest,
    type ClientSnapshotTransportManifest,
    type PrunableSnapshotRow,
} from "@/lib/game-data-client-snapshots";

const SHA_A = "a".repeat(64);
const SHA_B = "b".repeat(64);

function datasetMeta(overrides: Record<string, unknown> = {}) {
    return {
        name: "items",
        key: "id",
        schema_version: 1,
        count: 10,
        sha256: SHA_A,
        source_root: "itemsdataroot",
        source_sha256: SHA_B,
        content_sha256: SHA_A,
        gzip_sha256: SHA_B,
        gzip_bytes: 1024,
        ndjson_bytes: 2048,
        ...overrides,
    };
}

function manifest(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        transport_schema: 1,
        created_at: "2026-12-23T12:00:00Z",
        tool: { name: "client-siphon", version: "0.3.0" },
        client: {
            version: "3.8.8.17",
            build_date: "2026-12-15T07:46:07+00:00",
            config_url: "https://example.invalid/config.json",
            environment: "release",
            unity_version: "6000.3.16f1",
        },
        snapshot_schema: 1,
        snapshot_sha256: SHA_A,
        generated_at: "2026-12-23T12:00:00Z",
        datasets: [datasetMeta()],
        diff: {
            from: { version: "3.8.4.9", snapshot_sha256: SHA_B, generated_at: "2026-12-22T12:00:00Z" },
            to: { version: "3.8.8.17", snapshot_sha256: SHA_A, generated_at: "2026-12-23T12:00:00Z" },
            anomaly: false,
            anomalies: [],
            datasets: {
                items: { old_count: 9, new_count: 10, added: 1, removed: 0, modified: 2 },
            },
        },
        changes: {
            content_sha256: SHA_A,
            gzip_sha256: SHA_B,
            gzip_bytes: 512,
            ndjson_bytes: 1024,
            count: 3,
            datasets: {
                items: { count: 3, total: 3, truncated: 0, added: 1, removed: 0, modified: 2 },
            },
        },
        ...overrides,
    };
}

describe("datasets client Dofus — registre", () => {
    it("expose les 31 datasets canoniques, uniques, avec un libellé FR", () => {
        expect(GAME_DATA_CLIENT_DATASET_NAMES).toHaveLength(31);
        expect(new Set(GAME_DATA_CLIENT_DATASET_NAMES).size).toBe(31);
        for (const name of GAME_DATA_CLIENT_DATASET_NAMES) {
            expect(isGameDataClientDatasetName(name)).toBe(true);
            expect(GAME_DATA_CLIENT_DATASET_LABEL[name]).toBeTruthy();
        }
        expect(isGameDataClientDatasetName("inconnu")).toBe(false);
        expect(isGameDataClientDatasetName("ITEMS")).toBe(false);
    });
});

describe("manifeste de transport — Zod borné", () => {
    it("accepte un manifeste valide complet", () => {
        const parsed = clientSnapshotTransportManifestSchema.safeParse(manifest());
        expect(parsed.success).toBe(true);
        if (parsed.success) {
            expect(parsed.data.datasets[0].name).toBe("items");
            expect(clientSnapshotDiffHasChanges(parsed.data.diff ?? null)).toBe(true);
            const summary = summarizeClientSnapshotManifest(parsed.data);
            expect(summary).toMatchObject({
                datasetCount: 1,
                totalRecords: 10,
                totalGzipBytes: 1024,
                hasChanges: true,
                anomaly: false,
                diffFromVersion: "3.8.4.9",
            });
        }
    });

    it("accepte une première version (diff et changes null)", () => {
        const parsed = clientSnapshotTransportManifestSchema.safeParse({
            ...manifest(),
            diff: null,
            changes: null,
        });
        expect(parsed.success).toBe(true);
        if (parsed.success) {
            expect(clientSnapshotDiffHasChanges(parsed.data.diff ?? null)).toBe(false);
            expect(summarizeClientSnapshotManifest(parsed.data).hasChanges).toBe(false);
        }
    });

    it("refuse un dataset inconnu, dupliqué ou hors bornes", () => {
        expect(
            clientSnapshotTransportManifestSchema.safeParse(
                manifest({ datasets: [datasetMeta({ name: "dropped_dataset" })] }),
            ).success,
        ).toBe(false);
        expect(
            clientSnapshotTransportManifestSchema.safeParse(
                manifest({ datasets: [datasetMeta(), datasetMeta()], changes: null, diff: null }),
            ).success,
        ).toBe(false);
        expect(
            clientSnapshotTransportManifestSchema.safeParse(
                manifest({
                    datasets: [datasetMeta({ gzip_bytes: GAME_DATA_SNAPSHOT_MAX_DATASET_GZIP_BYTES + 1 })],
                }),
            ).success,
        ).toBe(false);
        expect(
            clientSnapshotTransportManifestSchema.safeParse(
                manifest({ datasets: [datasetMeta({ sha256: "pas-un-sha" })] }),
            ).success,
        ).toBe(false);
    });

    it("refuse une version client avec traversée de chemin et un sha de snapshot invalide", () => {
        const base = manifest() as Record<string, unknown>;
        const client = { ...(base.client as Record<string, unknown>) };
        expect(
            clientSnapshotTransportManifestSchema.safeParse({
                ...base,
                client: { ...client, version: "../3.8.8.17" },
            }).success,
        ).toBe(false);
        expect(
            clientSnapshotTransportManifestSchema.safeParse({
                ...base,
                snapshot_sha256: "z".repeat(64),
            }).success,
        ).toBe(false);
    });

    it("refuse un diff non vide sans journal de changements", () => {
        const parsed = clientSnapshotTransportManifestSchema.safeParse(manifest({ changes: null }));
        expect(parsed.success).toBe(false);
    });

    it("refuse des changements pour un dataset absent du manifeste", () => {
        const parsed = clientSnapshotTransportManifestSchema.safeParse(
            manifest({
                changes: {
                    content_sha256: SHA_A,
                    gzip_sha256: SHA_B,
                    gzip_bytes: 512,
                    ndjson_bytes: 1024,
                    count: 3,
                    datasets: {
                        monsters: { count: 3, total: 3, truncated: 0, added: 1, removed: 0, modified: 2 },
                    },
                },
            }),
        );
        expect(parsed.success).toBe(false);
    });

    it("refuse un manifeste trop gros (garde de taille)", () => {
        expect(GAME_DATA_SNAPSHOT_MAX_MANIFEST_BYTES).toBeGreaterThan(0);
        const big = manifest({
            changes: {
                ...(manifest().changes as Record<string, unknown>),
                count: 20_001,
            },
        });
        expect(clientSnapshotTransportManifestSchema.safeParse(big).success).toBe(false);
    });

    it("le manifeste typé est sérialisable et conserve les compteurs", () => {
        const parsed = clientSnapshotTransportManifestSchema.parse(manifest());
        const typed: ClientSnapshotTransportManifest = parsed;
        expect(JSON.parse(JSON.stringify(typed)).datasets[0].name).toBe("items");
    });
});

describe("stockage — chemins bornés", () => {
    it("construit des segments validés (version + sha tronqué)", () => {
        expect(clientSnapshotStorageSegments("3.8.8.17", SHA_A)).toEqual([
            "game-data",
            "snapshots",
            "3.8.8.17",
            SHA_A.slice(0, 12),
        ]);
        expect(() => clientSnapshotStorageSegments("../etc", SHA_A)).toThrow();
        expect(() => clientSnapshotStorageSegments("3.8.8.17", "abc")).toThrow();
    });

    it("refuse un nom de dataset hors allowlist", () => {
        expect(clientSnapshotDatasetFilename("items")).toBe("items.ndjson.gz");
        expect(() => clientSnapshotDatasetFilename("../../evil")).toThrow();
    });
});

describe("rétention bornée", () => {
    const now = new Date("2026-12-23T12:00:00Z");
    function row(partial: Partial<PrunableSnapshotRow> & { id: string }): PrunableSnapshotRow {
        return {
            status: "COMPLETE",
            snapshotSha256: SHA_A,
            clientVersion: "3.8.4.9",
            completedAt: new Date("2026-12-20T12:00:00Z"),
            receivedAt: new Date("2026-12-20T12:00:00Z"),
            createdAt: new Date("2026-12-20T12:00:00Z"),
            ...partial,
        };
    }

    it("garde les 2 dernières versions complètes et supprime les plus anciennes", () => {
        const rows = [
            row({ id: "old", completedAt: new Date("2026-12-01T12:00:00Z") }),
            row({ id: "mid", completedAt: new Date("2026-12-10T12:00:00Z") }),
            row({ id: "new", completedAt: new Date("2026-12-20T12:00:00Z") }),
        ];
        const pruned = selectClientSnapshotsToPrune(rows, { now });
        expect(GAME_DATA_SNAPSHOT_RETENTION_COUNT).toBe(2);
        expect(pruned.map((r) => r.id)).toEqual(["old"]);
    });

    it("supprime les brouillons de plus de 7 jours et garde les récents", () => {
        const rows = [
            row({
                id: "draft-old",
                status: "RECEIVING",
                completedAt: null,
                receivedAt: new Date("2026-12-10T12:00:00Z"),
            }),
            row({
                id: "draft-new",
                status: "RECEIVING",
                completedAt: null,
                receivedAt: new Date("2026-12-23T06:00:00Z"),
            }),
        ];
        const pruned = selectClientSnapshotsToPrune(rows, { now });
        expect(pruned.map((r) => r.id)).toEqual(["draft-old"]);
    });

    it("ne supprime rien quand tout tient dans la rétention", () => {
        const rows = [row({ id: "a" }), row({ id: "b" })];
        expect(selectClientSnapshotsToPrune(rows, { now })).toEqual([]);
    });
});
