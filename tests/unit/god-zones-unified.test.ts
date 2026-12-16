import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

/**
 * God ▸ Zones — référentiel unique : l'ancien bloc « Zones Saisonnières & Événements »
 * est fusionné dans l'éditeur Zones, qui pilote aussi la source de synchronisation
 * (DofusDB et/ou client du jeu via worldmap.json).
 */

const root = process.cwd();
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");

describe("God Zones unifié", () => {
    it("l'ancien bloc EventZoneManager est supprimé et n'est plus monté dans God", () => {
        expect(existsSync("src/components/admin/EventZoneManager.tsx")).toBe(false);
        const godPage = read("src/app/god/page.tsx");
        expect(godPage).not.toContain("EventZoneManager");
        const gameDataActions = read("src/server/actions/game-data-actions.ts");
        expect(gameDataActions).not.toContain("export async function getEventZones");
        expect(gameDataActions).not.toContain("export async function upsertEventZone");
        expect(gameDataActions).not.toContain("export async function deleteEventZone");
    });

    it("ZoneManager porte les zones événementielles et le choix de source de sync", () => {
        const zoneManager = read("src/components/admin/ZoneManager.tsx");
        expect(zoneManager).toContain("PRESET_EVENT_ZONES");
        expect(zoneManager).toContain("isEventZone");
        expect(zoneManager).toContain("eventZoneKey");
        expect(zoneManager).toContain("Zone saisonnière / événementielle");
        expect(zoneManager).toContain("syncZonesFromDofusDb(syncSource)");
        expect(zoneManager).toContain("DofusDB + client");
        expect(zoneManager).toContain("DofusDB seul");
        expect(zoneManager).toContain("Client seul");
        expect(zoneManager).toContain("Synchroniser");
        expect(zoneManager).toContain("viewMode === 'events'");
    });

    it("les actions admin acceptent et persistent les champs événementiels", () => {
        const admin = read("src/server/actions/game-data-admin-actions.ts");
        expect(admin).toContain("isEventZone: z.boolean().optional()");
        expect(admin).toContain("eventZoneKey: z.string().max(40)");
        expect(admin).toMatch(/createZone[\s\S]{0,1200}isEventZone: !!validated\.isEventZone/);
        expect(admin).toMatch(/updateZone[\s\S]{0,1400}isEventZone: !!validated\.isEventZone/);
    });

    it("le cœur du siphon Zones accepte DofusDB, client ou les deux", () => {
        const core = read("src/lib/zones-siphon.ts");
        expect(core).toContain('export type ZonesSyncSource = "both" | "dofusdb" | "client"');
        expect(core).toContain('const source = options.source ?? "both"');
        expect(core).toContain('if (source !== "client")');
        expect(core).toContain('if (source !== "dofusdb")');
        const actions = read("src/server/actions/game-data-actions.ts");
        expect(actions).toContain("source: ZonesSyncSource = \"both\"");
        expect(actions).toContain("await syncZonesFromDofusDbCore()");
    });
});
