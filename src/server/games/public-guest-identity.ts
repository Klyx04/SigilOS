import type { Socket } from "socket.io";
import {
    isValidPublicGuestId,
    parseGuestActorId,
    toGuestActorId,
    validatePublicGuestPseudo,
} from "@/lib/public-guesser-guest";

export interface PublicGuestIdentity {
    guestId: string;
    userId: string;
    userName: string;
    scope: "public";
}

/**
 * Identité invité **strictement publique**, issue du cookie signé vérifié au
 * handshake (`socket.data.guest`). Elle n'ouvre que le scope `public:` :
 * - jamais de `guildId` ;
 * - jamais utilisée par `resolveGameIdentity` (donc aucune écriture ladder guilde) ;
 * - jamais issue d'un champ envoyé par le client.
 */
export function resolvePublicGuestIdentity(socket: Socket): PublicGuestIdentity | null {
    const raw = (socket.data as { guest?: { guestId?: unknown; pseudo?: unknown } } | undefined)?.guest;
    if (!raw || !isValidPublicGuestId(raw.guestId)) return null;
    const pseudo = validatePublicGuestPseudo(raw.pseudo);
    if (!pseudo.ok) return null;
    return {
        guestId: raw.guestId,
        userId: toGuestActorId(raw.guestId),
        userName: pseudo.value,
        scope: "public",
    };
}

/**
 * Acteur de rate-limit par identité serveur :
 * session (`socket.data.userId`) prioritaire pour la guilde, sinon invité vérifié.
 * Jamais `socket.id` ni une IP en clair comme clé persistante.
 */
export function resolveGameActorId(socket: Socket): { actorId: string; isGuest: boolean } | null {
    const userId = typeof socket.data?.userId === "string" ? socket.data.userId : null;
    if (userId) return { actorId: userId, isGuest: false };
    const guest = resolvePublicGuestIdentity(socket);
    if (guest) return { actorId: guest.userId, isGuest: true };
    return null;
}

/** Revalide un identifiant interne `guest:<id>` (défense en profondeur). */
export function isGuestActorId(value: unknown): boolean {
    return parseGuestActorId(value) !== null;
}
