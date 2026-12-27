import { describe, expect, it } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import {
    DEFI_DEFAULT_IMAGE,
    DEFI_GROUP_SIZE_TONE_LABELS,
    DEFI_TARGET_TYPES,
    defiGroupSizeLabel,
    defiGroupSizeTone,
    describeDefiCriteria,
    defiCriteriaSchema,
    parseDefiCriteria,
    safeParseDefiCriteria,
} from "@/lib/defi-criteria";
import { getAchievementIconUrl } from "@/lib/achievement-icon";
import { DEFI_PRESETS, applyDefiPreset } from "@/lib/defi-presets";
import { defiWriteSchema, normalizeDefiWindow } from "@/lib/defi-form";

const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");

describe("critères PvM — schéma borné (source unique client/serveur)", () => {
    it("parse un défi libre sans critère avec des valeurs par défaut sûres", () => {
        const criteria = parseDefiCriteria({});
        expect(DEFI_TARGET_TYPES).toContain(criteria.targetType);
        expect(criteria.groupSizeMin).toBe(1);
        expect(criteria.groupSizeMax).toBe(8);
        expect(criteria.maxTurns).toBeNull();
        expect(criteria.maxLevel).toBeNull();
        expect(criteria.turnsScope).toBe("DUNGEON");
        expect(criteria.dungeons).toEqual([]);
        expect(criteria.monsters).toEqual([]);
        expect(DEFI_DEFAULT_IMAGE).toContain("/assets/dofus/");
    });

    it("refuse une plage de groupe invalide, des classes contradictoires ou une composition trop grande", () => {
        expect(defiCriteriaSchema.safeParse({ groupSizeMin: 9, groupSizeMax: 8 }).success).toBe(false);
        expect(defiCriteriaSchema.safeParse({ groupSizeMin: 4, groupSizeMax: 2 }).success).toBe(false);
        expect(
            defiCriteriaSchema.safeParse({
                requiredClasses: ["Cra"],
                forbiddenClasses: ["Cra"],
            }).success,
        ).toBe(false);
        expect(
            defiCriteriaSchema.safeParse({
                groupSizeMax: 2,
                classComposition: [
                    { classe: "Cra", count: 2 },
                    { classe: "Iop", count: 1 },
                ],
            }).success,
        ).toBe(false);
    });

    it("borne les longueurs et les listes (anti-abus de stockage)", () => {
        expect(defiCriteriaSchema.safeParse({ maxTurns: 0 }).success).toBe(false);
        expect(defiCriteriaSchema.safeParse({ maxTurns: 100 }).success).toBe(false);
        expect(defiCriteriaSchema.safeParse({ maxLevel: 201 }).success).toBe(false);
        expect(defiCriteriaSchema.safeParse({ strategy: "x".repeat(4001) }).success).toBe(false);
        expect(defiCriteriaSchema.safeParse({ monsters: new Array(21).fill({ name: "Boss" }) }).success).toBe(
            false,
        );
        expect(defiCriteriaSchema.safeParse({ targetType: "AUTRE" }).success).toBe(false);
    });

    it("lecture tolérante : un JSON abîmé ou ancien retombe sur les critères vides", () => {
        expect(safeParseDefiCriteria(null).groupSizeMax).toBe(8);
        expect(safeParseDefiCriteria({ nope: true }).dungeons).toEqual([]);
        const valid = parseDefiCriteria({
            targetType: "DUNGEON",
            dungeons: [
                {
                    dungeonId: "d1",
                    dungeonName: "Donjon des Rats",
                    achievements: [{ id: "a1", name: "Sans mort" }],
                },
            ],
            groupSizeMin: 4,
            groupSizeMax: 4,
            monoClass: true,
            maxTurns: 1,
            turnsScope: "BOSS_ROOM",
            maxLevel: 120,
            items: [{ id: 1, name: "Dofus Émeraude", quantity: 2 }],
        });
        expect(safeParseDefiCriteria(valid)).toEqual(valid);
    });

    it("donne un ton visuel et un libellé à chaque taille de groupe (différenciation badges)", () => {
        expect(defiGroupSizeTone(1, 1)).toBe("solo");
        expect(defiGroupSizeTone(2, 2)).toBe("duo");
        expect(defiGroupSizeTone(3, 4)).toBe("small");
        expect(defiGroupSizeTone(5, 6)).toBe("group");
        expect(defiGroupSizeTone(7, 8)).toBe("raid");
        expect(defiGroupSizeLabel(1, 8)).toBe("1 à 8 joueurs");
        expect(defiGroupSizeLabel(4, 4)).toBe("4 joueurs");
        expect(Object.keys(DEFI_GROUP_SIZE_TONE_LABELS)).toHaveLength(5);
    });

    it("préserve une icône de succès déjà résolue vers le proxy interne", () => {
        expect(getAchievementIconUrl("sans-mort", "/api/assets-dofus/challenges/977")).toBe(
            "/api/assets-dofus/challenges/977",
        );
        expect(getAchievementIconUrl("sans-mort", "https://api.dofusdb.fr/img/challenges/977.png")).toContain(
            "/api/assets-dofus/challenges/977",
        );
    });

    it("décrit les critères en badges courts pour les cartes et l'onglet Défi", () => {
        const badges = describeDefiCriteria({
            targetType: "DUNGEON",
            dungeons: [
                {
                    dungeonId: "d1",
                    dungeonName: "Donjon des Rats",
                    achievements: [{ id: "a1", name: "Sans mort" }],
                },
            ],
            groupSizeMin: 4,
            groupSizeMax: 4,
            monoClass: true,
            maxTurns: 2,
            turnsScope: "BOSS_ROOM",
            maxLevel: 100,
            items: [{ name: "Stuff low-cost", quantity: 1 }],
        });
        expect(badges).toContain("Donjon des Rats");
        expect(badges).toContain("1 succès visés");
        expect(badges).toContain("Butin 4");
        expect(badges).toContain("Mono-classe");
        expect(badges).toContain("≤ 2 tours (salle du boss)");
        expect(badges).toContain("Niv. max 100");
        expect(badges.some((b) => b.includes("item/panoplie"))).toBe(true);
    });
});

describe("presets de l'éditeur de défis PvM", () => {
    it("tous les presets demandés existent et produisent des critères valides", () => {
        const ids = DEFI_PRESETS.map((preset) => preset.id);
        expect(ids).toEqual(
            expect.arrayContaining([
                "one_turn_t1",
                "boss_rush",
                "no_meta",
                "mono_classe",
                "cap_niveau",
                "no_stuff",
                "pacifiste",
                "roulette_challenges",
                "grand_chelem",
                "delock_unique",
                "ordre_inverse",
                "duo_improbable",
                "escorte",
                "escalade_butin",
                "relais_guilde",
                "groupe_8_thl",
            ]),
        );
        for (const preset of DEFI_PRESETS) {
            expect(defiCriteriaSchema.safeParse(preset.criteria).success, preset.id).toBe(true);
            expect(defiCriteriaSchema.safeParse(applyDefiPreset({}, preset)).success, preset.id).toBe(true);
        }
    });

    it("applique les contraintes structurées clés des presets", () => {
        const oneTurn = DEFI_PRESETS.find((p) => p.id === "one_turn_t1")!;
        const criteriaOneTurn = applyDefiPreset({}, oneTurn);
        expect(criteriaOneTurn.maxTurns).toBe(1);
        expect(criteriaOneTurn.turnsScope).toBe("DUNGEON");

        const mono = DEFI_PRESETS.find((p) => p.id === "mono_classe")!;
        expect(applyDefiPreset({}, mono).monoClass).toBe(true);

        const duo = DEFI_PRESETS.find((p) => p.id === "duo_improbable")!;
        const criteriaDuo = applyDefiPreset({}, duo);
        expect(criteriaDuo.groupSizeMin).toBe(2);
        expect(criteriaDuo.groupSizeMax).toBe(2);

        const groupe8 = DEFI_PRESETS.find((p) => p.id === "groupe_8_thl")!;
        const criteriaGroupe8 = applyDefiPreset({}, groupe8);
        expect(criteriaGroupe8.groupSizeMin).toBe(8);
        expect(criteriaGroupe8.groupSizeMax).toBe(8);
        expect(criteriaGroupe8.maxLevel).toBe(200);
    });

    it("retombe sur le preset seul si sa fusion avec les critères courants viole une règle", () => {
        const conflict = {
            id: "conflict",
            label: "Conflit",
            hint: "",
            suggestedName: "Conflit",
            suggestedDescription: "",
            criteria: { forbiddenClasses: ["Cra"] },
        };
        const result = applyDefiPreset({ requiredClasses: ["Cra"] }, conflict);
        expect(result.forbiddenClasses).toEqual(["Cra"]);
        expect(result.requiredClasses).toEqual([]);
    });
});

describe("formulaire d'écriture d'un défi de guilde", () => {
    it("valide nom et fenêtre d'événement", () => {
        expect(defiWriteSchema.safeParse({ name: "" }).success).toBe(false);
        expect(defiWriteSchema.safeParse({ name: "x".repeat(151) }).success).toBe(false);
        const valid = defiWriteSchema.safeParse({ name: "One-Turn T1", criteria: { maxTurns: 1 } });
        expect(valid.success).toBe(true);
        if (valid.success) {
            expect(valid.data.isPermanent).toBe(true);
            expect(valid.data.criteria.maxTurns).toBe(1);
            expect(valid.data.criteria.groupSizeMax).toBe(8);
        }
        const permanentPayload = defiWriteSchema.safeParse({
            name: "Défi permanent",
            startDate: null,
            endDate: null,
            criteria: {},
        });
        expect(permanentPayload.success).toBe(true);
        const withBossDungeon = defiWriteSchema.safeParse({
            name: "Défi boss",
            bosses: [{ name: "Missiz Frizz", dungeonId: "d1", imageUrl: "/game-data/dungeons/x.webp" }],
        });
        expect(withBossDungeon.success).toBe(true);
        if (withBossDungeon.success) {
            expect(withBossDungeon.data.bosses[0].dungeonId).toBe("d1");
        }
        expect(
            defiWriteSchema.safeParse({ name: "Défi", bosses: [{ name: "Boss", dungeonId: "x".repeat(65) }] })
                .success,
        ).toBe(false);
        expect(
            defiWriteSchema.safeParse({ name: "Défi", bosses: [{ name: "Boss", dungeonId: "../evil" }] })
                .success,
        ).toBe(false);
        expect(
            defiWriteSchema.safeParse({ name: "Défi", bosses: [{ name: "Boss", dungeonId: "" }] })
                .success,
        ).toBe(false);
    });

    it("normalise la fenêtre : permanent ignore les dates, borné exige début/fin ordonnés", () => {
        expect(normalizeDefiWindow({ isPermanent: true, startDate: new Date(), endDate: null })).toEqual({
            startDate: null,
            endDate: null,
        });
        expect(normalizeDefiWindow({ isPermanent: false, startDate: null, endDate: null }).error).toBeTruthy();
        const start = new Date("2026-12-01T10:00:00Z");
        const end = new Date("2026-11-01T10:00:00Z");
        expect(normalizeDefiWindow({ isPermanent: false, startDate: start, endDate: end }).error).toBeTruthy();
        const okEnd = new Date("2026-12-10T10:00:00Z");
        const ok = normalizeDefiWindow({ isPermanent: false, startDate: start, endDate: okEnd });
        expect(ok.error).toBeUndefined();
        expect(ok.startDate).toEqual(start);
        expect(ok.endDate).toEqual(okEnd);
    });
});

describe("Défis PvM — isolation tenant, RBAC et source unique", () => {
    const ACTIONS = read("src/server/actions/defi-actions.ts");
    const TAB = read("src/components/succes/SuccesDefiTab.tsx");
    const EDITOR = read("src/components/succes/DefiEditorModal.tsx");
    const CLIENT = read("src/components/encyclopedie/EncyclopedieClient.tsx");
    const PAGE = read("src/app/dashboard/[guildId]/defis/page.tsx");
    const DJ_CREATE = read("src/components/dungeon-finder/DjPostCreateModal.tsx");
    const DJ_ACTIONS = read("src/server/actions/dungeon-finder-actions.ts");
    const MIGRATION = read("prisma/migrations/20270212000000_add_guild_defis/migration.sql");

    it("les défis vivent par guilde : lecture filtrée, mutations gardées par challenges:manage + rate limit", () => {
        expect(ACTIONS).toContain("where: { guildId: internalGuildId }");
        expect(ACTIONS).toContain("canManageChallenges");
        expect(ACTIONS).toContain("if (!user.canManageChallenges)");
        expect(ACTIONS).toContain("rateLimit(`defi-manage:");
        expect(ACTIONS).toContain("rateLimit(`defi-toggle:");
        expect(ACTIONS).toContain("defiId: { in: defiIds }");
        // Garde d'état dans le WHERE (course update/delete).
        expect(ACTIONS).toContain("db.defi.updateMany({\n            where: { id: defiId, guildId: guard.internalGuildId },");
        expect(ACTIONS).toContain("db.defi.deleteMany({\n            where: { id: defiId, guildId: guard.internalGuildId },");
        expect(ACTIONS).toContain("if (linkedPosts > 0)");
        expect(ACTIONS).toContain('"DEFI_CREATED", defi.id');
        expect(ACTIONS).toContain('"DEFI_UPDATED", defiId');
        expect(ACTIONS).toContain('"DEFI_DELETED", defiId');
        expect(ACTIONS).toContain("sanitizeBossRefs");
    });

    it("le picker DJ autorise les lecteurs Défis ou Finder, toujours cloisonné à la guilde", () => {
        expect(ACTIONS).toContain("if (!user.canViewDefis && !user.canViewFinder)");
        expect(ACTIONS).toContain("{ isOfficial: \"desc\" }");
        expect(ACTIONS).toContain("{ isPermanent: \"desc\" }");
        expect(ACTIONS).toContain("searchMonstersForDefi");
        expect(ACTIONS).toContain("const session = await auth();");
    });

    it("le RBAC challenges:manage est mappé sur le module defis et fail-closed quand le module est coupé", () => {
        const PERMS = read("src/lib/permissions.ts");
        const USER = read("src/server/actions/user-actions.ts");
        expect(PERMS).toContain('CHALLENGES_MANAGE: "challenges:manage"');
        expect(PERMS).toContain("[PERMISSIONS.CHALLENGES_MANAGE]: [\"defis\"]");
        expect(PERMS).toContain("[PERMISSIONS.SUCCESS_VIEW]: [\"succes\", \"defis\"]");
        expect(USER).toContain("canManageChallenges: boolean;");
        expect(USER).toContain(
            "const canManageChallenges = permissionSet.has(PERMISSIONS.CHALLENGES_MANAGE) || isAdminFinal;",
        );
        expect(USER).toContain(
            "canManageChallenges: !!applyModule(!!mod?.defis, !!canManageChallenges),",
        );
        expect(USER).toContain("finalContext.canManageChallenges = false;");
        expect(PAGE).toContain('isModuleEnabled(guildId, "defis")');
        expect(PAGE).toContain("canManage={user.canManageChallenges}");
        expect(PAGE).toContain("<SuccesDefiTab");
        // L'ancien hub /succes ne rend plus l'onglet Défi.
        expect(CLIENT).not.toContain("SuccesDefiTab");
    });

    it("l'onglet Défi affiche la liste directe (aucune recherche/filtre préalable) avec détail critères", () => {
        expect(TAB).not.toContain("defiSearch");
        expect(TAB).not.toContain("setFilter");
        expect(TAB).not.toContain("Rechercher un défi");
        expect(TAB).toContain("visibleDefis.map((defi) =>");
        expect(TAB).toContain("safeParseDefiCriteria");
        expect(TAB).toContain("DEFI_TURNS_SCOPE_LABELS");
        expect(TAB).toContain("DefiEditorModal");
        expect(TAB).toContain("canManage");
    });

    it("l'éditeur staff couvre cibles, succès, groupe, classes, tours, stuff, textes et presets", () => {
        for (const fragment of [
            "DEFI_PRESETS",
            "applyDefiPreset",
            "getDungeonsWithAchievements",
            "toggleDungeonAchievement",
            "groupSizeMin",
            "groupSizeMax",
            "requiredClasses",
            "forbiddenClasses",
            "monoClass",
            "classComposition",
            "maxTurns",
            "turnsScope",
            "maxLevel",
            "searchDefiItemsAction",
            "searchMonstersForDefi",
            "conditionsText",
            "strategy",
            "recommendedStuff",
            "notes",
            "recommendedClasses",
            "iconUrl",
            "imageUrl",
            "isPermanent",
            "createGuildDefi",
            "updateGuildDefi",
        ]) {
            expect(EDITOR, fragment).toContain(fragment);
        }
    });

    it("l'éditeur rend les visuels des boss/succès, l'Encyclopédie et un champ libre pour le boss", () => {
        expect(EDITOR).toContain("AchievementIcon");
        expect(EDITOR).toContain("MonsterImage");
        expect(EDITOR).toContain("bossSuggestions");
        expect(EDITOR).toContain("nom libre");
        expect(EDITOR).toContain("Encyclopédie");
        expect(EDITOR).toContain("encyclopedie?onglet=boss&dungeon=");
        expect(EDITOR).toContain("dungeonId: suggestion.dungeonId");
    });

    it("le détail des défis charge les visuels/icônes du catalogue et colore les tailles de groupe", () => {
        expect(TAB).toContain("getDungeonsWithAchievements");
        expect(TAB).toContain("AchievementIcon");
        expect(TAB).toContain("MonsterImage");
        expect(TAB).toContain("defiGroupSizeTone");
        expect(TAB).toContain("GROUP_SIZE_TONE_CLASS");
        expect(TAB).toContain("BRAND_ICONS.dofuspourlesnoobs");
        expect(TAB).toContain("encyclopedie?onglet=boss&dungeon=");
    });

    it("le mode Défi du DJ liste directement les défis de la guilde (sans saisie obligatoire)", () => {
        expect(DJ_CREATE).toContain("getGuildDefisForPicker");
        expect(DJ_CREATE).toContain("getGuildDefisForPicker(guildId)");
        expect(DJ_CREATE).not.toContain("defi-admin-actions");
        expect(DJ_CREATE).not.toContain("defiSearch.trim().length > 0 &&");
        expect(DJ_CREATE).toContain("filteredDefis.map");
        expect(DJ_CREATE).toContain("Aucun défi configuré pour la guilde");
    });

    it("les posts DJ ne peuvent référencer qu'un défi de leur guilde (création + clôture)", () => {
        expect(DJ_ACTIONS).toContain("where: { id: rest.defiId, guildId: guildConfig.id }");
        expect(DJ_ACTIONS).toContain("rest.defiName = defi.name");
        expect(DJ_ACTIONS).toContain("where: { id: defiId, guildId },");
        expect(DJ_ACTIONS).toContain("await applyDefiValidation(successProfiles, post.defiId, post.guildId)");
    });

    it("God ne gère plus les défis (éditeur retiré) ; le titan reste inchangé", () => {
        const INTERFACE = read("src/components/admin/GameDataInterface.tsx");
        expect(INTERFACE).not.toContain("DefiManager");
        expect(INTERFACE).not.toContain('id: "defis"');
        expect(INTERFACE).toContain('id: "titans"');
        expect(existsSync("src/components/admin/DefiManager.tsx")).toBe(false);
        expect(existsSync("src/server/actions/defi-admin-actions.ts")).toBe(false);
        expect(read("src/components/god/rush-editor/fields/RushConditionsEditor.tsx")).toContain(
            'from "@/server/actions/defi-actions"',
        );
    });

    it("la migration est additive et copie les défis globaux existants dans chaque guilde", () => {
        expect(MIGRATION).toContain('ADD COLUMN IF NOT EXISTS "guildId"');
        expect(MIGRATION).toContain('ADD COLUMN IF NOT EXISTS "criteria"');
        expect(MIGRATION).toContain('ADD COLUMN IF NOT EXISTS "iconUrl"');
        expect(MIGRATION).toContain('WHERE d."guildId" IS NULL');
        expect(MIGRATION).toContain("CROSS JOIN \"GuildConfig\" g");
        expect(MIGRATION).toContain("INSERT INTO \"UserDefiProgress\"");
        expect(MIGRATION).toContain("UPDATE \"DjSearchPost\"");
        expect(MIGRATION).not.toContain("DELETE FROM \"Defi\"");
        expect(MIGRATION).not.toContain("UPDATE \"Defi\" SET \"guildId\"");
    });
});
