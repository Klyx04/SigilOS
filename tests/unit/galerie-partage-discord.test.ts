/**
 * Partage Discord d'un build — embed **minimal** façon Duffus.
 *
 * Constat user du 28/12/2026 : « l'envoi sur Discord du stuff c'est juste pas possible,
 * trop d'info, image laide ». L'embed ne doit plus lister les 16 équipements, les
 * panoplies ni les tags ni les emojis-icônes ; l'image OG 1200×675 montre la tête +
 * l'emblème de classe sur socle, les 16 slots autour et les stats clés, avec un
 * bouton lien vers Dofusbook.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const OG = "src/app/api/og/build/[id]/route.ts";
const ACTIONS = "src/server/actions/gallery-actions.ts";

const read = (path: string) => readFileSync(path, "utf8");

describe("partage Discord — build minimal", () => {
    it("l'embed n'empile plus équipements, panoplies, tags ni résistances", () => {
        const actions = read(ACTIONS);
        const start = actions.indexOf("export async function shareGalleryItemOnDiscord");
        const body = actions.slice(start, actions.indexOf("export async function", start + 10));
        expect(body).not.toContain("Équipements (");
        expect(body).not.toContain("Panoplies actives");
        expect(body).not.toContain("Résistances %");
        expect(body).not.toContain("Éléments principaux");
        expect(body).not.toContain("🏷️");
    });

    it("l'embed ne contient plus d'emoji-icône dans le titre, les champs ou le pied", () => {
        const actions = read(ACTIONS);
        const start = actions.indexOf("export async function shareGalleryItemOnDiscord");
        const body = actions.slice(start, actions.indexOf("export async function", start + 10));
        expect(body).not.toMatch(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u);
        expect(body).toContain('embedFooter: "Partagé depuis SigilOS"');
    });

    it("l'embed porte un bouton lien vers Dofusbook", () => {
        const actions = read(ACTIONS);
        const start = actions.indexOf("export async function shareGalleryItemOnDiscord");
        const body = actions.slice(start, actions.indexOf("export async function", start + 10));
        expect(body).toContain("style: 5");
        expect(body).toContain('label: "Voir sur Dofusbook"');
        expect(body).toContain("components,");
        expect(body).toContain("/api/og/build/${build.id}?v=2");
    });

    it("l'image OG échappe les textes utilisateur et borne la taille", () => {
        const og = read(OG);
        expect(og).toContain("escapeXml");
        expect(og).toContain("truncateLabel");
        expect(og).toContain("1200");
        expect(og).toContain("675");
        expect(og).not.toContain("SIGILOS · DOFUSBOOK");
    });
});
