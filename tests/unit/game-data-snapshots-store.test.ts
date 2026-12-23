/**
 * Lot 2 — cœur serveur d'ingestion des snapshots : hash/taille avant écriture, idempotence,
 * reprise `missing[]`, clôture conditionnelle, rétention DB + disque. Prisma et disque mockés
 * (aucune base réelle) ; les règles pures sont couvertes dans game-data-client-snapshots.test.ts.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "crypto";

const { db, mockWriteAtomic, mockFileExists, mockRemoveDir } = vi.hoisted(() => ({
    db: {
        gameDataSnapshot: {
            findMany: vi.fn(),
            findUnique: vi.fn(),
            create: vi.fn(),
            update: vi.fn(),
            updateMany: vi.fn(),
            deleteMany: vi.fn(),
        },
        gameDataSnapshotDataset: {
            findUnique: vi.fn(),
            upsert: vi.fn(),
            deleteMany: vi.fn(),
        },
        $transaction: vi.fn(),
    },
    mockWriteAtomic: vi.fn(),
    mockFileExists: vi.fn(),
    mockRemoveDir: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ db }));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
const { mockReadSummary, mockDeleteEdition } = vi.hoisted(() => ({
    mockReadSummary: vi.fn(),
    mockDeleteEdition: vi.fn(),
}));
vi.mock("@/server/game-data-changelog-store", () => ({
    readChangelogEditionSummary: (...args: unknown[]) => mockReadSummary(...args),
    deleteChangelogEdition: (...args: unknown[]) => mockDeleteEdition(...args),
}));
vi.mock("@/server/game-data-snapshot-storage", () => ({
    clientSnapshotChangesPath: (version: string, sha: string) => `/fake/${version}/${sha}/changes.ndjson.gz`,
    clientSnapshotDatasetPath: (version: string, sha: string, name: string) =>
        `/fake/${version}/${sha}/datasets/${name}.ndjson.gz`,
    clientSnapshotFileExists: (...args: unknown[]) => mockFileExists(...args),
    clientSnapshotManifestPath: (version: string, sha: string) => `/fake/${version}/${sha}/manifest.json`,
    removeClientSnapshotDir: (...args: unknown[]) => mockRemoveDir(...args),
    writeClientSnapshotFileAtomic: (...args: unknown[]) => mockWriteAtomic(...args),
}));

import {
    completeClientSnapshot,
    initClientSnapshot,
    listClientSnapshotsForGod,
    pruneClientSnapshots,
    recordClientSnapshotChanges,
    recordClientSnapshotDataset,
    sha256Hex,
} from "@/server/game-data-snapshots";
import type { ClientSnapshotTransportManifest } from "@/lib/game-data-client-snapshots";

const SHA_A = "a".repeat(64);
const SHA_B = "b".repeat(64);

const GZ_DATASET = Buffer.from("dataset-gz-bytes");
const GZ_DATASET_SHA = createHash("sha256").update(GZ_DATASET).digest("hex");
const GZ_DATASET_BYTES = GZ_DATASET.length;
const GZ_CHANGES = Buffer.from("changes-gz-bytes");
const GZ_CHANGES_SHA = createHash("sha256").update(GZ_CHANGES).digest("hex");
const GZ_CHANGES_BYTES = GZ_CHANGES.length;

function manifest(overrides: Partial<ClientSnapshotTransportManifest> = {}): ClientSnapshotTransportManifest {
    return {
        transport_schema: 1,
        created_at: "2026-12-23T12:00:00Z",
        tool: { name: "client-siphon", version: "0.3.0" },
        client: {
            version: "3.8.8.17",
            build_date: "2026-12-15T07:46:07+00:00",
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
                gzip_sha256: GZ_DATASET_SHA,
                gzip_bytes: GZ_DATASET_BYTES,
                ndjson_bytes: 100,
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
        changes: {
            content_sha256: SHA_A,
            gzip_sha256: GZ_CHANGES_SHA,
            gzip_bytes: GZ_CHANGES_BYTES,
            ndjson_bytes: 120,
            count: 2,
            datasets: {
                items: { count: 2, total: 2, truncated: 0, added: 1, removed: 0, modified: 1 },
            },
        },
        ...overrides,
    };
}

function snapshotRow(overrides: Record<string, unknown> = {}) {
    return {
        id: "snap_1",
        clientVersion: "3.8.8.17",
        snapshotSha256: SHA_A,
        status: "RECEIVING",
        manifest: manifest(),
        hasChanges: true,
        anomaly: false,
        journaledAt: null,
        journaledCount: 0,
        changesReceivedAt: null,
        changesGzipSha256: null,
        receivedAt: new Date("2026-12-23T12:00:00Z"),
        completedAt: null,
        createdAt: new Date("2026-12-23T12:00:00Z"),
        datasets: [],
        ...overrides,
    };
}

beforeEach(() => {
    vi.clearAllMocks();
    db.gameDataSnapshot.findMany.mockResolvedValue([]);
    db.gameDataSnapshot.findUnique.mockResolvedValue(null);
    db.gameDataSnapshot.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
        id: "snap_new",
        ...data,
        datasets: [],
    }));
    db.gameDataSnapshot.update.mockResolvedValue({});
    db.gameDataSnapshot.updateMany.mockResolvedValue({ count: 1 });
    db.gameDataSnapshot.deleteMany.mockResolvedValue({ count: 0 });
    db.gameDataSnapshotDataset.findUnique.mockResolvedValue(null);
    db.gameDataSnapshotDataset.upsert.mockResolvedValue({});
    db.gameDataSnapshotDataset.deleteMany.mockResolvedValue({ count: 0 });
    db.$transaction.mockImplementation(async (fn: (tx: typeof db) => unknown) => fn(db));
    mockWriteAtomic.mockResolvedValue(undefined);
    mockFileExists.mockResolvedValue(true);
    mockRemoveDir.mockResolvedValue(undefined);
    mockReadSummary.mockResolvedValue(null);
    mockDeleteEdition.mockResolvedValue(undefined);
});

describe("initClientSnapshot", () => {
    it("crée un snapshot RECEIVING avec les compteurs dérivés et redemande tous les datasets", async () => {
        const result = await initClientSnapshot(manifest());
        expect(result).toEqual({
            snapshotId: "snap_new",
            status: "receiving",
            missing: ["items"],
            changesMissing: true,
        });
        expect(db.gameDataSnapshot.create).toHaveBeenCalledTimes(1);
        const data = db.gameDataSnapshot.create.mock.calls[0][0].data;
        expect(data).toMatchObject({
            clientVersion: "3.8.8.17",
            snapshotSha256: SHA_A,
            status: "RECEIVING",
            datasetCount: 1,
            totalRecords: 2,
            totalGzipBytes: GZ_DATASET_BYTES,
            hasChanges: true,
            anomaly: false,
            diffFromVersion: "3.8.4.9",
        });
        expect(mockWriteAtomic).toHaveBeenCalledWith(`/fake/3.8.8.17/${SHA_A}/manifest.json`, expect.any(Buffer));
    });

    it("snapshot déjà COMPLETE : no-op idempotent", async () => {
        db.gameDataSnapshot.findUnique.mockResolvedValue(
            snapshotRow({ status: "COMPLETE", datasets: [{ name: "items" }] }),
        );
        const result = await initClientSnapshot(manifest());
        expect(result).toEqual({ snapshotId: "snap_1", status: "complete", missing: [], changesMissing: false });
        expect(db.gameDataSnapshot.create).not.toHaveBeenCalled();
    });

    it("reprise RECEIVING : ne redemande que les datasets absents (fichier disparu inclus)", async () => {
        const storedManifest = manifest({
            datasets: [
                ...manifest().datasets,
                {
                    name: "monsters",
                    key: "id",
                    schema_version: 1,
                    count: 1,
                    sha256: SHA_A,
                    content_sha256: SHA_A,
                    gzip_sha256: GZ_DATASET_SHA,
                    gzip_bytes: GZ_DATASET_BYTES,
                    ndjson_bytes: 50,
                },
            ],
        });
        db.gameDataSnapshot.findUnique.mockResolvedValue(
            snapshotRow({
                manifest: storedManifest,
                datasets: [{ name: "items" }, { name: "monsters" }],
            }),
        );
        // items présent sur disque, monsters disparu, changes jamais reçu
        mockFileExists.mockImplementation(async (path: string) => path.includes("/datasets/items."));
        const result = await initClientSnapshot(storedManifest);
        expect(result.missing).toEqual(["monsters"]);
        expect(result.changesMissing).toBe(true);
        expect(db.gameDataSnapshotDataset.deleteMany).toHaveBeenCalledWith({
            where: { snapshotId: "snap_1", name: "monsters" },
        });
    });

    it("reprise RECEIVING : calcule missing sur le manifeste stocké, pas sur un manifeste entrant différent", async () => {
        db.gameDataSnapshot.findUnique.mockResolvedValue(
            snapshotRow({ datasets: [{ name: "items" }], changesReceivedAt: null }),
        );
        mockFileExists.mockResolvedValue(false);
        const differentIncoming = manifest({
            datasets: [
                {
                    name: "monsters",
                    key: "id",
                    schema_version: 1,
                    count: 1,
                    sha256: SHA_A,
                    content_sha256: SHA_A,
                    gzip_sha256: GZ_DATASET_SHA,
                    gzip_bytes: GZ_DATASET_BYTES,
                    ndjson_bytes: 50,
                },
            ],
        });
        const result = await initClientSnapshot(differentIncoming);
        expect(result.missing).toEqual(["items"]);
    });

    it("course d'init (unicité) : relit la ligne gagnante et renvoie le même état que la branche existante", async () => {
        const raced = snapshotRow({
            id: "snap_raced",
            datasets: [{ name: "items" }],
            changesReceivedAt: null,
        });
        db.gameDataSnapshot.findUnique
            .mockResolvedValueOnce(null)
            .mockResolvedValueOnce(raced);
        db.gameDataSnapshot.create.mockRejectedValueOnce(new Error("P2002 unique"));
        mockFileExists.mockResolvedValue(true);
        const result = await initClientSnapshot(manifest());
        expect(result).toEqual({
            snapshotId: "snap_raced",
            status: "receiving",
            missing: [],
            changesMissing: true,
        });
    });
});

describe("recordClientSnapshotDataset", () => {
    it("refuse un dataset inconnu, un snapshot inconnu ou un hash/taille invalide (aucune écriture)", async () => {
        expect(await recordClientSnapshotDataset("snap_1", "inconnu", GZ_DATASET)).toMatchObject({ ok: false, status: 400 });
        db.gameDataSnapshot.findUnique.mockResolvedValueOnce(null);
        expect(await recordClientSnapshotDataset("snap_1", "items", GZ_DATASET)).toMatchObject({ ok: false, status: 404 });
        db.gameDataSnapshot.findUnique.mockResolvedValue(snapshotRow());
        expect(await recordClientSnapshotDataset("snap_1", "items", Buffer.from("mauvais-gz"))).toMatchObject({
            ok: false,
            status: 400,
        });
        expect(mockWriteAtomic).not.toHaveBeenCalled();
        expect(db.gameDataSnapshotDataset.upsert).not.toHaveBeenCalled();
    });

    it("écrit atomiquement puis upsert la ligne dataset avec les métadonnées du manifeste", async () => {
        db.gameDataSnapshot.findUnique.mockResolvedValue(snapshotRow());
        const res = await recordClientSnapshotDataset("snap_1", "items", GZ_DATASET);
        expect(res).toEqual({ ok: true });
        expect(mockWriteAtomic).toHaveBeenCalledWith(
            `/fake/3.8.8.17/${SHA_A}/datasets/items.ndjson.gz`,
            GZ_DATASET,
        );
        expect(db.gameDataSnapshotDataset.upsert).toHaveBeenCalledTimes(1);
        const args = db.gameDataSnapshotDataset.upsert.mock.calls[0][0];
        expect(args.where).toEqual({ snapshotId_name: { snapshotId: "snap_1", name: "items" } });
        expect(args.create).toMatchObject({
            snapshotId: "snap_1",
            name: "items",
            count: 2,
            gzipSha256: GZ_DATASET_SHA,
            gzipBytes: GZ_DATASET_BYTES,
        });
    });

    it("snapshot déjà COMPLETE : même hash = OK idempotent, hash différent = 409", async () => {
        db.gameDataSnapshot.findUnique.mockResolvedValue(snapshotRow({ status: "COMPLETE" }));
        db.gameDataSnapshotDataset.findUnique.mockResolvedValue({ gzipSha256: GZ_DATASET_SHA });
        expect(await recordClientSnapshotDataset("snap_1", "items", GZ_DATASET)).toEqual({ ok: true });
        db.gameDataSnapshotDataset.findUnique.mockResolvedValue({ gzipSha256: "f".repeat(64) });
        expect(await recordClientSnapshotDataset("snap_1", "items", GZ_DATASET)).toMatchObject({
            ok: false,
            status: 409,
        });
        expect(mockWriteAtomic).not.toHaveBeenCalled();
    });

    it("sha256Hex correspond au hash attendu", () => {
        expect(sha256Hex(GZ_DATASET)).toBe(GZ_DATASET_SHA);
    });
});

describe("recordClientSnapshotChanges", () => {
    it("refuse un hash invalide et accepte le bon (écriture + colonnes changes)", async () => {
        db.gameDataSnapshot.findUnique.mockResolvedValue(snapshotRow());
        expect(await recordClientSnapshotChanges("snap_1", Buffer.from("mauvais"))).toMatchObject({ ok: false, status: 400 });
        const res = await recordClientSnapshotChanges("snap_1", GZ_CHANGES);
        expect(res).toEqual({ ok: true });
        expect(mockWriteAtomic).toHaveBeenCalledWith(
            `/fake/3.8.8.17/${SHA_A}/changes.ndjson.gz`,
            GZ_CHANGES,
        );
        expect(db.gameDataSnapshot.updateMany).toHaveBeenCalledWith({
            where: { id: "snap_1", status: "RECEIVING" },
            data: expect.objectContaining({
                changesGzipSha256: GZ_CHANGES_SHA,
                changesGzipBytes: GZ_CHANGES_BYTES,
                changesCount: 2,
                changesContentSha256: SHA_A,
                changesReceivedAt: expect.any(Date),
            }),
        });
    });

    it("clôture concurrente pendant l'envoi du journal : même hash = OK, sinon 409", async () => {
        db.gameDataSnapshot.updateMany.mockResolvedValue({ count: 0 });
        db.gameDataSnapshot.findUnique
            .mockResolvedValueOnce(snapshotRow())
            .mockResolvedValueOnce({ status: "COMPLETE", changesGzipSha256: GZ_CHANGES_SHA });
        expect(await recordClientSnapshotChanges("snap_1", GZ_CHANGES)).toEqual({ ok: true });
        db.gameDataSnapshot.findUnique
            .mockResolvedValueOnce(snapshotRow())
            .mockResolvedValueOnce({ status: "COMPLETE", changesGzipSha256: "f".repeat(64) });
        expect(await recordClientSnapshotChanges("snap_1", GZ_CHANGES)).toMatchObject({ ok: false, status: 409 });
    });

    it("refuse le journal quand le manifeste n'en a pas", async () => {
        db.gameDataSnapshot.findUnique.mockResolvedValue(
            snapshotRow({ manifest: manifest({ diff: null, changes: null }) }),
        );
        expect(await recordClientSnapshotChanges("snap_1", GZ_CHANGES)).toMatchObject({ ok: false, status: 400 });
    });
});

describe("completeClientSnapshot", () => {
    it("409 avec missing/changesMissing quand il manque un fichier", async () => {
        db.gameDataSnapshot.findUnique.mockResolvedValue(
            snapshotRow({ datasets: [{ name: "items" }], changesReceivedAt: new Date() }),
        );
        mockFileExists.mockResolvedValue(false);
        const res = await completeClientSnapshot("snap_1");
        expect(res).toMatchObject({
            ok: false,
            status: 409,
            missing: ["items"],
            changesMissing: true,
        });
        expect(db.gameDataSnapshot.updateMany).not.toHaveBeenCalled();
    });

    it("passe en COMPLETE (garde d'état dans le WHERE) et demande le traitement", async () => {
        db.gameDataSnapshot.findUnique.mockResolvedValue(
            snapshotRow({ datasets: [{ name: "items" }], changesReceivedAt: new Date() }),
        );
        const res = await completeClientSnapshot("snap_1");
        expect(res).toMatchObject({
            ok: true,
            status: "complete",
            alreadyComplete: false,
            needsProcessing: true,
            clientVersion: "3.8.8.17",
        });
        expect(db.gameDataSnapshot.updateMany).toHaveBeenCalledWith({
            where: { id: "snap_1", status: "RECEIVING" },
            data: { status: "COMPLETE", completedAt: expect.any(Date) },
        });
    });

    it("déjà COMPLETE : alreadyComplete + needsProcessing selon journaledAt", async () => {
        db.gameDataSnapshot.findUnique.mockResolvedValue(
            snapshotRow({ status: "COMPLETE", datasets: [{ name: "items" }], journaledAt: new Date() }),
        );
        const res = await completeClientSnapshot("snap_1");
        expect(res).toMatchObject({ ok: true, alreadyComplete: true, needsProcessing: false });
        db.gameDataSnapshot.findUnique.mockResolvedValue(
            snapshotRow({ status: "COMPLETE", datasets: [{ name: "items" }], journaledAt: null }),
        );
        const res2 = await completeClientSnapshot("snap_1");
        expect(res2).toMatchObject({ ok: true, alreadyComplete: true, needsProcessing: true });
    });

    it("snapshot inconnu : 404", async () => {
        db.gameDataSnapshot.findUnique.mockResolvedValue(null);
        expect(await completeClientSnapshot("nope")).toMatchObject({ ok: false, status: 404 });
    });
});

describe("rétention et vue God", () => {
    it("purge les lignes expirées et leurs dossiers disque", async () => {
        const now = new Date("2026-12-23T12:00:00Z");
        db.gameDataSnapshot.findMany.mockResolvedValue([
            { id: "old", status: "COMPLETE", snapshotSha256: SHA_A, clientVersion: "3.8.4.9", completedAt: new Date("2026-12-01T00:00:00Z"), receivedAt: new Date("2026-12-01T00:00:00Z"), createdAt: new Date("2026-12-01T00:00:00Z") },
            { id: "mid", status: "COMPLETE", snapshotSha256: SHA_B, clientVersion: "3.8.4.9", completedAt: new Date("2026-12-10T00:00:00Z"), receivedAt: new Date("2026-12-10T00:00:00Z"), createdAt: new Date("2026-12-10T00:00:00Z") },
            { id: "new", status: "COMPLETE", snapshotSha256: SHA_A, clientVersion: "3.8.8.17", completedAt: new Date("2026-12-20T00:00:00Z"), receivedAt: new Date("2026-12-20T00:00:00Z"), createdAt: new Date("2026-12-20T00:00:00Z") },
        ]);
        const count = await pruneClientSnapshots(now);
        expect(count).toBe(1);
        expect(db.gameDataSnapshot.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["old"] } } });
        expect(mockRemoveDir).toHaveBeenCalledWith("3.8.4.9", SHA_A);
        // Lot 2 ter : le fichier d'édition changelog du snapshot purgé est supprimé aussi.
        expect(mockDeleteEdition).toHaveBeenCalledWith("old");
    });

    it("liste God : anomalies, diff trié et datasets libellés", async () => {
        db.gameDataSnapshot.findMany.mockResolvedValue([
            {
                ...snapshotRow({
                    status: "COMPLETE",
                    anomaly: true,
                    anomalies: [{ dataset: "achievements", reason: "trop de suppressions" }],
                    diffSummary: {
                        datasets: {
                            items: { old_count: 1, new_count: 2, added: 1, removed: 0, modified: 0 },
                            monsters: { old_count: 5, new_count: 5, added: 0, removed: 0, modified: 3 },
                        },
                    },
                    changesCount: 4,
                    journaledAt: new Date("2026-12-23T12:05:00Z"),
                    journaledCount: 4,
                    completedAt: new Date("2026-12-23T12:00:00Z"),
                }),
                datasets: [
                    {
                        name: "items",
                        count: 2,
                        schemaVersion: 1,
                        recordKey: "id",
                        gzipBytes: 100,
                        ndjsonBytes: 200,
                        receivedAt: new Date("2026-12-23T12:00:00Z"),
                    },
                ],
            },
        ]);
        mockReadSummary.mockResolvedValueOnce({
            status: "PUBLISHED",
            publishedAt: "2026-12-23T18:20:00.000Z",
            lastError: null,
            totalCount: 12,
            branchMismatch: false,
        });
        const [view] = await listClientSnapshotsForGod(10);
        expect(view.changelog).toEqual({
            status: "PUBLISHED",
            publishedAt: "2026-12-23T18:20:00.000Z",
            lastError: null,
            totalCount: 12,
            branchMismatch: false,
        });
        expect(view.anomalies).toEqual([{ dataset: "achievements", reason: "trop de suppressions" }]);
        expect(view.diffDatasets.map((row) => row.name)).toEqual(["monsters", "items"]);
        expect(view.diffDatasets[0]).toMatchObject({ label: "Monstres", modified: 3 });
        expect(view.datasets[0]).toMatchObject({ name: "items", label: "Objets & ressources", count: 2 });
        expect(view.journaledAt).toBe("2026-12-23T12:05:00.000Z");
        expect(db.gameDataSnapshot.findMany.mock.calls[0][0].take).toBe(10);
        // Les brouillons (completedAt null) ne doivent jamais passer devant les versions complètes.
        expect(db.gameDataSnapshot.findMany.mock.calls[0][0].orderBy[0]).toEqual({
            completedAt: { sort: "desc", nulls: "last" },
        });
    });
});
