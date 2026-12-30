/**
 * Retours bêta du 28/12 : fiche membre en lecture seule Gouache, bandeau vacances,
 * bandeau système God, tooltips de l'annuaire et normalisation alignement/ordre.
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { getAlignment, getOrder } from "@/lib/dofus-assets";

const read = (relative: string) => readFileSync(path.join(process.cwd(), relative), "utf8");

const MEMBER_PAGE = "src/app/dashboard/[guildId]/members/[slug]/page.tsx";
const BANNER = "src/components/announcement-banner.tsx";
const CARD = "src/components/directory/member-card.tsx";

describe("fiche membre en lecture seule — DA Gouache", () => {
    it("passe sous la portée Gouache avec l'en-tête de module et la scène du profil", () => {
        const page = read(MEMBER_PAGE);
        expect(page).toContain("DA_DASHBOARD_SCOPE");
        expect(page).toContain("da-portal da-profil-page");
        expect(page).toContain("UnifiedModuleHeader");
        expect(page).toContain("gouache");
        expect(page).toContain('sceneSrc="/assets/illustrations/profil/entete-profil.webp"');
        expect(page).toContain("da-profil-header");
    });

    it("remplace le bandeau vacances legacy par le bandeau Gouache", () => {
        const page = read(MEMBER_PAGE);
        expect(page).toContain("da-profil-vacation");
        expect(page).not.toContain("bg-warning/10 border border-warning/30");
        const css = read("src/app/da-wakfu.css");
        expect(css).toContain('[data-da="wakfu"] .da-profil-vacation');
        expect(css).not.toMatch(/^\.da-profil-vacation\b/m);
    });
});

describe("bandeau système God — DA Gouache", () => {
    it("porte sa propre portée Gouache et des classes scopées, sans flou ni animation", () => {
        const banner = read(BANNER);
        expect(banner).toContain("DA_DASHBOARD_SCOPE");
        expect(banner).toContain("da-portal da-announcement-banner");
        expect(banner).toContain("data-tone");
        expect(banner).not.toContain("backdrop-blur");
        expect(banner).not.toContain("animate-in");
        const css = read("src/app/da-wakfu.css");
        expect(css).toContain('[data-da="wakfu"].da-announcement-banner');
        expect(css).not.toMatch(/^\.da-announcement-banner\b/m);
    });
});

describe("tooltips annuaire — bulle Gouache et contenu jamais vide", () => {
    it("passe les tooltips sous la portée DA et garde un libellé d'alignement de repli", () => {
        const card = read(CARD);
        expect(card).toContain("DA_DASHBOARD_SCOPE");
        expect(card).toContain("da-member-tooltip");
        expect(card).toContain("alignmentLabel");
        expect(card).toContain("alignmentLabel");
        expect(card).not.toContain("{alignmentData?.name}\n");
        const css = read("src/app/da-wakfu.css");
        expect(css).toContain('[data-da="wakfu"].da-member-tooltip');
    });

    it("normalise la casse des alignements et ordres hérités", () => {
        expect(getAlignment("Bontarien")?.id).toBe("bontarien");
        expect(getAlignment("  BRAKMARIEN ")?.name).toBe("Brakmarien");
        expect(getOrder("BONTARIEN", "ATTENTIF")?.name).toContain("Attentif");
        expect(getAlignment("inconnu")).toBeUndefined();
    });
});
