import { describe, expect, test } from "bun:test";
import type { Catalog } from "./cache";
import { normalizeOpportunity, type Opportunity, type RawOpportunity } from "./normalize";
import {
  buildFinderUrl,
  computeDeadlineDensity,
  type FinderQuery,
  filterCatalog,
  PAGE_SIZE,
  parseFinderQuery,
  type RenderModel,
  renderDetailInner,
  renderPage,
  renderPartialResults,
} from "./render";
import type { SourceStatus } from "./sources/registry";

const now = new Date("2026-12-20T15:00:00.000Z");

function raw(overrides: Partial<RawOpportunity>): RawOpportunity {
  return {
    source: "devpost",
    sourceUrl: "https://devpost.com/api/hackathons",
    title: "Example Hack",
    url: "https://example.devpost.com/",
    format: "online",
    startsAt: "2027-01-10T00:00:00.000Z",
    endsAt: "2027-01-12T23:59:59.000Z",
    ...overrides,
  };
}

function item(overrides: Partial<RawOpportunity>): Opportunity {
  return normalizeOpportunity(raw(overrides), { now });
}

const sources: SourceStatus[] = [
  {
    name: "devpost",
    state: "ok",
    itemCount: 12,
    fetchedAt: now.toISOString(),
    lastSuccessAt: now.toISOString(),
  },
  {
    name: "search",
    state: "disabled",
    itemCount: 0,
    fetchedAt: now.toISOString(),
    note: "missing Google CSE configuration",
  },
];

function catalogFixture(): Catalog {
  const onlineToday = item({
    title: "AI Online Hack",
    url: "https://ai-online.devpost.com/",
    startsAt: "2026-12-15T00:00:00.000Z",
    endsAt: "2026-12-20T23:59:59.000Z",
    themes: ["Machine Learning/AI"],
  });
  const onlineLater = item({
    title: "Design Sprint",
    source: "hackclub",
    sourceUrl: "https://hackathons.hackclub.com/api/events/all/",
    url: "https://design.example/",
    startsAt: "2026-12-21T00:00:00.000Z",
    endsAt: "2026-12-24T23:59:59.000Z",
  });
  const flyout = item({
    title: "Fly Out Hack",
    source: "mlh",
    sourceUrl: "https://www.mlh.com/seasons/2027/events",
    url: "https://flyout.example/",
    format: "in-person",
    location: "Toronto, Ontario",
    country: "CA",
    startsAt: "2027-01-04T00:00:00.000Z",
    endsAt: "2027-01-05T22:00:00.000Z",
    themes: ["Hardware"],
    travelSupport: "covered",
  });
  const hungary = item({
    title: "Stoczek <Hack> & BME",
    source: "university",
    sourceUrl: "https://eelisa.eu/events/bme-campus-crossroads/",
    url: "https://epitesz.bme.hu/en/portfolio/stoczek-revisited-hackathon-2027/",
    format: "in-person",
    location: "Budapest, BME",
    country: "HU",
    startsAt: "2027-02-09T00:00:00.000Z",
    endsAt: "2027-02-11T23:59:59.000Z",
    deadline: "2026-11-16T23:59:59.000Z",
    verification: "verified",
  });
  const badUrl = item({
    title: "Bad URL Lead",
    url: "javascript:alert(1)",
    startsAt: "2027-01-20T00:00:00.000Z",
    endsAt: "2027-01-21T23:59:59.000Z",
  });
  const needs = item({
    title: "Undated BME Lead",
    source: "university",
    sourceUrl: "https://www.elte.hu/innovacio/hallgatoi/intezmenyi",
    url: "https://www.elte.hu/innovacio/hallgatoi/intezmenyi",
    format: "in-person",
    location: "Budapest",
    country: "HU",
    startsAt: undefined,
    endsAt: undefined,
    verification: "unverified",
  });

  return {
    generatedAt: now.toISOString(),
    stale: false,
    items: [onlineToday, onlineLater, flyout, hungary, badUrl],
    needsVerification: [needs],
    sources,
  };
}

function query(overrides: Partial<FinderQuery> = {}): FinderQuery {
  return {
    track: "all",
    q: "",
    travelCovered: false,
    savedOnly: false,
    format: "all",
    ends: "any",
    prizeOnly: false,
    upcomingOnly: false,
    source: "all",
    page: 1,
    ...overrides,
  };
}

function model(overrides: Partial<RenderModel> = {}): RenderModel {
  return {
    catalog: catalogFixture(),
    query: query(),
    savedIds: [],
    now,
    ...overrides,
  };
}

describe("parseFinderQuery and buildFinderUrl", () => {
  test("clamps invalid params and trims search", () => {
    const parsed = parseFinderQuery(
      new URLSearchParams(
        "track=bogus&q=%20ai%20&travel=covered&saved=1&format=bad&ends=year&prize=no&source=bogus&page=-2&open=op_aaaaaaaaaaaa",
      ),
    );
    expect(parsed).toEqual({
      track: "all",
      q: "ai",
      travelCovered: true,
      savedOnly: true,
      format: "all",
      ends: "any",
      prizeOnly: false,
      upcomingOnly: false,
      source: "all",
      page: 1,
      openId: "op_aaaaaaaaaaaa",
    });
  });

  test("round-trips canonical URL params", () => {
    const parsed = parseFinderQuery(
      new URLSearchParams("track=flyout&q=toronto&travel=covered&saved=1"),
    );
    expect(buildFinderUrl(parsed)).toBe("/?track=flyout&q=toronto&travel=covered&saved=1");
    expect(buildFinderUrl(parseFinderQuery(new URLSearchParams()))).toBe("/");

    const advanced = parseFinderQuery(
      new URLSearchParams(
        "format=hybrid&ends=week&prize=1&source=taikai&page=3&travel=covered&track=flyout",
      ),
    );
    expect(advanced).toEqual({
      track: "flyout",
      q: "",
      travelCovered: true,
      savedOnly: false,
      format: "hybrid",
      ends: "week",
      prizeOnly: true,
      upcomingOnly: false,
      source: "taikai",
      page: 3,
    });
    expect(buildFinderUrl(advanced)).toBe(
      "/?track=flyout&travel=covered&format=hybrid&ends=week&prize=1&source=taikai&page=3",
    );
  });
});

describe("filterCatalog", () => {
  test("filters by track and sorts confirmed by nearest deadline", () => {
    const catalog = catalogFixture();
    const result = filterCatalog(catalog, query({ track: "online" }), [], now);
    expect(result.confirmed.map((i) => i.title)).toEqual([
      "AI Online Hack",
      "Design Sprint",
      "Bad URL Lead",
    ]);
    expect(result.needsVerification).toEqual([]);
    expect(result.countsByTrack.online).toBe(3);
  });

  test("searches case/accent-insensitively across location and themes", () => {
    const catalog = catalogFixture();
    expect(
      filterCatalog(catalog, query({ q: "TORONTO" }), [], now).confirmed.map((i) => i.title),
    ).toEqual(["Fly Out Hack"]);
    expect(
      filterCatalog(catalog, query({ q: "machine learning" }), [], now).confirmed[0]?.title,
    ).toBe("AI Online Hack");
  });

  test("filters travel covered, saved, and keeps needs-verification separate", () => {
    const catalog = catalogFixture();
    expect(
      filterCatalog(catalog, query({ travelCovered: true }), [], now).confirmed.map((i) => i.title),
    ).toEqual(["Fly Out Hack"]);

    const savedId = catalog.items[1]?.id ?? "";
    expect(
      filterCatalog(catalog, query({ savedOnly: true }), [savedId], now).confirmed.map(
        (i) => i.title,
      ),
    ).toEqual(["Design Sprint"]);

    const hun = filterCatalog(catalog, query({ track: "hungary" }), [], now);
    expect(hun.confirmed.map((i) => i.title)).toEqual(["Stoczek <Hack> & BME"]);
    expect(hun.needsVerification.map((i) => i.title)).toEqual(["Undated BME Lead"]);
  });

  test("shows only events that have not started yet", () => {
    const catalog = catalogFixture();
    expect(
      filterCatalog(catalog, query({ upcomingOnly: true }), [], now).confirmed.map((i) => i.title),
    ).toEqual(["Design Sprint", "Fly Out Hack", "Bad URL Lead", "Stoczek <Hack> & BME"]);
    expect(
      filterCatalog(catalog, query({ upcomingOnly: true }), [], now).needsVerification,
    ).toEqual([]);
  });

  test("parses and serializes the upcoming-only filter", () => {
    const parsed = parseFinderQuery(new URLSearchParams("upcoming=1"));
    expect(parsed.upcomingOnly).toBe(true);
    expect(buildFinderUrl(parsed)).toBe("/?upcoming=1");
    expect(parseFinderQuery(new URLSearchParams("upcoming=on")).upcomingOnly).toBe(true);
    expect(parseFinderQuery(new URLSearchParams("upcoming=0")).upcomingOnly).toBe(false);
  });

  test("filters format, source, prize and closing windows", () => {
    const catalog = catalogFixture();
    const hybrid = item({
      title: "Hybrid Prize Hack",
      source: "taikai",
      sourceUrl: "https://api.taikai.network/api/graphql",
      url: "https://hybrid.example/",
      format: "hybrid",
      country: "DE",
      location: "Berlin",
      startsAt: "2027-01-15T09:00:00.000Z",
      endsAt: "2027-01-16T18:00:00.000Z",
      prize: 5000,
      currency: "USD",
    });
    const extended = { ...catalog, items: [...catalog.items, hybrid] };

    expect(
      filterCatalog(extended, query({ format: "hybrid" }), [], now).confirmed.map((i) => i.title),
    ).toEqual(["Hybrid Prize Hack"]);
    expect(
      filterCatalog(extended, query({ source: "taikai" }), [], now).confirmed.map((i) => i.title),
    ).toEqual(["Hybrid Prize Hack"]);
    expect(
      filterCatalog(extended, query({ prizeOnly: true }), [], now).confirmed.map((i) => i.title),
    ).toEqual(["Hybrid Prize Hack"]);
    expect(
      filterCatalog(extended, query({ ends: "week" }), [], now).confirmed.map((i) => i.title),
    ).toEqual(["AI Online Hack", "Design Sprint"]);
    expect(
      filterCatalog(extended, query({ ends: "month" }), [], now).confirmed.map((i) => i.title),
    ).toEqual(["AI Online Hack", "Design Sprint", "Fly Out Hack", "Hybrid Prize Hack"]);
  });
});

describe("computeDeadlineDensity", () => {
  test("buckets upcoming deadlines into 12 weeks from the current week's Monday", () => {
    const density = computeDeadlineDensity(catalogFixture().items, now);
    expect(density.weeks).toHaveLength(12);
    expect(density.weeks[0]).toBe(1);
    expect(density.weeks[1]).toBe(1);
    expect(density.weeks[3]).toBe(1);
    expect(density.weeks[8]).toBe(1);
    expect(density.total).toBe(5);
    expect(density.start.toISOString()).toBe("2026-12-14T00:00:00.000Z");
    expect(density.end.toISOString()).toBe("2027-03-07T23:59:59.999Z");
  });
});

describe("renderPage", () => {
  test("renders SSR shell with external htmx, fixture tracks, counts and safe URLs", () => {
    const html = renderPage(model({ savedIds: [catalogFixture().items[0]?.id ?? ""] }));
    expect(html).toContain("<!doctype html>");
    expect(html).toContain('<html lang="en">');
    expect(html).toContain('<script src="/vendor/htmx.min.js" defer></script>');
    expect(html).toContain('<link rel="stylesheet" href="/styles.css">');
    expect(html).toContain('<link rel="icon" href="/favicon.svg"');
    expect(html.match(/<h1[\s>]/g)?.length).toBe(1);
    expect(html).toContain("Hackathon finder");
    expect(html).toContain("Stoczek &lt;Hack&gt; &amp; BME");
    expect(html).not.toContain("Stoczek <Hack>");
    expect(html).not.toContain('href="javascript:');
    expect(html).toContain('href="#"');
    expect(html).toContain('hx-get="/partials/results"');
    expect(html).toContain('hx-target="#results-region"');
    expect(html).toContain('hx-post="/saved/toggle"');
    expect(html).toContain('id="rail-saved-count"');
    expect(html).toContain('id="results-region"');
    expect(html).toContain('id="detail"');
    expect(html).toContain('id="format"');
    expect(html).toContain('id="ends"');
    expect(html).toContain('id="source"');
    expect(html).toContain('id="prize"');
    expect(html).toContain('class="pagination"');
    expect(html).toContain("Needs verification");
    expect(html).toContain("Undated BME Lead");
    expect(html).toContain("Official Google Programmable Search");
    expect(html).toContain("Last checked");
  });

  test("shows stale notice and honest empty state copy", () => {
    const stale = {
      ...catalogFixture(),
      stale: true,
      items: [],
      needsVerification: [],
      sources: [
        {
          name: "devpost" as const,
          state: "stale" as const,
          itemCount: 0,
          fetchedAt: now.toISOString(),
          lastSuccessAt: "2026-12-19T12:00:00.000Z",
          error: "HTTP 503",
        },
      ],
    };
    const html = renderPage(
      model({ catalog: stale, query: { ...model().query, track: "hungary" } }),
    );
    expect(html).toContain("Showing last saved catalog");
    expect(html).toContain("HTTP 503");
    expect(html).toContain("No confirmed Hungarian hackathons yet");
    expect(html).not.toContain("Something went wrong");
  });

  test("source status shows ok, stale, error and disabled states truthfully", () => {
    const catalog = {
      ...catalogFixture(),
      sources: [
        {
          name: "devpost" as const,
          state: "ok" as const,
          itemCount: 12,
          fetchedAt: now.toISOString(),
          lastSuccessAt: now.toISOString(),
        },
        {
          name: "taikai" as const,
          state: "stale" as const,
          itemCount: 2,
          fetchedAt: now.toISOString(),
          lastSuccessAt: "2026-12-19T12:00:00.000Z",
          error: "HTTP 503",
        },
        {
          name: "hackathonhub" as const,
          state: "error" as const,
          itemCount: 0,
          fetchedAt: now.toISOString(),
          error: "HTTP 500",
        },
        {
          name: "search" as const,
          state: "disabled" as const,
          itemCount: 0,
          fetchedAt: now.toISOString(),
          note: "missing Google CSE configuration",
        },
      ],
    };
    const html = renderPage(model({ catalog }));
    expect(html).toContain('source-state--ok">ok');
    expect(html).toContain('source-state--stale">stale');
    expect(html).toContain("2 items from saved catalog");
    expect(html).toContain("HTTP 503");
    expect(html).toContain('source-state--error">error');
    expect(html).toContain("HTTP 500");
    expect(html).toContain('source-state--disabled">disabled');
    expect(html).toContain("missing Google CSE configuration");
  });
});

describe("renderPartialResults and renderDetailInner", () => {
  test("partial returns results plus OOB nav, overview and filter state", () => {
    const html = renderPartialResults(model({ query: query({ track: "flyout" }) }));
    expect(html).not.toContain("<!doctype html>");
    expect(html).toContain("Fly Out Hack");
    expect(html).toContain('hx-swap-oob="innerHTML"');
    expect(html).toContain('id="track-rail"');
    expect(html).toContain('id="overview"');
    expect(html).toContain('id="track-input"');
    expect(html).toContain('id="saved-input"');
    expect(html).toContain('value="flyout"');
    expect(html).toContain("Needs verification");
  });

  test("detail renders item metadata, closed application deadline and close control", () => {
    const catalog = catalogFixture();
    const open = catalog.items.find((i) => i.title.startsWith("Stoczek"));
    const html = renderDetailInner(
      model({
        catalog,
        query: query({ track: "hungary", openId: open?.id }),
      }),
    );
    expect(html).toContain("Stoczek &lt;Hack&gt; &amp; BME");
    expect(html).toContain("Budapest, BME");
    expect(html).toContain("Application deadline");
    expect(html).toContain("closed");
    expect(html).toContain("Open event");
    expect(html).toContain('aria-label="Close detail"');
    expect(html).toContain('hx-get="/partials/detail?');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).not.toContain("<h1");
  });

  test("placeholder detail is returned when no open id is set", () => {
    const html = renderDetailInner(model());
    expect(html).toContain("Select an opportunity");
    expect(html).not.toContain("Close detail");
  });

  test("renders advanced filter controls and pagination with effective page clamping", () => {
    const base = catalogFixture();
    const items = Array.from({ length: PAGE_SIZE + 3 }, (_, index) =>
      item({
        title: `Paged ${String(index + 1).padStart(2, "0")}`,
        source: "mlh",
        sourceUrl: "https://www.mlh.com/seasons/2027/events",
        url: `https://paged${index + 1}.example/`,
        format: "in-person",
        country: "CA",
        location: "Toronto",
        startsAt: "2027-01-10T09:00:00.000Z",
        endsAt: "2027-01-12T18:00:00.000Z",
      }),
    );
    const catalog = { ...base, items, needsVerification: [] };
    const html = renderPartialResults(
      model({ catalog, query: query({ format: "in-person", source: "mlh", page: 99 }) }),
    );
    expect(html).toContain("Page 2 of 2 (16–18 of 18)");
    expect(html.match(/<li class="row"/g)).toHaveLength(3);
    expect(html).toContain("Paged 16");
    expect(html).not.toContain("Paged 15");
    expect(html).toContain('aria-current="page">2');
    expect(html).toContain('rel="prev"');
    expect(html).toContain('href="/?format=in-person&amp;source=mlh"');
    expect(html).toContain('aria-disabled="true">Next');

    const firstPage = renderPartialResults(
      model({ catalog, query: query({ format: "in-person", source: "mlh" }) }),
    );
    expect(firstPage).toContain("Page 1 of 2 (1–15 of 18)");
    expect(firstPage).toContain('rel="next"');
    expect(firstPage).toContain('href="/?format=in-person&amp;source=mlh&amp;page=2"');
    expect(firstPage).toContain('aria-disabled="true">Prev');
  });
});
