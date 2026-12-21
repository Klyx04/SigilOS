/**
 * Rush — identité d'un **personnage** dans les vues membres (interne et public).
 *
 * Une seule règle pour retrouver la classe et le rôle (principal/mule) d'un personnage
 * à partir du profil (`UserProfile` ou `PublicProfile` : `classe` pour le principal,
 * `altPseudos` pour les mules), quel que soit le format de l'emplacement :
 *  · interne : `PRINCIPAL` ou pseudo de mule ;
 *  · public : `PRINCIPAL` ou slug `<pseudo>-<serveur>` (qui peut être le personnage
 *    **principal** déclaré localement — il n'est alors pas dans `altPseudos`).
 * Aucune I/O.
 */

import { guestCharacterSlug } from "@/lib/guest-progress";

type ProfileLike = {
    classe?: string | null;
    altPseudos?: unknown;
} | null | undefined;

type AltPseudoLike = { pseudo?: unknown; classe?: unknown };

function clean(value: unknown, max = 40): string | null {
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    return trimmed ? trimmed.slice(0, max) : null;
}

function normalize(value: string): string {
    return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

function findMuleEntry(
    profile: ProfileLike,
    slot: string | null | undefined,
    characterName?: string | null
): AltPseudoLike | null {
    const alts = Array.isArray(profile?.altPseudos) ? profile!.altPseudos : [];
    if (alts.length === 0) return null;
    const candidates = [characterName, slot]
        .map((value) => clean(value))
        .filter((value): value is string => !!value);
    for (const candidate of candidates) {
        const needle = normalize(candidate);
        const exact = alts.find(
            (entry) =>
                entry &&
                typeof entry === "object" &&
                typeof (entry as AltPseudoLike).pseudo === "string" &&
                normalize((entry as { pseudo: string }).pseudo) === needle
        );
        if (exact) return exact as AltPseudoLike;
    }
    // Slot public slug `<pseudo>-<serveur>` (ou slug seul) : comparer au slug du pseudo.
    const slotNorm = clean(slot) ? normalize(clean(slot)!) : "";
    if (!slotNorm) return null;
    return (
        (alts.find((entry) => {
            if (!entry || typeof entry !== "object") return false;
            const pseudo = clean((entry as AltPseudoLike).pseudo);
            if (!pseudo) return false;
            const slug = guestCharacterSlug(pseudo);
            if (!slug) return false;
            return slotNorm === slug || slotNorm.startsWith(`${slug}-`);
        }) as AltPseudoLike | undefined) ?? null
    );
}

export type ResolvedCharacterIdentity = {
    isMule: boolean;
    classe: string | null;
    muleOf: string | null;
};

/**
 * Identité d'un personnage.
 * `unknownSlotIsPrincipal` : côté public, un slot slug non déclaré dans `altPseudos`
 * est le personnage **principal** (déclaré localement/adopté), pas une mule.
 */
export function resolveCharacterIdentity(
    profile: ProfileLike,
    slot: string | null | undefined,
    characterName?: string | null,
    options: { unknownSlotIsPrincipal?: boolean } = {}
): ResolvedCharacterIdentity {
    if (!profile) return { isMule: false, classe: null, muleOf: null };
    const normalizedSlot = clean(slot);
    const isPrincipalSlot = !normalizedSlot || normalizedSlot.toUpperCase() === "PRINCIPAL";
    if (isPrincipalSlot) {
        return { isMule: false, classe: clean(profile.classe), muleOf: null };
    }
    const mule = findMuleEntry(profile, normalizedSlot, characterName);
    if (mule) {
        return { isMule: true, classe: clean(mule.classe), muleOf: null };
    }
    if (options.unknownSlotIsPrincipal) {
        return { isMule: false, classe: clean(profile.classe), muleOf: null };
    }
    // Slot non principal non déclaré : mule sans classe (fail-closed, jamais la classe du principal).
    return { isMule: true, classe: null, muleOf: null };
}

/** Classe déclarée du personnage (raccourci de `resolveCharacterIdentity`). */
export function resolveCharacterClass(
    profile: ProfileLike,
    slot: string | null | undefined,
    characterName?: string | null,
    options: { unknownSlotIsPrincipal?: boolean } = {}
): string | null {
    return resolveCharacterIdentity(profile, slot, characterName, options).classe;
}
