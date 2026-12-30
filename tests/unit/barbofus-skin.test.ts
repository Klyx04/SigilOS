/**
 * Barbofus (refonte Inertia) — parseur du JSON `data-page="app"` + DOM `skin-page__*`
 * et rafraîchissement des skins existants.
 */
import { describe, expect, it } from "vitest";
import {
    computeBarbofusSkinUpdates,
    isGenericBarbofusSkinName,
    parseBarbofusSkinHtml,
} from "@/lib/barbofus-skin";

function pageWithSkin(skin: Record<string, unknown>, extraHtml = ""): string {
    const json = JSON.stringify({ component: "site/skin", props: { skin } });
    return `<!doctype html><html><head><meta property="og:title" content="Skin Roublard de Nayera - BARBOFUS"></head><body><script data-page="app" type="application/json">${json}</script>${extraHtml}</body></html>`;
}

const NEW_SKIN = {
    id: 135809,
    name: null,
    imageUrl: "/storage/images/skins/lbRwa.png",
    shareImageUrl: "https://barbofus.com/og/skin/135809.jpg",
    gender: 1,
    breed: { id: 13, name: "Roublard" },
    face: 549,
    body: 31,
    colors: ["#fba971", "#e8af99", "#7d0034", "#1f1f26", "#1f1f26", "#7d0000", "#ffffff", "#ffffff"],
    items: [
        { slot: "hat", name: "Couronne Cogiteau", iconPath: "images/icons/items/16880.webp", nature: "ceremonial" },
        { slot: "weapon", name: "Éventails de Shihan", iconPath: "images/icons/items/5101.webp", nature: "mimisymbic" },
        { slot: "wings", name: "Ailes Chimèrivan 7", iconPath: "images/icons/items/102701.webp", nature: "livingObject" },
    ],
    author: { id: 29842, name: "Nayera" },
};

describe("barbofus-skin — parseur nouvelle page", () => {
    it("extrait nom, classe, genre, couleurs et équipement depuis le JSON embarqué", () => {
        const html = pageWithSkin(NEW_SKIN, `<h1 class="skin-page__title">Skin Roublard de Nayera</h1>`);
        const parsed = parseBarbofusSkinHtml(html, "https://barbofus.com/fr/skin/135809");
        expect(parsed).not.toBeNull();
        expect(parsed!.name).toBe("Skin Roublard de Nayera");
        expect(parsed!.thumbnailUrl).toBe("https://barbofus.com/storage/images/skins/lbRwa.png");
        expect(parsed!.metadata.class).toBe("Roublard");
        expect(parsed!.metadata.gender).toBe("Femme");
        expect(parsed!.metadata.author).toBe("Nayera");
        expect(parsed!.metadata.head).toBe("549");
        expect(parsed!.colors).toMatchObject({
            "Peau": "#fba971",
            "Cheveux": "#e8af99",
            "Vêtements 1": "#7d0034",
            "Guilde 1": "#ffffff",
        });
        expect(parsed!.equipment).toEqual([
            { name: "Couronne Cogiteau", type: "Objet d'apparat", icon: "https://static.barbofus.com/images/icons/items/16880.webp" },
            { name: "Éventails de Shihan", type: "Mimibiotable", icon: "https://static.barbofus.com/images/icons/items/5101.webp" },
            { name: "Ailes Chimèrivan 7", type: "Objet vivant", icon: "https://static.barbofus.com/images/icons/items/102701.webp" },
        ]);
    });

    it("accepte aussi une page ancienne /unity-skin redirigée (même structure data-page)", () => {
        const html = pageWithSkin({
            ...NEW_SKIN,
            name: "sacrawai",
            gender: 0,
            breed: { id: 11, name: "Sacrieur" },
            imageUrl: "https://barbofus.com/storage/images/skins/old.png",
        });
        const parsed = parseBarbofusSkinHtml(html, "https://barbofus.com/fr/skin/2921");
        expect(parsed!.name).toBe("sacrawai");
        expect(parsed!.metadata.class).toBe("Sacrieur");
        expect(parsed!.metadata.gender).toBe("Homme");
        expect(parsed!.thumbnailUrl).toBe("https://barbofus.com/storage/images/skins/old.png");
    });

    it("repli DOM ciblé sans JSON et JAMAIS de faux positif de classe (« Cra » dans le body)", () => {
        const domOnly = `<!doctype html><html><head>
            <meta property="og:title" content="Skin mystère - BARBOFUS">
            <link rel="preload" as="image" href="/storage/images/skins/abc.png">
            </head><body>
            <h1 class="skin-page__title">Skin mystère</h1>
            <span class="skin-look__choice-text">Cra après la chasse</span>
            <div class="skin-look__choice--class"><span class="skin-look__value">Roublard</span></div>
            <button class="skin-look__sex-button" aria-pressed="true"><span class="skin-look__sex-word">Femme</span></button>
            <button class="skin-page__color"><span class="skin-page__color-name">Peau</span><span class="skin-page__color-hex">#AABBCC</span></button>
            <li class="skin-page__item">
                <span class="skin-page__item-icon"><img src="https://static.barbofus.com/images/icons/items/1.webp"></span>
                <span class="skin-page__item-slot">Chapeau</span>
                <span class="skin-page__item-name">Coiffe Test</span>
                <span class="skin-page__item-nature">Objet d'apparat</span>
            </li>
            </body></html>`;
        const parsed = parseBarbofusSkinHtml(domOnly, "https://barbofus.com/fr/skin/1");
        expect(parsed!.name).toBe("Skin mystère");
        expect(parsed!.metadata.class).toBe("Roublard");
        expect(parsed!.metadata.gender).toBe("Femme");
        expect(parsed!.colors).toEqual({ Peau: "#aabbcc" });
        expect(parsed!.equipment).toEqual([
            { name: "Coiffe Test", type: "Objet d'apparat", icon: "https://static.barbofus.com/images/icons/items/1.webp" },
        ]);
        expect(parsed!.thumbnailUrl).toBe("https://barbofus.com/storage/images/skins/abc.png");
    });

    it("retourne null sur une page vide ou hors skin", () => {
        expect(parseBarbofusSkinHtml("", "https://barbofus.com/fr/skin/1")).toBeNull();
        expect(parseBarbofusSkinHtml("<html><body>maintenance</body></html>", "https://barbofus.com/fr/skin/1")).toBeNull();
    });
});

describe("barbofus-skin — rafraîchissement des skins existants", () => {
    const scraped = parseBarbofusSkinHtml(pageWithSkin(NEW_SKIN, `<h1 class="skin-page__title">Skin Roublard de Nayera</h1>`), "https://barbofus.com/fr/skin/135809")!;

    it("détecte les noms auto-générés mais respecte un nom personnalisé", () => {
        expect(isGenericBarbofusSkinName("Barbofus - Galerie de skins Dofus 2 et Unity")).toBe(true);
        expect(isGenericBarbofusSkinName("Skin Barbofus")).toBe(true);
        expect(isGenericBarbofusSkinName("")).toBe(true);
        expect(isGenericBarbofusSkinName("Mon look de roi")).toBe(false);
    });

    it("corrige un ancien skin (nom générique, miniature avec espaces, palette incomplète)", () => {
        const updates = computeBarbofusSkinUpdates(
            {
                name: "Barbofus - Galerie de skins Dofus 2 et Unity",
                thumbnailUrl: "  https://barbofus.com/storage/images/skins/old.png\n",
                equipment: [],
                colors: { Peau: "#000000" },
                metadata: { class: "Cra", author: "Old" },
            },
            scraped,
        );
        expect(updates?.name).toBe("Skin Roublard de Nayera");
        expect(updates?.thumbnailUrl).toBe("https://barbofus.com/storage/images/skins/lbRwa.png");
        expect(updates?.colors?.["Guilde 1"]).toBe("#ffffff");
        expect(updates?.equipment?.length).toBe(3);
        // La classe fausse stockée est remplacée par la classe fiable du skin.
        expect(updates?.metadata?.class).toBe("Roublard");
    });

    it("ne touche pas un nom personnalisé et retourne null si rien n'a changé", () => {
        const stored = {
            name: "Mon skin préféré",
            thumbnailUrl: scraped.thumbnailUrl,
            equipment: scraped.equipment,
            colors: scraped.colors,
            metadata: scraped.metadata,
        };
        expect(computeBarbofusSkinUpdates(stored, scraped)).toBeNull();
    });
});
