/**
 * Garde du lot « Marché 4d » — **wizard de création simplifié en 4 étapes**.
 *
 * Les étapes 4 « Publication » (aperçu Discord) et 5 « Notification » (rôles à
 * mentionner + audience) sont fusionnées en une seule étape 4 « Publication ».
 * Le mode édition reste à 3 étapes, inchangé.
 *
 * Verrous :
 *  1. `stepCount` vaut 4 en création et 3 en édition ; plus aucune étape 5 ;
 *  2. l'étape unique de publication rend `MarketPublishStep` ET `MarketNotifyStep` ;
 *  3. la soumission reste fonctionnelle : un seul bouton Publier sur l'étape 4,
 *     brouillon sans publication, rôles cochés transmis à `publishMarketListing`,
 *     plafond de 3 mentions et remise à zéro conservés ;
 *  4. la navigation, les bloqueurs et le type d'état `step` ne dépassent pas 4.
 *
 * Vitest tourne en environnement `node` : on lit les sources (même approche que
 * `market-notify-step-wiring.test.ts`).
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const CREATE = "src/app/dashboard/[guildId]/marche/_components/market-create-client.tsx";

const SOURCE = readFileSync(CREATE, "utf8");
/** Retire les commentaires : on verrouille le **code**, pas la prose. */
const CODE = SOURCE.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

describe("Marché 4d — wizard de création en 4 étapes (édition : 3)", () => {
    it("l'indicateur d'étapes affiche 4 étapes en création et 3 en édition", () => {
        expect(CODE).toContain("<StepIndicator step={step} stepCount={isEdit ? 3 : 4} onGo={goToStep} />");
        expect(CODE).toMatch(/stepCount\?: 3 \| 4/);
        expect(CODE).toMatch(/stepCount = 4/);
        expect(CODE).toMatch(/"Prix", "Publication"/);
    });

    it("aucune étape 5 ne subsiste (état, libellés, navigation, bloqueurs)", () => {
        expect(CODE).not.toMatch(/step === 5/);
        expect(CODE).not.toMatch(/1 \| 2 \| 3 \| 4 \| 5/);
        expect(CODE).not.toMatch(/2 \| 3 \| 4 \| 5/);
        expect(CODE).not.toMatch(/stepCount\?: 3 \| 5/);
        expect(CODE).not.toMatch(/"Publication", "Notification"/);
        expect(CODE).toContain("useState<1 | 2 | 3 | 4>(initial ? 2 : 1)");
        expect(CODE).toContain("function stepBlockers(target: 1 | 2 | 3 | 4): string[]");
        expect(CODE).toContain("function goToStep(target: 1 | 2 | 3 | 4)");
        expect(CODE).toContain("Math.min(target, isEdit ? 3 : 4)");
        expect(CODE).toContain("step: 1 | 2 | 3 | 4;");
        expect(CODE).toContain("onGo?: (step: 1 | 2 | 3 | 4) => void;");
    });

    it("l'étape de publication unique réunit l'aperçu Discord et la notification", () => {
        const merged = CODE.match(
            /!isEdit && step === 4 && \(\s*<>[\s\S]*?<\/>/
        );
        expect(merged, "fragment de l'étape 4 introuvable").not.toBeNull();
        const block = merged![0];
        expect(block).toContain("<MarketPublishStep");
        expect(block).toContain("<MarketNotifyStep");
        // L'aperçu et la notification sont rendus dans le même fragment, l'un
        // après l'autre, avec les mêmes rôles cochés des deux côtés.
        expect(block.indexOf("<MarketPublishStep")).toBeLessThan(block.indexOf("<MarketNotifyStep"));
        expect(block.match(/selectedPingIds=\{pingRoleIds\}/g)?.length).toBe(2);
        // Le mode édition ne montre toujours pas l'étape Discord.
        expect(block).toContain("!isEdit && step === 4");
    });

    it("la bannière de bloqueurs et le bouton final vivent sur l'étape 4", () => {
        expect(CODE).toMatch(/!isEdit && step === 4 && publishBlockersList\.length > 0/);
        expect(CODE).not.toMatch(/step === 4 \|\| step === 5/);
        const branch = CODE.slice(CODE.search(/!isEdit && step === 4 \? \(/), CODE.indexOf("Continuer"));
        expect(branch).toContain("handleSubmit(false)");
        expect(branch).toContain("handleSubmit(true)");
        expect(branch).toContain("Publier l&apos;annonce");
    });

    it("la soumission reste fonctionnelle : un seul Publier, brouillon sans publication", () => {
        // Un seul bouton Publier dans tout l'assistant.
        expect(CODE.match(/handleSubmit\(true\)/g)?.length).toBe(1);
        expect(CODE.match(/Publier l&apos;annonce/g)?.length).toBe(1);

        // Création → publication avec les rôles cochés (mentions + audience).
        const submit = CODE.slice(
            CODE.indexOf("function handleSubmit("),
            CODE.indexOf("function goToStep(")
        );
        expect(submit).toContain("if (blockOnInvalid(titleOverride)) return;");
        expect(submit).toContain("const created = await createMarketListing(guildId, buildPayload(");
        // Brouillon : on s'arrête avant la publication Discord.
        const draftReturn = submit.indexOf("if (!publishNow)");
        const publishCall = submit.indexOf("await publishMarketListing(guildId, created.data.id, pingRoleIds)");
        expect(draftReturn).toBeGreaterThan(-1);
        expect(publishCall).toBeGreaterThan(draftReturn);
        // Échec de publication : l'annonce créée reste signalée (pas de perte silencieuse).
        expect(submit).toContain('"L\'annonce est créée mais la publication a échoué."');

        // Mentions : plafond de 3 rôles et remise à zéro conservés.
        expect(CODE).toMatch(/\[\.\.\.prev, roleId\]\.slice\(0, 3\)/);
        expect(CODE).toMatch(/function clearPing\(\) \{\s*setPingRoleIds\(\[\]\);/);
    });

    it("le mode édition reste à 3 étapes, inchangé", () => {
        expect(CODE).toContain("{isEdit && step === 3 ? (");
        expect(CODE).toContain("Enregistrer les modifications");
        expect(CODE).toContain("function handleUpdate()");
        expect(CODE).toContain("updateMarketListing(guildId, initial.id, buildPayload())");
        expect(CODE).toContain('stepCount === 3');
    });
});
