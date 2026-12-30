/**
 * Espace visiteur (rang 57) — verrou de l'**annuaire des visiteurs** (V2e).
 *
 * Deux familles d'assertions, chacune protège une règle déjà payée :
 *
 * 1. **Comportement des règles pures** : les filtres sont bornés et un filtre inconnu ne fait
 *    pas perdre les autres ; la **liste** ne contient aucun champ privé (mules, Metamob,
 *    `userId`) ; la **fiche** expose les données déclarées (mules, activités, succès, avis,
 *    Metamob vérifié, Rush sous consentement) sans jamais lire la clé Metamob ni `userId` ;
 *    la liste plafonne les métiers, la fiche les montre tous.
 * 2. **Verrou de source** : chaque requête porte `showOnDirectory` (consentement **global**
 *    depuis D3) ; le serveur du lecteur est le **défaut** du filtre, jamais une permission ;
 *    les pages privées appellent la garde et restent en `noindex` ; la fiche répond `notFound()`.
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { VisitorFilters } from "@/app/visiteurs/_components/visitor-filters";
import { fr } from "@/lib/i18n/locales/fr";
import {
    PUBLIC_DIRECTORY_ALL_SERVERS_PARAM,
    PUBLIC_DIRECTORY_JOBS_ON_CARD,
    PUBLIC_DIRECTORY_JOB_LEVEL_MAX,
    PUBLIC_DIRECTORY_JOB_LEVEL_MIN,
    PUBLIC_DIRECTORY_JOB_LEVELS,
    PUBLIC_DIRECTORY_PAGE_SIZE,
    PUBLIC_DIRECTORY_SEARCH_MAX,
    buildVisitorDirectoryHref,
    buildVisitorDirectoryWhere,
    isPublicProfileId,
    parseVisitorDirectoryFilters,
    visitorProfileHref,
    toVisitorDirectoryEntry,
    toVisitorProfile,
    type VisitorDirectoryRow,
} from "@/lib/public-directory";

const read = (path: string) => readFileSync(path, "utf8");
const SERVER = "src/server/public-directory.ts";
const LIST_PAGE = "src/app/visiteurs/page.tsx";
const PROFILE_PAGE = "src/app/visiteurs/[id]/page.tsx";

/** Les verrous lisent le **code**, pas la prose (le fichier cite `guildId` dans un commentaire). */
const stripComments = (code: string) =>
    code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

const ROW: VisitorDirectoryRow = {
    id: "clx1234567890abcdefghij",
    pseudoDofus: "MonIop",
    classe: "iop",
    dofusServerId: 295,
    declaredGuildName: "Les Veilleurs",
    updatedAt: new Date("2026-11-06T10:00:00Z"),
    professions: [
        { metierId: "forgeron", level: 100 },
        { metierId: "bijoutier", level: 90 },
        { metierId: "inconnu", level: 85 },
        { metierId: "mineur", level: 80 },
        { metierId: "pecheur", level: 70 },
        { metierId: "alchimiste", level: 60 },
    ],
    _count: { achievements: 42 },
};

describe("Annuaire des visiteurs — filtres bornés, jamais bloquants", () => {
    it("garde un filtre connu et normalise la classe", () => {
        expect(
            parseVisitorDirectoryFilters({ q: "  iop ", classe: "Feca", metier: "forgeron" })
        ).toEqual({ q: "iop", classe: "feca", metier: "forgeron" });
    });

    it("ignore un filtre inconnu au lieu de casser la page", () => {
        expect(
            parseVisitorDirectoryFilters({ classe: "wow", metier: "astronaute", cursor: "../../etc" })
        ).toEqual({});
    });

    it("borne la recherche sans perdre les autres filtres", () => {
        const parsed = parseVisitorDirectoryFilters({
            q: "x".repeat(5_000),
            classe: "iop",
        });
        expect(parsed.q).toHaveLength(PUBLIC_DIRECTORY_SEARCH_MAX);
        expect(parsed.classe).toBe("iop");
    });

    it("garde la première valeur quand un paramètre est répété", () => {
        expect(parseVisitorDirectoryFilters({ classe: ["iop", "feca"] }).classe).toBe("iop");
    });

    it("accepte un serveur connu, ignore un serveur inconnu ou hors bornes", () => {
        expect(parseVisitorDirectoryFilters({ serverId: "295" }).serverId).toBe(295);
        expect(parseVisitorDirectoryFilters({ serverId: " 50 " }).serverId).toBe(50);
        // 9 999 est dans les bornes mais n'est pas un serveur Dofus : ignoré (fail-soft).
        expect(parseVisitorDirectoryFilters({ serverId: "9999" }).serverId).toBeUndefined();
        expect(parseVisitorDirectoryFilters({ serverId: "0" }).serverId).toBeUndefined();
        expect(parseVisitorDirectoryFilters({ serverId: "12345" }).serverId).toBeUndefined();
        expect(parseVisitorDirectoryFilters({ serverId: "draconiros" }).serverId).toBeUndefined();
        // Un serveur inconnu ne fait pas perdre les autres filtres.
        expect(parseVisitorDirectoryFilters({ serverId: "9999", classe: "iop" })).toEqual({
            classe: "iop",
        });
    });

    it("comprend « tous les serveurs » sans perdre les autres filtres", () => {
        expect(
            parseVisitorDirectoryFilters({ serverId: "all", classe: "iop", metier: "forgeron" })
        ).toEqual({ allServers: true, classe: "iop", metier: "forgeron" });
        expect(parseVisitorDirectoryFilters({ serverId: ["all", "295"] })).toEqual({
            allServers: true,
        });
    });

    it("lit le niveau minimum quand un métier est présent", () => {
        expect(parseVisitorDirectoryFilters({ metier: "forgeron", niveau: "100" })).toEqual({
            metier: "forgeron",
            niveau: 100,
        });
        expect(parseVisitorDirectoryFilters({ metier: "forgeron", niveau: " 150 " }).niveau).toBe(
            150
        );
    });

    it("ignore un niveau sans métier, hors bornes ou non numérique", () => {
        expect(parseVisitorDirectoryFilters({ niveau: "100" })).toEqual({});
        expect(parseVisitorDirectoryFilters({ metier: "astronaute", niveau: "100" })).toEqual({});
        expect(parseVisitorDirectoryFilters({ metier: "forgeron", niveau: "0" })).toEqual({
            metier: "forgeron",
        });
        expect(
            parseVisitorDirectoryFilters({
                metier: "forgeron",
                niveau: String(PUBLIC_DIRECTORY_JOB_LEVEL_MAX + 1),
            })
        ).toEqual({ metier: "forgeron" });
        expect(parseVisitorDirectoryFilters({ metier: "forgeron", niveau: "cent" })).toEqual({
            metier: "forgeron",
        });
        expect(parseVisitorDirectoryFilters({ metier: "forgeron", niveau: ["100", "150"] }).niveau).toBe(
            100
        );
    });

    it("propose des paliers dans les bornes d'un métier", () => {
        expect(
            PUBLIC_DIRECTORY_JOB_LEVELS.every(
                (level) => level >= PUBLIC_DIRECTORY_JOB_LEVEL_MIN && level <= PUBLIC_DIRECTORY_JOB_LEVEL_MAX
            )
        ).toBe(true);
    });

    it("recalcule l'URL complète et n'oublie jamais un filtre actif", () => {
        expect(buildVisitorDirectoryHref({ q: "ta kasha", classe: "iop" })).toBe(
            "/visiteurs?q=ta+kasha&classe=iop"
        );
        expect(buildVisitorDirectoryHref({})).toBe("/visiteurs");
    });

    it("garde le niveau dans l'URL et le retire avec le métier", () => {
        expect(buildVisitorDirectoryHref({ metier: "forgeron", niveau: 100 })).toBe(
            "/visiteurs?metier=forgeron&niveau=100"
        );
        // Le niveau sans métier n'a aucun sens : il ne doit pas survivre au retrait du métier.
        expect(buildVisitorDirectoryHref({ niveau: 100 })).toBe("/visiteurs");
        expect(
            buildVisitorDirectoryHref({ q: "ta kasha", classe: "iop", metier: "forgeron", niveau: 150 })
        ).toBe("/visiteurs?q=ta+kasha&classe=iop&metier=forgeron&niveau=150");
    });

    it("garde le serveur exploré et « tous » dans l'URL", () => {
        expect(buildVisitorDirectoryHref({ serverId: 295 })).toBe("/visiteurs?serverId=295");
        expect(buildVisitorDirectoryHref({ allServers: true })).toBe(
            `/visiteurs?serverId=${PUBLIC_DIRECTORY_ALL_SERVERS_PARAM}`
        );
        expect(buildVisitorDirectoryHref({ q: "iop", serverId: 50 })).toBe(
            "/visiteurs?q=iop&serverId=50"
        );
        // La pagination passe le curseur ; un menu de filtre ne le passe jamais.
        expect(
            buildVisitorDirectoryHref({ serverId: 295, cursor: "clx1234567890abcdefghij" })
        ).toBe("/visiteurs?serverId=295&cursor=clx1234567890abcdefghij");
    });
});

describe("Annuaire des visiteurs — le périmètre est dans la requête", () => {
    it("impose le consentement et le serveur du lecteur", () => {
        const where = buildVisitorDirectoryWhere(295, {});
        expect(where.showOnDirectory).toBe(true);
        expect(where.dofusServerId).toBe(295);
        expect(where).not.toHaveProperty("guildId");
    });

    it("explore un serveur choisi, ou retire le filtre pour « tous »", () => {
        expect(buildVisitorDirectoryWhere(295, { serverId: 50 }).dofusServerId).toBe(50);
        expect(buildVisitorDirectoryWhere(295, { allServers: true })).not.toHaveProperty(
            "dofusServerId"
        );
        // Sans filtre, le défaut reste le serveur du lecteur.
        expect(buildVisitorDirectoryWhere(295, {}).dofusServerId).toBe(295);
    });

    it("filtre le métier comme sous-relation du profil, avec un niveau minimum de 1", () => {
        expect(buildVisitorDirectoryWhere(295, { metier: "forgeron" }).professions).toEqual({
            some: { metierId: "forgeron", level: { gte: 1 } },
        });
    });

    it("filtre le niveau comme un minimum (au moins ce niveau)", () => {
        expect(
            buildVisitorDirectoryWhere(295, { metier: "forgeron", niveau: 100 }).professions
        ).toEqual({
            some: { metierId: "forgeron", level: { gte: 100 } },
        });
    });

    it("un niveau sans métier ne filtre rien", () => {
        expect(buildVisitorDirectoryWhere(295, { niveau: 100 }).professions).toBeUndefined();
    });

    it("une recherche ne cherche que dans le pseudo et la guilde déclarée", () => {
        const where = buildVisitorDirectoryWhere(295, { q: "iop" });
        expect(where.OR).toEqual([
            { pseudoDofus: { contains: "iop", mode: "insensitive" } },
            { declaredGuildName: { contains: "iop", mode: "insensitive" } },
        ]);
    });

    it("refuse un identifiant de fiche qui n'est pas un cuid borné", () => {
        expect(isPublicProfileId("clx1234567890abcdefghij")).toBe(true);
        expect(isPublicProfileId("../etc/passwd")).toBe(false);
        expect(isPublicProfileId("court")).toBe(false);
        expect(isPublicProfileId(42)).toBe(false);
    });

    it("une page d'annuaire reste bornée", () => {
        expect(PUBLIC_DIRECTORY_PAGE_SIZE).toBeGreaterThan(0);
        expect(PUBLIC_DIRECTORY_PAGE_SIZE).toBeLessThanOrEqual(50);
    });
});

describe("Annuaire des visiteurs — aucun champ privé ne sort", () => {
    it("la liste n'expose que la liste blanche", () => {
        const entry = toVisitorDirectoryEntry(ROW);
        expect(Object.keys(entry).sort()).toEqual([
            "achievements",
            "classe",
            "guildName",
            "id",
            "jobs",
            "pseudo",
            "server",
        ]);
        expect(entry).not.toHaveProperty("userId");
        expect(entry).not.toHaveProperty("altPseudos");
        expect(entry).not.toHaveProperty("level");
        expect(entry).not.toHaveProperty("successPoints");
        expect(JSON.stringify(entry).toLowerCase()).not.toContain("metamob");
    });

    it("plafonne les métiers de la liste et écarte un identifiant inconnu", () => {
        const entry = toVisitorDirectoryEntry(ROW);
        expect(entry.jobs).toHaveLength(PUBLIC_DIRECTORY_JOBS_ON_CARD);
        expect(entry.jobs.map((job) => job.id)).not.toContain("inconnu");
    });

    it("résout la classe et le serveur par leurs référentiels", () => {
        const entry = toVisitorDirectoryEntry(ROW);
        expect(entry.classe?.name).toBe("Iop");
        expect(entry.server?.name).toBe("Draconiros");
    });

    it("la fiche ajoute les données déclarées, les compteurs et le Rush sous consentement", () => {
        const profile = toVisitorProfile(
            {
                ...ROW,
                _count: { achievements: 42, bountyCompletions: 7 },
                introduction: "Salut",
                objectifs: "Finir le Sylvestre",
                altPseudos: [{ pseudo: "MonIop-Mule", classe: "feca", level: 120 }],
                preferredActivities: ["pvm", "inconnu"],
                metamobPseudo: "MonIop",
                metamobVerified: true,
                showRushProgress: true,
            },
            [
                {
                    characterSlot: "PRINCIPAL",
                    characterName: "MonIop",
                    classe: "iop",
                    completedMilestones: ["a", "b"],
                    completedSteps: ["s1"],
                    dungeonChecks: { d1: true },
                    currentStep: null,
                    updatedAt: new Date("2026-11-16T10:00:00Z"),
                },
            ]
        );
        expect(profile.introduction).toBe("Salut");
        expect(profile.objectifs).toBe("Finir le Sylvestre");
        expect(profile.bountiesDone).toBe(7);
        expect(profile.jobs.length).toBeGreaterThan(PUBLIC_DIRECTORY_JOBS_ON_CARD);
        expect(profile.mules[0]?.pseudo).toBe("MonIop-Mule");
        expect(profile.mules[0]?.level).toBe(120);
        expect(profile.activities.map((activity) => activity.id)).toEqual(["pvm"]);
        expect(profile.rush?.[0]).toMatchObject({
            completedMilestones: 2,
            completedSteps: 1,
            dungeonChecks: 1,
        });
        expect(profile.metamob).toEqual({
            pseudo: "MonIop",
            url: "https://www.metamob.fr/profile/MonIop",
        });
        expect(Object.keys(profile).sort()).toEqual([
            "achievements",
            "activities",
            "bountiesDone",
            "classe",
            "guildName",
            "id",
            "introduction",
            "jobs",
            "metamob",
            "mules",
            "objectifs",
            "pseudo",
            "rush",
            "server",
            "updatedAt",
        ]);
        // Les grosses listes de succès/avis et les stats ladder ne sortent plus de la fiche.
        expect(profile).not.toHaveProperty("achievementList");
        expect(profile).not.toHaveProperty("bountyList");
        expect(profile).not.toHaveProperty("level");
        expect(profile).not.toHaveProperty("successPoints");
    });

    it("la fiche ne devine pas : Rush non partagé et Metamob non vérifié restent absents", () => {
        const profile = toVisitorProfile(
            {
                ...ROW,
                _count: { achievements: 0, bountyCompletions: 0 },
                introduction: null,
                objectifs: null,
                altPseudos: null,
                preferredActivities: null,
                metamobPseudo: "MonIop",
                metamobVerified: false,
                showRushProgress: false,
            },
            [
                {
                    characterSlot: "PRINCIPAL",
                    characterName: "MonIop",
                    classe: "iop",
                    completedMilestones: ["a"],
                    completedSteps: [],
                    dungeonChecks: {},
                    currentStep: null,
                    updatedAt: new Date("2026-11-16T10:00:00Z"),
                },
            ]
        );
        expect(profile.rush).toBeNull();
        expect(profile.metamob).toBeNull();
        expect(profile.activities).toEqual([]);
        expect(profile.mules).toEqual([]);
    });
});

describe("Annuaire des visiteurs — l'option active se voit et le menu se ferme", () => {
    it("marque l'option active : fond elevated, coche et aria-current", () => {
        const html = renderToStaticMarkup(
            React.createElement(VisitorFilters, {
                filters: { metier: "forgeron" },
                labels: fr.visitorsPage,
                viewerServerId: 295,
            })
        );
        // Le panneau est en `surface` : le fond actif doit être `elevated`, sinon invisible.
        expect(html).toContain('aria-current="true"');
        expect(html).toContain("bg-elevated");
        expect(html).toContain("lucide-check");
        expect(html).toContain("Forgeron");
    });

    it("le menu serveur montre le serveur du lecteur par défaut et les treize serveurs", () => {
        const html = renderToStaticMarkup(
            React.createElement(VisitorFilters, {
                filters: {},
                labels: fr.visitorsPage,
                viewerServerId: 295,
            })
        );
        expect(html).toContain("Draconiros");
        expect(html).toContain("Tous les serveurs");
        expect(html).toContain("Tal Kasha");
        // Les options portent l'icône réelle du serveur (source : ALL_DOFUS_SERVER_ENTRIES).
        expect(html).toContain("draconiros.webp");
    });

    it("un clic sur une option ferme le menu avant la navigation", () => {
        const menu = stripComments(read("src/app/visiteurs/_components/filter-menu.tsx"));
        expect(menu).toContain("onClickCapture");
        expect(menu).toContain('closest("a")');
        expect(menu).toContain("setOpen(false)");
    });

    it("le survol et la sélection se voient (panneau en surface, hover en elevated)", () => {
        const filters = stripComments(read("src/app/visiteurs/_components/visitor-filters.tsx"));
        const menu = stripComments(read("src/app/visiteurs/_components/filter-menu.tsx"));
        // Le panneau est en `surface` : un hover en `surface` serait invisible (mesure du 16/11).
        expect(filters).toContain("hover:bg-elevated");
        expect(filters).toContain("ring-border-strong");
        expect(filters).not.toContain("hover:bg-surface");
        expect(menu).toContain("hover:bg-elevated");
        expect(menu).toContain("focus-visible:ring-2");
    });
});

describe("Verrou de source — l'annuaire ne lit pas hors périmètre", () => {
    const server = stripComments(read(SERVER));

    it("consentement global, serveur du lecteur en défaut", () => {
        expect(server).toContain("showOnDirectory: true");
        expect(server).toContain("getPublicSession()");
        // Le serveur du lecteur est le défaut, via la règle pure — jamais une constante de la fiche.
        expect(server.match(/buildVisitorDirectoryWhere\(viewer\.serverId/g)).toHaveLength(2);
        expect(server).not.toContain("dofusServerId: viewer.serverId");
    });

    it("la fiche reste consentie mais n'est plus bornée au serveur du lecteur", () => {
        // 1 select du lecteur + 2 requêtes de fiche (cuid + pseudo) : le consentement reste
        // dans chaque lecture, mais aucun `dofusServerId` ne borne plus la fiche.
        expect(server.match(/showOnDirectory: true/g)).toHaveLength(3);
    });

    it("la liste garde sa liste blanche ; la fiche ajoute les données déclarées", () => {
        expect(server).not.toMatch(/guildId/);
        const listStart = server.indexOf("const LIST_SELECT_BASE");
        const listEnd = server.indexOf("} satisfies", listStart);
        const listSelect = server.slice(listStart, listEnd);
        // Ni la liste ni la fiche ne lisent les mules sur la liste, ni les grosses listes.
        expect(listSelect).not.toContain("altPseudos");
        expect(listSelect).not.toContain("metamobPseudo");
        expect(listSelect).not.toContain("dofusLevel");
        expect(listSelect).not.toContain("successPoints");
        // La FICHE lit les données déclarées, mais jamais la clé Metamob ni `userId`.
        expect(server).toContain("altPseudos: true");
        expect(server).toContain("metamobVerified: true");
        expect(server).not.toContain("metamobApiKey");
        expect(server).not.toContain("userId: true");
        // Les longues listes de succès/avis ne sont plus chargées pour la fiche publique.
        expect(server).not.toContain("PUBLIC_PROFILE_ACHIEVEMENTS_TAKE");
        expect(server).not.toContain("bountyCompletions: {");
    });

    it("ne lit le Rush qu'avec le consentement showRushProgress", () => {
        expect(server).toContain("const rushRows = row.showRushProgress");
        expect(server).toContain("publicRushProgress.findMany");
        expect(server).toContain("take: PUBLIC_PROFILE_RUSH_TAKE");
    });

    it("un métier à 0 n'est ni lu ni filtrable", () => {
        // Le niveau est obligatoire dans le profil : la liste et la fiche ne lisent
        // jamais un métier à 0, et le `where` du filtre impose un plancher de 1.
        expect(server).toContain("level: { gte: 1 }");
        expect(
            JSON.stringify(buildVisitorDirectoryWhere(295, { metier: "forgeron" }))
        ).toContain('"gte":1');
    });

    it("la liste est gardée, non indexée et bornée à une page", () => {
        const page = stripComments(read(LIST_PAGE));
        expect(page).toContain("resolveDirectoryViewer()");
        expect(page).toContain("index: false");
        expect(server).toContain("PUBLIC_DIRECTORY_PAGE_SIZE + 1");
    });

    it("la liste affiche le serveur en colonne, et sous le pseudo en mobile", () => {
        const page = stripComments(read(LIST_PAGE));
        expect(page).toContain("labels.serverFilter");
        expect(page).toContain("src={entry.server.icon}");
        // Colonne à partir de `md`, ligne sous le pseudo en dessous.
        expect(page).toContain("md:table-cell");
        expect(page).toContain("md:hidden");
    });

    it("le consentement annoncé est global, pas limité au serveur", () => {
        const settings = stripComments(
            read("src/app/espace-visiteur/_components/settings-form.tsx")
        );
        expect(settings).toContain("n&apos;importe quel serveur");
        // L'ancienne promesse « visibles par les visiteurs du même serveur » a disparu.
        // (« même serveur » reste légitime pour la progression de rush, consentement distinct.)
        expect(settings).not.toContain("visibles par les visiteurs du même serveur");
    });

    it("la fiche répond 404 hors périmètre, sans dire pourquoi", () => {
        const page = stripComments(read(PROFILE_PAGE));
        expect(page).toContain("resolveDirectoryViewer()");
        expect(page).toContain("if (!profile) notFound()");
        expect(page).toContain("index: false");
    });

    it("l'URL de fiche préfère le pseudo et garde le cuid en repli", () => {
        expect(
            visitorProfileHref({ id: "cmw6s33jk0000hwog8qq95niy", pseudo: "Wylan" })
        ).toBe("/visiteurs/Wylan");
        expect(
            visitorProfileHref({ id: "cmw6s33jk0000hwog8qq95niy", pseudo: "Jean Luc" })
        ).toBe("/visiteurs/Jean%20Luc");
        expect(
            visitorProfileHref({ id: "cmw6s33jk0000hwog8qq95niy", pseudo: null })
        ).toBe("/visiteurs/cmw6s33jk0000hwog8qq95niy");
    });

    it("la fiche accepte un pseudo, un cuid, et choisit en cas d'homonyme", () => {
        const server = stripComments(read("src/server/public-directory.ts"));
        expect(server).toContain('pseudoDofus: { equals: key, mode: "insensitive" }');
        expect(server).toContain("take: 2");
        expect(server).toContain("showOnDirectory: true");
        // D3 — consentement global : la fiche n'est plus bornée au serveur du lecteur.
        expect(server).not.toContain("dofusServerId: viewer.serverId");
    });

    it("les menus de filtre sont exclusifs et refermables (bug du 06/11)", () => {
        const menu = stripComments(read("src/app/visiteurs/_components/filter-menu.tsx"));
        // `name` = accordéon natif : ouvrir un menu ferme les autres du même groupe.
        expect(menu).toContain('name="visiteurs-filtres"');
        // Clic hors du menu et Échap : sans ça, un panneau restait ouvert sur la liste.
        expect(menu).toContain("contains(event.target");
        expect(menu).toContain('event.key !== "Escape"');
        // Le panneau s'ancre à droite sur grand écran (il débordait de la fenêtre).
        expect(menu).toContain("lg:left-auto lg:right-0");
        // Les quatre filtres (serveur, classe, métier, niveau) passent par ce composant, aucun
        // `<details>` en double. Le menu « niveau » n'est rendu qu'avec un métier actif.
        const filters = stripComments(read("src/app/visiteurs/_components/visitor-filters.tsx"));
        expect((filters.match(/<FilterMenu/g) ?? []).length).toBe(4);
        expect(filters).not.toContain("<details");
        expect(filters).toContain("ALL_DOFUS_SERVER_ENTRIES.map");
        expect(filters).toContain("filters.metier && (");
        expect(filters).toContain("PUBLIC_DIRECTORY_JOB_LEVELS.map");
        expect(filters).toContain('name="niveau"');
    });
});
