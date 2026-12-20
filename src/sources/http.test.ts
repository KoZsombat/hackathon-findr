import { beforeEach, describe, expect, test } from "bun:test";
import {
  assertHttpUrl,
  assertPublicUrl,
  errorMessage,
  errorResult,
  fetchJson,
  fetchText,
  HostRateLimiter,
  isPathAllowed,
  okResult,
  parseRobotsTxt,
  politeFetchText,
  RobotsDisallowedError,
  resetHttpState,
  USER_AGENT,
} from "./http";
import type { FetchLike } from "./registry";

const now = new Date("2026-12-20T12:00:00.000Z");

describe("http URL safety", () => {
  test("allows only http(s) URLs and rejects private or loopback hosts", () => {
    expect(assertHttpUrl("https://epitesz.bme.hu/en/news/").hostname).toBe("epitesz.bme.hu");
    expect(() => assertHttpUrl("javascript:alert(1)")).toThrow("non-http(s)");
    expect(() => assertHttpUrl("file:///etc/passwd")).toThrow("non-http(s)");
    expect(() => assertHttpUrl("data:text/html,hi")).toThrow("non-http(s)");
    expect(() => assertPublicUrl("https://user:pass@example.com/")).toThrow("credentials");

    for (const host of [
      "http://localhost:3000/",
      "http://127.0.0.1/",
      "http://10.0.0.5/",
      "http://172.16.4.2/",
      "http://192.168.1.10/",
      "http://169.254.169.254/latest/meta-data",
      "http://[::1]/",
      "https://printer.local/",
    ]) {
      expect(() => assertPublicUrl(host)).toThrow("private/localhost");
    }
    expect(assertPublicUrl("https://8.8.8.8/").hostname).toBe("8.8.8.8");
    expect(assertPublicUrl("https://eelisa.eu/events/").hostname).toBe("eelisa.eu");
  });
});

describe("existing fetch helpers", () => {
  test("fetchText sends identifying UA, follows public redirects and returns text", async () => {
    const calls: Array<{ url: string; ua: string | null; redirect: string | undefined }> = [];
    const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      calls.push({
        url,
        ua: new Headers(init?.headers).get("user-agent"),
        redirect: init?.redirect,
      });
      if (url === "https://example.com/start") {
        return new Response(null, { status: 302, headers: { location: "/final" } });
      }
      return new Response('{"ok":true}', { status: 200 });
    }) as FetchLike;

    const text = await fetchText({ fetchImpl, now }, "https://example.com/start");
    expect(text).toBe('{"ok":true}');
    expect(calls).toHaveLength(2);
    expect(calls[0]?.url).toBe("https://example.com/start");
    expect(calls[1]?.url).toBe("https://example.com/final");
    expect(calls[0]?.ua).toBe(USER_AGENT);
    expect(calls[0]?.redirect).toBe("manual");

    const parsed = await fetchJson<{ ok: boolean }>(
      { fetchImpl, now },
      "https://example.com/start",
    );
    expect(parsed.ok).toBe(true);
  });

  test("fetchText rejects private targets and redirects to private hosts before fetching", async () => {
    let calls = 0;
    const fetchImpl = (async (input: string | URL | Request) => {
      calls++;
      if (String(input) === "https://example.com/start") {
        return new Response(null, { status: 301, headers: { location: "http://127.0.0.1/" } });
      }
      return new Response("never", { status: 200 });
    }) as FetchLike;

    await expect(fetchText({ fetchImpl, now }, "http://localhost/")).rejects.toThrow(
      "private/localhost",
    );
    await expect(fetchText({ fetchImpl, now }, "https://example.com/start")).rejects.toThrow(
      "private/localhost",
    );
    expect(calls).toBe(1);
  });

  test("fetchText keeps SourceHttpError status and fetchJson rejects invalid JSON", async () => {
    const failing = (async () => new Response("nope", { status: 503 })) as FetchLike;
    await expect(fetchText({ fetchImpl: failing, now }, "https://example.com/")).rejects.toThrow(
      "503",
    );
    const badJson = (async () =>
      new Response("<html>not json</html>", { status: 200 })) as FetchLike;
    await expect(fetchJson({ fetchImpl: badJson, now }, "https://example.com/")).rejects.toThrow(
      "Invalid JSON",
    );
  });

  test("fetchText rejects oversized response bodies", async () => {
    const huge = (async () =>
      new Response("x".repeat(1024), {
        status: 200,
        headers: { "content-length": "3000000" },
      })) as FetchLike;
    await expect(fetchText({ fetchImpl: huge, now }, "https://example.com/")).rejects.toThrow(
      "exceeds",
    );
  });

  test("okResult and errorResult preserve the existing result contract", () => {
    const ok = okResult("university", [], { fetchImpl: fetch, now }, "partial: seed-a");
    expect(ok).toMatchObject({
      source: "university",
      state: "ok",
      items: [],
      fetchedAt: now.toISOString(),
      note: "partial: seed-a",
    });
    const err = errorResult("search", new Error("missing key"), { fetchImpl: fetch, now });
    expect(err).toMatchObject({ source: "search", state: "error", error: "missing key" });
    expect(errorMessage("plain")).toBe("plain");
  });
});

describe("HostRateLimiter", () => {
  test("enforces at most one request per second per host with injectable clock", async () => {
    const limiter = new HostRateLimiter(1000);
    const sleeps: number[] = [];
    let clock = 10_000;
    const opts = {
      clock: () => clock,
      sleep: async (ms: number) => {
        sleeps.push(ms);
        clock += ms;
      },
    };

    await limiter.wait("Example.COM", opts);
    expect(sleeps).toEqual([]);

    clock += 250;
    await limiter.wait("example.com", opts);
    expect(sleeps).toEqual([750]);

    await limiter.wait("other.example", opts);
    expect(sleeps).toEqual([750]);

    clock += 2_000;
    await limiter.wait("example.com", opts);
    expect(sleeps).toEqual([750]);

    limiter.reset();
    clock += 10;
    await limiter.wait("example.com", opts);
    expect(sleeps).toEqual([750]);
  });

  test("serializes concurrent waits for the same host", async () => {
    const limiter = new HostRateLimiter(1000);
    const sleeps: number[] = [];
    let clock = 0;
    const opts = {
      clock: () => clock,
      sleep: async (ms: number) => {
        sleeps.push(ms);
        clock += ms;
      },
    };
    await Promise.all([
      limiter.wait("same.example", opts),
      limiter.wait("same.example", opts),
      limiter.wait("same.example", opts),
    ]);
    expect(sleeps).toEqual([1000, 1000]);
    expect(clock).toBe(2000);
  });
});

describe("robots.txt parsing and polite fetch", () => {
  beforeEach(() => {
    resetHttpState();
  });

  test("selects the specific user-agent group and applies longest-match allow/disallow", () => {
    const rules = parseRobotsTxt(
      [
        "# global",
        "User-agent: *",
        "Disallow: /private",
        "Allow: /private/open",
        "",
        "User-agent: findr",
        "Disallow: /secret",
        "Allow: /secret/ok",
        "Disallow: /*.pdf$",
        "Crawl-delay: 2",
      ].join("\n"),
      "findr/1.0",
    );
    expect(isPathAllowed(rules, "/private/x")).toBe(true);
    expect(isPathAllowed(rules, "/secret/x")).toBe(false);
    expect(isPathAllowed(rules, "/secret/ok")).toBe(true);
    expect(isPathAllowed(rules, "/public")).toBe(true);
    expect(isPathAllowed(rules, "/files/a.pdf")).toBe(false);
    expect(isPathAllowed(rules, "/files/a.pdf?x=1")).toBe(true);
    expect(rules.crawlDelayMs).toBe(2000);

    const wildcard = parseRobotsTxt(
      "User-agent: *\nDisallow: /admin\nAllow: /admin/public\nDisallow:\n",
      "findr/1.0",
    );
    expect(isPathAllowed(wildcard, "/admin/x")).toBe(false);
    expect(isPathAllowed(wildcard, "/admin/public")).toBe(true);
    expect(isPathAllowed(wildcard, "/events")).toBe(true);
  });

  test("politeFetchText checks robots before fetching and blocks disallowed paths", async () => {
    const calls: string[] = [];
    const fetchImpl = (async (input: string | URL | Request) => {
      const url = String(input);
      calls.push(url);
      if (url === "https://uni.example/robots.txt") {
        return new Response("User-agent: *\nDisallow: /private\nAllow: /private/open\n", {
          status: 200,
        });
      }
      return new Response("<html>ok</html>", { status: 200 });
    }) as FetchLike;
    const ctx = { fetchImpl, now, rateLimitMs: 0 };

    let blocked: unknown;
    try {
      await politeFetchText(ctx, "https://uni.example/private/x");
    } catch (error) {
      blocked = error;
    }
    expect(blocked).toBeInstanceOf(RobotsDisallowedError);
    expect(calls).toEqual(["https://uni.example/robots.txt"]);

    const allowed = await politeFetchText(ctx, "https://uni.example/private/open");
    expect(allowed.text).toBe("<html>ok</html>");
    expect(calls).toEqual(["https://uni.example/robots.txt", "https://uni.example/private/open"]);

    const other = await politeFetchText(ctx, "https://open.example/page");
    // robots 404 on a new origin allows fetching
    expect(other.text).toBe("<html>ok</html>");
  });

  test("robots 404 allows all and network/5xx robots errors conservatively disallow", async () => {
    const allowAll = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith("/robots.txt")) return new Response("missing", { status: 404 });
      return new Response("page", { status: 200 });
    }) as FetchLike;
    const ok = await politeFetchText(
      { fetchImpl: allowAll, now, rateLimitMs: 0 },
      "https://one.example/events",
    );
    expect(ok.text).toBe("page");

    resetHttpState();
    const robotsDown = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith("/robots.txt")) return new Response("error", { status: 503 });
      return new Response("page", { status: 200 });
    }) as FetchLike;
    await expect(
      politeFetchText({ fetchImpl: robotsDown, now, rateLimitMs: 0 }, "https://two.example/events"),
    ).rejects.toThrow("robots.txt");
  });
});
