import type { Queue } from "bullmq";

/**
 * File BullMQ **paresseuse** : le constructeur `Queue` ouvre une connexion
 * Redis (`waitUntilReady`) dès son évaluation — le faire au chargement d'un
 * module Next.js transformait une coupure Redis transitoire (redémarrage)
 * en `ConnectionClosedError` pendant une requête quelconque, même quand la
 * file n'était jamais utilisée (ex. status-ping importe `discord-outbox`).
 *
 * Le Proxy n'instancie la file qu'au premier accès réel (`add`, `getJob`…).
 */
export function lazyQueue<T extends Queue>(create: () => T): T {
    let instance: T | undefined;
    return new Proxy({} as T, {
        get(_target, property) {
            instance ??= create();
            const value = Reflect.get(instance, property, instance);
            return typeof value === "function" ? value.bind(instance) : value;
        },
        set(_target, property, value) {
            instance ??= create();
            return Reflect.set(instance, property, value, instance);
        },
        has(_target, property) {
            instance ??= create();
            return Reflect.has(instance, property);
        },
        ownKeys() {
            instance ??= create();
            return Reflect.ownKeys(instance);
        },
        getOwnPropertyDescriptor(_target, property) {
            instance ??= create();
            return Reflect.getOwnPropertyDescriptor(instance, property);
        },
    });
}
