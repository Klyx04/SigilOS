/**
 * Missions — icônes de catégorie : **assets Dofus réels uniquement**.
 *
 * Vérifie que les 6 types de missions pointent vers des pictos du jeu présents
 * sur disque (pas de bannière générée, pas d'emoji, pas de glyphe Lucide générique).
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { MissionCategory } from "@prisma/client";
import { MISSION_CATEGORY_IMAGES } from "@/lib/mission-category-images";
import { CATEGORY_CONFIG } from "@/lib/mission-config";

const ROOT = process.cwd();
const publicExists = (url: string) =>
    fs.existsSync(path.resolve(ROOT, "public", url.replace(/^\//, "")));
const read = (file: string) => fs.readFileSync(path.resolve(ROOT, file), "utf8");

const AI_SLOP_PATHS = [
    "/banners/",
    "/assets/missions/event.png",
    "/assets/missions/songes.png",
    "/assets/missions/anomalie.png",
    "/assets/ui/icons/missions.png",
    "/assets/ui/icons/songes.png",
];

describe("icônes de catégorie de mission — assets Dofus réels", () => {
    it("chaque catégorie pointe vers un fichier réel du dépôt", () => {
        for (const category of Object.values(MissionCategory)) {
            const src = MISSION_CATEGORY_IMAGES[category];
            expect(src, category).toMatch(/^\/assets\//);
            expect(publicExists(src), `${category} → ${src}`).toBe(true);
            expect(CATEGORY_CONFIG[category].iconSrc, category).toBe(src);
        }
    });

    it("aucune icône générée ou bannière IA n'est encore référencée", () => {
        for (const src of Object.values(MISSION_CATEGORY_IMAGES)) {
            for (const forbidden of AI_SLOP_PATHS) {
                expect(src.includes(forbidden), `${src} contient ${forbidden}`).toBe(false);
            }
        }
        const categories = read("src/lib/mission-category-images.ts");
        const config = read("src/lib/mission-config.ts");
        for (const forbidden of AI_SLOP_PATHS) {
            expect(categories).not.toContain(forbidden);
        }
        expect(config).not.toContain("lucide-react");
        expect(config).not.toMatch(/\bicon:\s*(Swords|Skull|Zap|Clock|Sparkles|Infinity)/);
    });

    it("les fichiers IA supprimés ne sont plus servis", () => {
        for (const file of [
            "public/banners/donjon.png",
            "public/banners/regulation.png",
            "public/banners/expedition.png",
            "public/banners/event.png",
            "public/banners/songes.png",
            "public/banners/anomalie.png",
            "public/assets/missions/event.png",
            "public/assets/missions/songes.png",
            "public/assets/missions/anomalie.png",
            "public/assets/ui/icons/missions.png",
            "public/assets/ui/icons/songes.png",
        ]) {
            expect(fs.existsSync(path.resolve(ROOT, file)), file).toBe(false);
        }
    });

    it("les surfaces de missions consomment le composant partagé", () => {
        for (const file of [
            "src/components/missions/MissionOfficialSearch.tsx",
            "src/components/missions/MissionLivePreview.tsx",
            "src/components/missions/mission-editor.tsx",
            "src/components/missions/mission-card.tsx",
            "src/components/missions/mission-board.tsx",
            "src/components/calendar/mission-picker.tsx",
        ]) {
            expect(read(file), file).toContain("MissionCategoryIcon");
        }
    });
});
