/**
 * Espace visiteur (rang 57) — verrou des **vérifications** (D-V16, révisé par le lot
 * « profil public + nettoyage »).
 *
 * La vérification du pseudo Dofus auprès du ladder Ankama a quitté l'espace public : le
 * pseudo et les mules sont **déclarés** (le helper reste réservé au profil interne). Seule
 * la clé **Metamob** est encore prouvée en ligne (`/v1/me`), sans attendre le worker.
 *
 * Le câblage (garde, rate limit, écriture `where: { userId }`) est verrouillé à la source,
 * comme les autres verrous visiteurs.
 */

import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");

const ACTIONS = "src/server/actions/public-profile-actions.ts";
const PROFILE_ACTIONS = "src/server/actions/profile-actions.ts";
const LADDER = "src/server/ladder-pseudo.ts";
const IDENTITY = "src/app/espace-visiteur/_components/identity-form.tsx";
const MULES = "src/app/espace-visiteur/_components/mules-form.tsx";
const METAMOB = "src/app/espace-visiteur/_components/metamob-form.tsx";

describe("Vérification du pseudo — le ladder reste réservé au profil interne", () => {
    it("le helper ladder est partagé par le profil interne, jamais par les actions publiques", () => {
        expect(read(LADDER)).toMatch(/export async function checkPseudoExistsOnLadder/);
        expect(read(PROFILE_ACTIONS)).toMatch(/from "@\/server\/ladder-pseudo"/);
        expect(read(PROFILE_ACTIONS)).not.toMatch(/async function checkPseudoExistsOnLadder/);
        expect(read(ACTIONS)).not.toContain("ladder-pseudo");
        expect(read(ACTIONS)).not.toContain("verifyPublicPseudo");
        expect(existsSync("src/lib/pseudo-verification.ts")).toBe(false);
    });

    it("les formulaires identité et mules n'appellent plus de vérification de pseudo", () => {
        expect(read(IDENTITY)).not.toContain("verifyPublicPseudo");
        expect(read(MULES)).not.toContain("verifyPublicPseudo");
    });
});

describe("Câblage des vérifications", () => {
    it("`verifyPublicMetamob` garde, limite, lit la clé et n'écrit que sur le compte courant", () => {
        const code = read(ACTIONS);
        const block = code.slice(code.indexOf("export async function verifyPublicMetamob"));
        expect(block).toMatch(/getPublicAccount\(\)/);
        expect(block).toMatch(/limit\("metamob-check"/);
        expect(block).toMatch(/getMetamobMe\(key\)/);
        expect(block).toMatch(/where: \{ userId: account\.userId \}/);
        expect(block).toMatch(/metamobVerified: true/);
    });

    it("le formulaire Metamob appelle l'action de vérification", () => {
        expect(read(METAMOB)).toMatch(/verifyPublicMetamob\(\)/);
        expect(read(IDENTITY)).not.toMatch(/verifyPublicPseudo\(/);
        expect(read(MULES)).not.toMatch(/verifyPublicPseudo\(/);
    });

    /**
     * F15 (08/11/2026) — « j'ajoute, j'enregistre, et après refresh il n'y a rien ».
     *
     * Le brouillon n'était persisté que par « Ajouter » : remplir la ligne puis cliquer
     * « Enregistrer mes mules » envoyait la **liste vide**. Toast vert, zéro mule en base.
     */
    it("F15 — « Enregistrer mes mules » inclut le brouillon en cours", () => {
        const form = read(MULES);
        const block = form.slice(form.indexOf("const handleSave"), form.indexOf("return (", form.indexOf("const handleSave")));

        expect(block).toMatch(/draft\.pseudo\.trim\(\)/);
        expect(block).toMatch(/next\.push\(/);
        expect(block).toMatch(/updatePublicMules\(next\)/);
        // Le chemin « liste seule » est celui qui perdait la saisie : il ne doit plus exister.
        expect(block).not.toMatch(/updatePublicMules\(list\)/);
    });
});
