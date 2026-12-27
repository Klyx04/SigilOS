/**
 * Annuaire de guilde — filtres/tri purs, cartes iso et DA Gouache.
 *
 * Le besoin user du 27/12/2026 : alléger au maximum, des cartes visuellement
 * intéressantes et **iso entre elles même avec des données différentes** (même
 * hauteur, mêmes zones), filtres/tri complets, DA Gouache.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, statSync } from "node:fs";
import {
    matchesDirectorySearch,
    matchesDirectoryStatus,
    normalizeDirectoryText,
    sortDirectoryMembers,
} from "@/lib/directory-filters";

const read = (path: string) => readFileSync(path, "utf8");
const codeOnly = (path: string) =>
    read(path)
        .replace(/(^|[^:])\/\/[^\n]*/g, "$1")
        .replace(/\/\*[\s\S]*?\*\//g, "");

const CARD = "src/components/directory/member-card.tsx";
const DIRECTORY = "src/components/directory/member-directory.tsx";
const PAGE = "src/app/dashboard/[guildId]/members/page.tsx";
const ILLUSTRATION = "public/assets/illustrations/annuaire/entete-annuaire.webp";

const SAMPLE = [
    {
        id: "1",
        pseudoDofus: "Ardamine",
        displayName: "Ardamine",
        classe: "Iop",
        discordNickname: "Ardamine",
        user: { name: "Ardamine", image: null },
        altPseudos: [{ pseudo: "Ardi-Mule", classe: "Eniripsa" }],
        lastActivityAt: "2026-12-27T17:59:00.000Z",
        vacationStart: null,
        vacationEnd: null,
        createdAt: "2026-01-01T00:00:00.000Z",
        isAdmin: true,
        trialValidated: true,
        legendaryCrafts: [],
    },
    {
        id: "2",
        pseudoDofus: "Éliott",
        displayName: "Éliott",
        classe: "Eniripsa",
        discordNickname: "Eliott",
        user: { name: "Éliott", image: null },
        altPseudos: [],
        lastActivityAt: "2026-12-20T10:00:00.000Z",
        vacationStart: "2026-12-26T00:00:00.000Z",
        vacationEnd: "2026-12-30T00:00:00.000Z",
        createdAt: "2026-06-01T00:00:00.000Z",
        isAdmin: false,
        trialValidated: false,
        trialEndsAt: "2027-01-10T00:00:00.000Z",
        legendaryCrafts: [{ id: "l1", name: "Chapeau" }],
        hasLegendaryPet: true,
    },
    {
        id: "3",
        pseudoDofus: "Zoé",
        displayName: "Zoé",
        classe: "Cra",
        discordNickname: "Zozo",
        user: { name: "Zoé", image: null },
        altPseudos: [],
        lastActivityAt: null,
        vacationStart: null,
        vacationEnd: null,
        createdAt: "2026-02-01T00:00:00.000Z",
        isAdmin: false,
        trialValidated: true,
        legendaryCrafts: [],
    },
];

const NOW = new Date("2026-12-27T18:00:00.000Z").getTime();

describe("annuaire — filtres & tri purs", () => {
    it("normalise accents/casse et cherche dans pseudo, alt, classe et Discord", () => {
        expect(normalizeDirectoryText("Éliott")).toBe("eliott");
        expect(matchesDirectorySearch(SAMPLE[1], "eliott")).toBe(true);
        expect(matchesDirectorySearch(SAMPLE[1], "eniripsa")).toBe(true);
        expect(matchesDirectorySearch(SAMPLE[0], "ardi-mule")).toBe(true);
        expect(matchesDirectorySearch(SAMPLE[2], "zozo")).toBe(true);
        expect(matchesDirectorySearch(SAMPLE[2], "iop")).toBe(false);
    });

    it("classe les statuts : en ligne, vacances, staff, essai, artisan", () => {
        expect(matchesDirectoryStatus(SAMPLE[0], "online", NOW)).toBe(true);
        expect(matchesDirectoryStatus(SAMPLE[2], "online", NOW)).toBe(false);
        expect(matchesDirectoryStatus(SAMPLE[1], "vacation", NOW)).toBe(true);
        expect(matchesDirectoryStatus(SAMPLE[0], "vacation", NOW)).toBe(false);
        expect(matchesDirectoryStatus(SAMPLE[0], "staff", NOW)).toBe(true);
        expect(matchesDirectoryStatus(SAMPLE[1], "trial", NOW)).toBe(true);
        expect(matchesDirectoryStatus(SAMPLE[1], "artisan", NOW)).toBe(true);
        expect(matchesDirectoryStatus(SAMPLE[2], "artisan", NOW)).toBe(false);
        expect(matchesDirectoryStatus(SAMPLE[2], "all", NOW)).toBe(true);
    });

    it("trie par alpha, classe, arrivée et activité", () => {
        expect(sortDirectoryMembers(SAMPLE, "alpha").map((m) => m.displayName)).toEqual(["Ardamine", "Éliott", "Zoé"]);
        expect(sortDirectoryMembers(SAMPLE, "classe").map((m) => m.classe)).toEqual(["Cra", "Eniripsa", "Iop"]);
        expect(sortDirectoryMembers(SAMPLE, "recent").map((m) => m.id)).toEqual(["2", "3", "1"]);
        expect(sortDirectoryMembers(SAMPLE, "activity").map((m) => m.id)).toEqual(["1", "2", "3"]);
        expect(SAMPLE.map((m) => m.id)).toEqual(["1", "2", "3"]);
    });
});

describe("annuaire — cartes iso + Gouache", () => {
    it("la page passe sous la portée Gouache avec son illustration", () => {
        const page = codeOnly(PAGE);
        expect(page).toContain("DA_DASHBOARD_SCOPE");
        expect(page).toContain("da-portal");
        expect(page).toContain("da-annuaire-page");
        expect(page).toContain("gouache");
        expect(page).toContain("/assets/illustrations/annuaire/entete-annuaire.webp");
        expect(existsSync(ILLUSTRATION)).toBe(true);
        const bytes = readFileSync(ILLUSTRATION);
        expect(bytes.subarray(0, 4).toString("ascii")).toBe("RIFF");
        expect(bytes.subarray(8, 12).toString("ascii")).toBe("WEBP");
        expect(statSync(ILLUSTRATION).size).toBeGreaterThan(5_000);
    });

    it("la carte a quatre zones iso et garde le contrat lecture seule + assets réels", () => {
        const card = codeOnly(CARD);
        expect(card).toContain("da-member-card");
        for (const zone of ["da-member-head", "da-member-jobs", "da-member-status", "da-member-foot"]) {
            expect(card, `zone absente : ${zone}`).toContain(zone);
        }
        expect(card).toMatch(/if \(readOnly\) return <>\{children\}<\/>;/);
        expect(card).toContain("FACTION_EMBLEM");
        expect(card).toContain("Aucun métier");
    });

    it("l'annuaire branche recherche accentuée, statuts, tri et pagination douce", () => {
        const directory = codeOnly(DIRECTORY);
        expect(directory).toContain("matchesDirectorySearch");
        expect(directory).toContain("matchesDirectoryStatus");
        expect(directory).toContain("sortDirectoryMembers");
        expect(directory).toContain("visibleCount");
        expect(directory).toContain("PAGE_SIZE");
        expect(directory).toContain("Voir plus");
        for (const anchor of ['data-tour="annuaire-grid"', 'data-tour="annuaire-filters"', 'data-tour="annuaire-search"']) {
            expect(directory).toContain(anchor);
        }
    });
});
