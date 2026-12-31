/**
 * Sentry front — hydratation (JAVASCRIPT-NEXTJS-2T / 3C / 3D / 1M) et presse-papier
 * (JAVASCRIPT-NEXTJS-43).
 *
 * Mesure du 31/12/2026 :
 *  - 3D `/dashboard/:guildId/galerie-stuff` et 3C `/dashboard/:guildId/services` /
 *    `/dashboard/:guildId/songes` / `/dashboard/:guildId/tracker` :
 *    « server rendered text didn't match the client ». Les dates étaient formatées
 *    avec le fuseau du runtime (UTC serveur vs Europe/Paris navigateur) :
 *    `toLocaleDateString` sans `timeZone`, `format(new Date(...))` de date-fns.
 *  - 2T (guide Rush, God) : mismatch HTML, portail flottant du studio God monté via
 *    `typeof document !== 'undefined'` (serveur = rien, client = portail).
 *  - 1M : erreurs d'hydratation résiduelles (décomptes lus au rendu, dates God).
 *  - 43 : `NotAllowedError` sur `navigator.clipboard.writeText` non gérée dans
 *    `SuccesBossGuide` (« Document is not focused »), pile incluant un scriptlet
 *    d'extension navigateur.
 */
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
    PARIS_TIME_ZONE,
    formatParisDate,
    formatParisDateTime,
    formatParisTime,
} from "@/lib/date-format";
import { copyToClipboard } from "@/lib/clipboard";

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");
const codeOf = (rel: string) =>
    read(rel)
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/(^|[^:])\/\/[^\n]*/g, "$1");
const normSpaces = (value: string) => value.replace(/[\u00a0\u202f]/g, " ");

describe("dates déterministes — fuseau Europe/Paris identique serveur et client", () => {
    // 23:30 UTC = 00:30 le lendemain à Paris : le jour et l'heure diffèrent d'un fuseau à l'autre.
    const instant = "2026-12-30T23:30:00.000Z";

    it("fixe le fuseau sur Europe/Paris", () => {
        expect(PARIS_TIME_ZONE).toBe("Europe/Paris");
    });

    it("formate le jour Paris (et pas UTC) pour les libellés courts", () => {
        expect(normSpaces(formatParisDate(instant, { day: "numeric", month: "short" }))).toBe("31 déc.");
        expect(normSpaces(formatParisDate(instant, { day: "2-digit", month: "short", year: "numeric" }))).toBe("31 déc. 2026");
        expect(formatParisDate(instant, { day: "2-digit", month: "2-digit", year: "numeric" })).toBe("31/12/2026");
    });

    it("formate l'heure et la date-heure en heure de Paris", () => {
        expect(formatParisTime(instant)).toBe("00:30");
        expect(normSpaces(formatParisDateTime(instant, { month: "long" }))).toBe("31 décembre 2026 à 00:30");
        expect(normSpaces(formatParisDateTime(instant, { month: "short" }))).toBe("31 déc. 2026 à 00:30");
        expect(normSpaces(formatParisDateTime(instant, { month: "long", withYear: false }))).toBe("31 décembre à 00:30");
    });

    it("tolère une valeur invalide sans lever", () => {
        expect(formatParisDate(null)).toBe("");
        expect(formatParisDateTime("pas-une-date")).toBe("");
        expect(formatParisTime(undefined)).toBe("");
    });
});

describe("hydratation — les écrans Sentry n'utilisent plus le fuseau du runtime", () => {
    it.each([
        ["src/app/dashboard/[guildId]/galerie-stuff/gallery-build-card.tsx", "formatParisDate(build.createdAt"],
        ["src/app/dashboard/[guildId]/services/_components/activity-timeline.tsx", "formatParisDate(log.createdAt"],
        ["src/app/dashboard/[guildId]/services/_components/feedbacks-view.tsx", "formatParisDateTime(f.createdAt"],
        ["src/app/dashboard/[guildId]/services/_components/loan-card.tsx", "formatParisDate(loan.dueDate"],
        ["src/app/dashboard/[guildId]/services/_components/service-requests-view.tsx", "formatParisDateTime(r.createdAt"],
        ["src/components/tracker/member-tracker-view.tsx", "formatParisDate(ticket.createdAt"],
        ["src/components/feedback/feedback-tracker.tsx", "formatParisDate(ticket.createdAt"],
        ["src/app/espace-visiteur/_components/visitor-feedback-history.tsx", "formatParisDate(item.createdAt"],
        ["src/components/succes/SuccesDefiTab.tsx", "formatParisDate(defi.startDate"],
        ["src/components/songes/RunCard.tsx", "formatParisDate(run.scheduledAt"],
        ["src/components/songes/RunDetailHeader.tsx", "formatParisDate(date"],
        ["src/app/god/components/god-notification-panel.tsx", "formatParisDateTime(notif.createdAt"],
        ["src/app/god/components/ticket-dashboard.tsx", "formatParisDate(ticket.createdAt"],
        ["src/app/god/components/platform-modules-panel.tsx", "formatParisDateTime(overview.updatedAt"],
        ["src/app/god/delegates/access-history.tsx", "formatParisDate(v"],
        ["src/app/god/components/target-purge-panel.tsx", "formatParisDate(user.createdAt"],
        ["src/app/god/components/cron-status-panel.tsx", "formatParisDate(task.lastRun"],
    ])("%s utilise le helper Paris (%s)", (file, marker) => {
        const code = codeOf(file);
        expect(code, file).toContain(marker);
        expect(code, `${file} : toLocale* de date encore présent`).not.toMatch(
            /toLocale(?:DateString|TimeString|String)\(/,
        );
        expect(code, `${file} : format(date-fns) encore présent`).not.toMatch(
            /\bformat\(\s*new Date\(/,
        );
    });

    it("la carte de service formate son prix sans toLocaleString (ICU serveur ≠ navigateur)", () => {
        const code = codeOf("src/app/dashboard/[guildId]/services/_components/service-card.tsx");
        expect(code).toContain("formatGroupedInteger(");
        expect(code).not.toMatch(/\.toLocaleString\(/);
    });

    it("le studio Rush God ne monte son portail flottant qu'après hydratation", () => {
        const code = codeOf("src/components/god/rush-editor/RushEditorStudio.tsx");
        expect(code).not.toContain("typeof document !== 'undefined' && createPortal");
        expect(code).toContain("const [portalReady, setPortalReady] = useState(false)");
        expect(code).toContain("useEffect(() => { setPortalReady(true); }, []);");
        expect(code).toMatch(/portalReady && createPortal\(/);
    });

    it("le décompte God ne lit Date.now() qu'après montage", () => {
        const code = codeOf("src/app/god/components/god-access-banner.tsx");
        expect(code).toContain("const [nowMs, setNowMs] = useState<number | null>(null)");
        expect(code).toContain("formatHMS(g.expiresAt, nowMs)");
        const renderPart = code.slice(code.indexOf("return ("));
        expect(renderPart).not.toContain("Date.now()");
    });

    it("GuildTable rend une date Paris au SSR puis le libellé relatif après montage", () => {
        const code = codeOf("src/app/god/components/guild-table.tsx");
        expect(code).toContain("const [nowMs, setNowMs] = useState<number | null>(null)");
        expect(code).toContain("useEffect(() => { setNowMs(Date.now()); }, []);");
        expect(code).toMatch(/mounted\s*\?\s*formatDistanceToNow\(/);
        expect(code).toContain("formatParisDate(guild.createdAt");
        expect(code).toContain("mounted && (!guild.isActive");
        expect(code).not.toContain("nowMs - new Date(guild.createdAt).getTime() > SLA_FROZEN_MS) && (Date.now()");
    });
});

describe("presse-papier — aucun rejet non géré (Sentry 43)", () => {
    it("les boutons copier de l'encyclopédie passent par copyToClipboard avec retour d'échec", () => {
        const guide = codeOf("src/components/succes/SuccesBossGuide.tsx");
        expect(guide).not.toContain("navigator.clipboard.writeText");
        expect(guide).toContain("copyToClipboard(travelCmd)");
        expect(guide).toContain("Copie impossible : presse-papier indisponible.");

        const bounty = codeOf("src/components/succes/BountyFicheView.tsx");
        expect(bounty).not.toContain("navigator.clipboard.writeText");
        expect(bounty).toContain("copyToClipboard(");
    });

    it("copyToClipboard absorbe un rejet de writeText (Document is not focused)", async () => {
        const writeText = vi.fn().mockRejectedValue(new Error("Document is not focused."));
        const doc = {
            defaultView: { navigator: { clipboard: { writeText } } },
            body: null,
        } as unknown as Document;

        await expect(copyToClipboard("/travel 12 34", doc)).resolves.toBe(false);
        expect(writeText).toHaveBeenCalledWith("/travel 12 34");
    });

    it("copyToClipboard bascule sur execCommand quand l'API moderne échoue", async () => {
        const textarea = {
            value: "",
            style: {} as Record<string, string>,
            setAttribute: vi.fn(),
            focus: vi.fn(),
            select: vi.fn(),
            setSelectionRange: vi.fn(),
        };
        const body = { appendChild: vi.fn(), removeChild: vi.fn() };
        const execCommand = vi.fn(() => true);
        const doc = {
            defaultView: {
                navigator: {
                    clipboard: {
                        writeText: vi.fn().mockRejectedValue(new Error("Document is not focused.")),
                    },
                },
            },
            body,
            createElement: vi.fn(() => textarea),
            execCommand,
        } as unknown as Document;

        await expect(copyToClipboard("/travel 12 34", doc)).resolves.toBe(true);
        expect(execCommand).toHaveBeenCalledWith("copy");
        expect(body.appendChild).toHaveBeenCalled();
        expect(body.removeChild).toHaveBeenCalled();
    });
});
