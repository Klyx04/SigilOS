import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  computeTicketChannelOrder,
  sortTicketChannelsForState,
  ticketChannelStateRank,
} from "@/lib/tickets/channel-order";

const read = (path: string) => readFileSync(path, "utf8");

describe("tickets — tri des salons Discord par état (règle pure)", () => {
  it("range OPEN → CLAIMED → stand-by → fermé", () => {
    expect(ticketChannelStateRank({ status: "OPEN" })).toBe(0);
    expect(ticketChannelStateRank({ status: "CLAIMED" })).toBe(1);
    expect(ticketChannelStateRank({ status: "PENDING_USER" })).toBe(1);
    expect(ticketChannelStateRank({ status: "OPEN", standBy: { at: "2026-12-23T00:00:00Z" } })).toBe(2);
    expect(ticketChannelStateRank({ status: "CLOSED" })).toBe(3);
  });

  it("trie par état, priorité puis ancienneté", () => {
    const sorted = sortTicketChannelsForState([
      { discordChannelId: "closed", ticketNumber: 1, status: "CLOSED" },
      { discordChannelId: "standby", ticketNumber: 2, status: "OPEN", standBy: { at: "x" } },
      { discordChannelId: "claimed", ticketNumber: 3, status: "CLAIMED" },
      { discordChannelId: "urgent", ticketNumber: 9, status: "OPEN", priority: 2 },
      { discordChannelId: "new", ticketNumber: 4, status: "OPEN" },
    ]);
    expect(sorted.map((ticket) => ticket.discordChannelId)).toEqual([
      "urgent",
      "new",
      "claimed",
      "standby",
      "closed",
    ]);
  });

  it("calcule un PATCH batch par catégorie en gardant les salons non-tickets devant", () => {
    const updates = computeTicketChannelOrder({
      channels: [
        { id: "general", position: 0, parentId: "cat" },
        { id: "t-closed", position: 1, parentId: "cat" },
        { id: "t-open", position: 2, parentId: "cat" },
        { id: "t-standby", position: 3, parentId: "cat" },
        { id: "elsewhere", position: 0, parentId: "other" },
      ],
      tickets: [
        { discordChannelId: "t-closed", ticketNumber: 1, status: "CLOSED" },
        { discordChannelId: "t-open", ticketNumber: 2, status: "OPEN" },
        { discordChannelId: "t-standby", ticketNumber: 3, status: "OPEN", standBy: { at: "x" } },
      ],
    });
    expect(updates).toEqual([
      { id: "general", position: 0 },
      { id: "t-open", position: 1 },
      { id: "t-standby", position: 2 },
      { id: "t-closed", position: 3 },
    ]);
  });

  it("n'envoie rien quand l'ordre est déjà bon", () => {
    const updates = computeTicketChannelOrder({
      channels: [
        { id: "t-open", position: 0, parentId: "cat" },
        { id: "t-closed", position: 1, parentId: "cat" },
      ],
      tickets: [
        { discordChannelId: "t-open", ticketNumber: 1, status: "OPEN" },
        { discordChannelId: "t-closed", ticketNumber: 2, status: "CLOSED" },
      ],
    });
    expect(updates).toEqual([]);
  });
});

describe("tickets — câblage Discord", () => {
  it("l'API batch vérifie la réponse et le serveur resynchronise les transitions", () => {
    const discord = read("src/server/discord.ts");
    expect(discord).toContain("export async function setGuildChannelPositions");
    expect(discord).toContain("if (!res.ok)");
    const actions = read("src/server/actions/ticket-bot-actions.ts");
    expect(actions).toContain("scheduleTicketChannelOrderSync(");
    expect(actions).toContain("syncTicketChannelOrderForGuild");
    const cron = read("src/app/api/cron/sync-members/route.ts");
    expect(cron).toContain("syncTicketChannelOrderForGuild(guildId, guild)");
  });
});
