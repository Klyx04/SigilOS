/**
 * Lot N-4 — DA « Gouache Wakfu » des notifications, boutons et surfaces associées.
 *
 * Garde de non-régression : les surfaces habillées ne réintroduisent ni couleur
 * en dur / palette Tailwind, ni flou, ombre molle, rayon > 12 px, `font-black`,
 * `tracking-widest`, emoji-icône fonctionnelle ou `confirm()` natif. Les modales
 * et popovers portés hors de l'arbre portent la portée DA (`DA_DASHBOARD_SCOPE`
 * + `da-portal` / `da-modal`). L'URL Ko-fi reste centralisée et la sidebar
 * expose « Nouveautés » / « Signalements » avec pictos visibles.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");
const codeOnly = (path: string) =>
    read(path)
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/(^|[^:])\/\/[^\n]*/g, "$1");

const UI_SURFACES = [
    "src/components/notifications/notification-bell.tsx",
    "src/components/notifications/feed-bell.tsx",
    "src/components/notifications/live-stream-badge.tsx",
    "src/components/notifications/activity-toaster.tsx",
    "src/components/shared/AppToaster.tsx",
    "src/app/dashboard/[guildId]/notifications/_components/notifications-client.tsx",
    "src/app/espace-visiteur/notifications/_components/account-notifications-client.tsx",
    "src/components/dofus-quests/QuestFeedbackButton.tsx",
    "src/components/feedback/visitor-feedback-button.tsx",
    "src/components/feedback/feedback-tracker.tsx",
    "src/components/feedback/feedback-channel-config.tsx",
    "src/components/feedback/feedback-type-icon.tsx",
    "src/lib/feedback-ui.ts",
    "src/components/changelog/changelog-modal.tsx",
    "src/components/changelog/changelog-content.tsx",
    "src/app/dashboard/[guildId]/changelog/page.tsx",
    "src/app/dashboard/[guildId]/tracker/page.tsx",
    "src/app/god/bugs/page.tsx",
    "src/app/overlay/guide/[guildId]/[slug]/components/RushOverlayFeedbackPanel.tsx",
    "src/components/shared/stale-deployment-panel.tsx",
    "src/components/shared/support-orb.tsx",
    "src/components/layout/galactic-footer.tsx",
    "src/components/layout/app-sidebar.tsx",
] as const;

const BANNED: Array<[string, RegExp]> = [
    ["hex en dur", /#[0-9a-fA-F]{3,8}\b/],
    [
        "palette Tailwind en dur",
        /\b(?:amber|teal|emerald|cyan|rose|sky|zinc|slate|indigo|red|green|blue|yellow|orange|violet|purple|pink|fuchsia|gray|neutral|stone)-\d{2,3}\b/,
    ],
    ["couleur blanc/noir en dur", /\b(?:text|bg|border|ring|shadow)-(?:white|black)\b/],
    ["backdrop-blur / blur-", /backdrop-blur|\bblur-(?:sm|md|lg|xl|2xl|3xl)\b/],
    ["rayon > 12 px", /rounded-(?:2xl|3xl|\[2\.5rem\]|\[2rem\]|\[1\.5rem\])/],
    ["ombre molle", /\bshadow-(?:2xl|xl|lg|md|sm)\b/],
    ["font-black", /\bfont-black\b/],
    ["tracking-widest", /\btracking-widest\b/],
    ["emoji-icône fonctionnelle", /\p{Extended_Pictographic}/u],
    ["confirm() natif", /\bconfirm\(/],
];

describe("N-4 — DA Gouache des surfaces notifications / feedback / changelog", () => {
    it("aucune surface ciblée ne porte de motif interdit", () => {
        const offenders: string[] = [];
        for (const file of UI_SURFACES) {
            const source = codeOnly(file);
            for (const [label, pattern] of BANNED) {
                const match = source.match(pattern);
                if (match) offenders.push(`${file} → ${label} (${match[0]})`);
            }
        }
        expect(offenders, offenders.join("\n")).toEqual([]);
    });

    it("les catégories de signalement n'utilisent plus d'emoji-icône dans feedback-types", () => {
        const types = codeOnly("src/lib/feedback-types.ts");
        expect(types).not.toMatch(/\p{Extended_Pictographic}/u);
        expect(types).not.toMatch(/\bemoji\s*:/);
        expect(types).toContain("Bug technique");
        const icon = read("src/components/feedback/feedback-type-icon.tsx");
        expect(icon).toContain("FEEDBACK_TYPE_ICONS");
        expect(icon).toContain("lucide-react");
    });

    it("cloche, feed, centre et modales de réponse portent la portée DA", () => {
        for (const file of [
            "src/components/notifications/notification-bell.tsx",
            "src/components/notifications/feed-bell.tsx",
        ]) {
            const source = read(file);
            expect(source, file).toContain("DA_DASHBOARD_SCOPE");
            expect(source, file).toContain("da-portal");
            expect(source, file).toContain("max-h-");
        }

        const centre = read(
            "src/app/dashboard/[guildId]/notifications/_components/notifications-client.tsx",
        );
        expect(centre).toContain("DA_DASHBOARD_SCOPE");
        expect(centre).toContain("da-portal da-notif-page");
        expect(centre).not.toContain('notif.category === "MISSION"');
        expect(centre).toMatch(/DialogContent[\s\S]{0,300}max-h-/);
        expect(centre).toMatch(/DialogContent[\s\S]{0,300}overflow-y-auto/);

        const account = read(
            "src/app/espace-visiteur/notifications/_components/account-notifications-client.tsx",
        );
        expect(account).toContain("DA_DASHBOARD_SCOPE");
        expect(account).toContain("da-portal");
        expect(account).toContain("Dialog");
        expect(account).not.toMatch(/\bconfirm\(/);
    });

    it("la cloche conserve l'accessibilité N-2 et les tests de comportement", () => {
        const bell = codeOnly("src/components/notifications/notification-bell.tsx");
        expect(bell).toContain("aria-pressed=");
        expect(bell).toContain('role="alert"');
        expect(bell).toContain("res.success");
        expect(bell).toContain("useUnreadNotifications");
        expect(bell).not.toMatch(/setInterval\s*\(/);
    });

    it("le badge live est Gouache, sans hex Twitch ni croix de fermeture", () => {
        const live = codeOnly("src/components/notifications/live-stream-badge.tsx");
        expect(live).not.toContain("#9146FF");
        expect(live).not.toContain("hidden group-hover/badge:flex");
        expect(live).not.toContain("Masquer les annonces de live");
        expect(live).not.toContain("live-badge-dismissed");
        expect(live).toContain("da-live-badge");
        expect(live).toContain("DA_DASHBOARD_SCOPE");
        expect(live).toContain("da-modal da-portal");
    });

    it("les toasts suivent le thème sans data-theme figé", () => {
        const toaster = codeOnly("src/components/shared/AppToaster.tsx");
        expect(toaster).not.toContain('data-theme="dark"');
        expect(toaster).toContain('data-da="wakfu"');
        expect(toaster).toContain("da-portal");
    });

    it("les formulaires de signalement partagent le même déclencheur et une modale DA", () => {
        for (const file of [
            "src/components/dofus-quests/QuestFeedbackButton.tsx",
            "src/components/feedback/visitor-feedback-button.tsx",
        ]) {
            const source = read(file);
            expect(source, file).toContain("feedbackTriggerClass");
            expect(source, file).toContain("FeedbackTypeIcon");
            expect(source, file).toContain("DA_DASHBOARD_SCOPE");
            expect(source, file).toContain("da-modal da-portal");
            expect(source, file).toMatch(/w-\[min\(calc\(100vw-2rem\)/);
            expect(source, file).toContain("min-h-11");
        }
        expect(read("src/lib/feedback-ui.ts")).toContain("FEEDBACK_TRIGGER_CLASS");
        expect(read("src/components/feedback/feedback-channel-config.tsx")).toContain("FeedbackTypeIcon");
        expect(read("src/app/overlay/guide/[guildId]/[slug]/components/RushOverlayFeedbackPanel.tsx"))
            .toContain("FeedbackTypeIcon");
    });

    it("feedback-tracker remplace confirm() par un Dialog et garde ses dialogues bornés", () => {
        const tracker = codeOnly("src/components/feedback/feedback-tracker.tsx");
        expect(tracker).not.toMatch(/\bconfirm\(/);
        expect(tracker).toContain("deleteTarget");
        expect(tracker).toContain("DA_DASHBOARD_SCOPE");
        expect(tracker).toContain("da-modal da-portal");
        expect(tracker).toContain("FEEDBACK_REPLY_MOODS");
        expect(tracker).toMatch(/max-h-\[calc\(100dvh-2rem\)\]/);
        expect(tracker).toContain("overflow-y-auto");
    });

    it("changelog, modale et panneau de déploiement sont Gouache sans décor", () => {
        const modal = read("src/components/changelog/changelog-modal.tsx");
        expect(modal).toContain("DA_DASHBOARD_SCOPE");
        expect(modal).toContain("da-modal da-portal");
        expect(modal).not.toContain("blur-3xl");

        const content = read("src/components/changelog/changelog-content.tsx");
        expect(content).not.toContain("prose-zinc");
        expect(content).not.toContain("text-teal-400");

        const page = read("src/app/dashboard/[guildId]/changelog/page.tsx");
        expect(page).toContain("DA_DASHBOARD_SCOPE");
        expect(page).toContain("da-portal da-changelog-page");
        expect(page).toContain("gouache");
        expect(page).not.toContain("reg-panel");
        expect(page).not.toContain("iconColor");

        const stale = read("src/components/shared/stale-deployment-panel.tsx");
        expect(stale).toContain("DA_DASHBOARD_SCOPE");
        expect(stale).toContain("da-portal");
    });

    it("le CSS Gouache porte les classes dédiées et laisse les pictos de la sidebar visibles", () => {
        const css = read("src/app/da-wakfu.css");
        expect(css).not.toMatch(/\[data-da="wakfu"\]\.da-notif-page \.da-notif-panel,\s*\[data-da="wakfu"\]\.da-changelog-page \.da-changelog-entry,[\s\S]{0,100}\/\* ═══ Documentation/);
        for (const cls of [
            ".da-notif-page",
            ".da-notif-panel",
            ".da-notif-item",
            ".da-changelog-entry",
            ".da-changelog-header",
            ".da-tracker-header",
            ".support-orb",
        ]) {
            expect(css, cls).toContain(cls);
        }
        expect(css).not.toContain(".da-side-links svg { display: none; }");
        expect(css).toContain("env(safe-area-inset-bottom)");
    });

    it("l'URL Ko-fi est centralisée et la sidebar expose Soutenir / Nouveautés / Signalements", () => {
        const support = read("src/lib/support.ts");
        expect(support).toContain('SUPPORT_URL = "https://ko-fi.com/wylan"');
        expect(support.match(/ko-fi\.com\/wylan/g)).toHaveLength(1);

        const orb = read("src/components/shared/support-orb.tsx");
        const footer = read("src/components/layout/galactic-footer.tsx");
        const sidebar = read("src/components/layout/app-sidebar.tsx");
        for (const file of [orb, footer, sidebar]) {
            expect(file).not.toContain("https://ko-fi.com/wylan");
            expect(file).toContain("SUPPORT_URL");
        }
        expect(sidebar).toContain("Nouveautés");
        expect(sidebar).toContain("Signalements");
        expect(sidebar).toContain("Soutenir");
        expect(sidebar).not.toMatch(/>Maj</);
        expect(sidebar).not.toMatch(/>Bugs</);
    });
});
