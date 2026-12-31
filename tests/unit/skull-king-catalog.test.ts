import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import {
    buildDeck,
    DECK_SIZES,
    getCard,
    SKULL_KING_CARDS,
    SkullKingCatalogError,
    validateCardCatalog,
    type CardDef,
} from "@/lib/games/skull-king/catalog";
import {
    cardsForRound,
    buildRoundSchedule,
    dealRound,
    TOTAL_ROUNDS,
    SkullKingDeckError,
} from "@/lib/games/skull-king/deck";
import {
    createSeededRng,
    normalizeRng,
    pickOne,
    rngFromFn,
    shuffle,
    SkullKingRngError,
} from "@/lib/games/skull-king/rng";

function listSourceFiles(dir: string): string[] {
    const out: string[] = [];
    for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) out.push(...listSourceFiles(full));
        else if (full.endsWith(".ts")) out.push(full);
    }
    return out;
}

describe("Skull King — catalogue exact des 93 cartes", () => {
    it("expose 93 cartes uniques et les identifiants stables attendus", () => {
        expect(SKULL_KING_CARDS).toHaveLength(93);
        const ids = SKULL_KING_CARDS.map((card) => card.id);
        expect(new Set(ids).size).toBe(93);

        for (const suit of ["G", "Y", "B", "K"]) {
            for (let rank = 1; rank <= 14; rank++) {
                expect(ids).toContain(`${suit}${String(rank).padStart(2, "0")}`);
            }
            expect(ids).toContain(`${suit}07X`);
            expect(ids).toContain(`${suit}08X`);
            expect(ids).toContain(`${suit}00_14`);
        }
        for (const id of [
            "P_ROSIE",
            "P_BENDT",
            "P_RASCAL",
            "P_JUANITA",
            "P_HARRY",
            "X_TIGER",
            "X_SKULL_KING",
            "X_MERMAID_1",
            "X_MERMAID_2",
            "X_ESCAPE_1",
            "X_ESCAPE_2",
            "X_ESCAPE_3",
            "X_ESCAPE_4",
            "X_ESCAPE_5",
            "X_KRAKEN",
            "X_WHALE",
            "X_LOOT_1",
            "X_LOOT_2",
            "X_WILD15",
            "P_MARY",
            "X_FIRST_MATE",
            "X_STINGRAY",
            "X_WALK_PLANK",
            "X_DAVY_JONES",
            "X_LAST_VOLLEY",
        ]) {
            expect(ids).toContain(id);
        }
    });

    it("compte exactement 56 couleur + 14 spéciales de base = 70", () => {
        const base = SKULL_KING_CARDS.filter((card) => card.baseDeck === "base");
        expect(base).toHaveLength(70);
        expect(base.filter((card) => card.kind === "number")).toHaveLength(56);
        expect(base.filter((card) => card.kind === "special")).toHaveLength(14);
        expect(base.filter((card) => card.isPirate)).toHaveLength(5);
        expect(base.filter((card) => card.isMermaid)).toHaveLength(2);
        expect(base.filter((card) => card.isEscape)).toHaveLength(5);
        expect(base.filter((card) => card.isSkullKing)).toHaveLength(1);
        expect(base.filter((card) => card.isTigress)).toHaveLength(1);
    });

    it("compte exactement 4 avancées et 19 cartes d'extension", () => {
        const advanced = SKULL_KING_CARDS.filter((card) => card.baseDeck === "advanced");
        expect(advanced.map((card) => card.id).sort()).toEqual(
            ["X_KRAKEN", "X_LOOT_1", "X_LOOT_2", "X_WHALE"].sort(),
        );
        const extension = SKULL_KING_CARDS.filter((card) => card.baseDeck === "extension");
        expect(extension).toHaveLength(19);
        expect(extension.filter((card) => card.isExtraCopy)).toHaveLength(8);
        expect(extension.filter((card) => card.isZeroFourteen)).toHaveLength(4);
        expect(extension.filter((card) => card.isCreature)).toHaveLength(1);
        expect(extension.filter((card) => card.power === "mary")).toHaveLength(1);
        expect(extension.filter((card) => card.copiesPiratePowers)).toHaveLength(1);
    });

    it("renseigne les drapeaux utiles (atout, 0/14, joker, retrait 2 joueurs, pouvoir)", () => {
        expect(getCard("K14").isTrump).toBe(true);
        expect(getCard("G14").isTrump).toBe(false);
        expect(getCard("X_WILD15").isWild15).toBe(true);
        expect(getCard("X_WILD15").kind).toBe("special");
        expect(getCard("G00_14").isZeroFourteen).toBe(true);
        expect(getCard("G00_14").rank).toBe(0);
        expect(getCard("G07X").isExtraCopy).toBe(true);
        expect(getCard("G07").isExtraCopy).toBe(false);
        expect(getCard("X_LAST_VOLLEY").isNeverWinner).toBe(true);
        expect(getCard("X_DAVY_JONES").isNeverWinner).toBe(true);
        expect(getCard("X_WALK_PLANK").isNeverWinner).toBe(true);
        expect(getCard("X_LOOT_1").removedInTwoPlayers).toBe(true);
        expect(getCard("X_WILD15").removedInTwoPlayers).toBe(true);
        expect(getCard("G00_14").removedInTwoPlayers).toBe(true);
        expect(getCard("X_WALK_PLANK").removedInTwoPlayers).toBe(true);
        expect(getCard("P_ROSIE").power).toBe("rosie");
        expect(getCard("P_MARY").power).toBe("mary");
        expect(getCard("P_MARY").isStandardPirate).toBe(true);
        expect(getCard("X_FIRST_MATE").isSecond).toBe(true);
        expect(getCard("X_FIRST_MATE").isStandardPirate).toBe(false);
        for (const card of SKULL_KING_CARDS) {
            expect(card.nameKey).toBe(`games.skullKing.cards.${card.id}`);
            expect(card.nameFr.length).toBeGreaterThan(0);
        }
    });

    it("échoue explicitement sur un id inconnu", () => {
        expect(() => getCard("NOPE")).toThrow(SkullKingCatalogError);
    });
});

describe("Skull King — buildDeck et validation fail-closed", () => {
    it("construit 70 / 74 / 89 / 93 cartes selon les 4 combinaisons avancées × légendaires", () => {
        const base = buildDeck({ includeAdvanced: false, includeExtension: false });
        expect(base).toHaveLength(DECK_SIZES.base);
        expect(new Set(base).size).toBe(70);
        const advanced = buildDeck({ includeAdvanced: true, includeExtension: false });
        expect(advanced).toHaveLength(DECK_SIZES.advanced);
        expect(advanced).toEqual(expect.arrayContaining(base));
        expect(advanced).toEqual(expect.arrayContaining(["X_KRAKEN", "X_WHALE", "X_LOOT_1", "X_LOOT_2"]));
        const extensionOnly = buildDeck({ includeAdvanced: false, includeExtension: true });
        expect(extensionOnly).toHaveLength(DECK_SIZES.extensionOnly);
        expect(new Set(extensionOnly).size).toBe(89);
        expect(extensionOnly).toEqual(expect.arrayContaining(base));
        expect(extensionOnly).toEqual(
            expect.arrayContaining(["P_MARY", "X_FIRST_MATE", "X_DAVY_JONES", "X_LAST_VOLLEY", "X_WILD15"]),
        );
        expect(extensionOnly).not.toContain("X_KRAKEN");
        expect(extensionOnly).not.toContain("X_WHALE");
        const full = buildDeck({ includeAdvanced: true, includeExtension: true });
        expect(full).toHaveLength(DECK_SIZES.extension);
        expect(new Set(full).size).toBe(93);
        expect(full).toEqual(expect.arrayContaining(advanced));
        expect(full).toEqual(expect.arrayContaining(extensionOnly));
        expect(full).toContain("X_LAST_VOLLEY");
    });

    it("accepte l'extension sans les avancées et refuse les configurations invalides", () => {
        expect(buildDeck({ includeAdvanced: false, includeExtension: true })).toHaveLength(89);
        expect(() =>
            buildDeck({ includeAdvanced: "yes" as unknown as boolean, includeExtension: false }),
        ).toThrow(SkullKingCatalogError);
        expect(() =>
            buildDeck({ includeAdvanced: false, includeExtension: false, playerCount: 1 }),
        ).toThrow(SkullKingCatalogError);
        expect(() =>
            buildDeck({ includeAdvanced: false, includeExtension: false, playerCount: 9 }),
        ).toThrow(SkullKingCatalogError);
        expect(() =>
            buildDeck({ includeAdvanced: false, includeExtension: true, playerCount: 9 }),
        ).toThrow(SkullKingCatalogError);
        expect(
            buildDeck({ includeAdvanced: true, includeExtension: true, playerCount: 9 }),
        ).toHaveLength(93);
    });

    it("retire à 2 joueurs Butin, 0/14, 15 joker et Supplice de la planche", () => {
        const base2p = buildDeck({ includeAdvanced: false, includeExtension: false, playerCount: 2 });
        expect(base2p).toHaveLength(70);
        const adv2p = buildDeck({ includeAdvanced: true, includeExtension: false, playerCount: 2 });
        expect(adv2p).toHaveLength(72);
        expect(adv2p).not.toContain("X_LOOT_1");
        expect(adv2p).not.toContain("X_LOOT_2");
        expect(adv2p).toContain("X_KRAKEN");
        const ext2p = buildDeck({ includeAdvanced: true, includeExtension: true, playerCount: 2 });
        expect(ext2p).toHaveLength(85);
        for (const removed of [
            "X_LOOT_1",
            "X_LOOT_2",
            "G00_14",
            "Y00_14",
            "B00_14",
            "K00_14",
            "X_WILD15",
            "X_WALK_PLANK",
        ]) {
            expect(ext2p).not.toContain(removed);
        }
        expect(ext2p).toContain("X_DAVY_JONES");
        expect(ext2p).toContain("X_LAST_VOLLEY");
        const extOnly2p = buildDeck({
            includeAdvanced: false,
            includeExtension: true,
            playerCount: 2,
        });
        expect(extOnly2p).toHaveLength(83);
        expect(extOnly2p).not.toContain("X_LOOT_1");
        expect(extOnly2p).not.toContain("G00_14");
        expect(extOnly2p).not.toContain("X_WILD15");
        expect(extOnly2p).not.toContain("X_WALK_PLANK");
        expect(extOnly2p).toContain("X_DAVY_JONES");
        expect(extOnly2p).not.toContain("X_KRAKEN");
    });

    it("valide le catalogue et rejette doublon, rang/couleur ou quantité invalides", () => {
        const good = SKULL_KING_CARDS.map((card) => ({ ...card }));
        expect(() => validateCardCatalog(good)).not.toThrow();

        expect(() => validateCardCatalog(good.slice(1))).toThrow(SkullKingCatalogError);

        const duplicate = good.map((card) => ({ ...card }));
        duplicate[1] = { ...duplicate[1], id: duplicate[0].id } as CardDef;
        expect(() => validateCardCatalog(duplicate)).toThrow(SkullKingCatalogError);

        const badRank = good.map((card) => ({ ...card }));
        badRank[0] = { ...badRank[0], rank: 15 } as CardDef;
        expect(() => validateCardCatalog(badRank)).toThrow(SkullKingCatalogError);

        const badSuit = good.map((card) => ({ ...card }));
        badSuit[0] = { ...badSuit[0], suit: "Z" as unknown as CardDef["suit"] } as CardDef;
        expect(() => validateCardCatalog(badSuit)).toThrow(SkullKingCatalogError);
    });
});

describe("Skull King — RNG injectable et mélange", () => {
    it("produit une séquence déterministe pour une graine donnée", () => {
        const a = createSeededRng(12345);
        const b = createSeededRng(12345);
        const seqA = Array.from({ length: 20 }, () => a.nextInt(100));
        const seqB = Array.from({ length: 20 }, () => b.nextInt(100));
        expect(seqA).toEqual(seqB);
        expect(seqA.every((value) => Number.isInteger(value) && value >= 0 && value < 100)).toBe(true);
        const c = createSeededRng(54321);
        const seqC = Array.from({ length: 20 }, () => c.nextInt(100));
        expect(seqC).not.toEqual(seqA);
        const textA = createSeededRng("graine-test");
        const textB = createSeededRng("graine-test");
        expect(Array.from({ length: 10 }, () => textA.nextInt(50))).toEqual(
            Array.from({ length: 10 }, () => textB.nextInt(50)),
        );
    });

    it("rejette les bornes et tirages RNG invalides", () => {
        const rng = createSeededRng(7);
        expect(() => rng.nextInt(0)).toThrow(SkullKingRngError);
        expect(() => rng.nextInt(-1)).toThrow(SkullKingRngError);
        expect(() => rng.nextInt(1.5)).toThrow(SkullKingRngError);
        expect(() => normalizeRng(null as unknown as () => number)).toThrow(SkullKingRngError);
        expect(() => normalizeRng({ nextInt: () => 10 }).nextInt(10)).toThrow(SkullKingRngError);
        expect(() => rngFromFn(() => 1).nextInt(10)).toThrow(SkullKingRngError);
        expect(() => rngFromFn(() => 0.5).nextInt(10)).not.toThrow();
        expect(() => pickOne([], rng)).toThrow(SkullKingRngError);
    });

    it("mélange Fisher-Yates sans mutation et déterministe", () => {
        const source = Array.from({ length: 30 }, (_, i) => i);
        const a = shuffle(source, createSeededRng("shuffle"));
        const b = shuffle(source, createSeededRng("shuffle"));
        expect(a).toEqual(b);
        expect(a).not.toEqual(source);
        expect(source).toEqual(Array.from({ length: 30 }, (_, i) => i));
        expect([...a].sort((x, y) => x - y)).toEqual(source);
    });

    it("interdit Math.random et console.log dans src/lib/games/skull-king/**", () => {
        const dir = resolve(process.cwd(), "src/lib/games/skull-king");
        const files = listSourceFiles(dir);
        expect(files.length).toBeGreaterThanOrEqual(9);
        for (const file of files) {
            const text = readFileSync(file, "utf8");
            expect(text, file).not.toMatch(/Math\.random/);
            expect(text, file).not.toMatch(/console\.log/);
        }
    });
});

describe("Skull King — distribution des manches", () => {
    it("applique cartes(r) = min(r, floor(tailleDeck / nbMains)), plafond 8 à 8 joueurs et répétition en départage", () => {
        expect(cardsForRound(1, 70, 3)).toBe(1);
        expect(cardsForRound(10, 70, 3)).toBe(10);
        expect(cardsForRound(7, 70, 7)).toBe(7);
        expect(cardsForRound(10, 70, 7)).toBe(10); // 70 = 7×10
        expect(cardsForRound(8, 70, 8)).toBe(8);
        expect(cardsForRound(9, 70, 8)).toBe(8);
        expect(cardsForRound(10, 70, 8)).toBe(8);
        // Règle officielle : à 8 joueurs, les manches 9-10 restent à 8 cartes même avec 74/89/93 cartes.
        expect(cardsForRound(9, 74, 8)).toBe(8);
        expect(cardsForRound(10, 74, 8)).toBe(8);
        expect(cardsForRound(9, 89, 8)).toBe(8);
        expect(cardsForRound(10, 93, 8)).toBe(8);
        expect(cardsForRound(10, 93, 9)).toBe(10); // 9 joueurs + 93 cartes
        // Manches de départage (r > 10) : même distribution que la manche 10.
        expect(cardsForRound(11, 70, 3)).toBe(10);
        expect(cardsForRound(15, 74, 8)).toBe(8);
        expect(() => cardsForRound(0, 70, 3)).toThrow(SkullKingDeckError);
        expect(() => cardsForRound(1, 2, 3)).toThrow(SkullKingDeckError);
    });

    it("produit un plan de 10 manches cohérent", () => {
        const schedule = buildRoundSchedule(70, 8);
        expect(schedule).toHaveLength(TOTAL_ROUNDS);
        expect(schedule).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 8, 8]);
        expect(buildRoundSchedule(74, 8)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 8, 8]);
        expect(buildRoundSchedule(93, 9)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
        expect(() => buildRoundSchedule(70, 3, 0)).toThrow(SkullKingDeckError);
        expect(() => buildRoundSchedule(70, 3, 11)).toThrow(SkullKingDeckError);
    });

    it("distribue des mains égales, garde la pioche non distribuée et conserve les cartes", () => {
        const deck = buildDeck({ includeAdvanced: true, includeExtension: true });
        const deal = dealRound(deck, 4, 6, createSeededRng("deal-1"));
        expect(deal.cardsPerPlayer).toBe(6);
        expect(deal.hands).toHaveLength(4);
        expect(deal.hands.every((hand) => hand.length === 6)).toBe(true);
        expect(deal.drawPile).toHaveLength(93 - 24);
        const all = [...deal.hands.flat(), ...deal.drawPile];
        expect(all).toHaveLength(93);
        expect(new Set(all).size).toBe(93);
        expect([...all].sort()).toEqual([...deck].sort());
    });

    it("est déterministe à graine égale et varie sinon", () => {
        const deck = buildDeck({ includeAdvanced: false, includeExtension: false });
        const a = dealRound(deck, 3, 5, createSeededRng(99));
        const b = dealRound(deck, 3, 5, createSeededRng(99));
        const c = dealRound(deck, 3, 5, createSeededRng(100));
        expect(a).toEqual(b);
        expect(a.hands).not.toEqual(c.hands);
    });

    it("gère 8 joueurs (manches 9-10 à 8 cartes) et 2 joueurs (3 mains avec fantôme)", () => {
        const deck = buildDeck({ includeAdvanced: false, includeExtension: false });
        const deal8 = dealRound(deck, 8, 10, createSeededRng("8p"));
        expect(deal8.cardsPerPlayer).toBe(8);
        expect(deal8.hands.every((hand) => hand.length === 8)).toBe(true);
        expect(deal8.drawPile).toHaveLength(6);

        const deal2p = dealRound(
            buildDeck({ includeAdvanced: true, includeExtension: true, playerCount: 2 }),
            3,
            10,
            createSeededRng("2p"),
        );
        expect(deal2p.cardsPerPlayer).toBe(10);
        expect(deal2p.hands).toHaveLength(3);
        expect(deal2p.drawPile).toHaveLength(85 - 30);
    });

    it("refuse une pioche avec doublon", () => {
        expect(() => dealRound(["G01", "G01"], 2, 1, createSeededRng(1))).toThrow(SkullKingDeckError);
    });
});
