import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { devpostAdapter, parseDevpostDates } from "./devpost";
import type { FetchContext, FetchLike } from "./registry";

const fixture = readFileSync(
  new URL("../fixtures/devpost-hackathons.json", import.meta.url),
  "utf8",
);
const now = new Date("2026-12-20T12:00:00.000Z");

describe("devpostAdapter", () => {
  test("maps online open hackathons with parsed dates, prize and themes", async () => {
    const calls: string[] = [];
    const fetchImpl = (async (input: string | URL | Request) => {
      const url = String(input);
      calls.push(url);
      return new Response(fixture, { status: 200 });
    }) as FetchLike;
    const ctx: FetchContext = { fetchImpl, now };

    const result = await devpostAdapter.fetch(ctx);

    expect(result.source).toBe("devpost");
    expect(result.state).toBe("ok");
    expect(calls[0]).toContain("status%5B%5D=open");
    expect(result.items).toHaveLength(4);
    expect(result.items[0]).toMatchObject({
      source: "devpost",
      title: "Codegeist 2026: Build with context. Ship with confidence.",
      url: "https://codegeist2026.devpost.com/",
      format: "online",
      startsAt: "2026-10-27T00:00:00.000Z",
      endsAt: "2026-12-22T23:59:59.000Z",
      prize: 120000,
      currency: "USD",
    });
    expect(result.items[0]?.themes).toContain("Machine Learning/AI");
    expect(result.items[0]?.sourceUrl).toBe("https://devpost.com/api/hackathons");
    expect(result.items[1]?.startsAt).toBe("2026-11-11T00:00:00.000Z");
    expect(result.items[1]?.endsAt).toBe("2027-01-11T23:59:59.000Z");
  });

  test("parses shared-month day ranges and single-day dates", () => {
    expect(parseDevpostDates("Dec 10 - 26, 2026")).toEqual({
      startsAt: "2026-12-10T00:00:00.000Z",
      endsAt: "2026-12-26T23:59:59.000Z",
    });
    expect(parseDevpostDates("Dec 20 - Jan 5, 2027")).toEqual({
      startsAt: "2026-12-20T00:00:00.000Z",
      endsAt: "2027-01-05T23:59:59.000Z",
    });
    expect(parseDevpostDates("Feb 06, 2027")).toEqual({
      startsAt: "2027-02-06T00:00:00.000Z",
      endsAt: "2027-02-06T23:59:59.000Z",
    });
  });

  test("returns an error result instead of throwing when the source fails", async () => {
    const fetchImpl = (async () =>
      new Response("upstream unavailable", { status: 503 })) as FetchLike;
    const result = await devpostAdapter.fetch({ fetchImpl, now });
    expect(result.state).toBe("error");
    expect(result.items).toEqual([]);
    expect(result.error).toContain("503");
  });
});
