import { describe, expect, test } from "bun:test";
import type { Catalog, CatalogStore } from "./cache";
import { normalizeOpportunity } from "./normalize";
import { createApp } from "./server";

const now = new Date("2026-12-20T15:00:00.000Z");

function sampleCatalog(): { catalog: Catalog; id: string; otherId: string } {
  const item = normalizeOpportunity(
    {
      source: "devpost",
      sourceUrl: "https://devpost.com/api/hackathons",
      title: "Future Hack",
      url: "https://future.example/?utm_source=test",
      format: "online",
      startsAt: "2027-01-10T09:00:00.000Z",
      endsAt: "2027-01-12T18:00:00.000Z",
    },
    { now },
  );
  const other = normalizeOpportunity(
    {
      source: "mlh",
      sourceUrl: "https://www.mlh.com/seasons/2027/events",
      title: "Fly Out Hack",
      url: "https://flyout.example/",
      format: "in-person",
      country: "CA",
      location: "Toronto, Ontario",
      startsAt: "2027-02-01T10:00:00.000Z",
      endsAt: "2027-02-03T10:00:00.000Z",
    },
    { now },
  );
  return {
    catalog: {
      generatedAt: now.toISOString(),
      stale: false,
      items: [item, other],
      needsVerification: [],
      sources: [
        {
          name: "devpost",
          state: "ok",
          itemCount: 1,
          fetchedAt: now.toISOString(),
          lastSuccessAt: now.toISOString(),
        },
        {
          name: "mlh",
          state: "ok",
          itemCount: 1,
          fetchedAt: now.toISOString(),
          lastSuccessAt: now.toISOString(),
        },
      ],
    },
    id: item.id,
    otherId: other.id,
  };
}

function fakeStore(catalog: Catalog): CatalogStore & { refreshCalls: number } {
  const store = {
    refreshCalls: 0,
    async get() {
      return catalog;
    },
    async refresh() {
      store.refreshCalls++;
      return { catalog, cooldown: false };
    },
    lastRefreshAt: now.toISOString(),
  };
  return store;
}

describe("UI routes", () => {
  test("GET / renders the full SSR finder with CSP and htmx", async () => {
    const { catalog, id } = sampleCatalog();
    const app = createApp({ store: fakeStore(catalog), now: () => now });
    const response = await app(new Request("http://localhost/?track=online"));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(response.headers.get("content-security-policy")).toContain("default-src 'self'");
    expect(response.headers.get("cache-control")).toBe("no-store");
    const html = await response.text();
    expect(html).toContain("<!doctype html>");
    expect(html).toContain("Hackathon finder");
    expect(html).toContain("Future Hack");
    expect(html).toContain('id="detail"');
    expect(html).toContain("Select an opportunity");
    expect(html).toContain('id="rail-saved-count"');
    expect(html).not.toContain("Fly Out Hack");
    expect(html).toContain(id);
  });

  test("GET /partials/results returns a fragment and pushes the canonical URL", async () => {
    const { catalog } = sampleCatalog();
    const app = createApp({ store: fakeStore(catalog), now: () => now });
    const response = await app(
      new Request("http://localhost/partials/results?q=fly&track=flyout", {
        headers: { "HX-Request": "true" },
      }),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(response.headers.get("hx-push-url")).toBe("/?track=flyout&q=fly");
    const html = await response.text();
    expect(html).not.toContain("<!doctype html>");
    expect(html).toContain("Fly Out Hack");
    expect(html).toContain('hx-swap-oob="innerHTML"');
    expect(html).toContain('id="track-input"');
    expect(html).toContain('value="flyout"');
  });

  test("advanced filters and page survive the partial canonical URL", async () => {
    const { catalog } = sampleCatalog();
    const app = createApp({ store: fakeStore(catalog), now: () => now });
    const response = await app(
      new Request(
        "http://localhost/partials/results?format=in-person&ends=week&prize=1&source=mlh&page=2",
        { headers: { "HX-Request": "true" } },
      ),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("hx-push-url")).toBe(
      "/?format=in-person&ends=week&prize=1&source=mlh&page=2",
    );
  });

  test("detail partials return item content or placeholder and set the pushed URL", async () => {
    const { catalog, id, otherId } = sampleCatalog();
    const app = createApp({ store: fakeStore(catalog), now: () => now });
    const open = await app(
      new Request(`http://localhost/partials/opportunities/${id}?track=online`, {
        headers: { "HX-Request": "true" },
      }),
    );
    expect(open.status).toBe(200);
    expect(open.headers.get("hx-push-url")).toBe(`/?track=online&open=${id}`);
    const openHtml = await open.text();
    expect(openHtml).toContain("Future Hack");
    expect(openHtml).toContain('aria-label="Close detail"');
    expect(openHtml).not.toContain("<!doctype html>");

    const close = await app(
      new Request(`http://localhost/partials/detail?track=online`, {
        headers: { "HX-Request": "true" },
      }),
    );
    expect(close.status).toBe(200);
    expect(close.headers.get("hx-push-url")).toBe("/?track=online");
    expect(await close.text()).toContain("Select an opportunity");

    const missing = await app(
      new Request(`http://localhost/partials/opportunities/${otherId}-bad`, {
        headers: { "HX-Request": "true" },
      }),
    );
    expect(missing.status).toBe(404);
  });

  test("static assets are served from public with correct content types", async () => {
    const { catalog } = sampleCatalog();
    const app = createApp({ store: fakeStore(catalog), now: () => now });
    for (const [path, type] of [
      ["/styles.css", "text/css"],
      ["/vendor/htmx.min.js", "javascript"],
      ["/favicon.svg", "image/svg+xml"],
    ] as const) {
      const response = await app(new Request(`http://localhost${path}`));
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toContain(type);
      expect((await response.text()).length).toBeGreaterThan(20);
    }
  });

  test("POST /saved/toggle returns an htmx form fragment, cookie and count update", async () => {
    const { catalog, id } = sampleCatalog();
    const app = createApp({ store: fakeStore(catalog), now: () => now });
    const body = new URLSearchParams({
      id,
      redirect: "/?track=online",
      context: "row",
      savedView: "0",
      openId: "",
    });
    const response = await app(
      new Request("http://localhost/saved/toggle", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded", "HX-Request": "true" },
        body,
      }),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(response.headers.get("set-cookie")).toContain(`findr_saved=${id}`);
    expect(response.headers.get("set-cookie")).toContain("HttpOnly");
    expect(response.headers.get("set-cookie")).toContain("SameSite=Lax");
    const html = await response.text();
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('hx-post="/saved/toggle"');
    expect(html).toContain('id="rail-saved-count"');
    expect(html).toContain(">1</span>");
  });

  test("POST /saved/toggle removes a row in saved view and falls back to 303 without htmx", async () => {
    const { catalog, id } = sampleCatalog();
    const app = createApp({ store: fakeStore(catalog), now: () => now });
    const removeBody = new URLSearchParams({
      id,
      redirect: "/?saved=1",
      context: "row",
      savedView: "1",
      openId: "",
    });
    const removed = await app(
      new Request("http://localhost/saved/toggle", {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          "HX-Request": "true",
          cookie: `findr_saved=${id}`,
        },
        body: removeBody,
      }),
    );
    expect(removed.status).toBe(200);
    const removedHtml = await removed.text();
    expect(removedHtml).not.toContain("save-btn");
    expect(removedHtml).toContain('id="rail-saved-count"');
    expect(removedHtml).toContain(">0</span>");
    expect(removed.headers.get("set-cookie")).toContain("Max-Age=0");

    const plainBody = new URLSearchParams({
      id,
      redirect: "/?track=online&q=x",
      context: "row",
      savedView: "0",
      openId: "",
    });
    const plain = await app(
      new Request("http://localhost/saved/toggle", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: plainBody,
      }),
    );
    expect(plain.status).toBe(303);
    expect(plain.headers.get("location")).toBe("/?track=online&q=x");
    expect(plain.headers.get("set-cookie")).toContain("HttpOnly");

    const hostile = await app(
      new Request("http://localhost/saved/toggle", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          id,
          redirect: "https://evil.example/phish",
          context: "row",
          savedView: "0",
          openId: "",
        }),
      }),
    );
    expect(hostile.status).toBe(303);
    expect(hostile.headers.get("location")).toBe("/");
  });

  test("POST /refresh returns results and OOB source status for htmx, 303 otherwise", async () => {
    const { catalog } = sampleCatalog();
    const store = fakeStore(catalog);
    const app = createApp({ store, now: () => now });
    const htmx = await app(
      new Request("http://localhost/refresh", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded", "HX-Request": "true" },
        body: new URLSearchParams({ redirect: "/?track=online" }),
      }),
    );
    expect(htmx.status).toBe(200);
    expect(store.refreshCalls).toBe(1);
    const html = await htmx.text();
    expect(html).toContain("Future Hack");
    expect(html).toContain('id="sources-panel"');
    expect(html).toContain('id="top-checked"');
    expect(html).toContain('hx-swap-oob="innerHTML"');

    const plain = await app(
      new Request("http://localhost/refresh", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ redirect: "/?track=flyout" }),
      }),
    );
    expect(plain.status).toBe(303);
    expect(plain.headers.get("location")).toBe("/?track=flyout");
  });

  test("POST /refresh htmx shows retry-after notice during cooldown", async () => {
    const { catalog } = sampleCatalog();
    const cooldownStore: CatalogStore = {
      async get() {
        return catalog;
      },
      async refresh() {
        return { catalog, cooldown: true, retryAfterSeconds: 30 };
      },
      lastRefreshAt: now.toISOString(),
    };
    const app = createApp({ store: cooldownStore, now: () => now });
    const response = await app(
      new Request("http://localhost/refresh", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded", "HX-Request": "true" },
        body: new URLSearchParams({ redirect: "/" }),
      }),
    );
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain("Refresh available in 30 s");
    expect(html).toContain("Future Hack");
    expect(html).toContain('id="sources-panel"');
  });
});
