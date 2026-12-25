import { describe, expect, it } from "vitest";
import { createFailFastGate } from "@/lib/fail-fast-gate";

describe("fail-fast-gate — plafond de concurrence", () => {
    it("refuse au-delà du maximum et libère un créneau au release", () => {
        const gate = createFailFastGate(2);
        expect(gate.tryAcquire()).toBe(true);
        expect(gate.tryAcquire()).toBe(true);
        expect(gate.tryAcquire()).toBe(false);
        expect(gate.active).toBe(2);

        gate.release();
        expect(gate.active).toBe(1);
        expect(gate.tryAcquire()).toBe(true);
    });

    it("release ne descend jamais sous zéro", () => {
        const gate = createFailFastGate(1);
        gate.release();
        expect(gate.active).toBe(0);
        expect(gate.tryAcquire()).toBe(true);
    });

    it("refuse un maximum invalide", () => {
        expect(() => createFailFastGate(0)).toThrow();
        expect(() => createFailFastGate(2.5)).toThrow();
    });
});
