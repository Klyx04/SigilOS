/**
 * Mutualisation des recherches identiques simultanées (vague 4).
 *
 * Deux appels concurrents avec la même clé partagent une seule promesse ;
 * l'entrée est retirée dès la fin (pas de cache, pas de stockage). La carte
 * est bornée pour que la mémoire reste maîtrisée.
 */
export type CopilotCoalescer = {
    run<T>(key: string, fn: () => Promise<T>): Promise<T>;
    size(): number;
};

export function createCoalescer(options: { maxEntries?: number } = {}): CopilotCoalescer {
    const maxEntries = Math.max(1, options.maxEntries ?? 200);
    const inFlight = new Map<string, Promise<unknown>>();
    return {
        run<T>(key: string, fn: () => Promise<T>): Promise<T> {
            const existing = inFlight.get(key);
            if (existing) return existing as Promise<T>;
            if (inFlight.size >= maxEntries) {
                try {
                    return Promise.resolve(fn());
                } catch (error) {
                    return Promise.reject(error);
                }
            }
            let started: Promise<T>;
            try {
                started = Promise.resolve(fn());
            } catch (error) {
                return Promise.reject(error);
            }
            const promise = started.finally(() => {
                if (inFlight.get(key) === promise) inFlight.delete(key);
            });
            inFlight.set(key, promise);
            return promise;
        },
        size(): number {
            return inFlight.size;
        },
    };
}

/** Instance partagée par la route API (une seule par processus). */
export const copilotCoalescer = createCoalescer({ maxEntries: 200 });
