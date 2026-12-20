import { describe, expect, test } from "bun:test";
import {
  canonicalizeUrl,
  classifyTrack,
  normalizeAndDedupe,
  normalizeOpportunity,
  type Opportunity,
  partitionCatalog,
  type RawOpportunity,
} from "./normalize";

const now = new Date("2026-12-20T12:00:00.000Z");

function raw(overrides: Partial<RawOpportunity> = {}): RawOpportunity {
  return {
    source: "devpost",
    sourceUrl: "https://devpost.com/api/hackathons",
    title: "Example Hack",
    url: "https://example.devpost.com/?utm_source=feed",
    format: "online",
    startsAt: "2027-01-10T09:00:00.000Z",
    endsAt: "2027-01-12T18:00:00.000Z",
    ...overrides,
  };
}

describe("classifyTrack", () => {
  test("remote events are online regardless of country", () => {
    expect(classifyTrack("online", "HU", "Budapest")).toBe("online");
  });

  test("in-person outside Hungary is flyout", () => {
    expect(classifyTrack("in-person", "CA", "Toronto, Ontario")).toBe("flyout");
  });

  test("in-person and hybrid with Hungarian venue are Hungary", () => {
    expect(classifyTrack("in-person", "HU", "Budapest")).toBe("hungary");
    expect(classifyTrack("hybrid", undefined, "Budapest, Hungary")).toBe("hungary");
  });
});

describe("canonicalizeUrl", () => {
  test("strips tracking params, fragments, trailing slashes and host case", () => {
    expect(
      canonicalizeUrl("HTTPS://Example.COM/path/?utm_source=x&utm_medium=y&ref=abc#team"),
    ).toBe("https://example.com/path");
  });

  test("keeps meaningful query params", () => {
    expect(canonicalizeUrl("https://example.com/events?year=2027#top")).toBe(
      "https://example.com/events?year=2027",
    );
  });
});

describe("normalizeOpportunity", () => {
  test("fills stable defaults without inventing travel support", () => {
    const item = normalizeOpportunity(raw(), { now });
    expect(item.id).toStartWith("op_");
    expect(item.title).toBe("Example Hack");
    expect(item.url).toBe("https://example.devpost.com/");
    expect(item.sourceUrl).toBe("https://devpost.com/api/hackathons");
    expect(item.track).toBe("online");
    expect(item.travelSupport).toBe("not-stated");
    expect(item.themes).toEqual([]);
    expect(item.verification).toBe("verified");
    expect(item.sources).toEqual([{ name: "devpost", url: "https://devpost.com/api/hackathons" }]);
  });

  test("missing dates produce an unverified item", () => {
    const item = normalizeOpportunity(
      raw({ source: "university", startsAt: undefined, endsAt: undefined }),
      { now },
    );
    expect(item.verification).toBe("unverified");
    expect(item.startsAt).toBeUndefined();
  });

  test("preserves explicit travel support and uses the primary track", () => {
    const item = normalizeOpportunity(
      raw({
        source: "mlh",
        sourceUrl: "https://www.mlh.com/seasons/2027/events",
        format: "in-person",
        country: "CA",
        location: "Toronto, Ontario",
        travelSupport: "covered",
        verification: "verified",
      }),
      { now },
    );
    expect(item.track).toBe("flyout");
    expect(item.travelSupport).toBe("covered");
  });
});

describe("normalizeAndDedupe", () => {
  test("merges duplicates and keeps source attribution", () => {
    const a = raw();
    const b = raw({
      source: "hackclub",
      sourceUrl: "https://hackathons.hackclub.com/api/events/all/",
      url: "https://example.devpost.com?utm_campaign=other",
    });
    const items = normalizeAndDedupe([a, b], { now });
    expect(items).toHaveLength(1);
    expect(items[0]?.sources.map((s) => s.name).sort()).toEqual(["devpost", "hackclub"]);
  });
});

describe("partitionCatalog", () => {
  const make = (overrides: Partial<Opportunity>): Opportunity => ({
    ...normalizeOpportunity(raw({ url: "https://example.com/a" }), { now }),
    ...overrides,
  });

  test("keeps future verified events and excludes past events", () => {
    const future = make({
      id: "future",
      startsAt: "2027-02-01T10:00:00.000Z",
      endsAt: "2027-02-03T10:00:00.000Z",
    });
    const past = make({
      id: "past",
      startsAt: "2026-01-01T10:00:00.000Z",
      endsAt: "2026-01-03T10:00:00.000Z",
    });
    const out = partitionCatalog([future, past], now);
    expect(out.confirmed.map((i) => i.id)).toEqual(["future"]);
    expect(out.needsVerification).toEqual([]);
  });

  test("sends undated and unverified future items to needs verification", () => {
    const undated = make({
      id: "undated",
      startsAt: undefined,
      endsAt: undefined,
      verification: "verified",
    });
    const unverified = make({
      id: "unverified",
      startsAt: "2027-03-01T10:00:00.000Z",
      endsAt: "2027-03-02T10:00:00.000Z",
      verification: "unverified",
    });
    const out = partitionCatalog([undated, unverified], now);
    expect(out.confirmed).toEqual([]);
    expect(out.needsVerification.map((i) => i.id).sort()).toEqual(["undated", "unverified"]);
  });
});
