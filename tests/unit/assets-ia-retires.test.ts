/**
 * Nettoyage des anciennes icônes IA (constat user du 28/12/2026 : « et toutes les
 * icônes IA ? »). Les gros pictos néon générés (profile/members/calendar/archis,
 * vignettes dofus-*) et l'icône Songes IA sont retirés/remplacés par des assets
 * officiels ou des illustrations Gouache originales.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");

const REMOVED_AI_FILES = [
    "public/assets/ui/icons/profile.png",
    "public/assets/ui/icons/members.png",
    "public/assets/ui/icons/calendar.png",
    "public/assets/ui/icons/archis.png",
    "public/assets/ui/dofus-event.png",
    "public/assets/ui/dofus-missions-thumb.png",
    "public/assets/ui/dofus-songes.png",
];

describe("assets — anciennes icônes IA retirées", () => {
    it("les fichiers IA ne sont plus servis", () => {
        for (const file of REMOVED_AI_FILES) {
            expect(existsSync(file), file).toBe(false);
        }
    });

    it("plus aucune référence aux anciens pictos IA dans le code", () => {
        const surfaces = [
            "src/app/dashboard/[guildId]/members/page.tsx",
            "src/app/dashboard/[guildId]/admin/presentation/page.tsx",
            "src/app/dashboard/[guildId]/admin/absence/page.tsx",
            "src/app/dashboard/[guildId]/admin/archimonstres/page.tsx",
            "src/app/dashboard/[guildId]/admin/_components/mission-settings-client.tsx",
            "src/components/missions/mission-publish-flow-dialog.tsx",
            "src/server/actions/mission-actions.ts",
        ];
        for (const file of surfaces) {
            const source = read(file);
            for (const forbidden of [
                "/assets/ui/icons/profile.png",
                "/assets/ui/icons/members.png",
                "/assets/ui/icons/calendar.png",
                "/assets/ui/icons/archis.png",
                "/assets/ui/dofus-event.png",
                "/assets/ui/dofus-missions-thumb.png",
                "/assets/ui/dofus-songes.png",
            ]) {
                expect(source, `${file} référence encore ${forbidden}`).not.toContain(forbidden);
            }
        }
    });

    it("les en-têtes remplacés utilisent la DA Gouache ou une icône du design system", () => {
        for (const file of [
            "src/app/dashboard/[guildId]/members/page.tsx",
            "src/app/dashboard/[guildId]/admin/presentation/page.tsx",
            "src/app/dashboard/[guildId]/admin/absence/page.tsx",
            "src/app/dashboard/[guildId]/admin/archimonstres/page.tsx",
        ]) {
            const source = read(file);
            expect(source, file).toMatch(/icon=\{[A-Z][A-Za-z]+\}|sceneSrc=|gouache/);
        }
    });

    it("l'icône Songes est une nouvelle planche Gouache PNG propre (plus l'ancien JPEG IA 1024 px)", () => {
        const bytes = readFileSync("public/assets/dofus/modules/songes_run.png");
        // Signature PNG (et non JPEG déguisé en .png).
        expect(bytes.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
        // Dimensions 2x compactes (136×136) au lieu de l'ancien 1024×1024.
        expect(bytes.readUInt32BE(16)).toBe(136);
        expect(bytes.readUInt32BE(20)).toBe(136);
        expect(bytes.length).toBeLessThan(50_000);
    });
});
