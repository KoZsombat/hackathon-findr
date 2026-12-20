import { beforeEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { hackathonHubAdapter } from "./hackathonhub";
import { resetHttpState } from "./http";
import type { FetchContext, FetchLike } from "./registry";

const listFixture = readFileSync(
  new URL("../fixtures/hackathonhub-2027.html", import.meta.url),
  "utf8",
);
const fixtures = new Map<string, string>([
  [
    "https://hackathonhub.eu/events/etherlaken-sprints-ai-edition-matten-bei-interlaken-2027",
    readFileSync(
      new URL("../fixtures/hackathonhub-event-etherlaken.html", import.meta.url),
      "utf8",
    ),
  ],
  [
    "https://hackathonhub.eu/events/ai4life-hackathon-season-one-2027",
    readFileSync(new URL("../fixtures/hackathonhub-event-ai4life.html", import.meta.url), "utf8"),
  ],
  [
    "https://hackathonhub.eu/events/vibecoding-penthouse-game-jam-3-london-2027",
    readFileSync(
      new URL("../fixtures/hackathonhub-event-vibecoding.html", import.meta.url),
      "utf8",
    ),
  ],
]);
const now = new Date("2026-12-20T12:00:00.000Z");
const robotsAllow = "User-agent: *\nAllow: /\n";

function fetchImplFor(
  routes: { list?: string; robots?: string; details?: Map<string, string> },
  calls: string[],
): FetchLike {
  return (async (input: string | URL | Request) => {
    const url = String(input);
    calls.push(url);
    if (url === "https://hackathonhub.eu/robots.txt") {
      return new Response(routes.robots ?? robotsAllow, { status: 200 });
    }
    if (url === "https://hackathonhub.eu/hackathons/2027") {
      return new Response(routes.list ?? listFixture, { status: 200 });
    }
    const detail = routes.details?.get(url);
    if (detail) return new Response(detail, { status: 200 });
    return new Response("not found", { status: 404 });
  }) as FetchLike;
}

describe("hackathonHubAdapter", () => {
  beforeEach(() => resetHttpState());

  test("maps bounded list + detail events with official URLs, formats, deadlines, prizes and travel text", async () => {
    const calls: string[] = [];
    const ctx: FetchContext = {
      fetchImpl: fetchImplFor({ details: fixtures }, calls),
      now,
      rateLimitMs: 0,
    };
    const result = await hackathonHubAdapter.fetch(ctx);

    expect(result.source).toBe("hackathonhub");
    expect(result.state).toBe("ok");
    expect(result.items).toHaveLength(3);
    expect(calls[0]).toBe("https://hackathonhub.eu/robots.txt");
    expect(calls[1]).toBe("https://hackathonhub.eu/hackathons/2027");
    expect(calls.filter((url) => url.includes("/events/"))).toHaveLength(3);

    const etherlaken = result.items.find((item) => item.title.includes("ETHERLAKEN"));
    expect(etherlaken).toMatchObject({
      source: "hackathonhub",
      sourceUrl: "https://hackathonhub.eu/hackathons/2027",
      url: "https://app.sprintd.org/events/etherlaken-ai",
      format: "in-person",
      location: "Matten bei Interlaken, Bern, CH",
      country: "CH",
      startsAt: "2027-01-22T17:00:00.000Z",
      endsAt: "2027-01-24T15:00:00.000Z",
      deadline: "2027-01-15T23:59:00.000Z",
      prize: 2000,
      currency: "CHF",
      travelSupport: "partial",
      verification: "verified",
    });
    expect(etherlaken?.themes).toEqual(["ai", "data-science"]);
    expect(etherlaken?.description).toContain("place to sleep");

    const ai4life = result.items.find((item) => item.title.includes("AI4Life"));
    expect(ai4life).toMatchObject({
      url: "https://ai4life.net/hackathon",
      format: "online",
      location: "Online",
      startsAt: "2027-01-13T00:00:00.000Z",
      endsAt: "2027-01-14T23:59:00.000Z",
      deadline: "2026-12-27T23:59:00.000Z",
      travelSupport: "not-stated",
      verification: "verified",
    });
    expect(ai4life?.country).toBeUndefined();
    expect(ai4life?.prize).toBeUndefined();
    expect(ai4life?.currency).toBeUndefined();
    expect(ai4life?.themes).toEqual(["ai", "bioinformatics", "life-sciences", "healthtech"]);

    const gameJam = result.items.find((item) => item.title.includes("Vibecoding"));
    expect(gameJam).toMatchObject({
      url: "https://luma.com/4545d8jh",
      format: "hybrid",
      location: "London, England, GB",
      country: "GB",
    });
    expect(gameJam?.deadline).toBeUndefined();
    expect(gameJam?.prize).toBeUndefined();
  });

  test("filters past events and skips detail fetches when nothing is upcoming", async () => {
    const calls: string[] = [];
    const result = await hackathonHubAdapter.fetch({
      fetchImpl: fetchImplFor({ details: fixtures }, calls),
      now: new Date("2028-01-01T00:00:00.000Z"),
      rateLimitMs: 0,
    });
    expect(result.state).toBe("ok");
    expect(result.items).toEqual([]);
    expect(calls.some((url) => url.includes("/events/"))).toBe(false);
  });

  test("returns error when robots disallows the list page", async () => {
    const calls: string[] = [];
    const result = await hackathonHubAdapter.fetch({
      fetchImpl: fetchImplFor({ robots: "User-agent: *\nDisallow: /\n", details: fixtures }, calls),
      now,
      rateLimitMs: 0,
    });
    expect(result.state).toBe("error");
    expect(result.items).toEqual([]);
    expect(result.error).toContain("robots.txt");
  });

  test("keeps surviving events when one detail page fails", async () => {
    const partial = new Map(fixtures);
    partial.delete("https://hackathonhub.eu/events/vibecoding-penthouse-game-jam-3-london-2027");
    const result = await hackathonHubAdapter.fetch({
      fetchImpl: fetchImplFor({ details: partial }, []),
      now,
      rateLimitMs: 0,
    });
    expect(result.state).toBe("ok");
    expect(result.items.map((item) => item.title).sort()).toEqual([
      "AI4Life Hackathon - Season One",
      "ETHERLAKEN Sprints · AI Edition",
    ]);
    expect(result.note).toContain("skipped 1");
  });
});
