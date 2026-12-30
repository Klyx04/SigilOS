/**
 * Sérialise récursivement les `Date` en ISO 8601 à la frontière Server -> Client.
 *
 * Les DTO des server actions déclarent parfois `Date` (services, marché) alors que
 * les anciens `JSON.parse(JSON.stringify(...))` des pages les transformaient en
 * chaînes au runtime. On garde le contrat de type TS côté client tout en produisant
 * des valeurs explicitement sérialisables (aucun objet `Date` ne traverse RSC).
 */
export function serializeDates<T>(value: T): T {
    if (value instanceof Date) {
        return value.toISOString() as unknown as T;
    }
    if (Array.isArray(value)) {
        return value.map((entry) => serializeDates(entry)) as unknown as T;
    }
    if (value && typeof value === "object") {
        const proto = Object.getPrototypeOf(value);
        if (proto !== Object.prototype && proto !== null) return value;
        const out: Record<string, unknown> = {};
        for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
            out[key] = serializeDates(entry);
        }
        return out as T;
    }
    return value;
}
