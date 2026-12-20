import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { hackclubAdapter } from "./hackclub";
import type { FetchLike } from "./registry";

const fixture = readFileSync(new URL("../fixtures/hackclub-events.json", import.meta.url), "utf8");
const now = new Date("2026-12-20T12:00:00.000Z");

describe("hackclubAdapter", () => {
  test("maps upcoming virtual and in-person events and filters past ones", async () => {
    const fetchImpl = (async (input: string | URL | Request) => {
      expect(String(input)).toBe("https://hackathons.hackclub.com/api/events/all/");
      const rows = JSON.parse(fixture);
      rows.push({
        id: "past",
        name: "Past Hack",
        website: "https://past.example",
        start: "2026-01-01T00:00:00.000Z",
        end: "2026-01-02T00:00:00.000Z",
        virtual: true,
        hybrid: false,
      });
      return new Response(JSON.stringify(rows), { status: 200 });
    }) as FetchLike;

    const result = await hackclubAdapter.fetch({ fetchImpl, now });

    expect(result.source).toBe("hackclub");
    expect(result.state).toBe("ok");
    expect(result.items).toHaveLength(3);
    expect(result.items[0]).toMatchObject({
      source: "hackclub",
      title: "Godawari Hacks 2.0",
      url: "https://hack.godawari.edu.np",
      format: "in-person",
      location: "Īṭahari̇̄, Province 1, Nepal",
      country: "NP",
      startsAt: "2026-12-26T11:00:00.000Z",
      endsAt: "2026-12-27T17:45:00.000Z",
      verification: "verified",
    });
    expect(result.items[1]).toMatchObject({
      title: "Syntax Hacks 2026",
      format: "online",
    });
    expect(result.items[1]?.location).toBeUndefined();
    expect(result.items[2]?.format).toBe("online");
    expect(result.items[0]?.sourceUrl).toBe("https://hackathons.hackclub.com/api/events/all/");
  });

  test("keeps hybrid events as hybrid", async () => {
    const fetchImpl = (async () =>
      new Response(
        JSON.stringify([
          {
            id: "hybrid",
            name: "Hybrid Hack",
            website: "https://hybrid.example",
            start: "2027-02-01T00:00:00.000Z",
            end: "2027-02-02T00:00:00.000Z",
            city: "Budapest",
            country: "Hungary",
            countryCode: "HU",
            virtual: true,
            hybrid: true,
          },
        ]),
        { status: 200 },
      )) as FetchLike;
    const result = await hackclubAdapter.fetch({ fetchImpl, now });
    expect(result.items[0]?.format).toBe("hybrid");
    expect(result.items[0]?.country).toBe("HU");
  });

  test("returns an error result on non-OK responses", async () => {
    const fetchImpl = (async () => new Response("bad gateway", { status: 502 })) as FetchLike;
    const result = await hackclubAdapter.fetch({ fetchImpl, now });
    expect(result.state).toBe("error");
    expect(result.items).toEqual([]);
    expect(result.error).toContain("502");
  });
});
