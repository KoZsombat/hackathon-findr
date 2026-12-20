import { beforeEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resetHttpState } from "./http";
import type { FetchLike } from "./registry";
import {
  createUniversityAdapter,
  parseProseDateRange,
  parseProseDeadline,
  UNIVERSITY_SEEDS,
  type UniversitySeed,
  universityAdapter,
} from "./universities";

const fixture = (name: string): string =>
  readFileSync(new URL(`../fixtures/${name}`, import.meta.url), "utf8");

const eelisaEvents = fixture("eelisa-events.html");
const epiteszList = fixture("epitesz-list.html");
const epiteszStoczek = fixture("epitesz-stoczek.html");
const hackathonDetail = fixture("university-hackathon-detail.html");
const undatedDetail = fixture("university-undated-detail.html");
const huDetail = fixture("university-hungarian-detail.html");
const leadsPage = fixture("university-leads.html");
const lumaCalendar = fixture("luma-calendar.html");
const lumaEvent = fixture("luma-event.html");
const tecJson = fixture("uni-obuda-tec.json");

const now = new Date("2026-12-20T12:00:00.000Z");
const STOCZEK_URL = "https://epitesz.bme.hu/en/portfolio/stoczek-revisited-hackathon-2027/";

function makeFetch(handler: (url: string) => Response | undefined, calls?: string[]): FetchLike {
  return (async (input: string | URL | Request) => {
    const url = String(input);
    calls?.push(url);
    if (url.endsWith("/robots.txt")) return new Response("not found", { status: 404 });
    return (
      handler(url) ??
      new Response("<html><head><title>Empty</title></head><body></body></html>", { status: 200 })
    );
  }) as FetchLike;
}

const ctxFor = (fetchImpl: FetchLike) => ({ fetchImpl, now, rateLimitMs: 0 });

describe("sites.json seed configuration", () => {
  test("keeps a bounded reviewed seed set with required parsers and no hardcoded dates", () => {
    expect(UNIVERSITY_SEEDS.length).toBeGreaterThanOrEqual(10);
    expect(UNIVERSITY_SEEDS.length).toBeLessThanOrEqual(12);
    const urls = UNIVERSITY_SEEDS.map((seed) => seed.url);
    expect(urls).toContain("https://eelisa.eu/events/");
    expect(urls).toContain("https://epitesz.bme.hu/en/news-and-opportunities/");
    expect(urls).toContain(STOCZEK_URL);
    expect(urls).toContain("https://www.elte.hu/innovacio/hallgatoi/intezmenyi");
    const tec = UNIVERSITY_SEEDS.filter((seed) => seed.parser === "tec-json");
    expect(tec).toHaveLength(2);
    for (const seed of tec) {
      expect(seed.url).toContain("/wp-json/tribe/events/v1/events");
      expect(seed.url).not.toContain("start_date=");
      expect(seed.maxDetails).toBe(0);
    }
    for (const seed of UNIVERSITY_SEEDS) {
      expect(seed.id.length).toBeGreaterThan(0);
      expect(seed.url.startsWith("https://")).toBe(true);
      expect(seed.keywords.length).toBeGreaterThan(0);
      expect(seed.maxDetails).toBeGreaterThanOrEqual(0);
      expect(seed.maxDetails).toBeLessThanOrEqual(6);
      expect(["jsonld-events", "tec-json", "links", "prose-detail", "prose-leads"]).toContain(
        seed.parser,
      );
    }
  });
});

describe("prose date and deadline parsing", () => {
  test("parses English, Hungarian and ISO ranges without inventing dates", () => {
    expect(parseProseDateRange("Stoczek Revisited 09-11 February 2027, Budapest")).toEqual({
      startsAt: "2027-02-09T00:00:00.000Z",
      endsAt: "2027-02-11T23:59:59.000Z",
    });
    expect(parseProseDateRange("From 9 to 11 February 2027 in Budapest")).toEqual({
      startsAt: "2027-02-09T00:00:00.000Z",
      endsAt: "2027-02-11T23:59:59.000Z",
    });
    expect(parseProseDateRange("A verseny 2027. március 5–6. között kerül megrendezésre.")).toEqual(
      {
        startsAt: "2027-03-05T00:00:00.000Z",
        endsAt: "2027-03-06T23:59:59.000Z",
      },
    );
    expect(parseProseDateRange("Event runs 2027-04-01 to 2027-04-03")).toEqual({
      startsAt: "2027-04-01T00:00:00.000Z",
      endsAt: "2027-04-03T23:59:59.000Z",
    });
    expect(parseProseDateRange("Dates to be announced")).toEqual({});
    expect(parseProseDateRange("Apply by 16 November 2026 for the hackathon")).toEqual({});
  });

  test("parses explicit application deadlines separately from event dates", () => {
    expect(
      parseProseDeadline(
        "Apply via the EELISA Digital Campus by 16 November 2026, submitting a portfolio.",
      ),
    ).toBe("2026-11-16T23:59:59.000Z");
    expect(parseProseDeadline("Jelentkezési határidő: 2027. február 20.")).toBe(
      "2027-02-20T23:59:59.000Z",
    );
    expect(parseProseDeadline("No deadline stated yet.")).toBeUndefined();
    expect(parseProseDeadline("Apply to join 9-11 February 2027")).toBeUndefined();
  });
});

describe("Stoczek Revisited and prose parser", () => {
  beforeEach(() => {
    resetHttpState();
  });

  test("returns Stoczek Revisited with verified dates, Budapest/HU and explicit deadline", async () => {
    const seed: UniversitySeed = {
      id: "stoczek",
      url: STOCZEK_URL,
      parser: "prose-detail",
      keywords: "hackathon|Stoczek",
      maxDetails: 0,
      country: "HU",
    };
    const adapter = createUniversityAdapter({ seeds: [seed] });
    const result = await adapter.fetch(
      ctxFor(makeFetch((url) => (url === STOCZEK_URL ? new Response(epiteszStoczek) : undefined))),
    );

    expect(result.source).toBe("university");
    expect(result.state).toBe("ok");
    expect(result.items).toHaveLength(1);
    const item = result.items[0];
    expect(item).toMatchObject({
      source: "university",
      sourceUrl: STOCZEK_URL,
      title: "Stoczek Revisited - At the city - BME Campus crossroads",
      url: STOCZEK_URL,
      format: "in-person",
      location: "Budapest",
      country: "HU",
      startsAt: "2027-02-09T00:00:00.000Z",
      endsAt: "2027-02-11T23:59:59.000Z",
      deadline: "2026-11-16T23:59:59.000Z",
      verification: "verified",
    });
    expect(item?.travelSupport).toBeUndefined();
    expect(item?.description).toContain("Hackathon");
    expect(item?.description).not.toContain("<");
    expect(item?.description).not.toContain("[vc_row]");
  });

  test("keeps the event when the application deadline has already passed", async () => {
    const seed: UniversitySeed = {
      id: "stoczek",
      url: STOCZEK_URL,
      parser: "prose-detail",
      keywords: "hackathon",
      maxDetails: 0,
      country: "HU",
    };
    const result = await createUniversityAdapter({ seeds: [seed] }).fetch(
      ctxFor(makeFetch((url) => (url === STOCZEK_URL ? new Response(epiteszStoczek) : undefined))),
    );
    expect(result.items).toHaveLength(1);
    expect(Date.parse(result.items[0]?.deadline ?? "")).toBeLessThan(now.getTime());
    expect(Date.parse(result.items[0]?.endsAt ?? "")).toBeGreaterThan(now.getTime());
  });

  test("maps Hungarian prose dates and deadline, and filters past events", async () => {
    const url = "https://hu.example/otletverseny-2027";
    const seed: UniversitySeed = {
      id: "hu",
      url,
      parser: "prose-detail",
      keywords: "verseny|hackathon",
      maxDetails: 0,
      country: "HU",
    };
    const result = await createUniversityAdapter({ seeds: [seed] }).fetch(
      ctxFor(makeFetch((target) => (target === url ? new Response(huDetail) : undefined))),
    );
    expect(result.items[0]).toMatchObject({
      title: "Őszi ötletverseny 2027",
      startsAt: "2027-03-05T00:00:00.000Z",
      endsAt: "2027-03-06T23:59:59.000Z",
      deadline: "2027-02-20T23:59:59.000Z",
      location: "Budapest",
      country: "HU",
      verification: "verified",
    });

    const oldUrl = "https://past.example/old-hackathon";
    const oldPage =
      '<html><head><title>Old Hackathon 2026</title><meta name="description" content="Old hackathon."></head><body><article><h1>Old Hackathon 2026</h1><p>The hackathon was held on 5-6 December 2026 in Budapest.</p></article></body></html>';
    const oldSeed: UniversitySeed = {
      id: "old",
      url: oldUrl,
      parser: "prose-detail",
      keywords: "hackathon",
      maxDetails: 0,
      country: "HU",
    };
    const oldResult = await createUniversityAdapter({ seeds: [oldSeed] }).fetch(
      ctxFor(makeFetch((target) => (target === oldUrl ? new Response(oldPage) : undefined))),
    );
    expect(oldResult.state).toBe("ok");
    expect(oldResult.items).toEqual([]);
  });

  test("emits unverified items with no invented dates when dates are unclear", async () => {
    const url = "https://uni.example/hackathon-call";
    const seed: UniversitySeed = {
      id: "undated",
      url,
      parser: "prose-detail",
      keywords: "hackathon",
      maxDetails: 0,
      country: "HU",
    };
    const result = await createUniversityAdapter({ seeds: [seed] }).fetch(
      ctxFor(makeFetch((target) => (target === url ? new Response(undatedDetail) : undefined))),
    );
    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.verification).toBe("unverified");
    expect(result.items[0]?.startsAt).toBeUndefined();
    expect(result.items[0]?.endsAt).toBeUndefined();
    expect(result.items[0]?.deadline).toBeUndefined();
    expect(result.items[0]?.title).toBe("Spring Hackathon Call");
  });
});

describe("structured parsers", () => {
  beforeEach(() => {
    resetHttpState();
  });

  test("parses Event JSON-LD and filters unrelated events by keywords", async () => {
    const url = "https://eelisa.eu/events/";
    const seed: UniversitySeed = {
      id: "eelisa",
      url,
      parser: "jsonld-events",
      keywords: "hackathon|BME|Budapest|Hungary",
      maxDetails: 4,
      followLinks: false,
    };
    const result = await createUniversityAdapter({ seeds: [seed] }).fetch(
      ctxFor(makeFetch((target) => (target === url ? new Response(eelisaEvents) : undefined))),
    );
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      source: "university",
      sourceUrl: url,
      title:
        "Test yourself and improve mobility at the BME Campus Crossroads Challenge: The Future of Bertalan Lajos Street Area",
      url: "https://eelisa.eu/events/bme-campus-crossroads/",
      format: "in-person",
      location: "Budapest",
      country: "HU",
      startsAt: "2027-02-09T00:00:00.000Z",
      endsAt: "2027-02-11T23:59:59.000Z",
      verification: "verified",
    });
    expect(result.items[0]?.description).not.toContain("<");
    expect(result.items[0]?.description).not.toContain("[vc_row]");
  });

  test("parses TEC REST JSON with a dynamic start_date and timezone-aware dates", async () => {
    const url = "https://uni-obuda.hu/wp-json/tribe/events/v1/events";
    const seed: UniversitySeed = {
      id: "obuda",
      url,
      parser: "tec-json",
      keywords: "hackathon|hackaton|verseny",
      maxDetails: 0,
      country: "HU",
    };
    const calls: string[] = [];
    const result = await createUniversityAdapter({ seeds: [seed] }).fetch(
      ctxFor(
        makeFetch((target) => {
          if (target.startsWith(url)) return new Response(tecJson);
          return undefined;
        }, calls),
      ),
    );
    expect(calls.some((target) => target.includes("start_date=2026-12-20"))).toBe(true);
    expect(calls.some((target) => target.includes("per_page=50"))).toBe(true);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      source: "university",
      sourceUrl: url,
      title: "Ötletverseny és hackathon 2027",
      url: "https://uni-obuda.hu/event/otletverseny-hackathon-2027/",
      format: "in-person",
      location: "Budapest",
      country: "HU",
      startsAt: "2027-03-05T08:00:00.000Z",
      endsAt: "2027-03-06T17:00:00.000Z",
      verification: "verified",
    });
    expect(result.items[0]?.themes).toEqual(["Hackathon"]);
  });

  test("follows limited Event JSON-LD detail links (Luma) and ignores non-event links", async () => {
    const url = "https://luma.com/bme-robotics";
    const eventUrl = "https://luma.com/brigade/evt-bme-hack-2027";
    const seed: UniversitySeed = {
      id: "luma",
      url,
      parser: "jsonld-events",
      keywords: "hackathon|robotics",
      maxDetails: 2,
      followLinks: true,
      linkPattern: "evt-|/events/",
    };
    const calls: string[] = [];
    const result = await createUniversityAdapter({ seeds: [seed] }).fetch(
      ctxFor(
        makeFetch((target) => {
          if (target === url) return new Response(lumaCalendar);
          if (target === eventUrl) return new Response(lumaEvent);
          return undefined;
        }, calls),
      ),
    );
    expect(calls).not.toContain("https://luma.com/signin");
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      title: "BME Robotics Hackathon 2027",
      url: eventUrl,
      startsAt: "2027-04-01T00:00:00.000Z",
      endsAt: "2027-04-02T23:59:59.000Z",
      location: "Budapest",
      country: "HU",
      verification: "verified",
    });
  });
});

describe("list and prose-lead parsers, failure isolation", () => {
  beforeEach(() => {
    resetHttpState();
  });

  test("caps detail fetches and keeps undated pages as unverified without invented dates", async () => {
    const listUrl = "https://list.example/news";
    const listHtml = [
      "<html><head><title>News</title></head><body>",
      '<a href="/hackathon-a">Hackathon A</a>',
      '<a href="/hackathon-b">Hackathon B</a>',
      '<a href="/hackathon-c">Hackathon C</a>',
      '<a href="/hackathon-d">Hackathon D</a>',
      '<a href="https://external.example/hackathon-e">Hackathon E</a>',
      "</body></html>",
    ].join("");
    const seed: UniversitySeed = {
      id: "list",
      url: listUrl,
      parser: "links",
      keywords: "hackathon",
      maxDetails: 2,
      country: "HU",
    };
    const detailCalls: string[] = [];
    const result = await createUniversityAdapter({ seeds: [seed] }).fetch(
      ctxFor(
        makeFetch((target) => {
          if (target === listUrl) return new Response(listHtml);
          if (target === "https://list.example/hackathon-a") {
            detailCalls.push(target);
            return new Response(hackathonDetail);
          }
          if (target === "https://list.example/hackathon-b") {
            detailCalls.push(target);
            return new Response(undatedDetail);
          }
          if (target.startsWith("https://list.example/hackathon-")) {
            detailCalls.push(target);
            return new Response(undatedDetail);
          }
          return undefined;
        }),
      ),
    );
    expect(detailCalls).toHaveLength(2);
    expect(detailCalls).not.toContain("https://list.example/hackathon-c");
    expect(detailCalls).not.toContain("https://external.example/hackathon-e");
    expect(result.items).toHaveLength(2);
    const verified = result.items.find((item) => item.verification === "verified");
    const unverified = result.items.find((item) => item.verification === "unverified");
    expect(verified).toMatchObject({
      title: "Budapest Open Hackathon 2027",
      startsAt: "2027-03-12T00:00:00.000Z",
      endsAt: "2027-03-14T23:59:59.000Z",
      location: "Budapest",
      country: "HU",
    });
    expect(unverified).toMatchObject({
      title: "Spring Hackathon Call",
      verification: "unverified",
    });
    expect(unverified?.startsAt).toBeUndefined();
    expect(unverified?.endsAt).toBeUndefined();
  });

  test("emits static prose leads as unverified Needs-verification items without detail fetches", async () => {
    const url = "https://www.elte.hu/innovacio/hallgatoi/intezmenyi";
    const seed: UniversitySeed = {
      id: "elte",
      url,
      parser: "prose-leads",
      keywords: "hackathon|verseny",
      maxDetails: 4,
      country: "HU",
    };
    const calls: string[] = [];
    const result = await createUniversityAdapter({ seeds: [seed] }).fetch(
      ctxFor(makeFetch((target) => (target === url ? new Response(leadsPage) : undefined), calls)),
    );
    expect(result.items).toHaveLength(2);
    expect(result.items.every((item) => item.verification === "unverified")).toBe(true);
    expect(result.items.every((item) => !item.startsAt && !item.endsAt)).toBe(true);
    expect(result.items.map((item) => item.title)).toContain("Tudománykommunikációs verseny");
    expect(result.items.map((item) => item.url)).toContain(
      "https://www.elte.hu/content/hackathon-otletek",
    );
    expect(result.items.every((item) => item.country === "HU")).toBe(true);
    expect(calls.filter((target) => !target.endsWith("/robots.txt"))).toEqual([url]);
  });

  test("isolates per-seed failures and errors only when all seeds fail", async () => {
    const seeds: UniversitySeed[] = [
      {
        id: "stoczek",
        url: STOCZEK_URL,
        parser: "prose-detail",
        keywords: "hackathon",
        maxDetails: 0,
        country: "HU",
      },
      {
        id: "failing-seed",
        url: "https://fail.example/news",
        parser: "links",
        keywords: "hackathon",
        maxDetails: 1,
        country: "HU",
      },
    ];
    const fetchImpl = makeFetch((url) => {
      if (url === STOCZEK_URL) return new Response(epiteszStoczek);
      if (url === "https://fail.example/news") return new Response("down", { status: 500 });
      return undefined;
    });
    const partial = await createUniversityAdapter({ seeds }).fetch(ctxFor(fetchImpl));
    expect(partial.state).toBe("ok");
    expect(partial.items).toHaveLength(1);
    expect(partial.note).toContain("partial");
    expect(partial.note).toContain("failing-seed");
    expect(partial.note).toContain("500");

    resetHttpState();
    const errorFetch = makeFetch((url) =>
      url.startsWith("https://fail") ? new Response("down", { status: 502 }) : undefined,
    );
    const failed = await createUniversityAdapter({ seeds: [seeds[1] as UniversitySeed] }).fetch(
      ctxFor(errorFetch),
    );
    expect(failed.state).toBe("error");
    expect(failed.items).toEqual([]);
    expect(failed.error).toContain("502");
  });
});

describe("default universityAdapter wiring", () => {
  beforeEach(() => {
    resetHttpState();
  });

  test("fetches all configured seeds with realistic fixtures and includes Stoczek Revisited", async () => {
    const calls: string[] = [];
    const fetchImpl = makeFetch((url) => {
      if (url === "https://eelisa.eu/events/") return new Response(eelisaEvents);
      if (url === STOCZEK_URL) return new Response(epiteszStoczek);
      if (url === "https://epitesz.bme.hu/en/news-and-opportunities/") {
        return new Response(epiteszList);
      }
      if (url === "https://epitesz.bme.hu/en/portfolio/hackathon-budapest-2027/") {
        return new Response(hackathonDetail);
      }
      if (url === "https://epitesz.bme.hu/en/portfolio/workshop-open-2027/") {
        return new Response(undatedDetail);
      }
      if (url.startsWith("https://uni-obuda.hu/wp-json/tribe/events/v1/events")) {
        return new Response(tecJson);
      }
      if (url.startsWith("https://amk.uni-obuda.hu/wp-json/tribe/events/v1/events")) {
        return new Response(JSON.stringify({ events: [], total: 0, total_pages: 1 }));
      }
      if (url === "https://www.elte.hu/innovacio/hallgatoi/intezmenyi") {
        return new Response(leadsPage);
      }
      if (url === "https://luma.com/bme-robotics") return new Response(lumaCalendar);
      if (url === "https://luma.com/brigade/evt-bme-hack-2027") {
        return new Response(lumaEvent);
      }
      return undefined;
    }, calls);

    const result = await universityAdapter.fetch(ctxFor(fetchImpl));
    expect(result.source).toBe("university");
    expect(result.state).toBe("ok");
    expect(result.note).toBeUndefined();

    const titles = result.items.map((item) => item.title);
    expect(titles).toContain("Stoczek Revisited - At the city - BME Campus crossroads");
    expect(titles).toContain(
      "Test yourself and improve mobility at the BME Campus Crossroads Challenge: The Future of Bertalan Lajos Street Area",
    );
    expect(titles).toContain("Ötletverseny és hackathon 2027");
    expect(titles).toContain("BME Robotics Hackathon 2027");
    expect(titles).toContain("Budapest Open Hackathon 2027");

    const stoczek = result.items.find((item) => item.title.includes("Stoczek Revisited"));
    expect(stoczek).toMatchObject({
      source: "university",
      startsAt: "2027-02-09T00:00:00.000Z",
      endsAt: "2027-02-11T23:59:59.000Z",
      deadline: "2026-11-16T23:59:59.000Z",
      location: "Budapest",
      country: "HU",
      verification: "verified",
      url: STOCZEK_URL,
    });
    expect(calls.some((url) => url.startsWith("https://eelisa.eu/events/"))).toBe(true);
    expect(calls.some((url) => url.includes("start_date=2026-12-20"))).toBe(true);
    expect(calls.some((url) => url.includes("https://external.example/"))).toBe(false);
    expect(calls.filter((url) => !url.endsWith("/robots.txt")).length).toBeLessThan(40);
  });
});
