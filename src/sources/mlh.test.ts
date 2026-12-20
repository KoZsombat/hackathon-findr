import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { mlhAdapter } from "./mlh";
import type { FetchLike } from "./registry";

const seasonFixture = readFileSync(new URL("../fixtures/mlh-season.html", import.meta.url), "utf8");
const emptySeason = `<script data-page="app" type="application/json">${JSON.stringify({
  props: { upcomingEvents: [], pastEvents: [] },
})}</script>`;
const now = new Date("2026-12-20T12:00:00.000Z");

describe("mlhAdapter", () => {
  test("maps upcoming in-person season events from embedded page data", async () => {
    const calls: string[] = [];
    const fetchImpl = (async (input: string | URL | Request) => {
      const url = String(input);
      calls.push(url);
      return new Response(url.includes("/seasons/2027/") ? seasonFixture : emptySeason, {
        status: 200,
      });
    }) as FetchLike;

    const result = await mlhAdapter.fetch({ fetchImpl, now });

    expect(result.source).toBe("mlh");
    expect(result.state).toBe("ok");
    expect(calls.some((url) => url.includes("/seasons/2027/events"))).toBe(true);
    expect(result.items).toHaveLength(2);
    expect(result.items[0]).toMatchObject({
      source: "mlh",
      title: "Hack Canada 2027",
      url: "https://hackcanada.org",
      format: "in-person",
      location: "Toronto, Ontario",
      country: "CA",
      startsAt: "2027-01-08T22:00:00Z",
      endsAt: "2027-01-10T22:00:00Z",
      verification: "verified",
    });
    expect(result.items[0]?.themes).toContain("Hardware");
    expect(result.items[0]?.sourceUrl).toBe("https://www.mlh.com/seasons/2027/events");
  });

  test("returns an error result when a season page is unavailable", async () => {
    const fetchImpl = (async () => new Response("not found", { status: 404 })) as FetchLike;
    const result = await mlhAdapter.fetch({ fetchImpl, now });
    expect(result.state).toBe("error");
    expect(result.items).toEqual([]);
    expect(result.error).toContain("404");
  });
});
