/**
 * Présence WebSocket — pas de mule fantôme quand un socket change de personnage.
 *
 * Un même socket peut se ré-abonner (join) ou battre (heartbeat) avec un autre
 * `characterSlot` : l'ancienne entrée Redis doit être retirée tout de suite, sinon
 * l'ancien personnage reste « en ligne » jusqu'au TTL de 45 s.
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const SERVER = "src/server/websocket/guide-presence.ts";
const read = () => readFileSync(path.join(process.cwd(), SERVER), "utf8");

describe("guide-presence — changement de personnage/surface", () => {
  it("le join nettoie l'ancienne clé et l'ancienne surface avant de réenregistrer", () => {
    const code = read();
    const start = code.indexOf("async function handleJoin");
    const end = code.indexOf("async function handleLeave", start);
    const block = code.slice(start, end);
    expect(block).toContain("previousKey");
    expect(block).toContain("previousSurface");
    expect(block).toContain("previousGuildId");
    expect(block).toContain("previousGuideSlug");
    expect(block).toContain("unregisterActiveGuideSocket(socket)");
    expect(block).toContain("hasActiveGuideSocketForSurface(previousKey, previousSurface)");
    expect(block).toContain("previousGuildId ?? data.guildId");
    expect(block).toContain("previousGuideSlug ?? data.guideSlug");
    expect(block).toContain("registerActiveGuideSocket(socket, nextKey, surface)");
  });

  it("le heartbeat retire l'ancien personnage quand le characterSlot ou la surface change", () => {
    const code = read();
    const start = code.indexOf("async function handleHeartbeat");
    const end = code.indexOf("return { handleJoin", start);
    const block = code.slice(start, end);
    expect(block).toContain("previousKey");
    expect(block).toContain("nextKey");
    expect(block).toContain("previousGuildId");
    expect(block).toContain("previousGuideSlug");
    // La surface entrante est relue depuis le heartbeat (sinon la branche surface est morte).
    expect(block).toContain("typeof data.surface === \"string\" ? normalizePresenceSurface(data.surface) : undefined");
    expect(block).toContain("unregisterActiveGuideSocket(socket)");
    expect(block).toContain("hasActiveGuideSocketForSurface(previousKey, previousSurface)");
    expect(block).toContain("registerActiveGuideSocket(socket, nextKey, surface)");
    // Le heartbeat met aussi à jour les clés du socket pour le leave/disconnect suivant.
    expect(block).toContain("socket.data.guideGuildId = data.guildId");
    expect(block).toContain("socket.data.guideSlugKey = data.guideSlug");
  });

  it("le départ d'un onglet ne retire pas la présence si un autre socket de la même surface reste", () => {
    const code = read();
    const start = code.indexOf("async function notifyGuideLeave");
    const end = code.indexOf("async function handleLeave", start);
    const block = code.slice(start, end);
    expect(block).toContain("hasActiveGuideSocketForSurface(key, surface)");
    expect(block).toMatch(/if \(!hasActiveGuideSocketForSurface\(key, surface\)\)\s*\{\s*await clearPresenceSurface/s);
    expect(code).toContain("function hasActiveGuideSocketForSurface(");
  });
});
