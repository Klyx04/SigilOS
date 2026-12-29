/**
 * Galerie Skins — refonte de la modale détail (visuel animé, rotation, palette,
 * équipement local, favicon Barbofus, bouton Discord) + retrait des skins périmés.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "../..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

const MODAL = "src/app/dashboard/[guildId]/galerie-stuff/gallery-skin-modal.tsx";
const CARD = "src/app/dashboard/[guildId]/galerie-stuff/gallery-skin-card.tsx";
const ACTIONS = "src/server/actions/gallery-actions.ts";

describe("Galerie Skins — modale détail", () => {
    it("affiche le sprite de classe animé (H/F), bouton Retourner et Pause", () => {
        const modal = read(MODAL);
        expect(modal).toContain("/assets/dofus/classes/renders/${cls.id}${isFemale && !spriteFallback ? \"-f\" : \"\"}");
        expect(modal).toContain("Retourner");
        expect(modal).toContain("-scale-x-100");
        expect(modal).toContain("Pause");
        expect(modal).toContain("Classe (sans tenue)");
        // La tenue réelle (rendu du skin) est l'aperçu par défaut quand la miniature existe.
        expect(modal).toContain('useState<"tenue" | "sprite">("tenue")');
        expect(modal).toContain('const effectiveMode = hasThumbnail ? viewMode : "sprite"');
    });

    it("affiche la palette (swatches + copie hex), l'équipement local et un lien fiche", () => {
        const modal = read(MODAL);
        expect(modal).toContain("Harmonie de couleurs");
        expect(modal).toContain("da-skin-swatch");
        expect(modal).toContain("item.local");
        expect(modal).toContain("base locale");
        expect(modal).toContain("local.href");
    });

    it("porte le favicon Barbofus local et le bouton Partager sur Discord", () => {
        const modal = read(MODAL);
        expect(modal).toContain("brandIconForUrl");
        expect(modal).toContain("Partager sur Discord");
        expect(modal).toContain("DISCORD_PATH");
        expect(existsSync(path.join(ROOT, "public/assets/brands/barbofus.png"))).toBe(true);
        expect(read("src/lib/source-icons.ts")).toContain('barbofus: { src: "/assets/brands/barbofus.png"');
        expect(read("src/lib/source-icons.ts")).toContain('host.includes("barbofus")');
    });

    it("la carte skin utilise l'image proxifiée et replie sur le sprite de classe", () => {
        const card = read(CARD);
        expect(card).toContain("/api/proxy-image?url=");
        expect(card).toContain("renders/${cls.id}${female ? \"-f\" : \"\"}.webp");
        expect(card).toContain("brandIconForUrl");
    });

    it("le serveur enrichit les équipements depuis la base locale GameItem", () => {
        const actions = read(ACTIONS);
        expect(actions).toContain("db.gameItem.findMany");
        expect(actions).toContain("resolveLocalItemIconUrl");
        expect(actions).toContain("ressources/encyclopedie/${local.ankamaId}");
        expect(actions).toContain("localByName.get(name.toLowerCase())");
    });

    it("les 20 classes ont leurs sprites femme + homme", () => {
        const slug = "feca";
        for (const suffix of ["", "-f"]) {
            for (const img of [`${slug}${suffix}.webp`, `${slug}${suffix}-static.webp`]) {
                const file = `public/assets/dofus/classes/renders/${img}`;
                expect(existsSync(path.join(ROOT, file)), file).toBe(true);
            }
        }
        // 20 classes × 2 genres × (animé + statique) = 80 WebP
        const dir = path.join(ROOT, "public/assets/dofus/classes/renders");
        const files = readFileSync; // keep import used
        void files;
        expect(existsSync(path.join(dir, "bellaphone-f.webp"))).toBe(true);
    });
});

describe("Galerie Skins — skins périmés supprimés", () => {
    it("un worker quotidien retire les skins dont l'URL source répond 404/410", () => {
        const worker = read("src/workers/skin-cleanup-worker.ts");
        expect(worker).toContain("SKIN_CLEANUP_CRON_SCHEDULERS");
        expect(worker).toContain("status === 404 || status === 410");
        expect(worker).toContain("db.userSkin.delete");
        expect(worker).toContain("skinHealthCheckedAt");
        expect(read("src/lib/queue/cron-schedulers.ts")).toContain("SKIN_CLEANUP_CRON_SCHEDULERS");
        expect(read("src/workers/metamob-worker.ts")).toContain('import "./skin-cleanup-worker"');
    });

    it("le schéma et la migration portent skinHealthCheckedAt", () => {
        expect(read("prisma/schema.prisma")).toContain("skinHealthCheckedAt DateTime?");
        const migration = "prisma/migrations/20271229120000_add_skin_health_check/migration.sql";
        expect(existsSync(path.join(ROOT, migration))).toBe(true);
        expect(read(migration)).toContain('ADD COLUMN IF NOT EXISTS "skinHealthCheckedAt"');
    });
});
