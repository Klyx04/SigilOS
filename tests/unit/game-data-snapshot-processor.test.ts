/**
 * Lot 2 — traitement worker d'un snapshot client : journal borné et strict, intégrité du
 * flux (octets + sha256), idempotence, alertes God uniquement sur vrais changements ou
 * anomalie (jamais sur un passage vide), retry fiable après échec d'alerte.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "crypto";
import { gzipSync } from "zlib";
import { mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

const mockFindUnique = vi.fn();
const mockChangeDeleteMany = vi.fn();
const mockSnapshotUpdateMany = vi.fn();
const mockRecordChanges = vi.fn();
const mockNotifyGod = vi.fn();
const mockEnsureChangelog = vi.fn();
const mockAutoReconcile = vi.fn();
let currentChangesPath = "";

vi.mock("@/lib/prisma", () => ({
    db: {
        gameDataSnapshot: {
            findUnique: (...args: unknown[]) => mockFindUnique(...args),
            updateMany: (...args: unknown[]) => mockSnapshotUpdateMany(...args),
        },
        gameDataChangeLog: {
            deleteMany: (...args: unknown[]) => mockChangeDeleteMany(...args),
        },
    },
}));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/game-data-changelog", async () => {
    const actual = await vi.importActual<typeof import("@/lib/game-data-changelog")>("@/lib/game-data-changelog");
    return {
        GAME_DATA_CHANGELOG_KEEP_PER_DATASET: actual.GAME_DATA_CHANGELOG_KEEP_PER_DATASET,
        recordGameDataChanges: (...args: unknown[]) => mockRecordChanges(...args),
    };
});
vi.mock("@/server/god-notifications", () => ({
    notifyGod: (...args: unknown[]) => mockNotifyGod(...args),
}));
vi.mock("@/server/game-data-snapshot-storage", () => ({
    clientSnapshotChangesPath: () => currentChangesPath,
}));
vi.mock("@/server/game-data-changelog", () => ({
    ensurePublishedClientChangelog: (...args: unknown[]) => mockEnsureChangelog(...args),
}));
vi.mock("@/server/game-data-auto-reconcile", () => ({
    maybeAutoReconcileClientSnapshot: (...args: unknown[]) => mockAutoReconcile(...args),
}));

import { processClientSnapshotCompletion } from "@/server/game-data-client-snapshot-processor";

const SHA_A = "a".repeat(64);
const SHA_B = "b".repeat(64);

let tmpDir = "";

function sha256(data: Buffer | string): string {
    return createHash("sha256").update(data).digest("hex");
}

/** Écrit un `changes.ndjson.gz` réel et renvoie la métadonnée exacte correspondante. */
function writeChanges(lines: string[]) {
    const content = Buffer.from(lines.length ? lines.join("\n") + "\n" : "", "utf8");
    const gz = gzipSync(content);
    currentChangesPath = join(tmpDir, "changes.ndjson.gz");
    writeFileSync(currentChangesPath, gz);
    return {
        content_sha256: sha256(content),
        gzip_sha256: sha256(gz),
        gzip_bytes: gz.length,
        ndjson_bytes: content.length,
        count: lines.length,
    };
}

function baseManifest(changes: Record<string, unknown> | null = null, overrides: Record<string, unknown> = {}) {
    return {
        transport_schema: 1,
        created_at: "2026-12-23T12:00:00Z",
        tool: { name: "client-siphon", version: "0.3.0" },
        client: {
            version: "3.8.8.17",
            build_date: null,
            config_url: null,
            environment: "release",
            unity_version: "6000.3.16f1",
        },
        snapshot_schema: 1,
        snapshot_sha256: SHA_A,
        generated_at: "2026-12-23T12:00:00Z",
        datasets: [
            {
                name: "items",
                key: "id",
                schema_version: 1,
                count: 2,
                sha256: SHA_A,
                content_sha256: SHA_A,
                gzip_sha256: SHA_B,
                gzip_bytes: 100,
                ndjson_bytes: 200,
            },
        ],
        diff: {
            from: { version: "3.8.4.9", snapshot_sha256: SHA_B, generated_at: null },
            to: { version: "3.8.8.17", snapshot_sha256: SHA_A, generated_at: null },
            anomaly: false,
            anomalies: [],
            datasets: {
                items: { old_count: 1, new_count: 2, added: 1, removed: 0, modified: 1 },
            },
        },
        changes: changes
            ? {
                  ...changes,
                  datasets: {
                      items: {
                          count: changes.count,
                          total: changes.count,
                          truncated: 0,
                          added: 1,
                          removed: 0,
                          modified: 1,
                      },
                  },
              }
            : null,
        ...overrides,
    };
}

function snapshotRow(overrides: Record<string, unknown> = {}) {
    return {
        id: "snap_1",
        clientVersion: "3.8.8.17",
        environment: "release",
        snapshotSha256: SHA_A,
        status: "COMPLETE",
        hasChanges: true,
        anomaly: false,
        changesReceivedAt: new Date("2026-12-23T12:00:00Z"),
        changesCount: 2,
        journaledAt: null,
        journaledCount: 0,
        manifest: baseManifest(),
        ...overrides,
    };
}

const VALID_LINES = [
    JSON.stringify({
        dataset: "items",
        entityType: "item",
        entityId: "34720",
        entityName: "Sceau des Charbosaures",
        changeType: "MODIFIED",
        fields: { price: { before: 1, after: 130 } },
    }),
    JSON.stringify({
        dataset: "items",
        entityType: "item",
        entityId: "34721",
        entityName: "Nouveau",
        changeType: "NEW",
    }),
];

beforeEach(() => {
    vi.clearAllMocks();
    tmpDir = mkdtempSync(join(tmpdir(), "sigilos-snapshot-test-"));
    mockFindUnique.mockResolvedValue(snapshotRow());
    mockChangeDeleteMany.mockResolvedValue({ count: 0 });
    mockRecordChanges.mockImplementation(async (_dataset: string, entries: unknown[]) => entries.length);
    mockSnapshotUpdateMany.mockResolvedValue({ count: 1 });
    mockNotifyGod.mockResolvedValue({ success: true });
    mockEnsureChangelog.mockResolvedValue({ status: "skipped", edition: null, messageId: null, reason: "no-changes" });
    mockAutoReconcile.mockResolvedValue({ status: "skipped", reason: "prod" });
});

afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
});

describe("processClientSnapshotCompletion", () => {
    it("journalise les changements valides (strict) et alerte God", async () => {
        const changes = writeChanges(VALID_LINES);
        mockFindUnique.mockResolvedValue(
            snapshotRow({ changesCount: 2, manifest: baseManifest(changes) }),
        );

        const result = await processClientSnapshotCompletion("snap_1");
        expect(result).toMatchObject({
            skipped: false,
            invalidLines: 0,
            journaled: 2,
            alerted: true,
        });
        expect(mockChangeDeleteMany).toHaveBeenCalledWith({ where: { runId: "client-snapshot:snap_1" } });
        expect(mockRecordChanges).toHaveBeenCalledWith(
            "items",
            [
                {
                    entityType: "item",
                    entityId: "34720",
                    entityName: "Sceau des Charbosaures",
                    changeType: "MODIFIED",
                    fields: { price: { before: 1, after: 130 } },
                },
                {
                    entityType: "item",
                    entityId: "34721",
                    entityName: "Nouveau",
                    changeType: "NEW",
                    fields: null,
                },
            ],
            { runId: "client-snapshot:snap_1", strict: true },
        );
        expect(mockNotifyGod).toHaveBeenCalledTimes(1);
        const notification = mockNotifyGod.mock.calls[0][0];
        expect(notification).toMatchObject({ success: true, type: "SYSTEM" });
        // Pas de dedupeKey : un retry après échec doit pouvoir ré-alerter (la dédup de
        // notifyGod consomme sa clé avant l'écriture DB).
        expect(notification.dedupeKey).toBeUndefined();
        expect(mockSnapshotUpdateMany).toHaveBeenCalledWith({
            where: { id: "snap_1", journaledAt: null },
            data: { journaledAt: expect.any(Date), journaledCount: 2 },
        });
        expect(mockEnsureChangelog).toHaveBeenCalledWith("snap_1", { auto: true });
        expect(mockAutoReconcile).toHaveBeenCalledWith({
            id: "snap_1",
            clientVersion: "3.8.8.17",
            environment: "release",
            anomaly: false,
            hasChanges: true,
        });
    });

    it("un échec de la réconciliation auto ne fait pas échouer le snapshot (journal + changelog conservés)", async () => {
        const changes = writeChanges(VALID_LINES);
        mockFindUnique.mockResolvedValue(snapshotRow({ manifest: baseManifest(changes) }));
        mockAutoReconcile.mockRejectedValueOnce(new Error("reconcile down"));
        const result = await processClientSnapshotCompletion("snap_1");
        expect(result).toMatchObject({ skipped: false, journaled: 2, alerted: true });
        expect(mockAutoReconcile).toHaveBeenCalledTimes(1);
    });

    it("un échec du changelog Discord laisse le snapshot journalisé et remonte pour retry BullMQ", async () => {
        const changes = writeChanges(VALID_LINES);
        mockFindUnique.mockResolvedValue(snapshotRow({ manifest: baseManifest(changes) }));
        mockEnsureChangelog.mockRejectedValueOnce(new Error("Discord indisponible"));
        await expect(processClientSnapshotCompletion("snap_1")).rejects.toThrow("Discord indisponible");
        expect(mockSnapshotUpdateMany).toHaveBeenCalledTimes(1);
        expect(mockNotifyGod).toHaveBeenCalledTimes(1);
    });

    it("ligne invalide dans changes.ndjson.gz : rejette (fail-closed), rien n'est marqué traité", async () => {
        const changes = writeChanges([VALID_LINES[0], "not-json"]);
        mockFindUnique.mockResolvedValue(
            snapshotRow({ changesCount: 2, manifest: baseManifest(changes) }),
        );
        await expect(processClientSnapshotCompletion("snap_1")).rejects.toThrow(/invalide/i);
        expect(mockRecordChanges).not.toHaveBeenCalled();
        expect(mockNotifyGod).not.toHaveBeenCalled();
        expect(mockSnapshotUpdateMany).not.toHaveBeenCalled();
    });

    it("empreinte du journal différente du manifeste : rejette sans journaliser", async () => {
        const changes = writeChanges(VALID_LINES);
        mockFindUnique.mockResolvedValue(
            snapshotRow({
                manifest: baseManifest({ ...changes, content_sha256: "f".repeat(64) }),
            }),
        );
        await expect(processClientSnapshotCompletion("snap_1")).rejects.toThrow(/Empreinte/i);
        expect(mockRecordChanges).not.toHaveBeenCalled();
        expect(mockSnapshotUpdateMany).not.toHaveBeenCalled();
    });

    it("journal décompressé plus gros que le manifeste : rejette (borne mémoire)", async () => {
        const changes = writeChanges(VALID_LINES);
        mockFindUnique.mockResolvedValue(
            snapshotRow({
                manifest: baseManifest({ ...changes, ndjson_bytes: changes.ndjson_bytes - 1 }),
            }),
        );
        await expect(processClientSnapshotCompletion("snap_1")).rejects.toThrow(/volumineux/i);
        expect(mockRecordChanges).not.toHaveBeenCalled();
    });

    it("échec d'écriture du journal (strict) : rejette, aucun journaledAt, retry possible", async () => {
        const changes = writeChanges(VALID_LINES);
        mockFindUnique.mockResolvedValue(snapshotRow({ manifest: baseManifest(changes) }));
        mockRecordChanges.mockRejectedValueOnce(new Error("db down"));
        await expect(processClientSnapshotCompletion("snap_1")).rejects.toThrow("db down");
        expect(mockNotifyGod).not.toHaveBeenCalled();
        expect(mockSnapshotUpdateMany).not.toHaveBeenCalled();
    });

    it("aucune alerte God sur un snapshot sans changement (passage vide)", async () => {
        mockFindUnique.mockResolvedValue(
            snapshotRow({
                hasChanges: false,
                changesReceivedAt: null,
                changesCount: null,
                manifest: baseManifest(null, {
                    diff: {
                        from: { version: "3.8.4.9", snapshot_sha256: SHA_B, generated_at: null },
                        to: { version: "3.8.8.17", snapshot_sha256: SHA_A, generated_at: null },
                        anomaly: false,
                        anomalies: [],
                        datasets: {
                            items: { old_count: 2, new_count: 2, added: 0, removed: 0, modified: 0 },
                        },
                    },
                }),
            }),
        );
        const result = await processClientSnapshotCompletion("snap_1");
        expect(result.journaled).toBe(0);
        expect(result.alerted).toBe(false);
        expect(mockNotifyGod).not.toHaveBeenCalled();
        expect(mockSnapshotUpdateMany).toHaveBeenCalledTimes(1);
    });

    it("anomalie : alerte God en échec (success false), jamais confondue avec un vrai changement", async () => {
        mockFindUnique.mockResolvedValue(
            snapshotRow({
                anomaly: true,
                hasChanges: false,
                changesReceivedAt: null,
                changesCount: null,
                manifest: baseManifest(null, {
                    diff: {
                        from: { version: "3.8.4.9", snapshot_sha256: SHA_B, generated_at: null },
                        to: { version: "3.8.8.17", snapshot_sha256: SHA_A, generated_at: null },
                        anomaly: true,
                        anomalies: [{ dataset: "achievements", reason: "755/2857 suppressions (26.4% > 20.0%)" }],
                        datasets: {
                            items: { old_count: 2, new_count: 2, added: 0, removed: 0, modified: 0 },
                        },
                    },
                }),
            }),
        );
        const result = await processClientSnapshotCompletion("snap_1");
        expect(result.alerted).toBe(true);
        expect(mockNotifyGod).toHaveBeenCalledTimes(1);
        expect(mockNotifyGod.mock.calls[0][0]).toMatchObject({ success: false });
        expect(String(mockNotifyGod.mock.calls[0][0].message)).toContain("anomalie");
    });

    it("idempotent : un snapshot déjà journalisé ne refait ni journal ni alerte (retente seulement le changelog)", async () => {
        mockFindUnique.mockResolvedValue(snapshotRow({ journaledAt: new Date("2026-12-23T12:05:00Z") }));
        const result = await processClientSnapshotCompletion("snap_1");
        expect(result.skipped).toBe(true);
        expect(mockRecordChanges).not.toHaveBeenCalled();
        expect(mockNotifyGod).not.toHaveBeenCalled();
        expect(mockSnapshotUpdateMany).not.toHaveBeenCalled();
        expect(mockEnsureChangelog).toHaveBeenCalledWith("snap_1", { auto: true });
    });

    it("retry après échec changelog : journaledAt posé → seul le changelog est retenté", async () => {
        mockFindUnique.mockResolvedValue(snapshotRow({ journaledAt: new Date("2026-12-23T12:05:00Z") }));
        mockEnsureChangelog
            .mockRejectedValueOnce(new Error("Discord down"))
            .mockResolvedValueOnce({ status: "published", edition: null, messageId: "msg_1" });
        await expect(processClientSnapshotCompletion("snap_1")).rejects.toThrow("Discord down");
        const result = await processClientSnapshotCompletion("snap_1");
        expect(result.skipped).toBe(true);
        expect(mockEnsureChangelog).toHaveBeenCalledTimes(2);
        expect(mockRecordChanges).not.toHaveBeenCalled();
        expect(mockNotifyGod).not.toHaveBeenCalled();
        expect(mockSnapshotUpdateMany).not.toHaveBeenCalled();
        expect(mockAutoReconcile).toHaveBeenCalledTimes(1);
    });

    it("refuse un snapshot absent ou non clôturé", async () => {
        mockFindUnique.mockResolvedValueOnce(null);
        await expect(processClientSnapshotCompletion("snap_x")).rejects.toThrow();
        mockFindUnique.mockResolvedValueOnce(snapshotRow({ status: "RECEIVING" }));
        await expect(processClientSnapshotCompletion("snap_1")).rejects.toThrow();
    });

    it("retry après échec d'alerte God : la deuxième tentative aboutit et marque le snapshot", async () => {
        const changes = writeChanges(VALID_LINES);
        mockFindUnique.mockResolvedValue(snapshotRow({ manifest: baseManifest(changes) }));
        mockNotifyGod.mockResolvedValueOnce({ success: false }).mockResolvedValueOnce({ success: true });
        await expect(processClientSnapshotCompletion("snap_1")).rejects.toThrow("Alerte God");
        expect(mockSnapshotUpdateMany).not.toHaveBeenCalled();
        const result = await processClientSnapshotCompletion("snap_1");
        expect(result.alerted).toBe(true);
        expect(mockNotifyGod).toHaveBeenCalledTimes(2);
        expect(mockSnapshotUpdateMany).toHaveBeenCalledTimes(1);
    });
});
