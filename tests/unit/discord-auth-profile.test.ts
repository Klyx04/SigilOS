import { describe, expect, it } from "vitest";
import { mapDiscordProfileToAuthUser } from "@/lib/discord-auth-profile";

/**
 * Même si Discord renvoie un e-mail (ancien octroi `email` conservé), le profil
 * Auth.js ne doit JAMAIS le mapper : c'est ce qui réécrivait `User.email` à la
 * création d'un compte. Le mapping nom/avatar reste celui du provider par défaut.
 */
describe("mapDiscordProfileToAuthUser — aucun e-mail mappé", () => {
    const BASE = {
        id: "123456789012345678",
        username: "voyageur",
        global_name: "Voyageur",
        discriminator: "0",
        avatar: "abc123",
        email: "fuite@example.org",
    };

    it("retire l'e-mail même quand le profil Discord en contient un", () => {
        const mapped = mapDiscordProfileToAuthUser(BASE);

        expect(mapped.email).toBeNull();
        expect(JSON.stringify(mapped)).not.toContain("fuite@example.org");
    });

    it("conserve le nom global et l'avatar statique", () => {
        const mapped = mapDiscordProfileToAuthUser(BASE);

        expect(mapped.id).toBe(BASE.id);
        expect(mapped.name).toBe("Voyageur");
        expect(mapped.image).toBe(`https://cdn.discordapp.com/avatars/${BASE.id}/abc123.png`);
    });

    it("utilise le gif pour un avatar animé", () => {
        const mapped = mapDiscordProfileToAuthUser({ ...BASE, avatar: "a_anim" });
        expect(mapped.image).toBe(`https://cdn.discordapp.com/avatars/${BASE.id}/a_anim.gif`);
    });

    it("calcule l'avatar par défaut (discriminator 0) sans avatar", () => {
        const mapped = mapDiscordProfileToAuthUser({ ...BASE, avatar: null });
        expect(mapped.image).toMatch(/^https:\/\/cdn\.discordapp\.com\/embed\/avatars\/[0-5]\.png$/);
    });

    it("gère les anciens discriminators numériques", () => {
        const mapped = mapDiscordProfileToAuthUser({ ...BASE, avatar: null, discriminator: "4" });
        expect(mapped.image).toBe("https://cdn.discordapp.com/embed/avatars/4.png");
    });

    it("retombe sur le username si global_name est absent", () => {
        const mapped = mapDiscordProfileToAuthUser({ ...BASE, global_name: null, avatar: null });
        expect(mapped.name).toBe("voyageur");
    });
});
