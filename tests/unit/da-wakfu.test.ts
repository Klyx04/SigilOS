import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { countRushQuests, matchesRushQuestFilter } from "@/lib/rush-quest-filter";

/**
 * Garde de la DA « Gouache Wakfu » (`src/app/da-wakfu.css`).
 *
 * Elle ne teste pas un rendu : elle teste des **règles mesurables** que la
 * maquette ne tenait pas, et qui ont chacune coûté une mesure :
 *   · contraste AA des six combinaisons bloc × mode (WCAG 2.2, 4,5:1) ;
 *   · préfixe `--da-` obligatoire (le `--muted` global est une SURFACE, le
 *     `--muted` de la maquette est un TEXTE : les confondre repeint le produit) ;
 *   · « validé » = `--da-ok` fixe, jamais l'accent du bloc ;
 *   · pas de `filter` sur une liste de cartes (une rastérisation par carte) ;
 *   · rayons : 14 px autorisé pour la fenêtre seule.
 */

const CSS = "src/app/da-wakfu.css";
const SKILL = ".agents/skills/sigilos-da-wakfu/SKILL.md";
const FILTERS = "src/components/da/DaWakfuFilters.tsx";
const DOCK = "src/app/overlay/guide/[guildId]/[slug]/components/RushOverlayChapterBar.tsx";
const SHELL = "src/app/overlay/guide/[guildId]/[slug]/GuideOverlayClient.tsx";
const HEADER = "src/app/overlay/guide/[guildId]/[slug]/components/RushOverlayHeader.tsx";

type Rgb = [number, number, number];

function hex(value: string): Rgb {
    const v = value.trim().replace(/^#/, "");
    const full = v.length === 3 ? v.split("").map((c) => c + c).join("") : v;
    return [
        parseInt(full.slice(0, 2), 16),
        parseInt(full.slice(2, 4), 16),
        parseInt(full.slice(4, 6), 16),
    ];
}

function luminance(value: string): number {
    const [r, g, b] = hex(value).map((channel) => {
        const c = channel / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
    const la = luminance(a);
    const lb = luminance(b);
    const [light, dark] = la >= lb ? [la, lb] : [lb, la];
    return (light + 0.05) / (dark + 0.05);
}

/** `color-mix(in srgb, base X%, other)`, soit `ratio` de `other`. */
function mix(base: string, other: string, ratio: number): string {
    const a = hex(base);
    const b = hex(other);
    const out = a.map((channel, i) => Math.round(channel + (b[i] - channel) * ratio));
    return `#${out.map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}

/** Déclarations `--da-*` d'un sélecteur (accepte une liste `sélecteur, autre {`). */
function tokens(css: string, selector: string): Record<string, string> {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const found = [...css.matchAll(new RegExp(`${escaped}\\s*(?:,[^{}]*)?\\{([^}]*)\\}`, "g"))];
    expect(found.length, `sélecteur absent : ${selector}`).toBeGreaterThan(0);

    const out: Record<string, string> = {};
    for (const match of found) {
        for (const decl of match[1].matchAll(/--da-[a-z0-9-]+\s*:\s*([^;]+);/g)) {
            const name = decl[0].split(":")[0].trim();
            out[name] = decl[1].trim();
        }
    }
    return out;
}

const css = readFileSync(CSS, "utf8");
const dark = tokens(css, '[data-da="wakfu"]');
const light = tokens(css, '[data-da="wakfu"][data-theme="light"]');

const BLOCKS = ["emeraude", "cauchemar", "ocre"] as const;

function blockTokens(block: string, mode: "dark" | "light") {
    const selector =
        mode === "dark"
            ? `[data-da="wakfu"][data-block="${block}"]`
            : `[data-da="wakfu"][data-theme="light"][data-block="${block}"]`;
    return tokens(css, selector);
}

describe("DA Gouache Wakfu — tokens", () => {
    it("la feuille de tokens existe et reste une feuille de couche", () => {
        expect(existsSync(CSS)).toBe(true);
        // Aucun reset global : la maquette embarquait `*{margin:0}` et
        // `body{display:grid}` — les importer casserait tout le produit.
        expect(css).not.toMatch(/(^|\n)\s*\*\s*[,{]/);
        expect(css).not.toMatch(/(^|\n)\s*body\s*\{/);
    });

    it("aucune déclaration sans le préfixe --da- (collision avec les tokens du produit)", () => {
        const bare = [...css.matchAll(/^\s*--(?!da-)[a-z0-9-]+\s*:/gm)].map((m) => m[0].trim());
        expect(bare).toEqual([]);
    });

    it("les six combinaisons bloc × mode existent", () => {
        for (const block of BLOCKS) {
            for (const mode of ["dark", "light"] as const) {
                const set = blockTokens(block, mode);
                for (const key of ["--da-acc", "--da-acc2", "--da-acc-ink", "--da-tint", "--da-on", "--da-outline"]) {
                    expect(set[key], `${block} ${mode} : ${key}`).toBeTruthy();
                }
            }
        }
    });

    it("« validé » est une couleur fixe, indépendante du bloc", () => {
        expect(dark["--da-ok"]).toBeTruthy();
        expect(light["--da-ok"]).toBeTruthy();
        // Aucun bloc ne redéfinit --da-ok : sinon la coche changerait de couleur
        // au changement de chapitre (défaut de la maquette).
        expect(css).not.toMatch(/\[data-block="(emeraude|cauchemar|ocre)"\][^{]*\{[^}]*--da-ok/);
    });
});

describe("DA Gouache Wakfu — contraste AA (4,5:1)", () => {
    for (const mode of ["dark", "light"] as const) {
        const base = mode === "dark" ? dark : light;

        it(`${mode} : texte principal et secondaire sur fond et sur carte`, () => {
            for (const block of BLOCKS) {
                const set = blockTokens(block, mode);
                const card = mix(base["--da-panel0"], set["--da-tint"], 0.12);
                const bg = mix(base["--da-bg0"], set["--da-tint"], 0.1);

                expect(contrast(base["--da-ink"], card), `${block} ink/card`).toBeGreaterThanOrEqual(4.5);
                expect(contrast(base["--da-ink"], bg), `${block} ink/bg`).toBeGreaterThanOrEqual(4.5);
                expect(contrast(base["--da-muted0"], card), `${block} muted/card`).toBeGreaterThanOrEqual(4.5);
            }
        });

        it(`${mode} : exigence, prérequis et accent en texte`, () => {
            for (const block of BLOCKS) {
                const set = blockTokens(block, mode);
                const card = mix(base["--da-panel0"], set["--da-tint"], 0.12);

                expect(contrast(base["--da-amber-ink"], card), `${block} amber/card`).toBeGreaterThanOrEqual(4.5);
                expect(contrast(base["--da-warn"], card), `${block} warn/card`).toBeGreaterThanOrEqual(4.5);
                expect(contrast(set["--da-acc-ink"], card), `${block} acc-ink/card`).toBeGreaterThanOrEqual(4.5);
            }
        });

        it(`${mode} : texte sur aplat d'accent (bouton principal)`, () => {
            for (const block of BLOCKS) {
                const set = blockTokens(block, mode);
                expect(contrast(set["--da-on"], set["--da-acc"]), `${block} on/acc`).toBeGreaterThanOrEqual(4.5);
            }
        });
    }
});

describe("DA Gouache Wakfu — le hero ne mange pas la liste en fenêtre courte", () => {
    it("plafonne la densité « wide » sous 700 px de haut (PiP de l'overlay)", () => {
        // Mesure du 09/11/2026 : 276 px réservés pour ~100 px de contenu ⇒ bande vide.
        expect(css).toMatch(
            /@media \(max-height:\s*700px\)\s*\{\s*\.da-hero\[data-density="wide"\]\s*\{\s*min-height:\s*112px/
        );
    });

    it("le grand écran garde sa hauteur (la règle générale n'est pas touchée)", () => {
        expect(css).toMatch(/\.da-hero\[data-density="wide"\]\s*\{\s*min-height:\s*min\(276px,\s*30vh\)/);
    });

    it("en PiP, le hero s'ajuste au contenu même au-dessus de 700 px", () => {
        // Mesure du 19/11/2026 : au-dessus de 700 px, la règle `wide` reprenait
        // 276 px pour ~100 px de contenu — une bande vide en haut de la PiP.
        expect(css).toMatch(
            /\.da-window\[data-host="pip"\] \.da-hero\[data-density="wide"\],\s*\.da-window\[data-host="pip"\] \.da-hero\[data-density="normal"\]\s*\{\s*min-height:\s*0/
        );
    });
});

describe("DA Gouache Wakfu — coût de rendu", () => {
    it("la PiP est en qualité BASSE — la règle existait, elle est appliquée (F7)", () => {
        // Mesure du 11/11/2026 : la règle `[data-quality="low"]` est écrite dans le CSS et
        // documentée dans la skill, mais AUCUNE surface ne la posait — la PiP et le guide
        // avaient donc exactement le même grain. La PiP (au-dessus du jeu) passe en `low`,
        // le guide plein écran reste en `high`.
        expect(readFileSync(SHELL, "utf8")).toMatch(/data-quality="low"/);
        expect(
            readFileSync("src/app/guides/rush-sylvestre/_components/PublicRushGuideClient.tsx", "utf8")
        ).toMatch(/data-quality="high"/);
    });

    it("aucun filtre sur les bords de carte hors qualité haute", () => {
        // Le filtre « rough » coûte une rastérisation PAR CARTE au défilement :
        // en haute qualité il est réservé aux cartes focales (« faire
        // maintenant » et « je suis ici »). Le reste garde le `clip-path`.
        expect(css).toMatch(
            /\[data-quality="high"\]\s+\.da-row\[data-state="next"\]\s+\.da-card::before[\s\S]*?filter:\s*url\(#da-rough\)/
        );
        expect(css).toMatch(
            /\[data-quality="high"\]\s+\.da-row\[data-here="true"\]\s+\.da-card::before[\s\S]*?filter:\s*url\(#da-rough\)/
        );
        expect(css).not.toMatch(/\[data-quality="high"\]\s+\.da-card::before\s*\{[^}]*filter:/);
        const cardRule = css.match(/\.da-card::before\s*\{([^}]*)\}/)?.[1] ?? "";
        expect(cardRule).not.toMatch(/filter:/);
    });

    it("les filtres sont coupés en qualité basse (PiP au-dessus du jeu)", () => {
        expect(css).toMatch(/\[data-quality="low"\]\s+\.da-grain::after\s*\{\s*display:\s*none/);
        expect(css).toMatch(/\[data-quality="low"\]\s+\.da-btn::before/);
    });

    it("le grain n'existe qu'une fois, en pseudo-élément de surface", () => {
        expect(css.match(/mix-blend-mode:\s*overlay/g)?.length).toBe(1);
    });

    it("les filtres référencés par le CSS sont exactement ceux du composant", () => {
        const used = new Set([...css.matchAll(/url\(#(da-[a-z]+)\)/g)].map((m) => m[1]));
        expect([...used].sort()).toEqual(["da-brush", "da-rough"]);

        const filters = readFileSync(FILTERS, "utf8");
        for (const id of used) {
            expect(filters).toContain(`id="${id}"`);
        }
    });
});

describe("DA Gouache Wakfu — rayons (règle « ≤ 12 px »)", () => {
    it("les deux seules exceptions sont justifiées sur place", () => {
        const radii = [...css.matchAll(/border-radius:\s*([^;]+);/g)].map((m) => m[1].trim());
        const tooBig = radii.filter((value) => {
            const px = value.match(/(\d+(?:\.\d+)?)px/g) ?? [];
            return px.some((n) => parseFloat(n) > 12);
        });
        // Fenêtre 14 px (bord de fenêtre) et coin de carte 14 px (asymétrie
        // 4/14) : deux signatures de la DA, chacune commentée dans le CSS.
        expect(tooBig.sort()).toEqual(["14px", "4px 14px 4px 14px"]);
        expect(css).toMatch(/border-radius:\s*14px;\s*\/\* exception mesurée/);
        expect(css).toMatch(/border-radius:\s*4px 14px 4px 14px;\s*\/\* exception mesurée/);
    });

    it("la modale de réglages mini-jeux reste tokenée, sans flou/dégradé, rayons ≤ 12 px", () => {
        const start = css.indexOf("Modale de réglages Sigil-Bomb");
        const end = css.indexOf(".da-minijeux-tutor-grid", start);
        expect(start).toBeGreaterThan(-1);
        expect(end).toBeGreaterThan(start);
        const block = css.slice(start, end);
        expect(block).toContain("var(--da-");
        expect(block).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
        expect(block).not.toMatch(/gradient\(|backdrop-filter|blur\(/);
        const radii = [...block.matchAll(/border-radius:\s*([^;]+);/g)].map((m) => m[1].trim());
        const tooBig = radii.filter((value) =>
            (value.match(/(\d+(?:\.\d+)?)px/g) ?? []).some((n) => parseFloat(n) > 12),
        );
        expect(tooBig).toEqual([]);
    });
});

describe("DA Gouache Wakfu — harnais", () => {
    it("le skill existe, avec un frontmatter valide et son nom de dossier", () => {
        expect(existsSync(SKILL)).toBe(true);
        const body = readFileSync(SKILL, "utf8");
        expect(body).toMatch(/^---\r?\nname: sigilos-da-wakfu\r?\n/);
        expect(body).toMatch(/description: .{40,}/);
        // La règle demandée par le mainteneur : habillage, jamais déplacement.
        expect(body).toMatch(/Habillage seul/);
    });
});

describe("DA Gouache Wakfu — compteurs de filtre", () => {
    // Règle pure `countRushQuests` : une seule passe, une seule vérité.
    // Une quête terminée n'est JAMAIS comptée « verrouillée », même si l'entrée
    // est incohérente (même règle que `matchesRushQuestFilter`).
    it("compte chaque état une fois et le total à part", () => {
        const counts = countRushQuests([
            { isDone: true, isLocked: false },
            { isDone: true, isLocked: true },
            { isDone: false, isLocked: true },
            { isDone: false, isLocked: false },
            { isDone: false, isLocked: false },
        ]);
        expect(counts).toEqual({ all: 5, done: 2, locked: 1, active: 2 });
    });

    it("un filtre « Faites » ne rend que les quêtes terminées", () => {
        expect(matchesRushQuestFilter({ isDone: true, isLocked: false }, "done")).toBe(true);
        expect(matchesRushQuestFilter({ isDone: false, isLocked: false }, "done")).toBe(false);
        expect(matchesRushQuestFilter({ isDone: false, isLocked: true }, "done")).toBe(false);
    });
});

describe("DA Gouache Wakfu — dock (E1e)", () => {
    it("le compteur du dock est un mini-écriteau 40 × 28", () => {
        const mini = css.match(/\.da-plank\[data-size="mini"\]\s*\{([^}]*)\}/)?.[1] ?? "";
        expect(mini, "variante absente").not.toBe("");
        expect(mini).toMatch(/width:\s*40px/);
        expect(mini).toMatch(/height:\s*28px/);
    });

    it("le titre du dock a deux lignes garanties, jamais une lettre par ligne", () => {
        const label = css.match(/\.da-dock \.da-dock-label\s*\{([^}]*)\}/)?.[1] ?? "";
        expect(label, "règle absente").not.toBe("");
        // Jamais de coupe au milieu d'un mot (c'était « D / O / F / U / S … »).
        expect(label).toMatch(/overflow-wrap:\s*normal/);
        expect(label).toMatch(/hyphens:\s*none/);
        expect(label).not.toMatch(/break-word/);
        // Deux lignes minimum garanties en PiP étroite, et le nom complet en infobulle.
        expect(label).toMatch(/-webkit-line-clamp:\s*2/);
        expect(readFileSync(DOCK, "utf8")).toMatch(/title=\{activeMs\?\.title/);
        // La taille reste celle de la maquette : 13 px condensé.
        expect(label).toMatch(/font:\s*700 13px/);
    });

    it("la case « tout le chapitre » est le nœud de la liste, pas un carré nu", () => {
        expect(readFileSync(DOCK, "utf8")).toMatch(
            /<span className="da-node" data-state=\{msDone \? "done" : "todo"\}/
        );
        expect(css).toMatch(/\.da-dock \.da-node\[data-state="done"\]::before/);
    });

    it("le filet de carte est teinté par le bloc, jamais un gris uniforme", () => {
        const card = css.match(/\.da-card::before\s*\{([^}]*)\}/)?.[1] ?? "";
        expect(card, "règle absente").not.toBe("");
        expect(card).toMatch(/border:\s*1\.6px solid var\(--da-acc2\)/);
        expect(card).not.toMatch(/var\(--da-ln\)/);
        // Même teinte sur le nœud « à faire maintenant ».
        const next = css.match(/\.da-row\[data-state="next"\] \.da-node::before\s*\{([^}]*)\}/)?.[1] ?? "";
        expect(next).toMatch(/border-color:\s*var\(--da-acc2\)/);
    });

    it("la description du bloc est rendue sous la bannière", () => {
        const shell = readFileSync(SHELL, "utf8");
        expect(shell).toMatch(/className="da-blockdesc"/);
        expect(shell).toMatch(/<RushRichText text=\{currentMs\.description\}/);
        expect(css).toMatch(/\.da-blockdesc\s*\{/);
    });

    it("le palier `wide` fait 276 px (plafonné à 30 vh) et ne porte plus de frise de stade", () => {
        // 276 px est la valeur de la maquette ; `30vh` l'empêche de manger un écran
        // court (PiP de 870 px : 276 px de hero, c'était un tiers de la fenêtre).
        expect(css).toMatch(/\.da-hero\[data-density="wide"\]\s*\{\s*min-height:\s*min\(276px,\s*30vh\)/);
        // F8 (08/11/2026) : la frise est RETIRÉE — le pourcentage et la jauge disaient
        // déjà la même chose, et son palier 0 s'appelait « Graine ». La garde s'inverse
        // plutôt que de disparaître : plus de `.da-stage`, plus de règle de stade.
        expect(css).not.toMatch(/\.da-stage\s*\{/);
        expect(css).not.toMatch(/\.da-pips\s*\{/);
        const header = readFileSync(HEADER, "utf8");
        expect(header).not.toMatch(/dofusStage|RUSH_DOFUS_STAGE/);
        // L'hôte délègue le palier à la règle pure : étroit prioritaire, `wide` dès 820 px.
        expect(readFileSync(SHELL, "utf8")).toContain("resolveOverlayLayout(w, h)");
        expect(readFileSync("src/lib/rush-overlay-layout.ts", "utf8")).toMatch(/OVERLAY_WIDE_HEIGHT\s*=\s*820/);
    });

    it("le nœud du dock ne s'étire pas (plus de vide avant le titre)", () => {
        // Mesure du 05/11/2026 : `.da-dock button { flex: 1 }` s'appliquait aussi au
        // bouton du nœud → ~200 px de vide entre le nœud et « DOFUS ÉMERAUDE ».
        expect(css).toMatch(/\.da-dock button\.da-node-btn\s*\{\s*flex:\s*none/);
        expect(readFileSync(DOCK, "utf8")).toMatch(/"da-node-btn shrink-0/);
    });

    it("le bouton Réinitialiser ne s'étire pas (retour user du 24/11/2026)", () => {
        // `.da-dock button { flex: 1 }` s'appliquait aussi à l'icône de 28 px :
        // elle poussait le titre au milieu et laissait un grand vide à droite.
        expect(css).toMatch(/\.da-dock button\.da-dock-reset\s*\{\s*flex:\s*none/);
        expect(readFileSync(DOCK, "utf8")).toMatch(/da-dock-reset/);
    });

    it("les ressources du bouton sont celles du BLOC, pas les 482 du guide", () => {
        const shell = readFileSync(SHELL, "utf8");
        expect(shell).toMatch(/aggregateRushResources\(\[currentMs\]\)/);
        expect(shell).toMatch(/total=\{chapterResources\.length\}/);
        expect(shell).toMatch(/allResources=\{chapterResources\}/);
    });

    it("les blocs CONSEIL de l'overlay sont des dépliables (pas des encadrés)", () => {
        const banner = readFileSync("src/components/dofus-quests/rush/RushInfoBanner.tsx", "utf8");
        expect(banner).toMatch(/collapsible = false/);
        expect(banner).toMatch(/<details/);
        // Seul l'overlay le demande : dashboard et guide public gardent l'encart.
        expect(readFileSync(SHELL, "utf8")).toMatch(/accentColor=\{ms\.accentColor\}\s+className="my-3"\s+collapsible/s);
    });

    it("le fil de sève est monté et sa longueur est MESURÉE", () => {
        const shell = readFileSync(SHELL, "utf8");
        const hook = readFileSync("src/components/da/use-da-rail.ts", "utf8");
        // E2 (05/11/2026) : la mesure a quitté le shell pour la règle PARTAGÉE
        // `useDaRail` — overlay ET guide plein écran l'appellent, ce n'est pas une copie.
        expect(shell).toMatch(/className="da-rail" ref=\{railRef\}/);
        expect(shell).toMatch(/useDaRail\(/);
        // La longueur n'est pas devinée : elle est posée en style, sur la première
        // quête ni validée ni verrouillée (+ 26 px, règle `growRails()`), et son
        // arithmétique est la règle PARTAGÉE (`src/lib/da-rail-geometrie.ts`).
        expect(hook).toMatch(/setProperty\("--da-grow"/);
        expect(hook).toMatch(/\[data-state="next"\]/);
        expect(hook).toMatch(/daRailGrow\(/);
        // E2 avait livré une mesure par `offsetTop` : sur le guide public chaque quête
        // est enveloppée dans son propre `div.relative`, donc `offsetTop` valait 12 pour
        // les 18 lignes et le fil restait figé à 18 px (mesure du 05/11/2026).
        // ⚠️ On juge le CODE, pas les commentaires : la cause racine est documentée sur
        // place, elle a le droit de citer `offsetTop`.
        const hookCode = hook
            .replace(/\/\*[\s\S]*?\*\//g, "")
            .replace(/(^|[^:])\/\/[^\n]*/g, "$1");
        expect(hookCode).not.toMatch(/offsetTop/);
        expect(hookCode).toMatch(/getBoundingClientRect/);
        expect(css).toMatch(/height:\s*var\(--da-grow/);
        // Le fil passe DERRIÈRE tout le contenu du rail (cause racine du 22/12/2026 :
        // `::after` est peint après les lignes et traversait cartes et conseils).
        const railRule = css.match(/\.da-rail::before,\s*\.da-rail::after\s*\{([^}]*)\}/)?.[1] ?? "";
        expect(railRule).toMatch(/z-index:\s*-1/);
        const railHostRule = css.match(/\.da-rail\s*\{([^}]*)\}/)?.[1] ?? "";
        expect(railHostRule).toMatch(/isolation:\s*isolate/);
        // Le guide monte le même rail, une fois par liste de quêtes.
        expect(readFileSync("src/components/da/da-rail.tsx", "utf8")).toMatch(/useDaRail\(/);
    });

    it("le thème n'est plus passé en prop : `data-theme` + un contexte pour les portails", () => {
        // Zéro `isLightMode` dans TOUT `src` : la vérité vit sur la racine.
        // Depuis le 18/11/2026, l'overlay est sombre uniquement : `data-theme` est
        // posé en dur et plus aucun état clair n'est synchronisé.
        expect(readFileSync(SHELL, "utf8")).toMatch(/data-theme="dark"/);
        expect(readFileSync(SHELL, "utf8")).not.toMatch(/lightMode/);
        expect(readFileSync(SHELL, "utf8")).toMatch(/<DaThemeProvider value=\{daThemeValue\}>/);
        for (const path of [SHELL, HEADER, DOCK, "src/components/da/da-theme.tsx"]) {
            expect(readFileSync(path, "utf8"), path).not.toMatch(/isLightMode/);
        }
    });

    it("le titre du dock passe à la ligne aux ESPACES, jamais lettre par lettre", () => {
        // Mesure du 05/11/2026 : `overflow-wrap: break-word` + une PiP de 250 px
        // empilait « D / O / F / U / S … » sur quatorze lignes.
        const label = css.match(/\.da-dock \.da-dock-label\s*\{([^}]*)\}/)?.[1] ?? "";
        expect(label).toMatch(/overflow-wrap:\s*normal/);
        expect(label).toMatch(/hyphens:\s*none/);
        expect(label).not.toMatch(/break-word/);
        // Et le dock ne porte plus l'icône Dofus : elle vit dans l'en-tête et le bandeau.
        expect(readFileSync(DOCK, "utf8")).not.toMatch(/dofus\.imageUrl/);
    });

    it("la frise de stade a quitté le palier `wide` (F8), le gabarit reste", () => {
        // F8 (08/11/2026) : la frise était la SEULE chose réservée à `wide`. Elle part —
        // le verrou s'inverse au lieu de disparaître ; le gabarit, lui, ne bouge pas.
        expect(readFileSync(HEADER, "utf8")).not.toMatch(/\{level === "wide" && \(/);
        // Le hero `normal` reprend un gabarit court : 112 px au lieu de 132.
        expect(css).toMatch(/\.da-hero\[data-density="normal"\]\s*\{\s*min-height:\s*112px/);
    });

    it("le bandeau du bloc est retiré : le dock et la jauge portent déjà l'information", () => {
        // F9 (08/11/2026) — le bandeau redisait le titre du chapitre (dock) et son
        // avancement (dock + jauge). Il part ; la **description** reste, seule à dire
        // ce que le chapitre regroupe (verrou ci-dessus).
        expect(css).not.toMatch(/\.da-banner\s*\{/);
        expect(css).not.toMatch(/\.da-banner-art\s*\{/);
        const shell = readFileSync(SHELL, "utf8");
        expect(shell).not.toMatch(/da-banner/);
        expect(shell).toMatch(/className="da-blockdesc"/);
    });

    it("les conseils dépliables sont des LISTES À PUCES (maquette)", () => {
        // `RushTipLines` est la brique unique des conseils (overlay + dashboard) :
        // elle découpe sur les `·` et rend un `<li>` par conseil.
        expect(readFileSync("src/components/dofus-quests/rush/RushInfoBanner.tsx", "utf8")).toMatch(
            /<RushTipLines text=\{bodyText\} viewer=\{viewer\} \/>/
        );
        expect(
            readFileSync("src/components/dofus-quests/rush/RushInfoSequenceBanner.tsx", "utf8")
        ).toMatch(/<RushTipLines text=\{text\} viewer=\{viewer\} \/>/);
        // La puce de la DA remplace la pastille ronde de la brique.
        expect(css).toMatch(/\.da-conseil-body li > span\[aria-hidden="true"\]:first-child\s*\{\s*display:\s*none/);
    });

    it("« Terminer : X » ne s'affiche que si X manque vraiment", () => {
        const shell = readFileSync(SHELL, "utf8");
        // Mesure du 05/11/2026 : `getSeqGate` rendait TOUS les prérequis, la carte
        // affichait donc la quête précédente comme à faire même une fois validée.
        expect(shell).toMatch(/prereqs: refs\.filter\(\(r\) => !gateAllCompleted\.has\(r\.seqId\)\)/);
    });

    it("le compteur du dock ne glisse pas quand le titre passe sur deux lignes", () => {
        // Mesure du 05/11/2026 : le compteur suivait le texte et se retrouvait au
        // milieu de la barre dès que le titre prenait deux lignes (PiP étroite).
        expect(css).toMatch(/\.da-dock \.da-dock-trail\s*\{[^}]*margin-left:\s*auto/);
        expect(readFileSync(DOCK, "utf8")).toMatch(/<span className="da-dock-trail">/);
    });

    it("les toasts de l'overlay suivent la DA (ni fond en dur, ni flou, ni ombre)", () => {
        const src = readFileSync("src/components/rush/overlay-toast.tsx", "utf8");
        expect(src).not.toMatch(/backdrop-blur/);
        expect(src).not.toMatch(/#030712/);
        expect(src).not.toMatch(/shadow-2xl/);
        expect(src).toMatch(/className: "da-toast"/);
        expect(src).toMatch(/className="da-toaster"/);
        // La matière est dans la feuille de la DA, et le Toaster est monté SOUS la portée.
        // Sonner injecte sa propre feuille à l'exécution (0,2,0) : on cible le
        // conteneur pour passer devant, sinon le toast reste noir.
        expect(css).toMatch(/\[data-sonner-toaster\]\.da-toaster \[data-sonner-toast\]\s*\{/);
        expect(readFileSync(SHELL, "utf8")).toMatch(/<OverlayToaster \/>/);
    });
});

/**
 * Guide plein écran — la coque et ses deux colonnes collantes.
 *
 * Mesure du 05/11/2026 (capture 1440 px) : le sommaire de gauche et la colonne du
 * module décrochaient au scroll. Cause unique : la coque empruntait la classe
 * `.da-window`, dont `overflow: hidden` (elle sert la PiP) **annule tout
 * `position: sticky`** à l'intérieur. Une page qui défile ne porte pas une fenêtre.
 */
describe("DA Gouache Wakfu — coque du guide plein écran", () => {
    const GUIDE_SHELL = "src/app/guides/rush-sylvestre/_components/PublicRushGuideClient.tsx";

    it("la coque du guide n'emprunte pas `.da-window` (son `overflow: hidden` tue le sticky)", () => {
        const src = readFileSync(GUIDE_SHELL, "utf8");
        expect(src).toMatch(/className="rush-guide da-grain da-guide"/);
        expect(src).not.toMatch(/rush-guide da-window/);
        // `.da-window` garde bien son overflow : c'est la PiP, pas la page.
        expect(css).toMatch(/\.da-window\s*\{[^}]*overflow:\s*hidden/);
    });

    it("la coque porte elle-même le fond de la DA (elle ne l'emprunte plus à la fenêtre)", () => {
        const guideRule = css.match(/^\.da-guide\s*\{([^}]*)\}/m)?.[1] ?? "";
        expect(guideRule).toMatch(/background:\s*var\(--da-bg\)/);
    });

    it("le sommaire ET la colonne du module sont collants au-delà de 900 / 1 280 px", () => {
        const navRule = [...css.matchAll(/\.da-guide-nav\s*\{([^}]*)\}/g)].map((m) => m[1]).join(";");
        expect(navRule).toMatch(/position:\s*sticky/);
        const asideRule = [...css.matchAll(/\.da-guide-aside\s*\{([^}]*)\}/g)].map((m) => m[1]).join(";");
        expect(asideRule).toMatch(/position:\s*sticky/);
    });
});

/**
 * Guide interne (E3) — la même coque, les mêmes composants.
 *
 * Demande user (verbatim, 05/11/2026) : « visuellement les guides internes externe et
 * les overlay public / interne doivent etre identique coté DA techno etc, sauf toutes
 * les brique interne à la guilde ». Le socle visuel est donc IDENTIQUE ; seules les
 * briques de guilde (présence, actions serveur, synchronisation) restent. Aucune
 * variante « interne » du visuel n'est admise.
 */
describe("DA Gouache Wakfu — le guide interne monte la même coque (E3)", () => {
    const MEMBER = "src/app/dashboard/[guildId]/quetes-dofus/guide/[slug]/RushTimelineClient.tsx";

    it("la coque porte la portée de la DA et la règle de bloc partagée", () => {
        const src = readFileSync(MEMBER, "utf8");
        expect(src).toMatch(/data-da="wakfu"/);
        expect(src).toMatch(/data-theme="dark"/);
        expect(src).toMatch(/data-block=\{daTheme\.block\}/);
        expect(src).toMatch(/data-quality="high"/);
        expect(src).toMatch(/className="rush-guide da-grain/);
        // La règle de thème est celle des trois surfaces, pas une copie locale.
        expect(src).toMatch(/resolveRushDaTheme\(/);
    });

    it("le sommaire est celui du guide public, à gauche, et le rail ne le répète pas", () => {
        const src = readFileSync(MEMBER, "utf8");
        expect(src).toMatch(
            /import \{ RushChapterNav \} from "@\/components\/dofus-quests\/rush\/RushChapterNav"/
        );
        expect(src).toMatch(/<RushChapterNav/);
        // Sans cette garde, les chapitres s'affichent deux fois (piège payé en E2).
        expect(src).toMatch(/hideChapters/);
    });

    it("la navigation flottante (portail hors arbre) reçoit la portée, accent compris", () => {
        // Depuis le 05/11/2026 la portée n'est plus recopiée à la main : elle vient
        // de `daScopeProps` (`src/lib/da-scope.ts`), qui porte aussi l'accent libre
        // du bloc `custom`. `.da-portal` rétablit la passerelle de jetons sur le
        // nœud porté dans `document.body` (globals.css).
        const src = readFileSync(MEMBER, "utf8");
        expect(src).toMatch(/<div \{\.\.\.daScope\} className="da-portal fixed right-4/);
        expect(src).toMatch(/const daScope = daScopeProps\(daThemeValue\)/);
    });

    it("les cartes de quête prennent l'anatomie de l'overlay (nœud hors carte)", () => {
        const src = readFileSync(MEMBER, "utf8");
        // La ligne est un `da-row[data-state]` et le NŒUD est le bouton de coche.
        expect(src).toMatch(/data-seq-id=\{seq\.id\}[\s\S]{0,200}data-state=\{daState\}/);
        expect(src).toMatch(/className="da-node cursor-pointer"/);
        expect(src).toMatch(/className=\{`da-card group/);
        // Une carte verrouillée reste une ligne de la liste, avec son nœud inerte.
        expect(src).toMatch(/data-state="locked"[^>]*className="da-row/);
        // Un fil de sève par liste (les panneaux de bloc sont opaques).
        expect(src).toMatch(/<DaRail>/);
    });
});


/**
 * Modales du Rush (E3c) — le dernier étage de l'habillage.
 *
 * Mesure du 05/11/2026 : douze modales du module Rush vivaient encore hors de la
 * portée. Radix (et trois portails maison) les montent dans `document.body` :
 * ni `data-da`, ni `.rush-guide`, donc les jetons produit (153 occurrences
 * mesurées). La correction ne recopie pas la portée dans douze fichiers : une
 * règle pure (`daScopeProps`, `src/lib/da-scope.ts`), une classe de passerelle
 * (`.da-portal`) et une matière (`.da-modal`).
 */
describe("DA Gouache Wakfu — les modales du Rush passent à la DA (E3c)", () => {
    const GUIDE = "src/app/dashboard/[guildId]/quetes-dofus/guide/[slug]/RushTimelineClient.tsx";
    const MODALS = [
        "src/components/dofus-quests/rush/GuildAlignmentModal.tsx",
        "src/components/dofus-quests/rush/RushDofusDetailModal.tsx",
        "src/components/dofus-quests/OcreProgressModal.tsx",
        "src/components/dofus-quests/rush/RushPenseBeteModal.tsx",
        "src/components/dofus-quests/AlignmentModal.tsx",
        "src/components/dofus-quests/ResetConfirmModal.tsx",
        "src/components/dofus-quests/RushOnboardingWizardModal.tsx",
        "src/app/overlay/guide/[guildId]/[slug]/components/RushOverlayQuestDetailModal.tsx",
    ];

    it("la passerelle `.da-portal` remappe les jetons produit sur le nœud portailé", () => {
        const globals = readFileSync("src/app/globals.css", "utf8");
        expect(globals).toMatch(/\[data-da="wakfu"\]\.da-portal\s*\{/);
        expect(globals).toMatch(
          /\[data-da="wakfu"\]\.da-portal\[data-theme="light"\]\s*(?:,|\{)/,
        );
    });

    it("le mode clair suit `html.light` (guide, overlay, portails)", () => {
        // Aucun état React : la classe next-themes sur <html> suffit à basculer les jetons,
        // y compris dans la PiP (la classe est copiée dans son document).
        expect(css).toMatch(/html\.light \[data-da="wakfu"\]\s*(?:,|\{)/);
        expect(css).toMatch(/html\.light \[data-da="wakfu"\]\[data-block="emeraude"\]/);
        const globals = readFileSync("src/app/globals.css", "utf8");
        expect(globals).toMatch(/html\.light \[data-da="wakfu"\]\.rush-guide/);
        expect(globals).toMatch(/html\.light \[data-da="wakfu"\]\.rush-overlay/);
        expect(globals).toMatch(/html\.light \[data-da="wakfu"\]\.da-portal/);
    });

    it("la matière de la modale reste sous 12 px, sans ombre molle ni filtre", () => {
        const rule = css.match(/^\.da-modal\s*\{([^}]*)\}/m)?.[1] ?? "";
        expect(rule, "règle absente").not.toBe("");
        expect(rule).toMatch(/border-radius:\s*12px/);
        expect(rule).not.toMatch(/filter:/);
        expect(rule).not.toMatch(/backdrop/);
        // Voile : la DA refuse le flou d'arrière-plan (une passe pleine page).
        const scrim = css.match(/\.da-modal-scrim\s*\{([^}]*)\}/)?.[1] ?? "";
        expect(scrim).toMatch(/backdrop-filter:\s*none/);
    });

    it("les huit modales de composant portent la portée ET la matière", () => {
        for (const path of MODALS) {
            const src = readFileSync(path, "utf8");
            expect(src, path).toMatch(/da-modal da-portal/);
            expect(src, path).toMatch(/\.\.\.daScope/);
            expect(src, path).toMatch(/daScopeProps\(useDaTheme\(\)\)/);
        }
    });

    it("la timeline porte la portée sur ses quatre modales Radix + la modale Reprendre partagée", () => {
        const src = readFileSync(GUIDE, "utf8");
        expect((src.match(/da-modal da-portal/g) ?? []).length).toBe(4);
        expect(src).toMatch(/<DaThemeProvider value=\{daThemeValue\}>/);
        const resume = readFileSync("src/components/dofus-quests/rush/RushResumeModal.tsx", "utf8");
        expect(resume).toMatch(/da-modal da-portal/);
        expect(resume).toMatch(/\.\.\.daScope/);
        expect(resume).toMatch(/daScopeProps\(useDaTheme\(\)\)/);
    });

    it("le pense-bête ne garde aucune couleur en dur (c'était la seule)", () => {
        // ⚠️ Le verrou lit le source BRUT : la prose de la cause racine cite
        // elle-même `bg-zinc-950` / `#e6b96b`. On retire les commentaires avant
        // l'assertion négative (piège payé deux fois dans ce module).
        const src = readFileSync(MODALS[3], "utf8")
            .replace(/\/\*[\s\S]*?\*\//g, "")
            .replace(/(^|[^:])\/\/[^\n]*/g, "$1");
        expect(src).not.toMatch(/bg-zinc|text-zinc|border-zinc|rounded-3xl|#e6b96b|amber-500/);
    });

    it("hors fournisseur, la portée reste vide (aucun écran repeint par accident)", () => {
        // `OcreProgressModal` est montée aussi par le module Quêtes Dofus : sans
        // cette garantie, elle serait peinte en DA là où rien n'a été migré.
        expect(readFileSync("src/components/da/da-theme.tsx", "utf8")).toMatch(
            /createContext<DaThemeValue \| null>\(null\)/
        );
    });
});


/**
 * E3d — le reste des guides.
 *
 * Mesure du 05/11/2026 : le brief annonçait « 80 occurrences de tokens produit »
 * dans le guide interne. La mesure réelle dit autre chose — et il faut le dire :
 * ces chaînes SONT bridgées par `[data-da].rush-guide` (globals.css), donc elles
 * peignent déjà `--da-*` (0 rayon > 12 px, 0 ombre, 0 `backdrop-blur`, 0
 * `font-black`, 0 couleur dure `zinc`/`emerald`/`indigo` sur les deux guides).
 * Les réécrire n'aurait rien changé au rendu et aurait cassé des verrous pour rien.
 *
 * Ce qui restait vraiment hors DA, et que ce bloc verrouille :
 *   · `--font-cinzel` sur deux titres du guide interne et la célébration de bloc
 *     (la DA a tranché pour Barlow Condensed dès E1b) ;
 *   · six italiques décoratifs — le déslop les proscrit.
 */
describe("DA Gouache Wakfu — le reste des guides (E3d)", () => {
    const GUIDE = "src/app/dashboard/[guildId]/quetes-dofus/guide/[slug]/RushTimelineClient.tsx";
    const PUBLIC = "src/app/guides/rush-sylvestre/_components/PublicRushGuideClient.tsx";
    const CELEBRATION = "src/components/dofus-quests/rush/MilestoneCelebration.tsx";
    const OVERLAY_LAYOUT = "src/app/overlay/layout.tsx";

    /** Le code seul : la prose cite les anciens jetons pour expliquer le lot. */
    const code = (path: string) =>
        readFileSync(path, "utf8")
            .replace(/\/\*[\s\S]*?\*\//g, "")
            .replace(/(^|[^:])\/\/[^\n]*/g, "$1");

    it("la fonte Cinzel a quitté le module Rush (la DA a tranché pour Barlow)", () => {
        for (const path of [GUIDE, PUBLIC, CELEBRATION, OVERLAY_LAYOUT]) {
            expect(code(path), path).not.toMatch(/cinzel/i);
        }
        // Les deux titres qui la portaient prennent la fonte de titre de la DA.
        expect(code(GUIDE)).toMatch(/family-name:var\(--da-font-title\)/);
        expect(code(CELEBRATION)).toMatch(/className="da-title text-sm"/);
    });

    it("plus d'italique décoratif dans les deux guides (déslop)", () => {
        for (const path of [GUIDE, PUBLIC]) {
            expect(code(path), path).not.toMatch(/\bitalic\b/);
        }
    });
});

/**
 * Retouches UI/UX du 19/11/2026 — huit règles d'habillage (DA Wakfu).
 *
 * Elles ne changent aucun libellé, aucun bouton, aucune logique : elles
 * rendent lisibles l'étape active, la quête verrouillée, la copie d'une
 * coordonnée, les petites PiP, l'ambiance du guide et le conseil ouvert.
 * Le filtre `#da-rough` reste interdit sur la liste : il est réservé aux
 * deux cartes focales en haute qualité.
 */
describe("DA Gouache Wakfu — retouches UI/UX 19/11/2026", () => {
    const OVERLAY = "src/app/overlay/guide/[guildId]/[slug]/GuideOverlayClient.tsx";
    const PUBLIC = "src/app/guides/rush-sylvestre/_components/PublicRushGuideClient.tsx";
    const CHIP = "src/components/dofus-quests/rush/RushCoordinateChip.tsx";
    const SUCCESS_CHIP = "src/components/dofus-quests/rush/SuccessChip.tsx";
    const OVERLAY_ITEM = "src/app/overlay/guide/[guildId]/[slug]/components/RushOverlayQuestListItem.tsx";
    const DASHBOARD = "src/app/dashboard/[guildId]/quetes-dofus/guide/[slug]/RushTimelineClient.tsx";

    it("la PiP et le guide public portent leur surface (`pip` / `page`)", () => {
        expect(readFileSync(OVERLAY, "utf8")).toMatch(/data-host="pip"/);
        expect(readFileSync(PUBLIC, "utf8")).toMatch(/data-host="page"/);
    });

    it("l'étape active porte un bord gauche franc", () => {
        const rule =
            css.match(/\.da-row\[data-state="next"\] \.da-card::before\s*\{([^}]*)\}/)?.[1] ?? "";
        expect(rule).toMatch(/border-left:\s*3\.5px solid var\(--da-acc\)/);
    });

    it("le titre d'une quête verrouillée passe au texte secondaire", () => {
        expect(css).toMatch(
            /\.da-row\[data-state="locked"\] \.da-card h3,[\s\S]*?\.da-row\[data-state="locked"\] \.da-qtitle\s*\{[^}]*color:\s*var\(--da-muted\)/
        );
    });

    it("la copie d'une coordonnée se voit 900 ms", () => {
        expect(css).toMatch(
            /\.da-coord\[data-copied="true"\]\s*\{[^}]*border-color:\s*var\(--da-ok\)/
        );
        expect(css).toMatch(
            /\.da-coord\[data-copied="true"\]\s*\{[^}]*background:\s*var\(--da-ok-soft\)/
        );
        expect(css).toMatch(
            /\.da-coord\[data-copied="true"\]\s*\{[^}]*color:\s*var\(--da-ok\)/
        );
        const chip = readFileSync(CHIP, "utf8");
        expect(chip).toMatch(/data-copied=\{copied \? "true" : undefined\}/);
        expect(chip).toMatch(/setTimeout\(\(\) => setCopied\(false\), 900\)/);
    });

    it("les petites PiP masquent la description et serrent la carte", () => {
        expect(css).toMatch(
            /@media \(max-height: 580px\)\s*\{[\s\S]*?\.da-window\[data-host="pip"\] \.da-blockdesc\s*\{\s*display:\s*none/
        );
        expect(css).toMatch(
            /\.da-window\[data-host="pip"\] \.da-card\s*\{\s*padding:\s*\.6rem \.75rem/
        );
    });

    it("le guide public porte le dégradé d'ambiance et respire à partir de 1024 px", () => {
        expect(css).toMatch(/\.da-guide\[data-host="page"\]\s*\{[^}]*linear-gradient\(/);
        expect(css).toMatch(
            /@media \(min-width: 1024px\)\s*\{[\s\S]*?\.da-guide \.da-row\s*\{[^}]*gap:\s*1\.1rem/
        );
    });

    it("le conseil ouvert a un fond léger et un rayon ≤ 12 px", () => {
        expect(css).toMatch(
            /details\.da-conseil\[open\] \.da-conseil-body\s*\{[^}]*border-radius:\s*6px/
        );
    });

    it("la carte verrouillée garde un fond discret, sans boîte", () => {
        expect(css).toMatch(
            /\.da-row\[data-state="locked"\] \.da-card::before\s*\{[^}]*background:\s*color-mix\(in srgb, var\(--da-field\) 70%, var\(--da-card\)\)/
        );
    });

    it("la fiche de succès est portée hors de la carte (fin du z-index et du barré)", () => {
        const src = readFileSync(SUCCESS_CHIP, "utf8");
        expect(src).toContain("createPortal");
        expect(src).toContain("da-portal");
        expect(src).toContain("ownerDocument.body");
        // L'icône de la pastille est normalisée (le trophée générique).
        expect(src).toContain("/assets/icons/icone-succes.png");
        // Le nom complet reste accessible en compact (icône seule).
        expect(src).toContain("Succès : ${successes.map");
    });

    it("l'icône de quête ne double pas le nœud ✓ et une image cassée disparaît", () => {
        const src = readFileSync(OVERLAY_ITEM, "utf8");
        // 24/11/2026 : une seule icône, à gauche, toujours présente (repli quête générique).
        expect(src.match(/\{titleIcon\}/g)?.length).toBe(1);
        expect(src).toContain("onError={() => setTitleIconBroken(true)}");
    });

    it("le dashboard regroupe les pastilles dans le bloc d'actions", () => {
        const src = readFileSync(DASHBOARD, "utf8");
        expect(src).toMatch(
            /<SuccessChip[\s\S]{0,500}?successes=\{getSequenceSuccesses\(seq\)\}[\s\S]{0,500}?quests=\{guideQuests\}[\s\S]{0,500}?compact/
        );
        // 20/11/2026 — la position est sortie dans un wrapper à droite (gap-2),
        // DEVANT le bloc segmenté des pastilles : même anatomie que le public.
        expect(src).toMatch(/ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2/);
        expect(src).toMatch(
            /flex items-center gap-0\.5 rounded-\[4px\] border border-border bg-surface p-0\.5/
        );
    });
});

