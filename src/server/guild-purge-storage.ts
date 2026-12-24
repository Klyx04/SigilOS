/**
 * Purge du **stockage disque** d'une guilde supprimée.
 *
 * 📌 La purge de la guilde (`guild-purge-core.ts`) efface la config et ses cascades
 * Prisma ; les fichiers, eux, vivent sur le volume Docker `private_uploads` (et
 * l'ancien `public/uploads/proofs`). Sans ce module, chaque guilde supprimée
 * laissait ses images et preuves à vie sur le VPS, invisibles du panneau God.
 *
 * 🔒 Sécurité : uniquement des identifiants validés (CUID / snowflake), des chemins
 * résolus sous les racines connues (anti-traversée), et aucune exception remontée —
 * un échec disque est compté et journalisé, il n'annule jamais la purge en base.
 */
import { readdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { logger } from "@/lib/logger";

export type GuildStoragePurgeOptions = {
    /** Racine de `private_uploads` (surcharge réservée aux tests). */
    privateRoot?: string;
    /** Racine de `public/uploads` (surcharge réservée aux tests). */
    publicRoot?: string;
};

export type GuildStoragePurgeResult = {
    ok: boolean;
    directoriesDeleted: number;
    filesDeleted: number;
    bytesFreed: number;
    failed: number;
    skipped: number;
};

const SAFE_GUILD_ID = /^[A-Za-z0-9_-]{1,64}$/;
const SNOWFLAKE = /^\d{17,20}$/;
const DOC_IMAGE_REF = /(?:\/uploads\/docs\/|\/api\/storage\/docs\/)([A-Za-z0-9_-]+\.(?:webp|png|jpe?g|gif))/gi;

/** Fichiers d'images de docs référencés par des contenus `DocPage` (dossier partagé `private_uploads/docs`). */
export function extractDocImageFilenames(contents: readonly string[]): string[] {
    const files = new Set<string>();
    for (const content of contents) {
        if (!content) continue;
        for (const match of content.matchAll(DOC_IMAGE_REF)) {
            if (match[1]) files.add(match[1]);
        }
    }
    return [...files];
}

/**
 * Images des docs de la guilde à supprimer : uniquement celles qui ne sont
 * référencées par AUCUNE autre doc restante (plateforme ou autre guilde).
 */
export function selectUnreferencedDocImageFilenames(
    guildContents: readonly string[],
    remainingContents: readonly string[],
): string[] {
    const referencedElsewhere = new Set(extractDocImageFilenames(remainingContents));
    return extractDocImageFilenames(guildContents).filter((file) => !referencedElsewhere.has(file));
}

type Target = {
    root: string;
    relativePath: string;
};

type Measure = { exists: boolean; files: number; bytes: number };

export async function measureStorageTree(target: string): Promise<Measure> {
    let info;
    try {
        info = await stat(target);
    } catch (error: any) {
        if (error?.code === "ENOENT") return { exists: false, files: 0, bytes: 0 };
        throw error;
    }

    if (!info.isDirectory()) {
        return { exists: true, files: 1, bytes: info.size };
    }

    let files = 0;
    let bytes = 0;
    const entries = await readdir(target, { withFileTypes: true });
    for (const entry of entries) {
        const child = path.join(target, entry.name);
        if (entry.isDirectory()) {
            const nested = await measureStorageTree(child);
            files += nested.files;
            bytes += nested.bytes;
        } else {
            try {
                const childStat = await stat(child);
                files += 1;
                bytes += childStat.size;
            } catch (error: any) {
                if (error?.code !== "ENOENT") throw error;
            }
        }
    }
    return { exists: true, files, bytes };
}

function buildTargets(
    guildConfigId: string,
    discordGuildId: string,
    options: GuildStoragePurgeOptions,
): { targets: Target[]; skipped: number } {
    const privateRoot = path.resolve(options.privateRoot ?? path.join(process.cwd(), "private_uploads"));
    const publicRoot = path.resolve(options.publicRoot ?? path.join(process.cwd(), "public", "uploads"));
    const targets: Target[] = [];
    let skipped = 0;

    const add = (root: string, relativeParts: string[], segmentsValid: boolean) => {
        if (!segmentsValid) {
            skipped += 1;
            return;
        }
        const relativePath = relativeParts.join("/");
        const resolved = path.resolve(root, ...relativeParts);
        if (!resolved.startsWith(root + path.sep)) {
            skipped += 1;
            return;
        }
        targets.push({ root, relativePath });
    };

    add(privateRoot, ["guilds", guildConfigId], SAFE_GUILD_ID.test(guildConfigId));
    add(privateRoot, ["guilds", discordGuildId], SNOWFLAKE.test(discordGuildId));
    add(privateRoot, ["proofs", discordGuildId], SNOWFLAKE.test(discordGuildId));
    // Ancien chemin public (avant F-17) : encore présent sur certains volumes.
    add(publicRoot, ["proofs", discordGuildId], SNOWFLAKE.test(discordGuildId));

    return { targets, skipped };
}

/**
 * Supprime les dossiers de stockage d'une guilde : présentation / preuves
 * kamas-prêts / succès (`guilds/{id}`, y compris `achievements/`), preuves de
 * missions et legacy encore dans `proofs/{discordId}` et leur ancien emplacement
 * public. Ne supprime jamais rien hors racines.
 */
export async function purgeGuildStorage(
    guildConfigId: string,
    discordGuildId: string,
    options: GuildStoragePurgeOptions = {},
): Promise<GuildStoragePurgeResult> {
    const result: GuildStoragePurgeResult = {
        ok: true,
        directoriesDeleted: 0,
        filesDeleted: 0,
        bytesFreed: 0,
        failed: 0,
        skipped: 0,
    };

    if (!guildConfigId || !discordGuildId || typeof guildConfigId !== "string" || typeof discordGuildId !== "string") {
        return { ...result, skipped: 4 };
    }

    const { targets, skipped } = buildTargets(guildConfigId, discordGuildId, options);
    result.skipped = skipped;

    for (const target of targets) {
        const absolute = path.resolve(target.root, target.relativePath);
        try {
            const measured = await measureStorageTree(absolute);
            if (!measured.exists) continue;

            await rm(absolute, { recursive: true, force: true });
            result.directoriesDeleted += 1;
            result.filesDeleted += measured.files;
            result.bytesFreed += measured.bytes;
        } catch (error: any) {
            result.failed += 1;
            logger.warn("[guild-purge] suppression d'un dossier de stockage échouée", {
                guildConfigId,
                target: target.relativePath.split("/")[0] === "guilds" ? "guilds" : "proofs",
                errCode: error?.code ?? "unknown",
            });
        }
    }

    result.ok = result.failed === 0;

    if (result.directoriesDeleted > 0 || result.failed > 0) {
        logger.info("[guild-purge] stockage de la guilde purgé", {
            guildConfigId,
            directoriesDeleted: result.directoriesDeleted,
            filesDeleted: result.filesDeleted,
            bytesFreed: result.bytesFreed,
            failed: result.failed,
        });
    }

    return result;
}
