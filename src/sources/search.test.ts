import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { HostRateLimiter } from "./http";
import { defaultAdapters, type FetchContext, type FetchLike } from "./registry";
import { createSearchAdapter, SEARCH_QUERIES } from "./search";

const fixture = readFileSync(new URL("../fixtures/google-cse.json", import.meta.url), "utf8");
const now = new Date("2026-12-20T12:00:00.000Z");
const env = {
  GOOGLE_CSE_API_KEY: "test-api-key-secret",
  GOOGLE_CSE_CX: "test-cx-123",
};

function ctxFor(fetchImpl: FetchLike, extra?: Partial<FetchContext>): FetchContext {
  return { fetchImpl, now, rateLimitMs: 0, ...extra };
}

describe("searchAdapter configuration", () => {
  test("returns disabled with a clear reason and performs no fetch when keys are missing", async () => {
    let calls = 0;
    const forbiddenFetch = (async () => {
      calls++;
      return new Response(fixture, { status: 200 });
    }) as FetchLike;
    const injectedNow = new Date("2027-01-02T03:04:05.000Z");

    const adapter = createSearchAdapter({
      env: {},
      fetchImpl: forbiddenFetch,
      now: () => injectedNow,
    });
    const result = await adapter.fetch(ctxFor(forbiddenFetch));

    expect(result.source).toBe("search");
    expect(result.state).toBe("disabled");
    expect(result.items).toEqual([]);
    expect(result.fetchedAt).toBe(injectedNow.toISOString());
    expect(result.note).toContain("disabled");
    expect(result.note).toContain("GOOGLE_CSE_API_KEY");
    expect(result.note).toContain("GOOGLE_CSE_CX");
    expect(calls).toBe(0);

    const partial = await createSearchAdapter({
      env: { GOOGLE_CSE_API_KEY: "only-key" },
      fetchImpl: forbiddenFetch,
    }).fetch(ctxFor(forbiddenFetch));
    expect(partial.state).toBe("disabled");
    expect(partial.note).toContain("GOOGLE_CSE_CX");
    expect(partial.note).not.toContain("GOOGLE_CSE_API_KEY,");
    expect(calls).toBe(0);
  });

  test("registry defaultAdapters wires the search adapter disabled when env keys are absent", async () => {
    const adapters = defaultAdapters({ env: {} });
    expect(adapters.map((adapter) => adapter.name)).toEqual([
      "devpost",
      "mlh",
      "hackclub",
      "taikai",
      "hackathonhub",
      "university",
      "search",
    ]);
    const search = adapters.find((adapter) => adapter.name === "search");
    expect(search).toBeDefined();
    let calls = 0;
    const forbiddenFetch = (async () => {
      calls++;
      return new Response(fixture, { status: 200 });
    }) as FetchLike;
    const result = await search?.fetch(ctxFor(forbiddenFetch));
    expect(result?.state).toBe("disabled");
    expect(result?.note).toContain("missing");
    expect(calls).toBe(0);
  });
});

describe("searchAdapter Google CSE JSON API", () => {
  test("uses the official endpoint and capped research queries, filters invalid links and sanitizes hits", async () => {
    const calls: string[] = [];
    const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      calls.push(url);
      const parsed = new URL(url);
      expect(parsed.origin).toBe("https://www.googleapis.com");
      expect(parsed.pathname).toBe("/customsearch/v1");
      expect(parsed.searchParams.get("key")).toBe(env.GOOGLE_CSE_API_KEY);
      expect(parsed.searchParams.get("cx")).toBe(env.GOOGLE_CSE_CX);
      expect(parsed.searchParams.get("num")).toBe("10");
      expect(parsed.searchParams.get("q")).toBeTruthy();
      expect(new Headers(init?.headers).get("accept")).toBe("application/json");
      return new Response(fixture, { status: 200 });
    }) as FetchLike;

    const adapter = createSearchAdapter({ env, fetchImpl, now: () => now });
    const result = await adapter.fetch(ctxFor(fetchImpl));

    expect(result.source).toBe("search");
    expect(result.state).toBe("ok");
    expect(result.fetchedAt).toBe(now.toISOString());
    expect(result.note).toBeUndefined();
    expect(calls).toHaveLength(6);
    for (const call of calls) {
      const query = new URL(call).searchParams.get("q") ?? "";
      expect(SEARCH_QUERIES).toContain(query);
      expect(call).not.toContain("google.com/search");
    }

    expect(result.items).toHaveLength(2);
    const bme = result.items.find((item) => item.url === "https://bme.hu/hackathon-2027");
    expect(bme).toMatchObject({
      source: "search",
      title: "Hackathon Budapest 2027 & more",
      format: "hybrid",
      country: "HU",
      verification: "unverified",
    });
    expect(bme?.startsAt).toBeUndefined();
    expect(bme?.endsAt).toBeUndefined();
    expect(bme?.deadline).toBeUndefined();
    expect(bme?.travelSupport).toBeUndefined();
    expect(bme?.description).not.toContain("<");
    expect(bme?.description).toContain("online & in-person");
    expect(bme?.sourceUrl).toContain("www.googleapis.com/customsearch/v1");
    expect(bme?.sourceUrl).not.toContain(env.GOOGLE_CSE_API_KEY);

    const obuda = result.items.find((item) => item.url === "https://uni-obuda.hu/hackathon-2027");
    expect(obuda).toMatchObject({
      title: "Óbudai Egyetem hackathon 2027",
      format: "in-person",
      country: "HU",
      verification: "unverified",
    });

    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain(env.GOOGLE_CSE_API_KEY);
    expect(result.items.every((item) => item.url.startsWith("http"))).toBe(true);
    expect(result.items.some((item) => item.title.includes("localhost"))).toBe(false);
    expect(result.items.some((item) => item.title.includes("bad scheme"))).toBe(false);
    expect(result.items.some((item) => item.title.includes("duplicate"))).toBe(false);
    expect(result.items.some((item) => item.title.includes("Unrelated"))).toBe(false);
  });

  test("respects query/item caps and rate-limits consecutive Google requests", async () => {
    const sleeps: number[] = [];
    let clock = 0;
    const calls: string[] = [];
    const fetchImpl = (async (input: string | URL | Request) => {
      calls.push(String(input));
      return new Response(fixture, { status: 200 });
    }) as FetchLike;
    const adapter = createSearchAdapter({
      env,
      fetchImpl,
      queries: SEARCH_QUERIES,
      maxQueries: 2,
      maxItems: 10,
      rateLimiter: new HostRateLimiter(1000),
    });
    const result = await adapter.fetch(
      ctxFor(fetchImpl, {
        rateLimitMs: 1000,
        clock: () => clock,
        sleep: async (ms) => {
          sleeps.push(ms);
          clock += ms;
        },
      }),
    );
    expect(calls).toHaveLength(2);
    expect(sleeps).toEqual([1000]);
    expect(result.items).toHaveLength(2);
    expect(result.state).toBe("ok");
  });

  test("returns ok with a redacted partial note when some queries fail", async () => {
    const calls: string[] = [];
    const fetchImpl = (async (input: string | URL | Request) => {
      const url = String(input);
      calls.push(url);
      const query = new URL(url).searchParams.get("q");
      if (query === "q-fail") throw new Error(`network failed with ${env.GOOGLE_CSE_API_KEY}`);
      return new Response(fixture, { status: 200 });
    }) as FetchLike;
    const adapter = createSearchAdapter({
      env,
      fetchImpl,
      queries: ["q-ok-1", "q-fail", "q-ok-2"],
      maxQueries: 3,
      maxItems: 10,
    });
    const result = await adapter.fetch(ctxFor(fetchImpl));
    expect(calls).toHaveLength(3);
    expect(result.state).toBe("ok");
    expect(result.items).toHaveLength(2);
    expect(result.note).toContain("partial");
    expect(result.note).toContain("network failed");
    expect(result.note).not.toContain(env.GOOGLE_CSE_API_KEY);
    expect(result.note).toContain("[redacted]");
    expect(JSON.stringify(result)).not.toContain(env.GOOGLE_CSE_API_KEY);
  });

  test("returns an error with redacted secret when every query fails", async () => {
    let calls = 0;
    const fetchImpl = (async () => {
      calls++;
      throw new Error(`boom ${env.GOOGLE_CSE_API_KEY}`);
    }) as FetchLike;
    const adapter = createSearchAdapter({
      env,
      fetchImpl,
      queries: ["q-1", "q-2"],
      maxQueries: 2,
    });
    const result = await adapter.fetch(ctxFor(fetchImpl));
    expect(calls).toBe(2);
    expect(result.state).toBe("error");
    expect(result.items).toEqual([]);
    expect(result.error).toContain("boom");
    expect(result.error).toContain("[redacted]");
    expect(result.error).not.toContain(env.GOOGLE_CSE_API_KEY);

    const nonOk = (async () => new Response("denied", { status: 403 })) as FetchLike;
    const denied = await createSearchAdapter({
      env,
      fetchImpl: nonOk,
      queries: ["q-1"],
      maxQueries: 1,
    }).fetch(ctxFor(nonOk));
    expect(denied.state).toBe("error");
    expect(denied.error).toContain("403");
  });
});
