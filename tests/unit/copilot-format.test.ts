import { describe, expect, it } from "vitest";
import type { CopilotCard, CopilotSource } from "@/lib/search/contract";
import {
    copilotErrorMessage,
    formatFacts,
    formatSourcesLine,
    isInternalHref,
    normalizeCards,
    normalizeFacts,
    normalizeSuggestions,
} from "@/components/search/copilot-format";

describe("formatage des sources", () => {
    it("affiche les libellés français et un statut discret", () => {
        const sources: CopilotSource[] = [
            { domain: "members", status: "ok", count: 3 },
            { domain: "events", status: "timeout", count: 0 },
            { domain: "loans", status: "empty", count: 0 },
            { domain: "docs", status: "error", count: 0 },
        ];

        expect(formatSourcesLine(sources)).toBe(
            "Sources : Membres (3), Événements (délai dépassé), Prêts (aucun résultat), Documentation (indisponible)",
        );
    });

    it("abandonne un domaine inconnu ou interdit", () => {
        const sources = [
            { domain: "members", status: "ok", count: 1 },
            { domain: "god", status: "ok", count: 2 },
            { domain: "vps", status: "ok", count: 1 },
        ] as unknown as CopilotSource[];

        const line = formatSourcesLine(sources);

        expect(line).toBe("Sources : Membres (1)");
        expect(line).not.toMatch(/god|vps/i);
    });

    it("ne rend rien sans source exploitable", () => {
        expect(formatSourcesLine([])).toBe("");
        expect(formatSourcesLine(undefined)).toBe("");
    });
});

describe("formatage des faits", () => {
    it("nettoie, écarte les vides et plafonne à quatre faits", () => {
        const facts = normalizeFacts([
            { label: "  Niveau ", value: " 200 " },
            { label: "", value: "ignoré" },
            { label: "Vide", value: "   " },
            { label: "Classe", value: "Iop" },
            { label: "Élément", value: "Eau" },
            { label: "Serveur", value: "Ombre" },
            { label: "Trop", value: "coupé" },
        ]);

        expect(facts).toEqual([
            { label: "Niveau", value: "200" },
            { label: "Classe", value: "Iop" },
            { label: "Élément", value: "Eau" },
            { label: "Serveur", value: "Ombre" },
        ]);
        expect(formatFacts(facts)).toEqual(["Niveau : 200", "Classe : Iop", "Élément : Eau", "Serveur : Ombre"]);
    });

    it("tolère une liste absente", () => {
        expect(normalizeFacts(undefined)).toEqual([]);
        expect(formatFacts(undefined)).toEqual([]);
    });
});

describe("formatage des suggestions et des cartes", () => {
    it("nettoie, déduplique et plafonne les suggestions", () => {
        expect(
            normalizeSuggestions(["  Staff ", "staff", "", "Events", "Sondages", "Dernière"]),
        ).toEqual(["Staff", "Events", "Sondages"]);
    });

    it("n'autorise que les liens internes", () => {
        expect(isInternalHref("/dashboard/123/members")).toBe(true);
        expect(isInternalHref("/docs")).toBe(true);
        expect(isInternalHref("https://example.com")).toBe(false);
        expect(isInternalHref("//example.com")).toBe(false);
        expect(isInternalHref("javascript:alert(1)")).toBe(false);
        expect(isInternalHref("/dashboard\\evil")).toBe(false);
        expect(isInternalHref("")).toBe(false);
    });

    it("écarte les cartes à lien externe et normalise les faits", () => {
        const cards: CopilotCard[] = [
            {
                id: "page:p1",
                kind: "page",
                domain: "pages",
                title: " Annuaire ",
                href: "/dashboard/123/members",
                facts: [{ label: "Membres", value: "42" }],
            },
            {
                id: "page:p2",
                kind: "page",
                domain: "pages",
                title: "Piège",
                href: "https://example.com",
            },
        ];

        const normalized = normalizeCards(cards);

        expect(normalized).toHaveLength(1);
        expect(normalized[0].title).toBe("Annuaire");
        expect(normalized[0].facts).toEqual([{ label: "Membres", value: "42" }]);
    });
});

describe("messages d'erreur du copilote", () => {
    it("associe chaque état à un message français sans détail technique", () => {
        expect(copilotErrorMessage("rate-limited")).toBe("Trop de recherches d'un coup, réessaie dans un instant");
        expect(copilotErrorMessage("unauthenticated")).toBe("Session expirée ou accès refusé");
        expect(copilotErrorMessage("forbidden")).toBe("Session expirée ou accès refusé");
        expect(copilotErrorMessage("invalid-query")).toBe("Reformule ta question");
        expect(copilotErrorMessage("network")).toBe("Recherche indisponible, réessaie");
        expect(copilotErrorMessage("server")).toBe("Recherche indisponible, réessaie");
        expect(copilotErrorMessage("invalid-response")).toBe("Recherche indisponible, réessaie");
        expect(copilotErrorMessage("aborted")).toBeNull();
    });
});
