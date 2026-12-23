/**
 * Lot 2 ter — serveur : fusion en flux des snapshots NDJSON gz, édition pré-rendue sur disque,
 * publication automatique (changements + zéro anomalie + salon configuré), blocage anomalie,
 * republication (patch) et interactions `gd:`.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "fs";
import { createHash } from "crypto";
import { gzipSync } from "zlib";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { dirname, join } from "path";
import { clientSnapshotDatasetPath } from "@/server/game-data-snapshot-storage";

const { mockDb, mockPost, mockPatchOutcome } = vi.hoisted(() => ({
    mockDb: { gameDataSnapshot: { findUnique: vi.fn() } },
    mockPost: vi.fn(),
    mockPatchOutcome: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ db: mockDb }));
vi.mock("@/lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/server/discord", () => ({
    postChannelMessage: (...args: unknown[]) => mockPost(...args),
    patchChannelMessageOutcome: (...args: unknown[]) => mockPatchOutcome(...args),
}));

import {
    buildClientSnapshotChangelogEdition,
    ensurePublishedClientChangelog,
    getConfiguredChangelogChannelId,
} from "@/server/game-data-changelog";
import { acquireChangelogPublishLock, readChangelogEdition, readChangelogEditionSummary } from "@/server/game-data-changelog-store";
import { handleGameDataChangelogComponentInteraction } from "@/server/game-data-changelog-interactions";
import { navCustomId, selectCustomId } from "@/lib/game-data-changelog-discord";
import { clientChangelogEditionPath } from "@/server/game-data-snapshot-storage";

const SHA_NEW = "a".repeat(64);
const SHA_OLD = "b".repeat(64);
const CHANNEL_ID = "123456789012345678";
const MESSAGE_ID = "999888777666555444";
const SNAPSHOT_ID = "snap_lot2ter";

function sha(hex: string): string {
    return createHash("sha256").update(hex).digest("hex");
}

let tmpDir = "";
let cwdSpy: ReturnType<typeof vi.spyOn>;

function writeGz(snapshot: { version: string; sha: string }, dataset: Parameters<typeof clientSnapshotDatasetPath>[2], records: unknown[]) {
    const filePath = clientSnapshotDatasetPath(snapshot.version, snapshot.sha, dataset);
    const lines = records.map((record) => JSON.stringify(record)).sort((a, b) => {
        const ia = Number((JSON.parse(a) as { id?: number }).id ?? 0);
        const ib = Number((JSON.parse(b) as { id?: number }).id ?? 0);
        return ia - ib;
    });
    const content = Buffer.from(lines.join("\n") + (lines.length ? "\n" : ""), "utf8");
    mkdirSync(dirname(filePath), { recursive: true });
    writeFileSync(filePath, gzipSync(content));
}

function manifest() {
    const datasetMeta = (name: string) => ({
        name,
        key: "id",
        schema_version: 1,
        count: 1,
        sha256: SHA_NEW,
        content_sha256: SHA_NEW,
        gzip_sha256: SHA_OLD,
        gzip_bytes: 100,
        ndjson_bytes: 100,
    });
    return {
        transport_schema: 1,
        created_at: "2026-12-23T18:00:00Z",
        tool: { name: "client-siphon", version: "0.3.0" },
        client: {
            version: "3.8.8.17",
            build_date: null,
            config_url: null,
            environment: "release",
            unity_version: null,
        },
        snapshot_schema: 1,
        snapshot_sha256: SHA_NEW,
        generated_at: "2026-12-23T18:00:00Z",
        datasets: ["items", "item_types", "item_super_types", "item_sets", "effects", "characteristics"].map(datasetMeta),
        diff: {
            from: { version: "3.8.4.9", snapshot_sha256: SHA_OLD, generated_at: null },
            to: { version: "3.8.8.17", snapshot_sha256: SHA_NEW, generated_at: null },
            anomaly: false,
            anomalies: [],
            datasets: {
                items: { old_count: 2, new_count: 2, added: 1, removed: 1, modified: 1 },
            },
        },
        changes: {
            content_sha256: sha("changes"),
            gzip_sha256: sha("changes-gz"),
            gzip_bytes: 50,
            ndjson_bytes: 80,
            count: 1,
            datasets: {
                items: { count: 1, total: 1, truncated: 0, added: 1, removed: 1, modified: 1 },
            },
        },
    };
}

const ITEM_BEFORE = {
    id: 10,
    name: "Sceau des Charbosaures",
    level: 13,
    type_id: 9,
    item_set_id: 1107,
    price: 1,
    description: "Un sceau.",
    effects: [{ effect_id: 125, dice_num: 6, dice_side: 10 }],
};
const ITEM_AFTER = {
    ...ITEM_BEFORE,
    price: 130,
    effects: [{ effect_id: 125, dice_num: 8, dice_side: 12 }],
};

function writeSnapshots() {
    const oldSnap = { version: "3.8.4.9", sha: SHA_OLD };
    const newSnap = { version: "3.8.8.17", sha: SHA_NEW };
    writeGz(oldSnap, "items", [ITEM_BEFORE, { id: 11, name: "Ancien objet", level: 5, type_id: 9, effects: [] }]);
    writeGz(newSnap, "items", [ITEM_AFTER, { id: 12, name: "Bois de Frêne", level: 1, type_id: 1, effects: [] }]);
    const itemTypes = [
        { id: 1, name: "Ressource diverse", super_type_id: 9 },
        { id: 9, name: "Anneau", super_type_id: 3 },
    ];
    const superTypes = [
        { id: 3, possible_positions: [2, 4] },
        { id: 9, possible_positions: [] },
    ];
    const sets = [{ id: 1107, name: "Panoplie des Charbosaures" }];
    const effects = [
        { id: 125, description: "#1{{~1~2 à }}#2 Vitalité", characteristic: 11, is_in_percent: 0, characteristic_operator: "+" },
    ];
    const characteristics = [{ id: 11, name: "Vitalité" }];
    for (const snap of [oldSnap, newSnap]) {
        writeGz(snap, "item_types", itemTypes);
        writeGz(snap, "item_super_types", superTypes);
        writeGz(snap, "item_sets", sets);
        writeGz(snap, "effects", effects);
        writeGz(snap, "characteristics", characteristics);
    }
}

beforeEach(() => {
    vi.clearAllMocks();
    tmpDir = mkdtempSync(join(tmpdir(), "sigilos-changelog-test-"));
    cwdSpy = vi.spyOn(process, "cwd").mockReturnValue(tmpDir);
    writeSnapshots();
    const targetRow = {
        id: SNAPSHOT_ID,
        clientVersion: "3.8.8.17",
        snapshotSha256: SHA_NEW,
        status: "COMPLETE",
        hasChanges: true,
        anomaly: false,
        completedAt: new Date("2026-12-23T18:12:00Z"),
        manifest: manifest(),
    };
    const previousRow = {
        id: "snap_old",
        clientVersion: "3.8.4.9",
        snapshotSha256: SHA_OLD,
        status: "COMPLETE",
        hasChanges: false,
        anomaly: false,
        completedAt: new Date("2026-12-23T18:00:00Z"),
        manifest: { ...manifest(), snapshot_sha256: SHA_OLD, diff: null, changes: null },
    };
    mockDb.gameDataSnapshot.findUnique.mockImplementation(async ({ where }: { where: Record<string, unknown> }) => {
        if (where.id === SNAPSHOT_ID) return targetRow;
        if (where.snapshotSha256 === SHA_OLD) return previousRow;
        return null;
    });
    mockPost.mockResolvedValue(MESSAGE_ID);
    mockPatchOutcome.mockResolvedValue({ ok: true });
    vi.stubEnv("GAME_DATA_CHANGELOG_CHANNEL_ID", CHANNEL_ID);
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://beta.sigilos.fr");
});

afterEach(() => {
    cwdSpy.mockRestore();
    vi.unstubAllEnvs();
    rmSync(tmpDir, { recursive: true, force: true });
});

describe("buildClientSnapshotChangelogEdition", () => {
    it("fusionne les NDJSON gz, filtre les champs utiles, classe et pré-rend les pages", async () => {
        const edition = await buildClientSnapshotChangelogEdition(SNAPSHOT_ID);
        expect(edition).not.toBeNull();
        if (!edition) throw new Error("édition attendue");
        expect(edition.status).toBe("DRAFT");
        expect(edition.fromVersion).toBe("3.8.4.9");
        expect(edition.totalCount).toBe(3);
        expect(edition.categories).toEqual([
            { id: "all", count: 3 },
            { id: "equipment", count: 2 },
            { id: "resources", count: 1 },
        ]);
        const equipmentPayloads = edition.pages.equipment ?? [];
        expect(equipmentPayloads.length).toBeGreaterThanOrEqual(1);
        const payload = equipmentPayloads[0];
        expect(payload.flags).toBe(1 << 15);
        const serialized = JSON.stringify(payload);
        expect(serialized).toContain("Sceau des Charbosaures");
        expect(serialized).toContain("Ancien objet");
        expect(serialized).toContain("https://beta.sigilos.fr/api/assets-dofus/items/10");
        expect(serialized).toContain("6 à 10 Vitalité");
        expect(serialized).toContain("8 à 12 Vitalité");
        expect(serialized).toContain("https://beta.sigilos.fr");
        // Le fichier d'édition est écrit sur disque et relisible.
        const reread = await readChangelogEdition(SNAPSHOT_ID);
        expect(reread?.snapshotId).toBe(SNAPSHOT_ID);
        expect(reread?.categories).toEqual(edition.categories);
        expect(await readChangelogEditionSummary(SNAPSHOT_ID)).toEqual({
            status: "DRAFT",
            publishedAt: null,
            lastError: null,
            totalCount: 3,
            branchMismatch: false,
        });
        expect(clientChangelogEditionPath(SNAPSHOT_ID)).toContain("game-data");
    });

    it("plafond par dataset + catégorie : les équipements ne volent plus les cartes des ressources", async () => {
        const oldSnap = { version: "3.8.4.9", sha: SHA_OLD };
        const newSnap = { version: "3.8.8.17", sha: SHA_NEW };
        const oldEquipment = Array.from({ length: 45 }, (_, index) => ({
            id: 100 + index,
            name: `Équipement ${index}`,
            level: 10,
            type_id: 9,
            price: 1,
            effects: [],
        }));
        const newEquipment = oldEquipment.map((item) => ({ ...item, price: 2 }));
        const newResources = [0, 1].map((index) => ({
            id: 200 + index,
            name: `Ressource ${index}`,
            level: 1,
            type_id: 1,
            effects: [],
        }));
        writeGz(oldSnap, "items", oldEquipment);
        writeGz(newSnap, "items", [...newEquipment, ...newResources]);
        const edition = await buildClientSnapshotChangelogEdition(SNAPSHOT_ID);
        expect(edition).not.toBeNull();
        if (!edition) throw new Error("édition attendue");
        expect(edition.categories).toContainEqual({ id: "equipment", count: 45 });
        expect(edition.categories).toContainEqual({ id: "resources", count: 2 });
        expect(edition.overflowByCategory.equipment).toBe(5);
        expect(edition.overflowByCategory.resources ?? 0).toBe(0);
        const resourcesText = JSON.stringify(edition.pages.resources);
        expect(resourcesText).toContain("Ressource 0");
        expect(resourcesText).toContain("Ressource 1");
    });

    it("retraits massifs : 15 succès retirés → une seule carte regroupée « 15 retraits — Succès »", async () => {
        const oldSnap = { version: "3.8.4.9", sha: SHA_OLD };
        const newSnap = { version: "3.8.8.17", sha: SHA_NEW };
        writeGz(
            oldSnap,
            "achievements",
            Array.from({ length: 15 }, (_, index) => ({ id: index + 1, name: `Succès ${index + 1}` })),
        );
        writeGz(newSnap, "achievements", []);
        const base = manifest();
        const withAchievements = {
            ...base,
            datasets: [
                ...base.datasets,
                {
                    name: "achievements",
                    key: "id",
                    schema_version: 1,
                    count: 0,
                    sha256: SHA_NEW,
                    content_sha256: SHA_NEW,
                    gzip_sha256: SHA_OLD,
                    gzip_bytes: 100,
                    ndjson_bytes: 100,
                },
            ],
            diff: {
                ...base.diff,
                datasets: {
                    ...base.diff.datasets,
                    achievements: { old_count: 15, new_count: 0, added: 0, removed: 15, modified: 0 },
                },
            },
        };
        const previousImpl = mockDb.gameDataSnapshot.findUnique.getMockImplementation();
        mockDb.gameDataSnapshot.findUnique.mockImplementation(
            async ({ where }: { where: Record<string, unknown> }) => {
                if (where.id === SNAPSHOT_ID) {
                    return {
                        id: SNAPSHOT_ID,
                        clientVersion: "3.8.8.17",
                        environment: "release",
                        snapshotSha256: SHA_NEW,
                        status: "COMPLETE",
                        hasChanges: true,
                        anomaly: false,
                        completedAt: new Date("2026-12-23T18:12:00Z"),
                        manifest: withAchievements,
                    };
                }
                if (where.snapshotSha256 === SHA_OLD) {
                    return {
                        id: "snap_old",
                        clientVersion: "3.8.4.9",
                        environment: "release",
                        snapshotSha256: SHA_OLD,
                        status: "COMPLETE",
                        hasChanges: false,
                        anomaly: false,
                        manifest: { ...base, snapshot_sha256: SHA_OLD, diff: null, changes: null },
                    };
                }
                return previousImpl ? previousImpl({ where }) : null;
            },
        );
        const edition = await buildClientSnapshotChangelogEdition(SNAPSHOT_ID);
        expect(edition).not.toBeNull();
        if (!edition) throw new Error("édition attendue");
        expect(edition.categories).toContainEqual({ id: "achievements", count: 15 });
        expect(edition.overflowByCategory.achievements ?? 0).toBe(0);
        const payloads = edition.pages.achievements ?? [];
        expect(payloads).toHaveLength(1);
        const text = JSON.stringify(payloads[0]);
        expect(text).toContain("15 retraits — Succès");
        expect(text).toContain("… +3 autres (voir God)");
        expect(text).not.toContain("715");
    });

    it("diff inter-branches (release → beta) : auto bloquée en brouillon, manuel exige allowBranchMismatch", async () => {
        const base = manifest();
        const previousImpl = mockDb.gameDataSnapshot.findUnique.getMockImplementation();
        mockDb.gameDataSnapshot.findUnique.mockImplementation(
            async ({ where }: { where: Record<string, unknown> }) => {
                if (where.id === SNAPSHOT_ID) {
                    return {
                        id: SNAPSHOT_ID,
                        clientVersion: "3.8.8.17",
                        environment: "beta",
                        snapshotSha256: SHA_NEW,
                        status: "COMPLETE",
                        hasChanges: true,
                        anomaly: false,
                        completedAt: new Date("2026-12-23T18:12:00Z"),
                        manifest: base,
                    };
                }
                if (where.snapshotSha256 === SHA_OLD) {
                    return {
                        id: "snap_old",
                        clientVersion: "3.8.4.9",
                        environment: "release",
                        snapshotSha256: SHA_OLD,
                        status: "COMPLETE",
                        hasChanges: false,
                        anomaly: false,
                        manifest: { ...base, snapshot_sha256: SHA_OLD, diff: null, changes: null },
                    };
                }
                return previousImpl ? previousImpl({ where }) : null;
            },
        );
        const auto = await ensurePublishedClientChangelog(SNAPSHOT_ID, { auto: true });
        expect(auto.status).toBe("draft");
        expect(auto.reason).toBe("branch-mismatch");
        expect(mockPost).not.toHaveBeenCalled();
        expect((await readChangelogEditionSummary(SNAPSHOT_ID))?.branchMismatch).toBe(true);
        await expect(ensurePublishedClientChangelog(SNAPSHOT_ID, { auto: false })).rejects.toThrow(
            /Changement de branche/,
        );
        expect(mockPost).not.toHaveBeenCalled();
        const manual = await ensurePublishedClientChangelog(SNAPSHOT_ID, {
            auto: false,
            allowBranchMismatch: true,
        });
        expect(manual.status).toBe("published");
        expect(mockPost).toHaveBeenCalledTimes(1);
    });

    it("rafraîchissement d'une édition publiée : reconstruit les pages et patche le message existant", async () => {
        const first = await ensurePublishedClientChangelog(SNAPSHOT_ID, { auto: true });
        expect(first.status).toBe("published");
        const before = await readChangelogEdition(SNAPSHOT_ID);
        const refreshed = await ensurePublishedClientChangelog(SNAPSHOT_ID, { auto: false, refresh: true });
        expect(refreshed.status).toBe("published");
        expect(mockPatchOutcome).toHaveBeenCalledWith(
            CHANNEL_ID,
            MESSAGE_ID,
            expect.objectContaining({ flags: 1 << 15 }),
        );
        expect(mockPost).toHaveBeenCalledTimes(1); // pas de nouveau post
        expect((await readChangelogEdition(SNAPSHOT_ID))?.status).toBe("PUBLISHED");
        expect(before?.messageId).toBe(MESSAGE_ID);
    });

    it("changements uniquement « bruit » (name_id/drop… ) : aucune édition, skipped en auto, erreur claire en manuel", async () => {
        const oldSnap = { version: "3.8.4.9", sha: SHA_OLD };
        const newSnap = { version: "3.8.8.17", sha: SHA_NEW };
        writeGz(oldSnap, "items", [{ id: 10, name: "A", level: 1, type_id: 9, effects: [], drop_monster_ids: [1], name_id: 1 }]);
        writeGz(newSnap, "items", [{ id: 10, name: "A", level: 1, type_id: 9, effects: [], drop_monster_ids: [2], name_id: 2 }]);
        expect(await buildClientSnapshotChangelogEdition(SNAPSHOT_ID)).toBeNull();
        const auto = await ensurePublishedClientChangelog(SNAPSHOT_ID, { auto: true });
        expect(auto.status).toBe("skipped");
        expect(auto.reason).toBe("no-visible-changes");
        await expect(ensurePublishedClientChangelog(SNAPSHOT_ID, { auto: false })).rejects.toThrow(
            /Aucun changement affichable/,
        );
        expect(mockPost).not.toHaveBeenCalled();
    });
});

describe("ensurePublishedClientChangelog", () => {
    it("publie automatiquement si changements + zéro anomalie + salon configuré (puis no-op idempotent)", async () => {
        const result = await ensurePublishedClientChangelog(SNAPSHOT_ID, { auto: true });
        expect(result.status).toBe("published");
        expect(result.messageId).toBe(MESSAGE_ID);
        expect(mockPost).toHaveBeenCalledTimes(1);
        expect(mockPost.mock.calls[0][0]).toBe(CHANNEL_ID);
        const sent = mockPost.mock.calls[0][1] as { flags: number; components: unknown[] };
        expect(sent.flags).toBe(1 << 15);
        expect(sent.components[0]).toMatchObject({ type: 17 });
        const edition = await readChangelogEdition(SNAPSHOT_ID);
        expect(edition).toMatchObject({
            status: "PUBLISHED",
            channelId: CHANNEL_ID,
            messageId: MESSAGE_ID,
            lastError: null,
        });
        expect(edition?.publishedAt).toBeTruthy();

        const second = await ensurePublishedClientChangelog(SNAPSHOT_ID, { auto: true });
        expect(second.status).toBe("already-published");
        expect(mockPost).toHaveBeenCalledTimes(1);
    });

    it("bloque la publication automatique si anomalie : brouillon prêt, aucun envoi Discord", async () => {
        mockDb.gameDataSnapshot.findUnique.mockImplementation(
            async ({ where }: { where: Record<string, unknown> }) => {
                if (where.id === SNAPSHOT_ID) {
                    return {
                        id: SNAPSHOT_ID,
                        clientVersion: "3.8.8.17",
                        snapshotSha256: SHA_NEW,
                        status: "COMPLETE",
                        hasChanges: true,
                        anomaly: true,
                        completedAt: new Date("2026-12-23T18:12:00Z"),
                        manifest: manifest(),
                    };
                }
                if (where.snapshotSha256 === SHA_OLD) {
                    return {
                        id: "snap_old",
                        clientVersion: "3.8.4.9",
                        snapshotSha256: SHA_OLD,
                        status: "COMPLETE",
                        hasChanges: false,
                        anomaly: false,
                        manifest: { ...manifest(), snapshot_sha256: SHA_OLD, diff: null, changes: null },
                    };
                }
                return null;
            },
        );
        const result = await ensurePublishedClientChangelog(SNAPSHOT_ID, { auto: true });
        expect(result.status).toBe("draft");
        expect(result.reason).toBe("anomaly");
        expect(mockPost).not.toHaveBeenCalled();
        expect((await readChangelogEdition(SNAPSHOT_ID))?.status).toBe("DRAFT");
    });

    it("sans salon configuré : brouillon silencieux (auto), erreur explicite en manuel", async () => {
        vi.stubEnv("GAME_DATA_CHANGELOG_CHANNEL_ID", "");
        expect(getConfiguredChangelogChannelId()).toBeNull();
        const auto = await ensurePublishedClientChangelog(SNAPSHOT_ID, { auto: true });
        expect(auto.status).toBe("draft");
        expect(auto.reason).toBe("no-channel");
        expect(mockPost).not.toHaveBeenCalled();
        await expect(ensurePublishedClientChangelog(SNAPSHOT_ID, { auto: false })).rejects.toThrow(
            /GAME_DATA_CHANGELOG_CHANNEL_ID/,
        );
    });

    it("republication après échec : patche le message existant (pas de nouveau post)", async () => {
        const edition = await buildClientSnapshotChangelogEdition(SNAPSHOT_ID);
        if (!edition) throw new Error("édition attendue");
        edition.status = "FAILED";
        edition.channelId = CHANNEL_ID;
        edition.messageId = MESSAGE_ID;
        edition.lastError = "Erreur réseau";
        const { writeChangelogEdition } = await import("@/server/game-data-changelog-store");
        await writeChangelogEdition(edition);
        mockPatchOutcome.mockResolvedValue({ ok: true });
        const result = await ensurePublishedClientChangelog(SNAPSHOT_ID, { auto: false });
        expect(result.status).toBe("published");
        expect(mockPatchOutcome).toHaveBeenCalledWith(
            CHANNEL_ID,
            MESSAGE_ID,
            expect.objectContaining({ flags: 1 << 15 }),
        );
        expect(mockPost).not.toHaveBeenCalled();
        expect((await readChangelogEdition(SNAPSHOT_ID))?.lastError).toBeNull();
    });

    it("patch 404 (message supprimé) → nouveau message autorisé ; patch transitoire → FAILED sans doublon", async () => {
        const edition = await buildClientSnapshotChangelogEdition(SNAPSHOT_ID);
        if (!edition) throw new Error("édition attendue");
        edition.status = "FAILED";
        edition.channelId = CHANNEL_ID;
        edition.messageId = MESSAGE_ID;
        const { writeChangelogEdition } = await import("@/server/game-data-changelog-store");

        // Échec transitoire (503) : on NE repost PAS, statut FAILED, erreur propagée.
        await writeChangelogEdition(edition);
        mockPatchOutcome.mockResolvedValueOnce({ ok: false, notFound: false, status: 503 });
        await expect(ensurePublishedClientChangelog(SNAPSHOT_ID, { auto: false })).rejects.toThrow(/HTTP 503/);
        expect(mockPost).not.toHaveBeenCalled();
        expect((await readChangelogEdition(SNAPSHOT_ID))?.status).toBe("FAILED");

        // 404 : le message n'existe plus → un nouveau message est posté et publié.
        const failed = await readChangelogEdition(SNAPSHOT_ID);
        if (!failed) throw new Error("édition attendue");
        await writeChangelogEdition({ ...failed, status: "FAILED", messageId: MESSAGE_ID });
        mockPatchOutcome.mockResolvedValueOnce({ ok: false, notFound: true });
        mockPost.mockResolvedValueOnce("111222333444555666");
        const result = await ensurePublishedClientChangelog(SNAPSHOT_ID, { auto: false });
        expect(result.status).toBe("published");
        expect(mockPost).toHaveBeenCalledTimes(1);
        expect((await readChangelogEdition(SNAPSHOT_ID))?.messageId).toBe("111222333444555666");
    });

    it("échec Discord : édition marquée FAILED avec lastError borné, erreur propagée", async () => {
        mockPost.mockRejectedValueOnce(new Error("403 Permission bloquée ".repeat(30)));
        await expect(ensurePublishedClientChangelog(SNAPSHOT_ID, { auto: false })).rejects.toThrow();
        const edition = await readChangelogEdition(SNAPSHOT_ID);
        expect(edition?.status).toBe("FAILED");
        expect(edition?.lastError?.length).toBeLessThanOrEqual(300);
    });

    it("verrou : deux publications concurrentes ne postent qu'une fois ; manuel concurrent = erreur explicite", async () => {
        mockPost.mockImplementation(
            async () => new Promise<string>((resolve) => setTimeout(() => resolve(MESSAGE_ID), 40)),
        );
        const [first, second] = await Promise.all([
            ensurePublishedClientChangelog(SNAPSHOT_ID, { auto: true }),
            ensurePublishedClientChangelog(SNAPSHOT_ID, { auto: true }),
        ]);
        expect([first.status, second.status].sort()).toEqual(["published", "skipped"]);
        expect(mockPost).toHaveBeenCalledTimes(1);

        // Verrou déjà tenu (autre processus) : auto = skipped locked, manuel = erreur.
        const release = await acquireChangelogPublishLock(SNAPSHOT_ID);
        expect(release).not.toBeNull();
        try {
            const locked = await ensurePublishedClientChangelog(SNAPSHOT_ID, { auto: true });
            expect(locked.status).toBe("already-published"); // déjà publié par le test ci-dessus
            // Nouvelle édition non publiée pour tester le verrou manuel :
            const { writeChangelogEdition } = await import("@/server/game-data-changelog-store");
            const edition = await readChangelogEdition(SNAPSHOT_ID);
            if (!edition) throw new Error("édition attendue");
            await writeChangelogEdition({ ...edition, status: "FAILED", messageId: null });
            await expect(ensurePublishedClientChangelog(SNAPSHOT_ID, { auto: false })).rejects.toThrow(
                /déjà en cours/,
            );
            const autoLocked = await ensurePublishedClientChangelog(SNAPSHOT_ID, { auto: true });
            expect(autoLocked).toMatchObject({ status: "skipped", reason: "locked" });
        } finally {
            await release?.();
        }
    });
});

describe("route d'interactions Discord", () => {
    it("traite gd: avant la garde de compte (lecture seule publique) sans casser la garde tickets", () => {
        const source = readFileSync("src/app/api/discord/interactions/route.ts", "utf8");
        const gdIndex = source.indexOf('if (prefix === "gd")');
        const accountIndex = source.indexOf("const account = await findUserByDiscordId");
        expect(gdIndex).toBeGreaterThan(0);
        expect(accountIndex).toBeGreaterThan(gdIndex);
        expect(source).toContain("handleGameDataChangelogComponentInteraction");
        expect(source).toMatch(/if\s*\(!account\s*&&\s*!isTicketInteraction\s*&&\s*prefix\s*!==\s*"rr"\)/);
    });
});

describe("interactions gd:", () => {
    it("bouton / sélection : renvoie une page pré-rendue en UPDATE_MESSAGE (type 7)", async () => {
        const edition = await buildClientSnapshotChangelogEdition(SNAPSHOT_ID);
        if (!edition) throw new Error("édition attendue");
        const selectReply = await handleGameDataChangelogComponentInteraction(
            selectCustomId(SNAPSHOT_ID, "equipment", 0),
            ["resources"],
        );
        expect(selectReply.type).toBe(7);
        expect(selectReply.data).toEqual(edition.pages.resources?.[0]);

        const navReply = await handleGameDataChangelogComponentInteraction(
            navCustomId(SNAPSHOT_ID, "equipment", 0, "prev"),
            undefined,
        );
        expect(navReply.type).toBe(7);
        expect(navReply.data).toEqual(edition.pages.equipment?.[0]);
    });

    it("interaction invalide / édition absente / catégorie inconnue : réponse éphémère", async () => {
        const invalid = await handleGameDataChangelogComponentInteraction("gd:../evil:p:maps:0:next");
        expect(invalid.type).toBe(4);
        expect((invalid.data as { flags: number }).flags).toBe(64);

        const missing = await handleGameDataChangelogComponentInteraction(
            navCustomId("snap_inconnu", "maps", 0, "next"),
        );
        expect(missing.type).toBe(4);

        await buildClientSnapshotChangelogEdition(SNAPSHOT_ID);
        const badCategory = await handleGameDataChangelogComponentInteraction(
            selectCustomId(SNAPSHOT_ID, "equipment", 0),
            ["inconnue"],
        );
        expect(badCategory.type).toBe(4);
    });

    it("édition corrompue : réponse éphémère (jamais de payload invalide vers Discord)", async () => {
        const filePath = clientChangelogEditionPath("snap_corrupt");
        mkdirSync(dirname(filePath), { recursive: true });
        writeFileSync(filePath, "{ pas du json");
        const reply = await handleGameDataChangelogComponentInteraction(
            navCustomId("snap_corrupt", "maps", 0, "next"),
        );
        expect(reply.type).toBe(4);
        writeFileSync(filePath, JSON.stringify({ schema: 1, snapshotId: "snap_corrupt", status: "PUBLISHED" }));
        const reply2 = await handleGameDataChangelogComponentInteraction(
            navCustomId("snap_corrupt", "maps", 0, "next"),
        );
        expect(reply2.type).toBe(4);
    });
});
