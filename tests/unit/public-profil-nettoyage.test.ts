/**
 * Lot « Profil public + nav + nettoyage ».
 *
 * Ce que ce verrou protège :
 *  - le ladder Ankama n'est plus appelé ni exposé côté public/visiteur : il reste
 *    réservé au profil interne (`profile-actions.ts` → `ladder-pseudo`) ;
 *  - les échanges Metamob disparaissent du hub et du code public ; seul le profil
 *    Metamob déclaré reste sur la fiche ;
 *  - le profil public est simplifié : plus de grosses listes filtrables ni de stats
 *    issues du ladder ;
 *  - la barre publique n'a plus deux entrées « Communauté » côte à côte.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");
const codeOnly = (source: string) =>
    source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

const ACTIONS = "src/server/actions/public-profile-actions.ts";
const PROFILE_ACTIONS = "src/server/actions/profile-actions.ts";
const IDENTITY = "src/app/espace-visiteur/_components/identity-form.tsx";
const MULES = "src/app/espace-visiteur/_components/mules-form.tsx";
const HUB = "src/lib/visitors-hub.ts";
const HUB_NAV = "src/app/visiteurs/_components/visitors-hub-nav.tsx";
const VISITORS_PAGE = "src/app/visiteurs/page.tsx";
const PROFILE_CARD = "src/app/visiteurs/_components/visitor-profile-card.tsx";

describe("Profil public — le ladder reste au profil interne", () => {
    it("aucune action publique ne vérifie ni ne lit le ladder Ankama", () => {
        const actions = codeOnly(read(ACTIONS));
        expect(actions).not.toContain("checkPseudoExistsOnLadder");
        expect(actions).not.toContain("fetchLadderSnapshot");
        expect(actions).not.toContain("isLadderManualFallbackEnabled");
        expect(actions).not.toContain("ladderUpdateData");
        expect(actions).not.toContain("verifyPublicPseudo");
        expect(actions).not.toContain("PSEUDO_NOT_ON_LADDER");
        expect(actions).not.toMatch(/@\/server\/ladder-(?:pseudo|snapshot)/);
    });

    it("le profil interne garde le helper ladder partagé", () => {
        expect(read(PROFILE_ACTIONS)).toContain('from "@/server/ladder-pseudo"');
        expect(existsSync("src/server/ladder-pseudo.ts")).toBe(true);
        expect(existsSync("src/server/ladder-snapshot.ts")).toBe(true);
    });

    it("les formulaires visiteur n'affichent plus de bouton Vérifier ladder", () => {
        const identity = codeOnly(read(IDENTITY));
        const mules = codeOnly(read(MULES));
        expect(identity).not.toContain("verifyPublicPseudo");
        expect(identity).not.toContain("describePseudoVerification");
        expect(mules).not.toContain("verifyPublicPseudo");
        expect(mules).not.toContain("describePseudoVerification");
        expect(mules).toContain("updatePublicMules");
    });
});

describe("Profil public — simplification", () => {
    it("la fiche ne charge plus les listes filtrables ni les stats du ladder", () => {
        const card = codeOnly(read(PROFILE_CARD));
        expect(card).not.toContain("VisitorProfileLists");
        expect(card).not.toContain("achievementList");
        expect(card).not.toContain("bountyList");
        expect(card).not.toContain("successPoints");
        expect(card).not.toContain("formatDofusLevel(profile.level)");
        expect(card).not.toContain("labels.profile.filterSearch");
        expect(existsSync("src/app/visiteurs/_components/visitor-profile-lists.tsx")).toBe(false);
        expect(existsSync("src/lib/visitor-profile-filters.ts")).toBe(false);
        expect(existsSync("src/lib/pseudo-verification.ts")).toBe(false);
    });

    it("l'annuaire et la fiche n'exposent plus le niveau ni les points de succès du ladder", () => {
        const directory = codeOnly(read("src/lib/public-directory.ts"));
        expect(directory).not.toContain("dofusLevel");
        expect(directory).not.toContain("successPoints");
        expect(directory).not.toContain("achievementList");
        expect(directory).not.toContain("bountyList");
        const viewersPage = codeOnly(read(VISITORS_PAGE));
        expect(viewersPage).not.toContain("tableLevel");
        expect(viewersPage).not.toContain("formatDofusLevel");
        const profilePage = codeOnly(read("src/app/visiteurs/[id]/page.tsx"));
        expect(profilePage).not.toContain("formatDofusLevel");
    });

    it("les sections vides ne s'affichent plus (présentation / objectifs)", () => {
        const card = codeOnly(read(PROFILE_CARD));
        expect(card).toContain("profile.introduction");
        expect(card).toContain("profile.objectifs");
        expect(card).toMatch(/profile\.introduction\s*\|\|\s*profile\.objectifs|profile\.introduction\s*\?\s*|profile\.objectifs\s*\?\s*/);
    });
});

describe("Hub Communauté — plus d'échanges Metamob", () => {
    it("les vues sont réduites à profils + succès, les anciens liens retombent sur profils", () => {
        const hub = codeOnly(read(HUB));
        expect(hub).not.toContain('"echanges"');
        expect(hub).toContain('VISITORS_HUB_VIEWS = ["profils", "succes"]');
        expect(hub).not.toContain("VisitorsHubTradeType");
        expect(hub).not.toContain("public-trades");
        expect(codeOnly(read(HUB_NAV))).not.toContain("echanges");
        expect(codeOnly(read(HUB_NAV))).not.toContain("labels.hub.exchanges");
        expect(codeOnly(read(VISITORS_PAGE))).not.toContain("VisitorTrades");
        expect(codeOnly(read(VISITORS_PAGE))).not.toContain("public-trades");
        for (const gone of [
            "src/lib/public-trades.ts",
            "src/server/public-trades.ts",
            "src/app/visiteurs/_components/visitor-trades-section.tsx",
            "src/app/visiteurs/_components/visitor-trades-view.tsx",
        ]) {
            expect(existsSync(gone), `${gone} doit disparaître`).toBe(false);
        }
    });

    it("l'action Metamob n'invalide plus de cache d'échanges", () => {
        const actions = codeOnly(read(ACTIONS));
        expect(actions).not.toContain("publicTrades");
        expect(actions).not.toContain("@/lib/public-trades");
    });
});

describe("Barre publique — une seule Communauté", () => {
    it("l'annuaire des joueurs ne s'appelle plus comme le Discord", () => {
        const fr = read("src/lib/i18n/locales/fr.ts");
        const en = read("src/lib/i18n/locales/en.ts");
        expect(fr).toMatch(/visitors:\s*"Joueurs"/);
        expect(en).toMatch(/visitors:\s*"Players"/);
        expect(fr).toMatch(/trigger:\s*"Communauté"/);
        expect(en).toMatch(/trigger:\s*"Community"/);
    });
});
