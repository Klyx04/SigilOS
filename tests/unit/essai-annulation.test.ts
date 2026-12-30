/**
 * Annulation d'essai — un membre en stand-by (non recruté) ne doit pas rester
 * en essai faute de pouvoir autrement que « reprogrammer ».
 *
 * L'annulation efface l'échéance (plus d'alerte J-3 ni de fin d'essai) et retire
 * le rôle d'essai Discord. Aucune migration : on remet l'état d'essai à zéro.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { describeMemberTrial } from "@/lib/member-registry";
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

    it("refuse la combinaison cancel + validé côté schéma (fail-closed)", () => {
        expect(source).toContain('message: "Un essai validé ne peut pas être annulé"');
        expect(source).toContain("cancel: z.boolean().optional()");
    });

    it("expose cancelMemberTrial et l'écrit avec cancel: true", () => {
        expect(source).toContain("export async function cancelMemberTrial");
        expect(source).toContain("cancel: true");
        expect(source).toContain("resolveTrialStateWrite(");
    });

    it("relit la base et refuse d'annuler un essai déjà validé (garde d'état dans le WHERE)", () => {
        expect(source).toContain('return { success: false, error: "Essai déjà validé : impossible de l\'annuler" };');
        expect(source).toMatch(/if \(cancelled\) \{\r?\n\s+if \(profile\.trialValidated\)/);
        expect(source).toContain("where: { id: profile.id, guildId: guild.id, trialValidated: false }");
        expect(source).toContain("if (existingEntry.trialValidated)");
        expect(source).toContain("where: { id: existingEntry.id, guildId: guild.id, trialValidated: false }");
        expect(source).toMatch(
            /if \(!existingEntry\) \{\r?\n\s+return \{ success: false, error: "Aucun essai à annuler pour ce membre" \};/
        );
    });

    it("retire le rôle d'essai Discord sur la branche d'annulation (pas celle de validation)", () => {
        expect(source).toContain('"SigilOS — essai annulé"');
        expect(source).toContain("} else if (cancelled && guild.trialRoleId) {");
        expect(source).toContain("// Annulation : on retire le rôle d'essai (le membre n'est plus en essai).");
        // L'extension ne doit jamais regarder `cancelled` (une annulation n'a pas de nouvelle date).
        expect(source).not.toContain("validated: validated.data.validated || cancelled");
    });

    it("revalide la liste Membres et annonce « Essai annulé »", () => {
        expect(source).toContain("revalidatePath(`/dashboard/${guildId}/admin/members`)");
        expect(source).toContain('cancelled ? "Essai annulé"');
        expect(source).toContain("...(cancelled ? { cancelled: true } : {})");
    });
});

describe("fiche membre — bouton « Annuler l'essai » partagé et avec confirmation", () => {
    const dialog = read("src/components/admin/members/member-detail-dialog.tsx");
    const panel = read("src/components/admin/members/member-trial-checklist-panel.tsx");
    const button = read("src/components/admin/members/cancel-trial-button.tsx");

    it("branche l'action serveur et n'expose l'annulation que si une échéance court", () => {
        expect(dialog).toContain("cancelMemberTrial");
        expect(dialog).toContain("handleCancelTrial");
        expect(dialog).toContain("current.trial?.endsAt");
        expect(dialog).toContain("<CancelTrialButton");
        expect(dialog).toContain("cancelPending={isPending}");
        expect(dialog).not.toContain("window.confirm");
        // L'ancienne date du champ ne survit pas à la relecture serveur après annulation.
        expect(dialog).toContain('setTrialEndsAt(next.trial?.endsAt ? next.trial.endsAt.slice(0, 10) : "")');
    });

    it("l'onglet Essai réutilise le même bouton avec l'état d'attente", () => {
        expect(panel).toContain("onCancelTrial");
        expect(panel).toContain("cancelPending");
        expect(panel).toContain("<CancelTrialButton");
        expect(panel).not.toContain("AlertDialog");
    });

    it("la confirmation vit dans une seule source, avec action désactivée pendant l'envoi", () => {
        expect(button).toContain("AlertDialog");
        expect(button).toContain("Annuler l&apos;essai");
        expect(button).toContain("<AlertDialogAction onClick={onConfirm} disabled={disabled}>");
        expect(button).toContain("plus d&apos;alerte J-3 ni de fin d&apos;essai");
    });
});

describe("affichage après annulation — le membre n'est plus présenté comme en essai", () => {
    it("sans échéance, describeMemberTrial affiche « Hors essai »", () => {
        expect(
            describeMemberTrial({
                validated: false,
                endsAt: null,
                remainingDays: null,
                decision: "non",
            })
        ).toEqual({ tone: "undated", label: "Hors essai", endsAtLabel: null });
    });
});
