/**
 * Génère l'index statique du copilote dans `public/search-index/`.
 *
 * Exécuté avant `next build` / `next dev` (scripts `prebuild` / `predev`).
 * N'entre dans les fichiers publics que ce qui est déjà public / de référence :
 * commandes non staff, données de jeu du dépôt, guides PUBLIC. Les guides
 * MEMBER/ADMIN et les données de guilde restent servis par l'API filtrée.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { OFFICIAL_DOCS } from "../src/lib/docs-catalog";
import { SLASH_COMMANDS_CATALOG } from "../src/lib/slash-commands-catalog";
import {
    STATIC_INDEX_DIR,
    STATIC_INDEX_SHARDS,
    buildStaticSearchIndex,
    type StaticIndexManifest,
    type StaticIndexShardName,
} from "../src/lib/search/static-index";

const ROOT = process.cwd();
const OUT_ROOT = path.join(ROOT, "public", "search-index");

function readJson<T>(relativePath: string, fallback: T): T {
    const fullPath = path.join(ROOT, relativePath);
    if (!fs.existsSync(fullPath)) return fallback;
    try {
        return JSON.parse(fs.readFileSync(fullPath, "utf8")) as T;
    } catch {
        return fallback;
    }
}

function main(): void {
    const gameDataFile = readJson<{ data?: Record<string, unknown> }>("prisma/seed-data/game-data.json", {});
    const gameData = (gameDataFile.data ?? {}) as {
        dungeons?: unknown[];
        zones?: unknown[];
        families?: unknown[];
        challenges?: unknown[];
        monsters?: unknown[];
    };
    const dofus = readJson<unknown[]>("prisma/seed-data/dofus-quests/dofus-items.json", []);
    const questNames = readJson<{ quests?: Record<string, string> }>("public/game-data/quest-names.json", {});

    const shards = buildStaticSearchIndex({
        commands: SLASH_COMMANDS_CATALOG,
        gameData: {
            dungeons: (gameData.dungeons ?? []) as never[],
            zones: (gameData.zones ?? []) as never[],
            families: (gameData.families ?? []) as never[],
            challenges: (gameData.challenges ?? []) as never[],
            monsters: (gameData.monsters ?? []) as never[],
        },
        dofus: dofus as never[],
        quests: questNames.quests ?? {},
        docs: OFFICIAL_DOCS.filter((doc) => doc.accessLevel === "PUBLIC").map((doc) => ({
            slug: doc.slug,
            title: doc.title,
            category: doc.category,
            accessLevel: doc.accessLevel,
        })),
    });

    const canonical = STATIC_INDEX_SHARDS.map((name) => JSON.stringify(shards[name])).join("|");
    const version = createHash("sha256").update(canonical).digest("hex").slice(0, 12);

    fs.mkdirSync(OUT_ROOT, { recursive: true });
    const versionDir = path.join(OUT_ROOT, version);
    fs.mkdirSync(versionDir, { recursive: true });

    const manifestShards: StaticIndexManifest["shards"] = {};
    const counts: Record<StaticIndexShardName, number> = { commands: 0, game: 0, quests: 0, docs: 0 };
    for (const name of STATIC_INDEX_SHARDS) {
        const shard = { entries: shards[name] };
        fs.writeFileSync(path.join(versionDir, `${name}.json`), JSON.stringify(shard), "utf8");
        manifestShards[name] = `${version}/${name}.json`;
        counts[name] = shards[name].length;
    }

    const manifest: StaticIndexManifest = { version, shards: manifestShards };
    fs.writeFileSync(path.join(OUT_ROOT, "manifest.json"), JSON.stringify(manifest), "utf8");

    // Purge des anciennes versions pour ne pas accumuler d'artefacts locaux.
    for (const entry of fs.readdirSync(OUT_ROOT, { withFileTypes: true })) {
        if (entry.isDirectory() && entry.name !== version) {
            fs.rmSync(path.join(OUT_ROOT, entry.name), { recursive: true, force: true });
        }
    }

    const total = Object.values(counts).reduce((sum, value) => sum + value, 0);
    console.log(
        `[search-index] ${STATIC_INDEX_DIR}/${version} : ${total} entrées ` +
            `(${STATIC_INDEX_SHARDS.map((name) => `${name}=${counts[name]}`).join(", ")})`,
    );
}

main();
