/**
 * Lot F7 — pack d'icônes du client Dofus (outil privé `client-siphon` → volume bêta).
 *
 * Contrat **pur** partagé entre les routes machine `/api/game-data/ingest/icons/*`,
 * le stockage serveur et God :
 *   - allowlist fermée des familles (objets, monstres, sprites de monstres, sorts, succès, challenges, PNJ) ;
 *   - bornes de transport (manifeste, chunks gzip, entrées base64, octets décodés) ;
 *   - schémas Zod du manifeste et de chaque entrée d'un chunk NDJSON gzip ;
 *   - noms de fichiers cibles = ceux que le proxy `/api/assets-dofus` et l'app lisent déjà.
 *
 * Aucun import serveur (fs, Prisma, logger) ici : testable et importable partout.
 */

import { z } from "zod";
import { clientVersionSchema, sha256Schema } from "@/lib/game-data-client-snapshots";

export const GAME_DATA_ICON_PACK_SCHEMA = 1;

export const GAME_DATA_ICON_FAMILIES = [
    "items",
    "monsters",
    "monster_sprites",
    "spells",
    "achievements",
    "challenges",
    "npcs",
] as const;
export type GameDataIconFamily = (typeof GAME_DATA_ICON_FAMILIES)[number];

export const GAME_DATA_ICON_FAMILY_LABEL: Record<GameDataIconFamily, string> = {
    items: "Icônes d'objets",
    monsters: "Icônes de monstres",
    monster_sprites: "Sprites de monstres",
    spells: "Icônes de sorts",
    achievements: "Icônes de succès",
    challenges: "Icônes de challenges",
    npcs: "Portraits de PNJ",
};

/** Types de dossiers existants du volume `public/uploads/assets-dofus/<type>/`. */
export type GameDataIconAssetType = "items" | "monsters" | "spells" | "achievements" | "challenges" | "npcs";

export const GAME_DATA_ICON_FAMILY_ASSET_TYPE: Record<GameDataIconFamily, GameDataIconAssetType> = {
    items: "items",
    monsters: "monsters",
    monster_sprites: "monsters",
    spells: "spells",
    achievements: "achievements",
    challenges: "challenges",
    npcs: "npcs",
};

/** Bornes de transport (miroir de l'outil privé + marges serveur). */
export const GAME_DATA_ICON_MAX_CHUNKS = 128;
export const GAME_DATA_ICON_MAX_CHUNK_GZIP_BYTES = 4 * 1024 * 1024;
export const GAME_DATA_ICON_MAX_CHUNK_UNCOMPRESSED_BYTES = 16 * 1024 * 1024;
export const GAME_DATA_ICON_MAX_ENTRIES_PER_CHUNK = 5000;
export const GAME_DATA_ICON_MAX_TOTAL_ENTRIES = 60000;
export const GAME_DATA_ICON_MAX_TOTAL_BYTES = 300 * 1024 * 1024;
export const GAME_DATA_ICON_MAX_MANIFEST_BYTES = 256 * 1024;
export const GAME_DATA_ICON_MAX_LINE_BYTES = 512 * 1024;
export const GAME_DATA_ICON_MAX_ENTRY_BYTES = 256 * 1024;
export const GAME_DATA_ICON_MAX_ENTRY_BASE64_CHARS = Math.ceil(GAME_DATA_ICON_MAX_ENTRY_BYTES / 3) * 4;
export const GAME_DATA_ICON_MIN_BYTES = 100;
export const GAME_DATA_ICON_PENDING_MAX_AGE_HOURS = 24 * 7;

/** Plafonds par famille : le pack complet 3.8.4.9 fait ~22k objets, ~5k monstres, ~2,4k sprites, ~3,4k sorts. */
export const GAME_DATA_ICON_FAMILY_MAX_ENTRIES: Record<GameDataIconFamily, number> = {
    items: 40000,
    monsters: 10000,
    monster_sprites: 10000,
    spells: 10000,
    achievements: 5000,
    challenges: 5000,
    npcs: 10000,
};

const ICON_FAMILY_SET = new Set<string>(GAME_DATA_ICON_FAMILIES);

export function isGameDataIconFamily(value: unknown): value is GameDataIconFamily {
    return typeof value === "string" && ICON_FAMILY_SET.has(value);
}

/**
 * Nom du fichier écrit dans le volume pour une entrée du pack.
 *   - objets / monstres (id d'entité) → `<id>.webp` ;
 *   - sprites de monstres (gfxId) → `<gfx>.sprite.webp` (espace apparence, jamais `<id>.webp`) ;
 *   - sorts (iconId) → `sort_<iconId>.webp` (espace icône, jamais l'id du sort).
 */
export function gameDataIconTargetFileName(family: GameDataIconFamily, target: number): string {
    const id = Math.trunc(Number(target));
    if (!Number.isFinite(id) || id <= 0) throw new Error("Identifiant d'icône invalide");
    switch (family) {
        case "items":
        case "monsters":
        case "achievements":
        case "challenges":
        case "npcs":
            return `${id}.webp`;
        case "monster_sprites":
            return `${id}.sprite.webp`;
        case "spells":
            return `sort_${id}.webp`;
    }
}

/** Vérifie qu'un buffer décodé est bien un WebP borné (magic RIFF/WEBP, taille utile). */
export function isValidWebpIcon(buffer: Uint8Array): boolean {
    if (!buffer || buffer.length < GAME_DATA_ICON_MIN_BYTES || buffer.length > GAME_DATA_ICON_MAX_ENTRY_BYTES) {
        return false;
    }
    if (buffer.length < 12) return false;
    const ascii = (start: number, length: number) =>
        String.fromCharCode(...buffer.subarray(start, start + length));
    return ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP";
}

const iconPackChunkSchema = z.object({
    index: z.number().int().min(0).max(GAME_DATA_ICON_MAX_CHUNKS - 1),
    sha256: sha256Schema,
    gzip_bytes: z.number().int().min(1).max(GAME_DATA_ICON_MAX_CHUNK_GZIP_BYTES),
    uncompressed_bytes: z.number().int().min(1).max(GAME_DATA_ICON_MAX_CHUNK_UNCOMPRESSED_BYTES),
    content_sha256: sha256Schema,
    entries: z.number().int().min(1).max(GAME_DATA_ICON_MAX_ENTRIES_PER_CHUNK),
});

export const gameDataIconPackManifestSchema = z
    .object({
        icon_pack_schema: z.literal(GAME_DATA_ICON_PACK_SCHEMA),
        client: z.object({
            version: clientVersionSchema,
            environment: z.string().max(40).nullable().optional(),
            unity_version: z.string().max(40).nullable().optional(),
        }),
        scale: z.enum(["1x", "2x"]),
        chunks: z.array(iconPackChunkSchema).min(1).max(GAME_DATA_ICON_MAX_CHUNKS),
        totals: z.object({
            entries: z.number().int().min(1).max(GAME_DATA_ICON_MAX_TOTAL_ENTRIES),
            bytes: z.number().int().min(1).max(GAME_DATA_ICON_MAX_TOTAL_BYTES),
            chunks: z.number().int().min(1).max(GAME_DATA_ICON_MAX_CHUNKS),
        }),
    })
    .superRefine((manifest, ctx) => {
        if (manifest.totals.chunks !== manifest.chunks.length) {
            ctx.addIssue({
                code: "custom",
                path: ["totals", "chunks"],
                message: "Le total de chunks ne correspond pas au manifeste",
            });
        }
        let entries = 0;
        let previousIndex = -1;
        for (let position = 0; position < manifest.chunks.length; position += 1) {
            const chunk = manifest.chunks[position];
            if (chunk.index !== position) {
                ctx.addIssue({
                    code: "custom",
                    path: ["chunks", position, "index"],
                    message: "Les index de chunks doivent être consécutifs et commencer à 0",
                });
            } else if (chunk.index <= previousIndex) {
                ctx.addIssue({
                    code: "custom",
                    path: ["chunks", position, "index"],
                    message: "Index de chunk dupliqué",
                });
            }
            previousIndex = chunk.index;
            entries += chunk.entries;
        }
        if (entries !== manifest.totals.entries) {
            ctx.addIssue({
                code: "custom",
                path: ["totals", "entries"],
                message: "Le total d'entrées ne correspond pas aux chunks",
            });
        }
    });

export type GameDataIconPackManifest = z.infer<typeof gameDataIconPackManifestSchema>;
export type GameDataIconPackChunk = z.infer<typeof iconPackChunkSchema>;

export const gameDataIconPackEntrySchema = z.object({
    family: z.enum(GAME_DATA_ICON_FAMILIES),
    target: z.number().int().min(1).max(2_000_000_000),
    source: z.number().int().min(1).max(2_000_000_000).optional(),
    data: z
        .string()
        .min(16)
        .max(GAME_DATA_ICON_MAX_ENTRY_BASE64_CHARS)
        .regex(/^[A-Za-z0-9+/]+={0,2}$/, "base64 invalide"),
});

export type GameDataIconPackEntry = z.infer<typeof gameDataIconPackEntrySchema>;

/** Vue God (lecture seule, sérialisable) de l'état installé. */
export interface GameDataIconPackStatusView {
    packId: string;
    clientVersion: string;
    scale: string;
    installedAt: string;
    counts: Record<GameDataIconFamily, number>;
    bytes: Record<GameDataIconFamily, number>;
    totalEntries: number;
    totalBytes: number;
    lastRun: {
        written: number;
        unchanged: number;
        archived: number;
        entries: number;
        bytes: number;
    } | null;
}
