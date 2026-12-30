/**
 * Annulation d'essai — un membre en stand-by (non recruté) ne doit pas rester
 * en essai faute de pouvoir autrement que « reprogrammer ».
 *
 * L'annulation efface l'échéance (plus d'alerte J-3 ni de fin d'essai) et retire
 * le rôle d'essai Discord. Aucune migration : on remet l'état d'essai à zéro.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { resolveTrialStateWrite } from "@/lib/trial-end";

const read = (rel: string) => readFileSync(rel, "utf8");

describe("annulation de l'essai — écriture pure", () => {
    it("cancel efface validé et échéance, même si une date est fournie", () => {
        expect(
            resolveTrialStateWrite({
                validated: false,
                trialEndsAt: "2027-01-02T00:00:00.000Z",
                cancel: true,
            })
        ).toEqual({ trialValidated: false, trialEndsAt: null });
        expect(resolveTrialStateWrite({ validated: true, cancel: true })).toEqual({
            trialValidated: false,
            trialEndsAt: null,
        });
    });

    it("sans cancel, l'écriture garde le comportement existant", () => {
        const date = new Date("2027-01-02T00:00:00.000Z");
        expect(
            resolveTrialStateWrite({ validated: false, trialEndsAt: "2027-01-02T00:00:00.000Z" })
        ).toEqual({ trialValidated: false, trialEndsAt: date });
        expect(
            resolveTrialStateWrite({ validated: true, trialEndsAt: "2027-01-02T00:00:00.000Z" })
        ).toEqual({ trialValidated: true, trialEndsAt: null });
    });
});

describe("action d'annulation — le serveur refuse d'annuler un essai validé et retire le rôle d'essai", () => {
    const source = read("src/server/actions/member-lifecycle-actions.ts");

    it("refuse la combinaison cancel + validé (fail-closed)", () => {
        expect(source).toContain('message: "Un essai validé ne peut pas être annulé"');
        expect(source).toContain("cancel: z.boolean().optional()");
    });

    it("expose cancelMemberTrial et l'écrit avec cancel: true", () => {
        expect(source).toContain("export async function cancelMemberTrial");
        expect(source).toContain("cancel: true");
        expect(source).toContain("resolveTrialStateWrite(");
    });

    it("retire le rôle d'essai Discord et rend un message honnête si Discord refuse", () => {
        expect(source).toContain('"SigilOS — essai annulé"');
        expect(source).toContain("if (cancelled && guild.trialRoleId)");
        expect(source).toContain('roleOutcomes.push(removed.success ? "− rôle d\'essai" : `⚠️ rôle d\'essai non retiré : ${removed.error}`);');
    });

    it("revalide la liste Membres et annonce « Essai annulé »", () => {
        expect(source).toContain('cancelled ? "Essai annulé"');
        expect(source).toContain("metadata: {");
    });
});

describe("fiche membre — bouton « Annuler l'essai » avec confirmation", () => {
    const dialog = read("src/components/admin/members/member-detail-dialog.tsx");
    const panel = read("src/components/admin/members/member-trial-checklist-panel.tsx");

    it("branche l'action serveur et propose l'annulation depuis la fiche", () => {
        expect(dialog).toContain("cancelMemberTrial");
        expect(dialog).toContain("Annuler l'essai");
        expect(dialog).toContain("handleCancelTrial");
        expect(dialog).not.toContain("window.confirm");
    });

    it("propose aussi l'annulation dans l'onglet Essai", () => {
        expect(panel).toContain("onCancelTrial");
        expect(panel).toContain("Annuler l'essai");
        expect(panel).toContain("AlertDialog");
    });
});
