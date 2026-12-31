import { Queue } from "bullmq";
import { defaultQueueOptions } from "./metamob-queue";
import { lazyQueue } from "./lazy-queue";

// File du contrôle de santé des skins de la galerie (skin-cleanup-worker.ts).
export const SKIN_CLEANUP_QUEUE_NAME = "sigilos-skin-cleanup";

const globalForQueue = global as unknown as { skinCleanupQueue: Queue | undefined };

export const skinCleanupQueue = lazyQueue<Queue>(() => {
    globalForQueue.skinCleanupQueue ??= new Queue(SKIN_CLEANUP_QUEUE_NAME, defaultQueueOptions);
    return globalForQueue.skinCleanupQueue!;
});
