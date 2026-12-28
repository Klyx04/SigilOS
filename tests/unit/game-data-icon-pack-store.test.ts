/**
 * Lot F7 — stockage serveur du pack d'icônes sur disque réel (dossiers temporaires) :
 * reprise par chunks, vérification sha256/WebP, idempotence, mise à jour et archivage.
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createHash } from "crypto";
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";
import {
    completeGameDataIconPack,
    initGameDataIconPack,
    readGameDataIconPackStatus,
    recordGameDataIconPackChunk,
    type GameDataIconPackRoots,
} from "@/server/game-data-icon-pack";
import type { GameDataIconPackManifest } from "@/lib/game-data-icon-pack";

function sha256(data: Buffer): string {
    return createHash("sha256").update(data).digest("hex");
}

function webp(seed: number): Buffer {
    const buffer = Buffer.alloc(120 + (seed % 7), seed);
    buffer.write("RIFF", 0, "ascii");
    buffer.write("WEBP", 8, "ascii");
    return buffer;
}

interface PackEntryInput {
    family: "items" | "monsters" | "monster_sprites" | "spells";
    target: number;
    source?: number;
    buffer: Buffer;
}

interface BuiltPack {
    manifest: GameDataIconPackManifest;
    chunks: Map<number, Buffer>;
    totalBytes: number;
}

function buildPack(
    entries: PackEntryInput[],
    clientVersion = "3.8.4.9",
    options: { chunkSize?: number; scale?: "1x" | "2x" } = {},
): BuiltPack {
    const chunkSize = options.chunkSize ?? 2;
    const chunks: Map<number, Buffer> = new Map();
    const manifestChunks: GameDataIconPackManifest["chunks"] = [];
    let index = 0;
    let totalBytes = 0;
    for (let offset = 0; offset < entries.length; offset += chunkSize) {
        const slice = entries.slice(offset, offset + chunkSize);
        const lines = slice.map((entry) => {
            totalBytes += entry.buffer.length;
            return JSON.stringify({
                family: entry.family,
                target: entry.target,
                ...(entry.source ? { source: entry.source } : {}),
                data: entry.buffer.toString("base64"),
            });
        });
        const raw = Buffer.from(lines.join("\n") + "\n", "utf8");
        const gz = gzipSync(raw, { level: 9 });
        chunks.set(index, gz);
        manifestChunks.push({
            index,
            sha256: sha256(gz),
            gzip_bytes: gz.length,
            uncompressed_bytes: raw.length,
            content_sha256: sha256(raw),
            entries: slice.length,
        });
        index += 1;
    }
    const manifest: GameDataIconPackManifest = {
        icon_pack_schema: 1,
        client: { version: clientVersion, environment: "release", unity_version: "6000.3.16f1" },
        scale: options.scale ?? "2x",
        chunks: manifestChunks,
        totals: { entries: entries.length, bytes: totalBytes, chunks: manifestChunks.length },
    };
    return { manifest, chunks, totalBytes };
}

let tmpDir: string;
let roots: GameDataIconPackRoots;

beforeEach(async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), "sigilos-icon-pack-"));
    roots = {
        privateRoot: path.join(tmpDir, "private_uploads"),
        assetsRoot: path.join(tmpDir, "public", "uploads", "assets-dofus"),
    };
});

afterEach(async () => {
    await rm(tmpDir, { recursive: true, force: true });
});

async function uploadComplete(pack: BuiltPack, packId?: string) {
    const init = await initGameDataIconPack(pack.manifest, roots);
    if (!init.ok) throw new Error(`init échoué : ${init.error}`);
    const id = packId ?? init.packId;
    if (init.status !== "complete") {
        for (const index of init.missing) {
            const res = await recordGameDataIconPackChunk(id, index, pack.chunks.get(index)!, roots);
            if (!res.ok) throw new Error(`chunk ${index} refusé : ${res.error}`);
        }
    }
    return { packId: id, init, complete: await completeGameDataIconPack(id, roots) };
}

describe("init / chunks / complete d'un pack d'icônes", () => {
    it("init est idempotent et liste les chunks manquants", async () => {
        const pack = buildPack([
            { family: "items", target: 19591, source: 17400, buffer: webp(1) },
            { family: "spells", target: 15561, buffer: webp(2) },
        ]);
        const first = await initGameDataIconPack(pack.manifest, roots);
        expect(first).toMatchObject({ ok: true, status: "receiving", missing: [0] });
        const again = await initGameDataIconPack(pack.manifest, roots);
        expect(again).toEqual(first);
    });

    it("refuse un chunk de mauvais hash ou taille, puis applique le pack complet", async () => {
        const itemBuffer = webp(3);
        const monsterBuffer = webp(4);
        const spriteBuffer = webp(5);
        const spellBuffer = webp(6);
        const pack = buildPack([
            { family: "items", target: 1, source: 10, buffer: itemBuffer },
            { family: "monsters", target: 31, source: 3, buffer: monsterBuffer },
            { family: "monster_sprites", target: 3, buffer: spriteBuffer },
            { family: "spells", target: 15561, buffer: spellBuffer },
        ]);
        const init = await initGameDataIconPack(pack.manifest, roots);
        expect(init.ok).toBe(true);
        if (!init.ok) return;
        expect(init.missing).toEqual([0, 1]);

        expect(await recordGameDataIconPackChunk(init.packId, 0, Buffer.from("mauvais"), roots)).toMatchObject({
            ok: false,
            status: 400,
        });
        expect(await recordGameDataIconPackChunk("f".repeat(64), 0, pack.chunks.get(0)!, roots)).toMatchObject({
            ok: false,
            status: 404,
        });

        expect(await completeGameDataIconPack(init.packId, roots)).toMatchObject({
            ok: false,
            status: 409,
            missing: [0, 1],
        });

        expect(await recordGameDataIconPackChunk(init.packId, 0, pack.chunks.get(0)!, roots)).toEqual({ ok: true });
        expect(await recordGameDataIconPackChunk(init.packId, 1, pack.chunks.get(1)!, roots)).toEqual({ ok: true });
        const done = await completeGameDataIconPack(init.packId, roots);
        expect(done).toMatchObject({
            ok: true,
            status: "complete",
            alreadyComplete: false,
            written: 4,
            unchanged: 0,
            archived: 0,
            families: { items: 1, monsters: 1, monster_sprites: 1, spells: 1 },
        });

        expect(await readFile(path.join(roots.assetsRoot, "items", "1.webp"))).toEqual(itemBuffer);
        expect(await readFile(path.join(roots.assetsRoot, "monsters", "31.webp"))).toEqual(monsterBuffer);
        expect(await readFile(path.join(roots.assetsRoot, "monsters", "3.sprite.webp"))).toEqual(spriteBuffer);
        expect(await readFile(path.join(roots.assetsRoot, "spells", "sort_15561.webp"))).toEqual(spellBuffer);

        expect(await completeGameDataIconPack(init.packId, roots)).toMatchObject({
            ok: true,
            alreadyComplete: true,
            totals: { chunks: 2 },
        });
        expect(await initGameDataIconPack(pack.manifest, roots)).toMatchObject({
            ok: true,
            status: "complete",
            missing: [],
        });

        const status = await readGameDataIconPackStatus(roots);
        expect(status).toMatchObject({
            packId: init.packId,
            clientVersion: "3.8.4.9",
            totalEntries: 4,
            totalBytes: pack.totalBytes,
            counts: { items: 1, monsters: 1, monster_sprites: 1, spells: 1 },
        });
    });

    it("met à jour les fichiers modifiés et archive les cibles disparues", async () => {
        const first = buildPack([
            { family: "items", target: 1, buffer: webp(10) },
            { family: "items", target: 2, buffer: webp(11) },
            { family: "items", target: 3, buffer: webp(12) },
            { family: "spells", target: 7, buffer: webp(13) },
        ]);
        const firstDone = await uploadComplete(first);
        expect(firstDone.complete).toMatchObject({ ok: true, written: 4 });

        const updatedItem1 = webp(99);
        const second = buildPack([
            { family: "items", target: 1, buffer: updatedItem1 },
            { family: "items", target: 2, buffer: webp(11) },
            { family: "items", target: 4, buffer: webp(14) },
            { family: "spells", target: 7, buffer: webp(13) },
        ]);
        const secondDone = await uploadComplete(second);
        expect(secondDone.complete).toMatchObject({
            ok: true,
            written: 2,
            unchanged: 2,
            archived: 1,
        });

        expect(await readFile(path.join(roots.assetsRoot, "items", "1.webp"))).toEqual(updatedItem1);
        expect(await readFile(path.join(roots.assetsRoot, "items", "4.webp"))).toEqual(webp(14));
        await expect(stat(path.join(roots.assetsRoot, "items", "3.webp"))).rejects.toThrow();
        expect(await readFile(path.join(roots.assetsRoot, ".archive", "items", "3.webp"))).toEqual(webp(12));
    });

    it("sérialise deux clôtures concurrentes (une seule applique, l'autre 409)", async () => {
        const pack = buildPack([{ family: "items", target: 1, buffer: webp(25) }]);
        const init = await initGameDataIconPack(pack.manifest, roots);
        if (!init.ok) throw new Error("init attendu");
        for (const index of init.missing) {
            await recordGameDataIconPackChunk(init.packId, index, pack.chunks.get(index)!, roots);
        }
        const results = await Promise.all([
            completeGameDataIconPack(init.packId, roots),
            completeGameDataIconPack(init.packId, roots),
        ]);
        const statuses = results.map((result) => (result.ok ? "ok" : result.status));
        expect(statuses).toEqual(expect.arrayContaining([409, "ok"]));
        expect(statuses).toHaveLength(2);
        expect(results.some((result) => result.ok && result.alreadyComplete === false)).toBe(true);
    });

    it("n'écrase pas une archive existante après réapparition puis nouveau retrait", async () => {
        const base = { family: "items" as const, target: 2, buffer: webp(41) };
        const first = await uploadComplete(
            buildPack([{ family: "items", target: 1, buffer: webp(40) }, base], "3.8.4.9"),
        );
        expect(first.complete).toMatchObject({ ok: true, archived: 0 });
        const without = await uploadComplete(buildPack([base], "3.8.4.10"));
        expect(without.complete).toMatchObject({ ok: true, archived: 1 });
        const back = await uploadComplete(
            buildPack([{ family: "items", target: 1, buffer: webp(42) }, base], "3.8.4.11"),
        );
        expect(back.complete).toMatchObject({ ok: true, written: 1 });
        const withoutAgain = await uploadComplete(buildPack([base], "3.8.4.12"));
        expect(withoutAgain.complete).toMatchObject({ ok: true, archived: 1 });
        await expect(stat(path.join(roots.assetsRoot, "items", "1.webp"))).rejects.toThrow();
        const archivedFiles = await readdir(path.join(roots.assetsRoot, ".archive", "items"));
        expect(archivedFiles).toHaveLength(2);
        const archivedContents = await Promise.all(
            archivedFiles.map((name) => readFile(path.join(roots.assetsRoot, ".archive", "items", name))),
        );
        expect(archivedContents).toEqual(expect.arrayContaining([webp(40), webp(42)]));
    });

    it("traite un manifeste corrompu comme un pack inconnu (404, jamais 500)", async () => {
        const pack = buildPack([{ family: "items", target: 1, buffer: webp(45) }]);
        const init = await initGameDataIconPack(pack.manifest, roots);
        if (!init.ok) throw new Error("init attendu");
        const manifestPath = path.join(roots.privateRoot, "game-data", "icons", "packs", init.packId, "manifest.json");
        await writeFile(manifestPath, "{corrompu", "utf8");
        expect(await completeGameDataIconPack(init.packId, roots)).toMatchObject({ ok: false, status: 404 });
    });

    it("refuse un pack invalide après un pack déjà installé sans toucher aux fichiers existants", async () => {
        const valid = await uploadComplete(
            buildPack([{ family: "items", target: 1, buffer: webp(50) }], "3.8.4.9"),
        );
        expect(valid.complete).toMatchObject({ ok: true, written: 1 });
        const invalidBuffer = webp(51);
        invalidBuffer.write("XXXX", 0, "ascii");
        const bad = await uploadComplete(
            buildPack([{ family: "items", target: 1, buffer: invalidBuffer }], "3.8.4.10"),
        );
        expect(bad.complete).toMatchObject({ ok: false, status: 400 });
        expect(await readFile(path.join(roots.assetsRoot, "items", "1.webp"))).toEqual(webp(50));
    });

    it("refuse un pack incohérent sans écrire de fichier cible", async () => {
        const pack = buildPack([{ family: "items", target: 1, buffer: webp(20) }]);
        const init = await initGameDataIconPack(pack.manifest, roots);
        if (!init.ok) throw new Error("init attendu");
        for (const index of init.missing) {
            await recordGameDataIconPackChunk(init.packId, index, pack.chunks.get(index)!, roots);
        }
        // Empreinte de contenu volontairement fausse : refus avant écriture.
        const badManifest = {
            ...pack.manifest,
            chunks: [{ ...pack.manifest.chunks[0], content_sha256: "c".repeat(64) }],
        };
        const badInit = await initGameDataIconPack(badManifest, roots);
        if (!badInit.ok) throw new Error("init bad attendu");
        for (const index of badInit.missing) {
            await recordGameDataIconPackChunk(badInit.packId, index, pack.chunks.get(index)!, roots);
        }
        expect(await completeGameDataIconPack(badInit.packId, roots)).toMatchObject({ ok: false, status: 400 });
        await expect(stat(path.join(roots.assetsRoot, "items", "1.webp"))).rejects.toThrow();
    });

    it("refuse un WebP invalide ou un doublon de cible", async () => {
        const invalid = webp(30);
        invalid.write("XXXX", 0, "ascii");
        const badPack = buildPack([{ family: "items", target: 1, buffer: invalid }]);
        const badDone = await uploadComplete(badPack);
        expect(badDone.complete).toMatchObject({ ok: false, status: 400 });
        await expect(stat(path.join(roots.assetsRoot, "items", "1.webp"))).rejects.toThrow();

        const duplicate = buildPack(
            [
                { family: "items", target: 2, buffer: webp(31) },
                { family: "items", target: 2, buffer: webp(32) },
            ],
            "3.8.4.10",
        );
        expect((await uploadComplete(duplicate)).complete).toMatchObject({ ok: false, status: 400 });
    });
});
