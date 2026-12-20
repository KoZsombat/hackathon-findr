import { describe, expect, test } from "bun:test";
import type { Catalog, CatalogStore } from "./cache";
import { normalizeOpportunity } from "./normalize";
import { createApp } from "./server";

const now = new Date("2026-12-20T12:00:00.000Z");

function sampleCatalog(): Catalog {
  const item = normalizeOpportunity(
    {
      source: "devpost",
      sourceUrl: "https://devpost.com/api/hackathons",
      title: "Future Hack",
      url: "https://future.example",
      format: "online",
      startsAt: "2027-01-10T09:00:00.000Z",
      endsAt: "2027-01-12T18:00:00.000Z",
    },
    { now },
  );
  return {
    generatedAt: now.toISOString(),
    stale: false,
    items: [item],
    needsVerification: [],
    sources: [
      {
        name: "devpost",
        state: "ok",
        itemCount: 1,
        fetchedAt: now.toISOString(),
        lastSuccessAt: now.toISOString(),
      },
    ],
  };
}

function fakeStore(catalog: Catalog, opts?: { fail?: boolean }): CatalogStore {
  return {
    async get() {
      if (opts?.fail) throw new Error("catalog unavailable");
      return catalog;
    },
    async refresh() {
      return { catalog, cooldown: false };
    },
    lastRefreshAt: now.toISOString(),
  };
}

describe("createApp API routes", () => {
  test("GET /api/opportunities returns the normalized catalog and source status", async () => {
    const catalog = sampleCatalog();
    const app = createApp({ store: fakeStore(catalog), now: () => now });
    const response = await app(new Request("http://localhost/api/opportunities"));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
    const body = (await response.json()) as Catalog;
    expect(body.generatedAt).toBe(now.toISOString());
    expect(body.stale).toBe(false);
    expect(body.items).toHaveLength(1);
    expect(body.items[0]?.title).toBe("Future Hack");
    expect(body.sources[0]).toMatchObject({ name: "devpost", state: "ok", itemCount: 1 });
  });

  test("GET /health reports service and per-source state summary", async () => {
    const app = createApp({ store: fakeStore(sampleCatalog()), now: () => now });
    const response = await app(new Request("http://localhost/health"));
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      ok: boolean;
      generatedAt: string;
      stale: boolean;
      sources: Array<{ name: string; state: string; itemCount: number }>;
    };
    expect(body.ok).toBe(true);
    expect(body.generatedAt).toBe(now.toISOString());
    expect(body.stale).toBe(false);
    expect(body.sources).toEqual([{ name: "devpost", state: "ok", itemCount: 1 }]);
  });

  test("returns JSON 500 when the catalog store throws", async () => {
    const app = createApp({ store: fakeStore(sampleCatalog(), { fail: true }), now: () => now });
    const response = await app(new Request("http://localhost/api/opportunities"));
    expect(response.status).toBe(500);
    const body = (await response.json()) as { error: string };
    expect(body.error).toContain("catalog unavailable");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  test("unknown routes return 404", async () => {
    const app = createApp({ store: fakeStore(sampleCatalog()), now: () => now });
    const response = await app(new Request("http://localhost/does-not-exist"));
    expect(response.status).toBe(404);
  });
});
