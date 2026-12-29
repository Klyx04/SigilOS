/**
 * Garde du lot « Marché 3.8 » : en-têtes Gouache, deslop visuel, zéro emoji
 * dans les surfaces, Dracorunes (schéma, garde serveur, carte, embed) et
 * paliers de potions 10 / 100.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describeSmithmagicStatus, SMITHMAGIC_POTION_TIERS } from "@/lib/market/smithmagic";
import { buildMarketStatusLines } from "@/lib/market/discord-payload";
import { FM_EFFECTS_BY_KEY } from "@/lib/market/fm-effects";

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");
const codeOnly = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

const MARKET_PAGES = [
  "src/app/dashboard/[guildId]/marche/page.tsx",
  "src/app/dashboard/[guildId]/marche/mes-espaces/page.tsx",
  "src/app/dashboard/[guildId]/marche/moderation/page.tsx",
  "src/app/dashboard/[guildId]/marche/nouveau/page.tsx",
  "src/app/dashboard/[guildId]/marche/nouveau/recherche/page.tsx",
  "src/app/dashboard/[guildId]/marche/[listingId]/page.tsx",
  "src/app/dashboard/[guildId]/marche/[listingId]/modifier/page.tsx",
];

describe("Marché — en-têtes Gouache et portée DA", () => {
    it("chaque page passe sous la portée DA et porte l'en-tête Gouache", () => {
        for (const page of MARKET_PAGES) {
            const src = read(page);
            expect(src, page).toContain("DA_DASHBOARD_SCOPE");
            expect(src, page).toContain("da-portal");
            expect(src, page).toContain('sceneSrc="/assets/illustrations/marche/entete-marche.webp"');
            expect(src, page).toContain("gouache");
            expect(src, page).toContain("da-marche-header");
            expect(src, page).not.toContain('iconColor="#');
        }
    });

    it("la scène peinte Marché existe en WebP léger et propre", () => {
        const scene = "public/assets/illustrations/marche/entete-marche.webp";
        expect(existsSync(scene)).toBe(true);
        const bytes = readFileSync(scene);
        expect(bytes.subarray(0, 4).toString("ascii")).toBe("RIFF");
        expect(bytes.subarray(8, 12).toString("ascii")).toBe("WEBP");
        expect(bytes.length).toBeGreaterThan(8_000);
        expect(bytes.length).toBeLessThan(120_000);
    });

    it("les surfaces UI du Marché sont deslopées et sans emoji", () => {
        const files = [
            "src/app/dashboard/[guildId]/marche/_components/market-catalog-client.tsx",
            "src/app/dashboard/[guildId]/marche/_components/market-create-client.tsx",
            "src/app/dashboard/[guildId]/marche/_components/market-listing-client.tsx",
            "src/app/dashboard/[guildId]/marche/_components/market-jet-editor.tsx",
            "src/app/dashboard/[guildId]/marche/_components/market-my-space-client.tsx",
            "src/app/dashboard/[guildId]/marche/_components/market-moderation-client.tsx",
            "src/app/dashboard/[guildId]/marche/_components/market-notify-step.tsx",
            "src/app/dashboard/[guildId]/marche/_components/market-publish-step.tsx",
            "src/app/dashboard/[guildId]/marche/_components/market-negotiation-panel.tsx",
            "src/app/dashboard/[guildId]/marche/_components/market-wanted-create-client.tsx",
            "src/app/dashboard/[guildId]/marche/_components/market-wanted-criteria-editor.tsx",
            "src/components/market/market-item-card.tsx",
            "src/components/market/kamas-amount.tsx",
            "src/components/market/market-stat-lines.tsx",
        ];
        const forbidden = [
            /\bfont-black\b/,
            /\buppercase\b/,
            /\brounded-(?:xl|2xl|3xl)\b/,
            /\bshadow(?:-\S+)?\b/,
            /\bbackdrop-blur/,
            /\bbg-gradient-to-/,
            /\b(?:bg|text|border)-(?:zinc|slate|gray|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/,
            /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u2726\u2727\u2B50]/u,
        ];
        for (const file of files) {
            const src = codeOnly(read(file));
            for (const pattern of forbidden) {
                expect(src, `${file} viole ${pattern}`).not.toMatch(pattern);
            }
        }
    });
});

describe("Marché 3.8 — Dracorune UI, carte, embed et potions", () => {
    it("l'assistant propose les 6 Dracorunes avec leurs icônes et envoie les champs", () => {
        const form = read("src/app/dashboard/[guildId]/marche/_components/market-create-client.tsx");
        expect(form).toContain("DRACORUNE_DEFINITIONS");
        expect(form).toContain("DRACORUNE_TYPES.map");
        expect(form).toContain("dracoruneType");
        expect(form).toContain("dracoruneTo");
        expect(form).toContain("data-tour=\"marche-dracorune\"");
        expect(form).toContain("<Image src={def.iconUrl}");
        const modifier = read("src/app/dashboard/[guildId]/marche/[listingId]/modifier/page.tsx");
        expect(modifier).toContain("dracoruneType");
        expect(modifier).toContain("dracoruneTo");
    });

    it("la carte, l'embed Discord et la carte OG portent le statut Dracorune", () => {
        const lines = describeSmithmagicStatus({
            dracoruneType: "EMERAUDE",
            dracoruneTo: "Agilité",
        });
        expect(lines).toEqual([
            {
                kind: "DRACORUNE",
                label: "Dracorune Émeraude",
                value: "Agilité",
                iconUrl: "/module-dofus/Dofus_Emeraude.png",
            },
        ]);
        const embedLines = buildMarketStatusLines({
            dracoruneType: "IVOIRE",
            dracoruneLabel: "Dracorune Ivoire",
            dracoruneTo: "Résistance Eau",
        });
        expect(embedLines).toEqual(["Dracorune Ivoire : Résistance Eau"]);

        const card = read("src/components/market/market-item-card.tsx");
        expect(card).toContain("dracoruneType");
        expect(card).toContain("line.iconUrl");
        const listing = read("src/app/dashboard/[guildId]/marche/_components/market-listing-client.tsx");
        expect(listing).toContain("dracoruneType: listing.dracoruneType");
        const publish = read("src/app/dashboard/[guildId]/marche/_components/market-publish-step.tsx");
        expect(publish).toContain("dracoruneType");
        const og = read("src/app/api/og/market/[id]/route.tsx");
        expect(og).toContain("dracoruneType: component?.dracoruneType ?? listing.dracoruneType");
        const discord = read("src/server/market/discord.ts");
        expect(discord).toContain("dracoruneType: listing.dracoruneType");
    });

    it("un objet simple n'hérite pas des lignes vides d'un lot précédent", () => {
        const form = read("src/app/dashboard/[guildId]/marche/_components/market-create-client.tsx");
        expect(form).toContain("const visibleComponents = useMemo(");
        expect(form).toContain("components: kind === \"RESOURCE\"");
        expect(form).toContain("visibleComponents.map((component) => ({");
        expect(form).toContain("if (picked !== kind) setComponents([]);");
        expect(form).toContain("marketComponentSchema.array().safeParse(visibleComponents)");
    });

    it("le schéma, la migration et le serveur portent les 4 colonnes nullables", () => {
        const schema = read("prisma/schema.prisma");
        expect((schema.match(/dracoruneType\s+String\?/g) || []).length).toBeGreaterThanOrEqual(2);
        const migration = read("prisma/migrations/20271229130000_add_market_dracorunes/migration.sql");
        expect(migration).toContain('ALTER TABLE "MarketListing"');
        expect(migration).toContain('ALTER TABLE "MarketListingComponent"');
        expect(migration).toContain('ADD COLUMN "dracoruneType" TEXT');
        expect(migration).toContain('"elementPotionTier" = 100 WHERE "elementPotionTier" = 80');
        const actions = read("src/server/actions/market-actions.ts");
        expect(actions).toContain("validateDracoruneDeclaration");
        expect(actions).toContain("toDracoruneData");
        const schemas = read("src/lib/market/listing-schemas.ts");
        expect(schemas).toContain("marketDracoruneFieldsSchema.shape");
        const catalog = read("src/app/dashboard/[guildId]/marche/_components/market-catalog-client.tsx");
        expect(catalog).toContain("dracoruneOnly");
        expect(catalog).toContain("Draconisé (Dracorune 3.8)");
    });

    it("les potions de forgemagie sont au 3.8 : 10 % et 100 %, guide et référentiel FM alignés", () => {
        expect([...SMITHMAGIC_POTION_TIERS]).toEqual([10, 100]);
        const guide = read("src/content/guides/poids-runes-forgemagie-dofus.ts");
        expect(guide).toContain("Ga PA (100)");
        expect(guide).toContain("Ga PM (90)");
        expect(guide).toContain("PO (51)");
        expect(guide).toContain("Invo (30)");
        expect(FM_EFFECTS_BY_KEY.actionPoints.unitWeight).toBe(100);
        expect(FM_EFFECTS_BY_KEY.movementPoints.unitWeight).toBe(90);
        expect(FM_EFFECTS_BY_KEY.range.unitWeight).toBe(51);
        expect(FM_EFFECTS_BY_KEY.summons.unitWeight).toBe(30);
    });
});
