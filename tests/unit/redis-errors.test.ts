import { describe, expect, it, vi } from "vitest";

vi.mock("bullmq", () => {
    class FakeQueue {
        static instances = 0;
        constructor() {
            FakeQueue.instances++;
        }
        add = vi.fn();
    }
    return { Queue: FakeQueue };
});
vi.mock("@/lib/redis", () => ({ redis: { status: "end" } }));

import { isRedisUnavailableError } from "@/lib/redis-errors";
import { metamobQueue } from "@/lib/queue/metamob-queue";
import { discordOutboxQueue } from "@/lib/queue/discord-outbox-queue";
import { Queue } from "bullmq";

describe("isRedisUnavailableError — indisponibilité Redis transitoire", () => {
    it("reconnaît Connection is closed / ConnectionClosedError / coupures réseau", () => {
        expect(isRedisUnavailableError(new Error("Connection is closed."))).toBe(true);
        const closed = new Error("Connection is closed.");
        closed.name = "ConnectionClosedError";
        expect(isRedisUnavailableError(closed)).toBe(true);
        expect(isRedisUnavailableError({ code: "ECONNRESET" })).toBe(true);
        expect(isRedisUnavailableError({ code: "ECONNREFUSED" })).toBe(true);
        expect(isRedisUnavailableError("Connection is closed.")).toBe(true);
    });

    it("une vraie erreur inconnue reste non classée (fail-loud)", () => {
        expect(isRedisUnavailableError(new Error("WRONGTYPE operation"))).toBe(false);
        expect(isRedisUnavailableError({ code: "ERR_SOMETHING" })).toBe(false);
        expect(isRedisUnavailableError(null)).toBe(false);
        expect(isRedisUnavailableError(undefined)).toBe(false);
    });
});

describe("files BullMQ — instanciation paresseuse", () => {
    it("importer les modules de file ne crée AUCUNE Queue (donc aucune connexion Redis)", () => {
        const fake = Queue as unknown as { instances: number };
        // Aucun accès de propriété n'a été fait sur les proxys à l'import.
        expect(fake.instances).toBe(0);
        expect(typeof metamobQueue).toBe("object");
        expect(typeof discordOutboxQueue).toBe("object");
        expect(fake.instances).toBe(0);
    });

    it("le premier accès réel instancie la file une seule fois (singleton)", () => {
        const fake = Queue as unknown as { instances: number };
        const add = metamobQueue.add;
        expect(typeof add).toBe("function");
        expect(fake.instances).toBe(1);
        void metamobQueue.getJob;
        expect(fake.instances).toBe(1);
        const outboxAdd = discordOutboxQueue.add;
        expect(typeof outboxAdd).toBe("function");
        expect(fake.instances).toBe(2);
    });
});
