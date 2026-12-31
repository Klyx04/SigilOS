import { Queue } from "bullmq";
import { defaultQueueOptions } from "./metamob-queue";
import { lazyQueue } from "./lazy-queue";

// File du rafraîchissement automatique de la Galerie Stuff (worker stuff-refresh-worker.ts).
export const STUFF_REFRESH_QUEUE_NAME = "sigilos-stuff-refresh";

const globalForQueue = global as unknown as { stuffRefreshQueue: Queue | undefined };

export const stuffRefreshQueue = lazyQueue<Queue>(() => {
    globalForQueue.stuffRefreshQueue ??= new Queue(STUFF_REFRESH_QUEUE_NAME, defaultQueueOptions);
    return globalForQueue.stuffRefreshQueue!;
});
