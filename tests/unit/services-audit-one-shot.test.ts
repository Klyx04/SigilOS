/**
 * Garde du lot Services « audit complet » — sécurité des actions, workflow
 * contact → réponse → clôture → avis, options réelles, embeds sans emojis.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");
const ACTIONS = "src/server/actions/service-actions.ts";
const INTERNAL = "src/server/services/service-requests.ts";
const FEEDBACK = "src/server/actions/service-feedback-actions.ts";
const CONTACT = "src/app/dashboard/[guildId]/services/_components/service-contact-dialog.tsx";
const REPLY_MODAL = "src/components/services/service-reply-modal.tsx";

describe("Services — sécurité des actions serveur", () => {
    const actions = read(ACTIONS);
    const internal = read(INTERNAL);

    it("plus d'identité acceptée depuis le client dans les actions exportées", () => {
        expect(actions).not.toContain("export async function internalServiceReply");
        expect(actions).not.toContain("export async function replyToServiceRequestAction");
        expect(actions).not.toContain("export async function internalContactService");
        expect(actions).not.toContain("actorDiscordUserId");
        expect(actions).not.toContain("options?.actorUserId");
        // sendServiceReplyAction ne prend que { toUserId } et dérive l'acteur de getUserContext.
        expect(actions).toContain("export async function sendServiceReplyAction(");
        expect(actions).toContain("actorUserId: user.id");
        expect(actions).toContain("toUserId,");
    });

    it("les actions de réponse/clôture/annulation passent par le cœur interne et vérifient la demande", () => {
        expect(internal).toContain("providerUserId: toUserId");
        expect(internal).toContain("clientUserId: actorUserId");
        expect(internal).toContain("status: { in: [\"PENDING\", \"REPLIED\"] }");
        expect(internal).toContain("nextStatusAfterProviderReply");
        expect(internal).toContain("canCloseServiceRequest");
        expect(internal).toContain("canCancelServiceRequest");
        expect(internal).toContain("status: ServiceRequestStatus.CANCELLED");
        expect(internal).not.toContain("db.serviceRequest.delete");
        expect(internal).toContain("randomUUID()");
    });

    it("contact : Zod, rate-limit, options validées, demande possible sans Discord", () => {
        expect(actions).toContain("contactPasseurSchema");
        expect(actions).toContain("service:contact:");
        expect(actions).toContain("resolveContactOptionsForSubmit(allowedOptions");
        expect(actions).not.toContain("Aucun salon de demandes n'est configuré");
        expect(actions).toContain("providerProfileId: listing.profile.id");
    });

    it("avis : uniquement demande CLOSED + jeton one-time + données dérivées serveur", () => {
        const feedback = read(FEEDBACK);
        expect(feedback).toContain("serviceRequestId: z.string().min(1");
        expect(feedback).toContain("feedbackToken: z.string().min(1");
        expect(feedback).toContain("clientUserId: user.id");
        expect(feedback).toContain("canSubmitFeedbackForRequest(request.status)");
        expect(feedback).toContain("feedbackToken: null");
        expect(feedback).toContain("const { serviceRequestId, feedbackToken, rating, comment } = parsed.data;");
        expect(feedback).not.toContain("providerProfileId: parsed.data");
        // lectures protégées
        expect((feedback.match(/canViewServices/g) || []).length).toBeGreaterThanOrEqual(3);
    });

    it("plus d'emojis-icônes ni de hotlink dofusdu dans les embeds Services", () => {
        for (const rel of [ACTIONS, FEEDBACK, "src/server/actions/loan-actions.ts"]) {
            const src = read(rel);
            for (const emoji of ["📩", "💬", "✅", "❌", "⭐", "🔔", "📌", "🔗", "🤝", "💳", "📝", "💰", "📅", "⚖️", "🏦", "📦"]) {
                expect(src, `${rel} contient ${emoji}`).not.toContain(emoji);
            }
        }
        const card = read("src/app/dashboard/[guildId]/services/_components/service-card.tsx");
        expect(card).not.toContain("api.dofusdu.de");
        expect(card).toContain("/api/assets-dofus/items/");
        expect(card).not.toMatch(/\/api\/assets-dofus\/item\//);
        expect(read("src/server/actions/loan-actions.ts")).toContain("SigilOS • Prêts");
    });

    it("modale de contact : plus de sélection silencieuse, une seule option = résumé, Discord non bloquant", () => {
        const contact = read(CONTACT);
        expect(contact).toContain("getListingContactOptions");
        expect(contact).toContain("options.length === 1");
        expect(contact).toContain("Sélectionne au moins une option");
        expect(contact).not.toContain("finalOptions = [options[0]]");
        expect(contact).not.toContain("isDiscordConfigured");
    });

    it("forum annonces verrouillé + bouton Discord renvoie vers le dashboard", () => {
        expect(read("src/server/discord.ts")).toContain("export async function lockThread");
        expect(read(ACTIONS)).toContain("lockThread(target.channelId)");
        const route = read("src/app/api/discord/interactions/route.ts");
        expect(route).toContain("Ouvrir la demande sur SigilOS");
        expect(route).toContain("closeServiceRequestInternal");
        expect(route).toContain("cancelServiceRequestInternal");
        expect(route).toContain("sendServiceReplyInternal");
    });

    it("la modale globale de dialogue est en DA et plus en ancien style glass", () => {
        const modal = read(REPLY_MODAL);
        expect(modal).toContain("DA_DASHBOARD_SCOPE");
        expect(modal).toContain("da-modal");
        expect(modal).not.toContain("font-black");
        expect(modal).not.toContain("rounded-3xl");
        expect(modal).not.toContain("backdrop-blur");
    });
});
