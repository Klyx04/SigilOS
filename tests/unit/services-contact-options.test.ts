import { describe, expect, it } from "vitest";
import { getListingContactOptions, resolveContactOptionsForSubmit } from "@/lib/services/contact-options";
import {
    canCancelServiceRequest,
    canClientReplyToRequest,
    canCloseServiceRequest,
    canProviderReplyToRequest,
    canSubmitFeedbackForRequest,
    nextStatusAfterProviderReply,
} from "@/lib/services/service-lifecycle";

describe("services — options de contact réelles", () => {
    it("priorise les paliers, puis les professions, puis les succès de donjon", () => {
        expect(getListingContactOptions({
            category: "PASSAGE_DONJON",
            priceTiers: [{ label: "Passage classique", price: "100 K" }, { label: "Combo", price: "200 K" }],
        })).toEqual(["Passage classique (100 K)", "Combo (200 K)"]);
        expect(getListingContactOptions({ category: "FORGEMAGIE", professions: ["Bijoutier", "Sculpteur"] }))
            .toEqual(["Bijoutier", "Sculpteur"]);
        expect(getListingContactOptions({
            category: "PASSAGE_DONJON",
            selectedAchievementNames: ["Sans dégâts", "Sans mort"],
        })).toEqual(["Passage classique", "Sans dégâts", "Sans mort"]);
    });

    it("ne fabrique aucune fausse option pour une catégorie sans choix réel", () => {
        expect(getListingContactOptions({ category: "QUETE" })).toEqual([]);
        expect(getListingContactOptions({ category: "TUTORAT", priceTiers: [] })).toEqual([]);
    });

    it("refuse une sélection absente/invalide et accepte le résumé d'une option unique", () => {
        expect(resolveContactOptionsForSubmit(["Sans dégâts", "Sans mort"], [])).toEqual({ ok: false, error: "Sélectionne au moins une option pour ce service." });
        expect(resolveContactOptionsForSubmit(["Sans dégâts", "Sans mort"], ["Inventée"])).toEqual({ ok: false, error: "Options invalides pour ce service." });
        expect(resolveContactOptionsForSubmit(["Sans dégâts", "Sans mort"], ["Sans mort"])).toEqual({ ok: true, options: ["Sans mort"] });
        expect(resolveContactOptionsForSubmit(["Passage classique"], [])).toEqual({ ok: true, options: ["Passage classique"] });
        expect(resolveContactOptionsForSubmit([], ["forgée"])).toEqual({ ok: false, error: "Options invalides pour ce service." });
        expect(resolveContactOptionsForSubmit([], [])).toEqual({ ok: true, options: [] });
    });
});

describe("services — machine d'état des demandes", () => {
    it("PENDING → REPLIED seulement quand le passeur répond ; CLOSED/CANCELLED terminaux", () => {
        expect(canProviderReplyToRequest("PENDING")).toBe(true);
        expect(nextStatusAfterProviderReply("PENDING")).toBe("REPLIED");
        expect(nextStatusAfterProviderReply("REPLIED")).toBe("REPLIED");
        expect(nextStatusAfterProviderReply("CLOSED")).toBeNull();
        expect(canClientReplyToRequest("REPLIED")).toBe(true);
        expect(canCloseServiceRequest("PENDING")).toBe(true);
        expect(canCloseServiceRequest("CANCELLED")).toBe(false);
        expect(canCancelServiceRequest("PENDING")).toBe(true);
        expect(canCancelServiceRequest("CLOSED")).toBe(false);
        expect(canSubmitFeedbackForRequest("CLOSED")).toBe(true);
        expect(canSubmitFeedbackForRequest("PENDING")).toBe(false);
    });
});
