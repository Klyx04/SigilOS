/**
 * Garde « vrais enums » du module Services : PACK et COMBAT_QUETE séparés de
 * METIER et QUETE (migration additive + reclassement), avec couverture des
 * libellés, icônes, emojis d'embed, tags forum et formulaire.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { CATEGORY_LABELS, CATEGORY_COLORS_HEX } from "@/server/actions/services-constants";
import { SERVICE_CATEGORY_ICONS } from "@/lib/services/service-icons";
import { SERVICE_CATEGORY_EMOJI } from "@/lib/services/service-embeds";
import { SERVICE_FORUM_TAG_KEYS, SERVICE_FORUM_TAG_LABELS } from "@/lib/services/forum-tags";

const read = (path: string) => readFileSync(path, "utf8");

describe("Services — enums PACK et COMBAT_QUETE", () => {
    it("le schéma Prisma déclare les deux nouvelles valeurs sans retirer les anciennes", () => {
        const schema = read("prisma/schema.prisma");
        const block = schema.match(/enum ServiceCategory \{([\s\S]*?)\}/)?.[1] ?? "";
        const values = block.split(/\s+/).filter(Boolean);
        expect(values).toEqual(expect.arrayContaining(["PACK", "COMBAT_QUETE", "METIER", "QUETE"]));
    });

    it("la migration additive ajoute les valeurs puis reclasse les annonces dans une migration séparée", () => {
        const add = read("prisma/migrations/20271229140000_add_service_category_pack_combat/migration.sql");
        const backfill = read("prisma/migrations/20271229140100_backfill_service_category_pack_combat/migration.sql");
        expect(add).toContain(`ALTER TYPE "ServiceCategory" ADD VALUE IF NOT EXISTS 'PACK'`);
        expect(add).toContain(`ALTER TYPE "ServiceCategory" ADD VALUE IF NOT EXISTS 'COMBAT_QUETE'`);
        expect(add).not.toMatch(/UPDATE /i);
        expect(backfill).toContain(`UPDATE "ServiceListing" SET "category" = 'COMBAT_QUETE' WHERE "category" = 'QUETE'`);
        expect(backfill).toContain(`UPDATE "ServiceFeedback" SET "category" = 'COMBAT_QUETE' WHERE "category" = 'QUETE'`);
        expect(backfill).toContain(`"professions"::text LIKE '%Éleveur%'`);
        expect(backfill).toContain(`"title" LIKE '%Pack 1→200%'`);
        expect(backfill).toContain(`"category" = 'PACK'`);
    });

    it("libellés, couleurs, icônes, emojis et tags forum couvrent les nouveaux enums", () => {
        expect(CATEGORY_LABELS.METIER).toBe("Métier");
        expect(CATEGORY_LABELS.PACK).toBe("Pack");
        expect(CATEGORY_LABELS.COMBAT_QUETE).toBe("Combat de quête");
        expect(CATEGORY_COLORS_HEX.PACK).toBeTypeOf("number");
        expect(CATEGORY_COLORS_HEX.COMBAT_QUETE).toBeTypeOf("number");
        expect(SERVICE_CATEGORY_ICONS.PACK).toBeTruthy();
        expect(SERVICE_CATEGORY_ICONS.COMBAT_QUETE).toBeTruthy();
        expect(SERVICE_CATEGORY_ICONS.PACK).not.toBe(SERVICE_CATEGORY_ICONS.METIER);
        expect(SERVICE_CATEGORY_EMOJI.PACK).toBeTruthy();
        expect(SERVICE_CATEGORY_EMOJI.COMBAT_QUETE).toBeTruthy();
        expect(SERVICE_FORUM_TAG_KEYS).toEqual(expect.arrayContaining(["PACK", "COMBAT_QUETE"]));
        expect(SERVICE_FORUM_TAG_LABELS.PACK).toBe("Pack");
        expect(SERVICE_FORUM_TAG_LABELS.COMBAT_QUETE).toBe("Combat de quête");
    });

    it("le formulaire propose Métier, Pack et Combat de quête comme catégories distinctes", () => {
        const form = read("src/app/dashboard/[guildId]/services/_components/service-form.tsx");
        expect(form).toContain('{ key: "METIER", label: "Métier" }');
        expect(form).toContain('{ key: "PACK", label: "Pack" }');
        expect(form).toContain('{ key: "COMBAT_QUETE", label: "Combat de quête" }');
        expect(form).not.toContain('label: "Métier / Pack"');
        expect(form).not.toContain('label: "Combat de quête / Dofus"');
        // Le formulaire n'écrit plus les anciennes valeurs QUETE : il soumet COMBAT_QUETE.
        expect(form).not.toMatch(/ category === "QUETE"/);
        expect(form).toContain('category === "COMBAT_QUETE"');
    });

    it("les embeds et les cartes traitent PACK et COMBAT_QUETE", () => {
        const embeds = read("src/lib/services/service-embeds.ts");
        expect(embeds).toContain('category === "METIER" || category === "PACK"');
        expect(embeds).toContain('category === "QUETE" || category === "COMBAT_QUETE"');
        const card = read("src/app/dashboard/[guildId]/services/_components/service-card.tsx");
        expect(card).toContain('listing.category === "COMBAT_QUETE"');
        expect(card).toContain('listing.category === "METIER" || listing.category === "PACK"');
    });
});
