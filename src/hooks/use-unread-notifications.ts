"use client";

/**
 * Notifications de guilde non lues — **un seul polling par onglet**, partagé par les
 * consommateurs (barre latérale, cloche, modale de réponse service).
 *
 * Avant (audit N-2) : trois composants appelaient `getUnreadNotifications` toutes les 10 s
 * chacun, sans regarder la visibilité de l'onglet → jusqu'à 3 requêtes + 3 contextes par
 * tranche de 10 s même onglet caché. Ici :
 *  · un store par `guildId` et **un seul `setInterval`** tant qu'au moins un composant écoute ;
 *  · pause quand `document.visibilityState !== "visible"` (intervalle arrêté) et reprise
 *    immédiate + refetch sur `visibilitychange` / `focus` ;
 *  · un refetch concurrent est dédupliqué (promesse en vol) ;
 *  · les mutations locales (`removeNotification`, `clearNotifications`) mettent tous les
 *    abonnés à jour sans attendre le prochain sondage.
 */

import { useCallback, useMemo, useSyncExternalStore } from "react";
import {
    getUnreadNotifications,
    type Notification,
} from "@/server/actions/notification-actions";

const POLL_INTERVAL_MS = 10_000;

export type UnreadNotificationsSnapshot = {
    notifications: Notification[];
    isLoading: boolean;
    error: string | null;
};

type Listener = () => void;

type UnreadStore = {
    guildId: string;
    snapshot: UnreadNotificationsSnapshot;
    listeners: Set<Listener>;
    interval: ReturnType<typeof setInterval> | null;
    inFlight: Promise<void> | null;
    onVisibilityChange: (() => void) | null;
    onFocus: (() => void) | null;
};

const stores = new Map<string, UnreadStore>();

const SERVER_SNAPSHOT: UnreadNotificationsSnapshot = {
    notifications: [],
    isLoading: true,
    error: null,
};

function createStore(guildId: string): UnreadStore {
    return {
        guildId,
        snapshot: { notifications: [], isLoading: true, error: null },
        listeners: new Set(),
        interval: null,
        inFlight: null,
        onVisibilityChange: null,
        onFocus: null,
    };
}

function getStore(guildId: string): UnreadStore {
    let store = stores.get(guildId);
    if (!store) {
        store = createStore(guildId);
        stores.set(guildId, store);
    }
    return store;
}

function emit(store: UnreadStore) {
    for (const listener of store.listeners) {
        listener();
    }
}

function patchStore(store: UnreadStore, patch: Partial<UnreadNotificationsSnapshot>) {
    store.snapshot = { ...store.snapshot, ...patch };
    emit(store);
}

function isVisible(): boolean {
    return typeof document === "undefined" || document.visibilityState === "visible";
}

function refreshStore(store: UnreadStore, force = false): Promise<void> {
    if (!force && !isVisible()) return Promise.resolve();
    if (store.inFlight) return store.inFlight;

    const run = (async () => {
        try {
            const res = await getUnreadNotifications(store.guildId);
            if (res.success && res.data) {
                patchStore(store, { notifications: res.data, error: null });
            } else {
                // Ne JAMAIS vider la pastille sur une erreur : on garde le dernier état connu.
                patchStore(store, { error: res.error ?? "Chargement des notifications impossible" });
            }
        } catch {
            patchStore(store, { error: "Chargement des notifications impossible" });
        } finally {
            store.inFlight = null;
            if (store.snapshot.isLoading) {
                patchStore(store, { isLoading: false });
            }
        }
    })();

    store.inFlight = run;
    return run;
}

function startInterval(store: UnreadStore) {
    if (store.interval || typeof window === "undefined") return;
    store.interval = setInterval(() => {
        if (isVisible()) void refreshStore(store);
    }, POLL_INTERVAL_MS);
}

function stopInterval(store: UnreadStore) {
    if (store.interval) {
        clearInterval(store.interval);
        store.interval = null;
    }
}

function startPolling(store: UnreadStore) {
    if (typeof window === "undefined") return;

    const onVisibilityChange = () => {
        if (document.visibilityState === "visible") {
            startInterval(store);
            void refreshStore(store);
        } else {
            stopInterval(store);
        }
    };
    const onFocus = () => {
        if (isVisible()) void refreshStore(store);
    };

    store.onVisibilityChange = onVisibilityChange;
    store.onFocus = onFocus;
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("focus", onFocus);

    if (isVisible()) {
        startInterval(store);
        void refreshStore(store);
    } else {
        // Onglet ouvert en arrière-plan : aucun appel réseau tant qu'il reste caché.
        patchStore(store, { isLoading: true });
    }
}

function stopPolling(store: UnreadStore) {
    stopInterval(store);
    if (typeof window !== "undefined") {
        if (store.onVisibilityChange) {
            document.removeEventListener("visibilitychange", store.onVisibilityChange);
        }
        if (store.onFocus) {
            window.removeEventListener("focus", store.onFocus);
        }
    }
    store.onVisibilityChange = null;
    store.onFocus = null;
}

function subscribeStore(store: UnreadStore, listener: Listener): () => void {
    const wasEmpty = store.listeners.size === 0;
    store.listeners.add(listener);
    if (wasEmpty) startPolling(store);

    return () => {
        store.listeners.delete(listener);
        if (store.listeners.size === 0) {
            stopPolling(store);
            if (stores.get(store.guildId) === store) {
                stores.delete(store.guildId);
            }
        }
    };
}

export function useUnreadNotifications(guildId: string) {
    const store = useMemo(() => getStore(guildId), [guildId]);

    const subscribe = useCallback(
        (listener: Listener) => subscribeStore(store, listener),
        [store],
    );
    const getSnapshot = useCallback(() => store.snapshot, [store]);
    const getServerSnapshot = useCallback(() => SERVER_SNAPSHOT, []);

    const snapshot = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

    const refresh = useCallback(() => refreshStore(store, true), [store]);
    const removeNotification = useCallback(
        (id: string) => {
            patchStore(store, {
                notifications: store.snapshot.notifications.filter((n) => n.id !== id),
            });
        },
        [store],
    );
    const clearNotifications = useCallback(() => {
        patchStore(store, { notifications: [] });
    }, [store]);

    return {
        notifications: snapshot.notifications,
        isLoading: snapshot.isLoading,
        error: snapshot.error,
        refresh,
        removeNotification,
        clearNotifications,
    };
}
