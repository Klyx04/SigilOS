/**
 * Options réelles proposées au client lors du contact d'un service.
 * Source unique UI (modale de contact) + serveur (`contactPasseurAction`).
 *
 * Règles :
 *  - uniquement des options dérivées de l'annonce (paliers, professions, succès) ;
 *  - aucune option inventée / aucun choix silencieux par défaut ;
 *  - une seule option réelle = résumé lisible côté UI, envoyé explicitement côté serveur.
 */
export interface ContactOptionListing {
    category: string;
    priceTiers?: unknown;
    professions?: unknown;
    selectedAchievementNames?: unknown;
    /** Libellé de pack (Quête Ocre) ou tarif simple quand aucun palier n'existe. */
    price?: unknown;
}

function cleanArray(raw: unknown): string[] {
    if (!Array.isArray(raw)) return [];
    const out: string[] = [];
    const seen = new Set<string>();
    for (const value of raw) {
        if (typeof value !== "string") continue;
        const trimmed = value.trim();
        if (!trimmed || seen.has(trimmed)) continue;
        seen.add(trimmed);
        out.push(trimmed);
    }
    return out;
}

export function getListingContactOptions(listing: ContactOptionListing): string[] {
    const tiers = Array.isArray(listing.priceTiers)
        ? listing.priceTiers
            .map((raw) => {
                if (!raw || typeof raw !== "object") return null;
                const tier = raw as { label?: unknown; price?: unknown };
                const label = typeof tier.label === "string" ? tier.label.trim() : "";
                const price = typeof tier.price === "string" ? tier.price.trim() : "";
                if (!label) return null;
                return price ? `${label} (${price})` : label;
            })
            .filter((value): value is string => Boolean(value))
        : [];
    if (tiers.length > 0) return [...new Set(tiers)];

    const professions = cleanArray(listing.professions);
    if (professions.length > 0) return professions;

    if (listing.category === "PASSAGE_DONJON") {
        const achievements = cleanArray(listing.selectedAchievementNames);
        return [...new Set(["Passage classique", ...achievements])];
    }
    if (listing.category === "OCRE") {
        const pack = typeof listing.price === "string" ? listing.price.trim() : "";
        return pack ? [pack] : [];
    }
    return [];
}

export type ContactOptionsResolution =
    | { ok: true; options: string[] }
    | { ok: false; error: string };

/**
 * Valide la sélection envoyée par le client contre les options réelles de l'annonce.
 * - aucune option réelle : la sélection doit être vide ;
 * - une seule option réelle : sélection vide = cette option (résumé), sinon elle doit correspondre ;
 * - plusieurs options : au moins une, toutes dans la liste, sans doublon.
 */
export function resolveContactOptionsForSubmit(allowedRaw: string[], submittedRaw: string[]): ContactOptionsResolution {
    const allowed = [...new Set(allowedRaw.map((v) => String(v).trim()).filter(Boolean))];
    const submitted = [...new Set(submittedRaw.map((v) => String(v).trim()).filter(Boolean))];

    if (allowed.length === 0) {
        if (submitted.length > 0) return { ok: false, error: "Options invalides pour ce service." };
        return { ok: true, options: [] };
    }
    if (allowed.length === 1) {
        if (submitted.length === 0) return { ok: true, options: [allowed[0]] };
        if (submitted.length === 1 && submitted[0] === allowed[0]) return { ok: true, options: [allowed[0]] };
        return { ok: false, error: "Options invalides pour ce service." };
    }
    if (submitted.length === 0) {
        return { ok: false, error: "Sélectionne au moins une option pour ce service." };
    }
    if (submitted.some((value) => !allowed.includes(value))) {
        return { ok: false, error: "Options invalides pour ce service." };
    }
    return { ok: true, options: submitted };
}
