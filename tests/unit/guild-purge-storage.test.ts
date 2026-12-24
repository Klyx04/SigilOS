/**
 * Purge du stockage d'une guilde — les fichiers du VPS partent avec la guilde.
 *
 * Ce que ce verrou protège :
 * 1. les quatre racines connues sont supprimées (présentation/preuves kamas-prêts,
 *    preuves missions/succès, anciens chemins legacy) ;
 * 2. un dossier voisin n'est jamais touché ;
 * 3. un identifiant douteux (traversée de chemin) est ignoré sans rien supprimer ;
 * 4. un dossier déjà absent ne fait jamais échouer la purge.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, mkdir, writeFile, access, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
    purgeGuildStorage,
    extractDocImageFilenames,
    selectUnreferencedDocImageFilenames,
} from "@/server/guild-purge-storage";

const CUID = "cm5guildconfig0001abcd";
const DISCORD_ID = "123456789012345678";
const OTHER_CUID = "cm5guildconfig0002other";
const OTHER_DISCORD_ID = "987654321098765432";

let sandbox = "";
let privateRoot = "";
let publicRoot = "";

async function exists(target: string): Promise<boolean> {
    try {
        await access(target);
        return true;
    } catch {
        return false;
    }
}

beforeEach(async () => {
    sandbox = await mkdtemp(path.join(tmpdir(), "sigilos-guild-purge-"));
    privateRoot = path.join(sandbox, "private_uploads");
    publicRoot = path.join(sandbox, "public", "uploads");
});

afterEach(async () => {
    await rm(sandbox, { recursive: true, force: true });
});

describe("purgeGuildStorage — supprime le stockage de la guilde, rien d'autre", () => {
    it("supprime les quatre racines de la guilde et laisse les voisins intacts", async () => {
        const targets = [
            { dir: path.join(privateRoot, "guilds", CUID), file: "banner.webp", size: 11 },
            { dir: path.join(privateRoot, "guilds", CUID, "proofs"), file: "kama.webp", size: 13 },
            { dir: path.join(privateRoot, "guilds", DISCORD_ID), file: "legacy.webp", size: 17 },
            { dir: path.join(privateRoot, "proofs", DISCORD_ID), file: "mission.webp", size: 19 },
            { dir: path.join(publicRoot, "proofs", DISCORD_ID), file: "old-proof.webp", size: 23 },
        ];
        for (const target of targets) {
            await mkdir(target.dir, { recursive: true });
            await writeFile(path.join(target.dir, target.file), Buffer.alloc(target.size));
        }

        const neighborFiles = [
            path.join(privateRoot, "guilds", OTHER_CUID, "keep.webp"),
            path.join(privateRoot, "guilds", OTHER_CUID, "proofs", "keep.webp"),
            path.join(privateRoot, "proofs", OTHER_DISCORD_ID, "keep.webp"),
            path.join(publicRoot, "proofs", OTHER_DISCORD_ID, "keep.webp"),
        ];
        for (const file of neighborFiles) {
            await mkdir(path.dirname(file), { recursive: true });
            await writeFile(file, Buffer.from("keep"));
        }

        const result = await purgeGuildStorage(CUID, DISCORD_ID, { privateRoot, publicRoot });

        expect(result).toMatchObject({
            ok: true,
            directoriesDeleted: 4,
            filesDeleted: 5,
            bytesFreed: 11 + 13 + 17 + 19 + 23,
            failed: 0,
            skipped: 0,
        });
        for (const target of targets) {
            expect(await exists(target.dir)).toBe(false);
        }
        for (const file of neighborFiles) {
            expect(await exists(file)).toBe(true);
        }
    });

    it("une traversée de chemin est ignorée, aucun fichier hors racine n'est supprimé", async () => {
        await mkdir(privateRoot, { recursive: true });
        const outside = path.join(privateRoot, "evil-keep.webp");
        await writeFile(outside, Buffer.from("keep"));

        const result = await purgeGuildStorage("../evil", "pas-un-snowflake", {
            privateRoot,
            publicRoot,
        });

        expect(result.ok).toBe(true);
        expect(result.skipped).toBe(4);
        expect(result.directoriesDeleted).toBe(0);
        expect(result.filesDeleted).toBe(0);
        expect(await exists(outside)).toBe(true);
    });

    it("des dossiers déjà absents ne font jamais échouer la purge", async () => {
        const result = await purgeGuildStorage(CUID, DISCORD_ID, { privateRoot, publicRoot });

        expect(result).toMatchObject({
            ok: true,
            directoriesDeleted: 0,
            filesDeleted: 0,
            bytesFreed: 0,
            failed: 0,
            skipped: 0,
        });
    });
});

describe("images de docs partagées — seules les orphelines partent", () => {
    it("extrait les références /uploads/docs et /api/storage/docs sans doublon", () => {
        const files = extractDocImageFilenames([
            '<img src="/uploads/docs/a.webp"> <img src="/api/storage/docs/b.png">',
            '<img src="/uploads/docs/a.webp"> <img src="/uploads/guides/guide.webp">',
            '<img src="/uploads/docs/../secret.webp">',
        ]);
        expect(files).toEqual(["a.webp", "b.png"]);
    });

    it("ne garde que les images de la guilde non référencées par une autre doc", () => {
        const guildDocs = ['<img src="/uploads/docs/unique.webp"><img src="/uploads/docs/partagee.webp">'];
        const remainingDocs = ['<img src="/api/storage/docs/partagee.webp">'];

        expect(selectUnreferencedDocImageFilenames(guildDocs, remainingDocs)).toEqual(["unique.webp"]);
    });
});
