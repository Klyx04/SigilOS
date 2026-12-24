/**
 * Mapping du profil Discord vers l'utilisateur Auth.js — **sans jamais mapper
 * l'e-mail**.
 *
 * Contexte mesuré (bêta, 24/12/2026) : même avec `scope: "identify guilds"`,
 * Discord renvoie encore `email` pour les autorisations créées avant le retrait
 * du scope (les scopes octroyés sont conservés). Le `profile()` par défaut
 * d'Auth.js mappait `email: profile.email`, et PrismaAdapter l'écrivait dans
 * `User.email` à la création d'un compte (2 comptes bêta touchés, après purge).
 *
 * Ce module reproduit exactement le mapping nom/avatar du provider Discord
 * (`@auth/core/providers/discord.js`) en forçant `email: null`.
 */
export type DiscordAuthProfileInput = {
    id: string;
    username?: string | null;
    global_name?: string | null;
    discriminator?: string | null;
    avatar?: string | null;
    email?: string | null;
    [key: string]: unknown;
};

export type DiscordAuthUser = {
    id: string;
    name: string;
    email: null;
    image: string | undefined;
};

function defaultAvatarUrl(id: string, discriminator: string | null | undefined): string | undefined {
    try {
        let index: number;
        if (discriminator === "0") {
            index = Number(BigInt(id) >> BigInt(22)) % 6;
        } else if (discriminator) {
            const parsed = parseInt(discriminator, 10);
            if (!Number.isFinite(parsed)) return undefined;
            index = parsed % 5;
        } else {
            return undefined;
        }
        return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
    } catch {
        return undefined;
    }
}

export function mapDiscordProfileToAuthUser(profile: DiscordAuthProfileInput): DiscordAuthUser {
    let image: string | undefined;

    if (profile.avatar === null) {
        image = defaultAvatarUrl(profile.id, profile.discriminator);
    } else if (typeof profile.avatar === "string" && profile.avatar.length > 0) {
        const format = profile.avatar.startsWith("a_") ? "gif" : "png";
        image = `https://cdn.discordapp.com/avatars/${profile.id}/${profile.avatar}.${format}`;
    }

    return {
        id: profile.id,
        name: profile.global_name ?? profile.username ?? "Voyageur",
        email: null,
        image,
    };
}
