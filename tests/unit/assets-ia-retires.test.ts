/**
 * Nettoyage des icônes et visuels IA + règle « zéro icône IA / zéro emoji-icône ».
 *
 * Constat user du 28/12/2026 : « on éradique les icônes IA partout ».
 * Les anciens rasters générés (pictos néon, vignettes Dofus, tokens/fond Songes,
 * fonds d'événements du calendrier, tête Kralamoure dérivée) sont retirés et
 * remplacés par des assets officiels du jeu ou des illustrations Gouache
 * originales. La règle vit dans docs/RULES.md § UI et dans les skills.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");

const REMOVED_AI_FILES = [
    // Anciens pictos néon (lot du 28/12/2026, PR #1772)
    "public/assets/ui/icons/profile.png",
    "public/assets/ui/icons/members.png",
    "public/assets/ui/icons/calendar.png",
    "public/assets/ui/icons/archis.png",
    "public/assets/ui/dofus-event.png",
    "public/assets/ui/dofus-missions-thumb.png",
    "public/assets/ui/dofus-songes.png",
    // Tokens, fonds et visuel Songes (JPEG déguisés en PNG, 3,4 Mo + 1,5 Mo)
    "public/songes/background_dreams.png",
    "public/songes/boss_token.png",
    "public/songes/combat_token.png",
    "public/songes/salle0.png",
    "public/module-songes/dream-icon.png",
    "public/assets/songes/depart.png",
    "public/assets/songes/boutique.png",
    // Fonds d'événements du calendrier (17 Mo de JPEG/PNG générés)
    "public/assets/calendar/calendar_autres.png",
    "public/assets/calendar/calendar_almanax_bonus.png",
    "public/assets/calendar/calendar_boss_farm.png",
    "public/assets/calendar/calendar_dungeon_farm.png",
    "public/assets/calendar/calendar_event_guild.png",
    "public/assets/calendar/calendar_kralamour.png",
    "public/assets/calendar/calendar_raid_official.png",
    "public/assets/calendar/calendar_session_missions.png",
    "public/assets/calendar/calendar_social.png",
    "public/assets/calendar/calendar_songes_run.png",
    "public/assets/calendar/kralamoure-head.png",
    // Ancien fond de hero de la galerie Stuff (remplacé par la scène Gouache)
    "public/assets/dofus/gallery-hero-bg.png",
];

const FORBIDDEN_REFERENCES = [
    "/assets/ui/icons/profile.png",
    "/assets/ui/icons/members.png",
    "/assets/ui/icons/calendar.png",
    "/assets/ui/icons/archis.png",
    "/assets/ui/dofus-event.png",
    "/assets/ui/dofus-missions-thumb.png",
    "/assets/ui/dofus-songes.png",
    "/songes/background_dreams.png",
    "/songes/boss_token.png",
    "/songes/combat_token.png",
    "/module-songes/dream-icon.png",
    "/assets/songes/depart.png",
    "/assets/songes/boutique.png",
    "/assets/calendar/calendar_kralamour.png",
    "/assets/calendar/calendar_event_guild.png",
    "/assets/calendar/calendar_raid_official.png",
    "/assets/calendar/calendar_songes_run.png",
    "/assets/calendar/calendar_boss_farm.png",
    "/assets/calendar/calendar_dungeon_farm.png",
    "/assets/calendar/calendar_session_missions.png",
    "/assets/calendar/calendar_social.png",
    "/assets/calendar/calendar_almanax_bonus.png",
    "/assets/calendar/calendar_autres.png",
    "/assets/calendar/kralamoure-head.png",
    "/assets/dofus/gallery-hero-bg.png",
];

const CALENDAR_VISUALS = [
    "public/assets/calendar/event-guilde.webp",
    "public/assets/calendar/event-missions.webp",
    "public/assets/calendar/event-farm-boss.webp",
    "public/assets/calendar/event-kralamoure.webp",
    "public/assets/calendar/event-songes.webp",
    "public/assets/calendar/event-donjon.webp",
    "public/assets/calendar/event-social.webp",
    "public/assets/calendar/event-almanax.webp",
    "public/assets/calendar/event-autres.webp",
    "public/assets/calendar/event-raid.webp",
    "public/assets/calendar/kralamoure.webp",
    "public/assets/illustrations/songes/fond-arbre.webp",
];

describe("assets — anciennes icônes et visuels IA retirés", () => {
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
            "src/app/dashboard/[guildId]/_components/raid-hero-banner.tsx",
            "src/components/missions/mission-publish-flow-dialog.tsx",
            "src/lib/calendar-event-images.ts",
            "src/components/songes/RunTree.tsx",
            "src/components/songes/RunProgressModal.tsx",
            "src/server/actions/unified-groups-actions.ts",
            "src/components/calendar/event-card.tsx",
            "src/components/calendar/event-detail-modal.tsx",
            "src/components/calendar/calendar-grid.tsx",
            "src/components/layout/event-ticker.tsx",
            "src/components/landing/wakfu/product-window.tsx",
            "src/server/actions/mission-actions.ts",
            "src/app/dashboard/[guildId]/galerie-stuff/gallery-client.tsx",
        ];
        for (const file of surfaces) {
            const source = read(file);
            for (const forbidden of FORBIDDEN_REFERENCES) {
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

    it("l'icône Songes est le picto officiel Dofus (plus de visuel IA)", () => {
        const bytes = readFileSync("public/assets/dofus/modules/songes_run.png");
        const official = readFileSync("public/assets/dofus-ui/pictos/songes.png");
        expect(bytes.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
        expect(bytes.equals(official)).toBe(true);
        expect(bytes.length).toBeLessThan(50_000);
    });

    it("les icônes Ocre utilisent l'icône officielle du Dofus Ocre (plus l'œuf IA 200×200)", () => {
        const ocre = readFileSync("public/assets/icons/ocre.png");
        const moduleOcre = readFileSync("public/assets/dofus/modules/dofus_ocre.png");
        expect(ocre.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
        expect(ocre.equals(moduleOcre)).toBe(true);
        expect(ocre.readUInt32BE(16)).toBe(128);
        expect(ocre.readUInt32BE(20)).toBe(128);
        expect(ocre.length).toBeLessThan(40_000);
    });

    it("les nouveaux visuels Gouache sont de vrais WebP légers (RIFF/WEBP)", () => {
        for (const file of CALENDAR_VISUALS) {
            const bytes = readFileSync(file);
            expect(bytes.subarray(0, 4).toString("ascii"), file).toBe("RIFF");
            expect(bytes.subarray(8, 12).toString("ascii"), file).toBe("WEBP");
            expect(bytes.length, `${file} trop lourd`).toBeLessThan(120_000);
        }
    });
});

describe("règle — zéro icône IA, zéro emoji-icône", () => {
    it("docs/RULES.md § UI porte la règle et la hiérarchie des icônes", () => {
        const rules = read("docs/RULES.md");
        expect(rules).toContain("Icônes et visuels");
        expect(rules).toMatch(/aucune icône générée par IA/i);
        expect(rules).toMatch(/emoji.*jamais.*icône|aucun emoji.*icône/i);
        expect(rules).toMatch(/asset officiel du jeu/i);
        expect(rules).toMatch(/Lucide/);
    });

    it("la règle de zone UI la rappelle", () => {
        const zone = read("docs/agents/rules/02-ui.md");
        expect(zone).toMatch(/jamais d'icône générée par IA/i);
        expect(zone).toMatch(/emoji/i);
    });

    it("les skills DA et illustrations portent l'interdit", () => {
        const da = read(".agents/skills/sigilos-da-wakfu/SKILL.md");
        expect(da).toMatch(/icônes\s+générées\s+par\s+IA/i);
        expect(da).toMatch(/emoji/i);
        const ill = read(".agents/skills/illustrations-gouache/SKILL.md");
        expect(ill).toMatch(/Jamais une icône ni un visuel généré par IA/i);
    });
});
