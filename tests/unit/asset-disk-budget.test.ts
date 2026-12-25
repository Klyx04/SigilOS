import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync, utimesSync, writeFileSync, existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
    createAssetsDiskGuard,
    selectAssetEvictions,
    type AssetFileEntry,
} from "@/lib/asset-disk-budget";

const dirs: string[] = [];

function tmpDir() {
    const dir = mkdtempSync(path.join(os.tmpdir(), "sigilos-assets-budget-"));
    dirs.push(dir);
    return dir;
}

function entry(name: string, size: number, mtimeMs: number): AssetFileEntry {
    return { path: `/x/${name}`, size, mtimeMs };
}

afterEach(() => {
    while (dirs.length) {
        const dir = dirs.pop()!;
        rmSync(dir, { recursive: true, force: true });
    }
});

describe("asset-disk-budget — sélection LRU pure", () => {
    it("n'évince rien quand le plafond est respecté", () => {
        const files = [entry("a", 60, 1), entry("b", 30, 2)];
        expect(selectAssetEvictions(files, 90, 10, 100)).toEqual([]);
    });

    it("évince les fichiers les plus anciens jusqu'à faire de la place", () => {
        const files = [entry("new", 40, 300), entry("old", 50, 100), entry("mid", 30, 200)];
        expect(selectAssetEvictions(files, 120, 20, 100).map((v) => v.path)).toEqual(["/x/old"]);
        // Plafond plus serré : il faut aussi évincer le deuxième plus ancien.
        expect(selectAssetEvictions(files, 120, 20, 60).map((v) => v.path)).toEqual(["/x/old", "/x/mid"]);
    });

    it("refuse un fichier entrant plus gros que le plafond", () => {
        const files = [entry("a", 10, 1)];
        expect(selectAssetEvictions(files, 10, 200, 100)).toEqual([]);
    });
});

describe("asset-disk-budget — garde disque (dossiers réels)", () => {
    it("laisse passer sous le plafond sans rien supprimer", async () => {
        const dir = tmpDir();
        writeFileSync(path.join(dir, "a.webp"), Buffer.alloc(60));
        const guard = createAssetsDiskGuard({ dirs: [dir], maxBytes: 100, cacheTtlMs: 0 });

        const res = await guard.enforce(20);

        expect(res.allowed).toBe(true);
        expect(res.evicted).toBe(0);
        expect(existsSync(path.join(dir, "a.webp"))).toBe(true);
    });

    it("supprime le plus ancien quand l'écriture ferait dépasser le plafond", async () => {
        const dir = tmpDir();
        const oldPath = path.join(dir, "old.webp");
        const newPath = path.join(dir, "new.webp");
        writeFileSync(oldPath, Buffer.alloc(60));
        writeFileSync(newPath, Buffer.alloc(30));
        const now = Date.now() / 1000;
        utimesSync(oldPath, now - 1000, now - 1000);
        utimesSync(newPath, now, now);
        const guard = createAssetsDiskGuard({ dirs: [dir], maxBytes: 100, cacheTtlMs: 0 });

        const res = await guard.enforce(20);

        expect(res.allowed).toBe(true);
        expect(res.evicted).toBeGreaterThanOrEqual(1);
        expect(existsSync(oldPath)).toBe(false);
        expect(existsSync(newPath)).toBe(true);
    });

    it("refuse un fichier entrant plus gros que le plafond sans supprimer les autres", async () => {
        const dir = tmpDir();
        const keep = path.join(dir, "keep.webp");
        writeFileSync(keep, Buffer.alloc(10));
        const guard = createAssetsDiskGuard({ dirs: [dir], maxBytes: 50, cacheTtlMs: 0 });

        const res = await guard.enforce(60);

        expect(res.allowed).toBe(false);
        expect(existsSync(keep)).toBe(true);
    });

    it("sérialise les décisions concurrentes et suit les fichiers entrants", async () => {
        const dir = tmpDir();
        const oldPath = path.join(dir, "a.webp");
        writeFileSync(oldPath, Buffer.alloc(60));
        const now = Date.now() / 1000;
        utimesSync(oldPath, now - 1000, now - 1000);
        const guard = createAssetsDiskGuard({ dirs: [dir], maxBytes: 100, cacheTtlMs: 60_000 });

        const [first, second] = await Promise.all([
            guard.enforce(30, path.join(dir, "b.webp")),
            guard.enforce(30, path.join(dir, "c.webp")),
        ]);

        expect(first.allowed).toBe(true);
        expect(second.allowed).toBe(true);
        // Le premier a rempli 60 + 30 = 90 ; le second doit évincer l'ancien pour tenir sous 100.
        expect(existsSync(oldPath)).toBe(false);
        expect(second.totalBytes).toBeLessThanOrEqual(100);
    });

    it("tolère un dossier absent (premier démarrage) sans lever", async () => {
        const guard = createAssetsDiskGuard({
            dirs: [path.join(os.tmpdir(), "sigilos-dossier-absent-" + Date.now())],
            maxBytes: 100,
            cacheTtlMs: 0,
        });

        await expect(guard.enforce(10)).resolves.toMatchObject({ allowed: true });
    });
});
