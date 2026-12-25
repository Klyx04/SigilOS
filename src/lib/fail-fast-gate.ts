/**
 * Portillon de concurrence « fail-fast » (en mémoire, par process).
 *
 * Sert à plafonner le nombre de requêtes coûteuses simultanées (fetch amont +
 * Sharp + écriture disque) : au-delà du maximum, l'appelant refuse poliment
 * (placeholder / 503) au lieu de laisser grossir une file non bornée qui
 * saturerait la mémoire du process.
 */
export interface FailFastGate {
    tryAcquire(): boolean;
    release(): void;
    readonly active: number;
}

export function createFailFastGate(maxConcurrent: number): FailFastGate {
    if (!Number.isInteger(maxConcurrent) || maxConcurrent <= 0) {
        throw new Error("maxConcurrent must be a positive integer");
    }
    let active = 0;
    return {
        tryAcquire() {
            if (active >= maxConcurrent) return false;
            active += 1;
            return true;
        },
        release() {
            if (active > 0) active -= 1;
        },
        get active() {
            return active;
        },
    };
}
