/**
 * Garde DA Gouache du module Services & Artisans (lot transversal « modales de
 * post du dashboard »).
 *
 * Toute la page, ses onglets, ses cartes et ses neuf modales passent sous la
 * portée DA (`DA_DASHBOARD_SCOPE`, bloc Émeraude) et perdent les motifs hors DA
 * mesurés : palettes en dur, noir/blanc, `font-black`, majuscules et
 * interlettrage décoratifs, rayons > 8 px, ombres, flou d'arrière-plan,
 * dégradés, animations gratuites et zooms au survol.
 * On lit les sources (pas de rendu) : habillage seul, les server actions et la
 * logique des formulaires ne sont pas touchées.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";

const DIR = "src/app/dashboard/[guildId]/services";
const C = `${DIR}/_components`;
const PAGE = `${DIR}/page.tsx`;

/** Retire les commentaires : on verrouille le code, pas la prose. */
function codeOnly(source: string): string {
    return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");
}

function read(path: string): string {
    return codeOnly(readFileSync(path, "utf8"));
}

const ALL = [
    ["page", read(PAGE)],
    ["PassagesClient", read(`${C}/passages-client.tsx`)],
    ["ServiceForm", read(`${C}/service-form.tsx`)],
    ["ServiceEditDialog", read(`${C}/service-edit-dialog.tsx`)],
    ["ServiceContactDialog", read(`${C}/service-contact-dialog.tsx`)],
    ["ServiceCard", read(`${C}/service-card.tsx`)],
    ["FeedbackModal", read(`${C}/feedback-modal.tsx`)],
    ["FeedbacksView", read(`${C}/feedbacks-view.tsx`)],
    ["ServiceRequestsView", read(`${C}/service-requests-view.tsx`)],
    ["LoanForm", read(`${C}/loan-form.tsx`)],
    ["LoanCard", read(`${C}/loan-card.tsx`)],
    ["ActivityTimeline", read(`${C}/activity-timeline.tsx`)],
    ["MemberSearchModal", read(`${C}/member-search-modal.tsx`)],
    ["AvailabilityPreview", read(`${C}/availability-preview.tsx`)],
    ["DofusItemSearch", read(`${C}/dofus-item-search.tsx`)],
    ["DungeonPicker", read(`${C}/dungeon-picker.tsx`)],
    ["QuestPicker", read(`${C}/quest-picker.tsx`)],
    ["ProofThumbnail", read(`${C}/proof-thumbnail.tsx`)],
] as const;

/** Modales complètes : en-tête, titre, corps et pied DA. */
const FULL_MODALS = [
    ["ServiceForm", read(`${C}/service-form.tsx`)],
    ["ServiceContactDialog", read(`${C}/service-contact-dialog.tsx`)],
    ["FeedbackModal", read(`${C}/feedback-modal.tsx`)],
    ["LoanForm", read(`${C}/loan-form.tsx`)],
] as const;

/** Modales Radix : le voile passe par `overlayClassName`. */
const RADIX_MODALS = [
    ["ServiceForm", read(`${C}/service-form.tsx`)],
    ["ServiceContactDialog", read(`${C}/service-contact-dialog.tsx`)],
    ["FeedbackModal", read(`${C}/feedback-modal.tsx`)],
    ["MemberSearchModal", read(`${C}/member-search-modal.tsx`)],
    ["ActivityTimeline", read(`${C}/activity-timeline.tsx`)],
    ["ProofThumbnail", read(`${C}/proof-thumbnail.tsx`)],
] as const;

const FORBIDDEN = [
    ["palette en dur", /\b(?:bg|text|border|from|to|via|ring|shadow|divide|fill|stroke|outline|decoration|accent|caret)-(?:[a-z]+-)?(?:zinc|slate|gray|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-[0-9]{2,3}\b/],
    ["noir/blanc en dur", /\b(?:bg|text|border|from|to|via|ring|shadow|divide|fill|stroke|outline)-(?:black|white)(?:\/[0-9]+)?\b/],
    ["hex en dur", /\[#[0-9a-fA-F]{3,8}\]/],
    ["font-black", /\bfont-black\b/],
    ["majuscules décoratives", /\buppercase\b/],
    ["rayon > 8 px", /\brounded-(?:xl|2xl|3xl)\b/],
    ["flou d'arrière-plan", /\bbackdrop-blur(?:-\w+)?\b|\bblur-(?:xl|2xl|3xl|\[)/],
    ["dégradé décoratif", /\bbg-gradient-to-/],
    ["ombre", /\bshadow(?:-\S+)?\b/],
    ["interlettrage décoratif", /\btracking-(?:widest|wider|wide|\[0\.(?:15|2)em\])/],
    ["animation gratuite", /\banimate-(?:in|pulse|bounce)\b/],
    ["filtre coûteux", /\b(?:grayscale|drop-shadow)/],
    ["zoom au survol", /\bhover:scale-/],
    ["fragment de classe orphelin", /\bgroup-(?=[\s"'`])/],
    ["opacité arbitraire décorative", /\b(?:bg|border|text)-(?:foreground|background)\/\[0\.\d+\]/],
] as const;

describe("DA Gouache — en-tête et portée du module Services", () => {
    it("la page Services passe sous la portée DA et active l'en-tête Gouache", () => {
        const page = read(PAGE);
        expect(page).toContain("DA_DASHBOARD_SCOPE");
        expect(page).toContain("da-portal");
        expect(page).toContain("<UnifiedModuleHeader");
        expect(page).toMatch(/<UnifiedModuleHeader[\s\S]*?\bgouache\b[\s\S]*?\/>/);
        expect(page).toContain('sceneSrc="/assets/illustrations/services/entete-services.webp"');
        expect(page).toContain('className="da-services-header"');
        expect(page, "la couleur d'icône en dur ne sert plus en Gouache").not.toContain('iconColor="#');
        // Un seul groupe Documentation/Tutoriel (plus de doublon).
        expect(page).not.toContain("ModuleTourReplayButton");
        expect((page.match(/<ModuleHelpActions/g) || []).length).toBe(1);
        expect(page).toContain('docSlug="services"');
        expect(page).toContain('appearance="grouped"');
        const css = read("src/app/da-wakfu.css");
        expect(css).toContain(".da-services-header");
    });

    it("la scène peinte Services existe en WebP léger et propre", () => {
        const scene = "public/assets/illustrations/services/entete-services.webp";
        expect(existsSync(scene)).toBe(true);
        const bytes = readFileSync(scene);
        expect(bytes.subarray(0, 4).toString("ascii")).toBe("RIFF");
        expect(bytes.subarray(8, 12).toString("ascii")).toBe("WEBP");
        expect(bytes.length).toBeGreaterThan(8_000);
        expect(bytes.length).toBeLessThan(120_000);
    });

    it("sépare visuellement les services et les prêts", () => {
        const client = read(`${C}/passages-client.tsx`);
        expect(client).toContain('aria-label="Services"');
        expect(client).toContain('aria-label="Prêts"');
        expect(client).toContain("Prêts entre membres");
    });

    it("le client principal vit sous la portée DA", () => {
        const client = read(`${C}/passages-client.tsx`);
        expect(client).toContain("...DA_DASHBOARD_SCOPE");
        expect(client).toContain("da-portal");
    });
});

describe("DA Gouache — modales du module Services", () => {
    it("les cinq modales complètes portent l'enveloppe DA (en-tête, titre, corps, pied)", () => {
        for (const [name, src] of FULL_MODALS) {
            expect(src, `${name} : portée DA`).toContain("DA_DASHBOARD_SCOPE");
            expect(src, `${name} : enveloppe da-modal`).toContain("da-modal");
            expect(src, `${name} : pont des jetons`).toContain("da-portal");
            expect(src, `${name} : en-tête DA`).toContain("da-modal-head");
            expect(src, `${name} : titre DA`).toContain("da-modal-title");
            expect(src, `${name} : corps scrollable DA`).toContain("da-modal-body");
            expect(src, `${name} : pied DA`).toContain("da-modal-foot");
        }
    });

    it("toutes les modales Radix utilisent le voile DA sans flou", () => {
        for (const [name, src] of RADIX_MODALS) {
            expect(src, `${name} : portée DA`).toContain("DA_DASHBOARD_SCOPE");
            expect(src, `${name} : enveloppe da-modal`).toContain("da-modal");
            expect(src, `${name} : pont des jetons`).toContain("da-portal");
            expect(src, `${name} : voile DA`).toContain('overlayClassName="da-modal-scrim"');
        }
    });

    it("la modale d'édition délègue au formulaire complet DA (création = édition)", () => {
        const edit = read(`${C}/service-edit-dialog.tsx`);
        expect(edit).toContain("ServiceForm");
        expect(edit).toContain("editing={listing}");
        expect(read(`${C}/service-form.tsx`)).toContain("hydrateFromListing");
    });

    it("la modale maison (prêt) reprend le voile et la fenêtre DA", () => {
        for (const name of ["loan-form"]) {
            const src = read(`${C}/${name}.tsx`);
            expect(src, `${name} : voile DA`).toContain("da-modal-scrim");
            expect(src, `${name} : fenêtre DA`).toContain("da-modal da-portal");
        }
    });
});

describe("DA Gouache — aucun motif hors DA mesuré ne subsiste", () => {
    it("sur les vingt surfaces du module", () => {
        for (const [name, src] of ALL) {
            for (const [label, pattern] of FORBIDDEN) {
                expect(src, `${name} : ${label}`).not.toMatch(pattern);
            }
        }
    });
});

describe("Fluidité — cartes mémoïsées et images différées", () => {
    it("les cartes Service et Prêt sont mémoïsées et isolent leur rendu", () => {
        for (const file of ["service-card", "loan-card"]) {
            const src = read(`${C}/${file}.tsx`);
            expect(src, `${file} : mémoïsation`).toMatch(/\bmemo\(/);
            expect(src, `${file} : isolation de rendu`).toContain("cv-auto");
        }
    });

    it("le client stabilise le retour vers le livre d'or passé aux cartes", () => {
        const client = read(`${C}/passages-client.tsx`);
        expect(client).toContain("useCallback");
        expect(client).toContain("handleFeedbackClick = useCallback");
    });
});
