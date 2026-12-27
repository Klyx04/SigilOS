/**
 * Période d'essai (checklist) & modèle de bienvenue Discord.
 *
 * Gardes : règles pures (progression, snapshot, placeholders, whitelist), migration
 * additive + modèles Prisma, actions gardées staff avant DB, UI (onglets admin/membres,
 * fiche membre, profil, réglages Bienvenue).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync } from "node:fs";

const { mockDb, mockGetUserContext } = vi.hoisted(() => ({
    mockDb: {
        guildConfig: { findUnique: vi.fn(), update: vi.fn() },
        trialChecklistTemplate: { findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
        trialChecklistTemplateItem: { deleteMany: vi.fn(), createMany: vi.fn() },
        memberTrialChecklist: { findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn() },
        memberTrialChecklistItem: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
        dungeon: { findMany: vi.fn() },
        titan: { findMany: vi.fn() },
        userProfile: { findFirst: vi.fn() },
        memberRegistryEntry: { findFirst: vi.fn() },
        account: { findFirst: vi.fn() },
        $transaction: vi.fn(),
    },
    mockGetUserContext: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ db: mockDb }));
vi.mock("@/server/actions/user-actions", () => ({ getUserContext: mockGetUserContext }));
vi.mock("@/auth", () => ({ auth: vi.fn().mockResolvedValue({ user: { id: "user-staff" } }) }));
vi.mock("@/server/actions/member-lifecycle-actions", () => ({ setMemberTrialState: vi.fn() }));

import {
    buildTrialSnapshot,
    buildWelcomeMentionLine,
    fillWelcomeTemplate,
    filterAllowedPingRoleIds,
    isTrialCriterionKind,
    summarizeTrialProgress,
    TRIAL_CRITERION_KINDS,
} from "@/lib/trial-checklist";
import { getTrialTemplates, getTrialChecklistForProfile } from "@/server/actions/trial-checklist-actions";

const read = (path: string) => readFileSync(path, "utf8");
const codeOnly = (path: string) =>
    read(path)
        .replace(/(^|[^:])\/\/[^\n]*/g, "$1")
        .replace(/\/\*[\s\S]*?\*\//g, "");

const STAFF = {
    isAuthenticated: true,
    isMember: true,
    isAdmin: true,
    isSuperAdmin: false,
    canManageMembers: true,
    id: "user-staff",
    name: "Staff",
    profileId: "profile-staff",
};
const MEMBER = {
    ...STAFF,
    isAdmin: false,
    canManageMembers: false,
    id: "user-member",
    profileId: "profile-member",
};

beforeEach(() => {
    vi.clearAllMocks();
    mockGetUserContext.mockResolvedValue(STAFF);
});

describe("essai — règles pures", () => {
    it("expose tous les types de critères demandés (donjon, boss, succès, activité, stuff, libre, règlement)", () => {
        const ids = TRIAL_CRITERION_KINDS.map((k) => k.id);
        for (const expected of ["DUNGEON", "BOSS", "SUCCESS", "QUEST", "PROFILE", "AVAILABILITY", "EVENT", "VOICE", "LEVEL", "CUSTOM", "RULES"]) {
            expect(ids).toContain(expected);
        }
        expect(isTrialCriterionKind("DUNGEON")).toBe(true);
        expect(isTrialCriterionKind("HACK")).toBe(false);
    });

    it("calcule la progression : seuls les obligatoires bloquent la validation", () => {
        expect(summarizeTrialProgress([])).toMatchObject({ total: 0, required: 0, allRequiredChecked: false, percent: 0 });
        const progress = summarizeTrialProgress([
            { required: true, checked: true },
            { required: true, checked: false },
            { required: false, checked: false },
        ]);
        expect(progress).toMatchObject({ total: 3, required: 2, checked: 1, requiredChecked: 1, allRequiredChecked: false, percent: 33 });
        expect(
            summarizeTrialProgress([
                { required: true, checked: true },
                { required: false, checked: false },
            ]).allRequiredChecked,
        ).toBe(true);
    });

    it("copie un modèle en snapshot borné et normalisé", () => {
        const snap = buildTrialSnapshot([
            { kind: "DUNGEON", label: "  Donjon X  ", description: "  desc ", required: true, targetId: "d1", targetName: "Donjon X", targetImageUrl: "/x.webp", targetMeta: null },
            { kind: "INCONNU" as never, label: "Libre", description: null, required: false, targetId: null, targetName: null, targetImageUrl: null, targetMeta: null },
        ]);
        expect(snap).toHaveLength(2);
        expect(snap[0]).toMatchObject({ order: 0, kind: "DUNGEON", label: "Donjon X", description: "desc", required: true, targetId: "d1" });
        expect(snap[1]).toMatchObject({ order: 1, kind: "CUSTOM", required: false });
    });
});

describe("bienvenue — placeholders et whitelist", () => {
    it("remplit les placeholders et borne la sortie", () => {
        const out = fillWelcomeTemplate(
            "Bienvenue {member} ({pseudo}) chez {guild} ! Classe {classe}, niv. {niveau}, {succes} succès sur {serveur}.",
            { memberMention: "<@123>", memberName: "Wylan", guild: "STELLIUM", classe: "Iop", niveau: "200", succes: "8 000", serveur: "Dracorinos" },
        );
        expect(out).toContain("<@123>");
        expect(out).toContain("Wylan");
        expect(out).toContain("STELLIUM");
        expect(out).toContain("Iop");
        expect(out).toContain("Dracorinos");
        expect(fillWelcomeTemplate("x".repeat(5000), {
            memberMention: "", memberName: "", guild: "", classe: "", niveau: "", succes: "", serveur: "",
        }).length).toBe(3000);
    });

    it("filtre les pings sur la whitelist et construit la ligne de mention", () => {
        expect(filterAllowedPingRoleIds(["r1", "r2", "r3", "r1"], ["r1", "r3"])).toEqual(["r1", "r3"]);
        expect(filterAllowedPingRoleIds(["r2"], [])).toEqual([]);
        expect(buildWelcomeMentionLine(["r1", "r3"])).toBe("<@&r1> <@&r3>");
    });
});

describe("essai — actions gardées et persistance", () => {
    it("refuse un membre non staff avant toute lecture DB", async () => {
        mockGetUserContext.mockResolvedValue(MEMBER);
        const res = await getTrialTemplates("123456789012345678");
        expect(res.success).toBe(false);
        expect(mockDb.guildConfig.findUnique).not.toHaveBeenCalled();
        expect(mockDb.trialChecklistTemplate.findMany).not.toHaveBeenCalled();
    });

    it("la vue fiche membre exige l'appartenance et ne fuite jamais les notes staff pour un membre", async () => {
        mockGetUserContext.mockResolvedValue({ ...MEMBER, canViewRoster: true });
        mockDb.guildConfig.findUnique.mockResolvedValue({ id: "guild-cuid" });
        mockDb.memberTrialChecklist.findFirst.mockResolvedValue({
            id: "chk1",
            templateName: "Modèle",
            autoValidate: false,
            assignedAt: new Date("2026-12-20T00:00:00Z"),
            completedAt: null,
            validatedAt: null,
            items: [
                {
                    id: "it1",
                    order: 0,
                    kind: "RULES",
                    label: "Lire le règlement",
                    description: null,
                    required: true,
                    targetId: null,
                    targetName: null,
                    targetImageUrl: null,
                    checked: true,
                    checkedAt: new Date("2026-12-21T00:00:00Z"),
                    checkedByName: "Staff",
                    note: "Note privée staff",
                },
            ],
        });
        const res = await getTrialChecklistForProfile("123456789012345678", "profile-x");
        expect(res.success).toBe(true);
        expect(res.data?.items[0]).toMatchObject({ label: "Lire le règlement", checked: true });
        expect(res.data?.items[0].note).toBeNull();
    });
});

describe("essai & bienvenue — schéma, migration et UI", () => {
    it("le schéma Prisma et la migration additive existent", () => {
        const schema = read("prisma/schema.prisma");
        expect(schema).toContain("model TrialChecklistTemplate");
        expect(schema).toContain("model TrialChecklistTemplateItem");
        expect(schema).toContain("model MemberTrialChecklist");
        expect(schema).toContain("model MemberTrialChecklistItem");
        expect(schema).toContain("welcomePingRoleIds");
        expect(schema).toContain("welcomeChannelType");
        const migration = "prisma/migrations/20271227000000_add_trial_checklist_welcome_embed/migration.sql";
        expect(existsSync(migration)).toBe(true);
        const sql = read(migration);
        expect(sql).toContain('CREATE TABLE "TrialChecklistTemplate"');
        expect(sql).toContain('ADD COLUMN     "welcomePingRoleIds"');
        expect(sql).not.toMatch(/\bDROP TABLE\b|\bDROP COLUMN\b/i);
    });

    it("l'action d'enregistrement des modèles valide les entrées (Zod borné) et isole la guilde", () => {
        const source = codeOnly("src/server/actions/trial-checklist-actions.ts");
        expect(source).toContain("getUserContext(guildId)");
        expect(source).toContain("canManageMembers");
        expect(source).toMatch(/z\.string\(\)\.trim\(\)\.min\(2\)\.max\(80\)/);
        expect(source).toContain("guildId: guild.id");
        expect(source).toContain("rateLimit(");
    });

    it("l'admin membres ajoute les onglets Essai et Bienvenue, la modale membre un onglet Essai", () => {
        const management = codeOnly("src/components/admin/members/member-management.tsx");
        expect(management).toContain("TrialTemplateManager");
        expect(management).toContain("WelcomeEmbedComposer");
        expect(management).toContain('id: "essai"');
        expect(management).toContain('id: "bienvenue"');
        const dialog = codeOnly("src/components/admin/members/member-detail-dialog.tsx");
        expect(dialog).toContain("MemberTrialChecklistPanel");
        expect(dialog).toContain('"essai"');
        const profile = codeOnly("src/app/dashboard/[guildId]/profile/page.tsx");
        expect(profile).toContain("trialChecklist");
        const memberPage = codeOnly("src/app/dashboard/[guildId]/members/[slug]/page.tsx");
        expect(memberPage).toContain("trialChecklist");
        const settings = codeOnly("src/app/dashboard/[guildId]/admin/settings/page.tsx");
        expect(settings).toContain('id: "bienvenue"');
        expect(settings).toContain("WelcomeSettingsClient");
    });
});
