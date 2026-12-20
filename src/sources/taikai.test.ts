import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import type { FetchContext, FetchLike } from "./registry";
import { taikaiAdapter } from "./taikai";

const fixture = readFileSync(
  new URL("../fixtures/taikai-challenges.json", import.meta.url),
  "utf8",
);
const now = new Date("2026-12-20T12:00:00.000Z");

describe("taikaiAdapter", () => {
  test("maps active future challenges from unordered steps and filters past ACTIVE rows", async () => {
    const calls: string[] = [];
    const fetchImpl = (async (input: string | URL | Request) => {
      const url = String(input);
      calls.push(url);
      expect(url).toContain("https://api.taikai.network/api/graphql");
      expect(url).toContain("publishInfo");
      const query = new URL(url).searchParams.get("query") ?? "";
      expect(query).not.toMatch(/\bpage\s*:/);
      return new Response(fixture, { status: 200 });
    }) as FetchLike;
    const ctx: FetchContext = { fetchImpl, now };

    const result = await taikaiAdapter.fetch(ctx);

    expect(result.source).toBe("taikai");
    expect(result.state).toBe("ok");
    expect(calls).toHaveLength(1);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      source: "taikai",
      sourceUrl: "https://api.taikai.network/api/graphql",
      title: "Elysium Precompiles Hackathon",
      url: "https://taikai.network/en/kinetiq/hackathons/ElysiumPrecompilesHackathon/",
      format: "online",
      startsAt: "2026-12-15T15:00:00.000Z",
      endsAt: "2027-02-15T05:00:00.000Z",
      deadline: "2027-01-21T05:00:00.000Z",
      prize: 100000,
      currency: "USD",
      verification: "verified",
    });
    expect(result.items[0]?.themes).toEqual(
      expect.arrayContaining([
        "Fintech",
        "Cryptocurrency",
        "Coingecko bounty",
        "Elysium main track",
      ]),
    );
    expect(result.items[0]?.description).toContain("Build with Elysium precompiles");
  });

  test("maps MIXED as hybrid and omits zero prizes", async () => {
    const payload = JSON.parse(fixture);
    payload.data.challenges = [
      {
        ...payload.data.challenges[0],
        eventAttendanceMode: "MIXED",
        prize: 0,
        prizeCurrency: { name: "USD" },
      },
    ];
    const fetchImpl = (async () =>
      new Response(JSON.stringify(payload), { status: 200 })) as FetchLike;
    const result = await taikaiAdapter.fetch({ fetchImpl, now });
    expect(result.items[0]?.format).toBe("hybrid");
    expect(result.items[0]?.prize).toBeUndefined();
    expect(result.items[0]?.currency).toBeUndefined();
  });

  test("maps INPERSON and keeps a future in-person challenge without invented location", async () => {
    const payload = JSON.parse(fixture);
    payload.data.challenges = [
      {
        ...payload.data.challenges[1],
        id: "future-inperson",
        name: "Future In Person Hack",
        slug: "FutureInPersonHack",
        eventAttendanceMode: "INPERSON",
        startParticipantRegistrationDate: "2027-02-01T00:00:00.000Z",
        endParticipantRegistrationDate: "2027-03-01T00:00:00.000Z",
        currentStep: { name: "Registration", startDate: "2027-02-01T00:00:00.000Z" },
        steps: [{ name: "Registration", startDate: "2027-02-01T00:00:00.000Z" }],
        organization: { name: "Kinetiq", slug: "kinetiq" },
      },
    ];
    const fetchImpl = (async () =>
      new Response(JSON.stringify(payload), { status: 200 })) as FetchLike;
    const result = await taikaiAdapter.fetch({ fetchImpl, now });
    expect(result.items[0]).toMatchObject({
      format: "in-person",
      startsAt: "2027-02-01T00:00:00.000Z",
      endsAt: "2027-02-01T00:00:00.000Z",
      verification: "verified",
    });
    expect(result.items[0]?.location).toBeUndefined();
    expect(result.items[0]?.country).toBeUndefined();
    expect(result.items[0]?.travelSupport).toBeUndefined();
  });

  test("treats GraphQL payload errors as a source error even on HTTP 200", async () => {
    const fetchImpl = (async () =>
      new Response(JSON.stringify({ errors: [{ message: "Cannot query field startDate" }] }), {
        status: 200,
      })) as FetchLike;
    const result = await taikaiAdapter.fetch({ fetchImpl, now });
    expect(result.state).toBe("error");
    expect(result.items).toEqual([]);
    expect(result.error).toContain("Cannot query field startDate");
  });

  test("returns error on HTTP failure", async () => {
    const fetchImpl = (async () => new Response("upstream down", { status: 503 })) as FetchLike;
    const result = await taikaiAdapter.fetch({ fetchImpl, now });
    expect(result.state).toBe("error");
    expect(result.items).toEqual([]);
    expect(result.error).toContain("503");
  });
});
