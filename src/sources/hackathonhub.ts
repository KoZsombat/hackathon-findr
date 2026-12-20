import type { EventFormat, RawOpportunity, TravelSupport } from "../normalize";
import { errorResult, okResult, politeFetchText } from "./http";
import type { FetchContext, SourceAdapter } from "./registry";

const LIST_URL = "https://hackathonhub.eu/hackathons/2027";
const SITE_HOST = "hackathonhub.eu";
const HTML_ACCEPT = "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1";
const MAX_DETAILS = 6;

type JsonObject = Record<string, unknown>;

interface JsonLdEvent {
  name?: unknown;
  url?: unknown;
  startDate?: unknown;
  endDate?: unknown;
  description?: unknown;
  eventAttendanceMode?: unknown;
  eventStatus?: unknown;
  location?: unknown;
  offers?: unknown;
  organizer?: unknown;
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function typesOf(node: JsonObject): string[] {
  const raw = node["@type"];
  if (typeof raw === "string") return [raw];
  if (Array.isArray(raw)) return raw.filter((entry): entry is string => typeof entry === "string");
  return [];
}

function isType(node: JsonObject, wanted: string): boolean {
  return typesOf(node).some((value) => value === wanted || value.endsWith(`/${wanted}`));
}

function collectJsonLdNodes(value: unknown, out: JsonObject[]): void {
  if (Array.isArray(value)) {
    for (const entry of value) collectJsonLdNodes(entry, out);
    return;
  }
  if (!isObject(value)) return;
  out.push(value);
  if ("@graph" in value) collectJsonLdNodes(value["@graph"], out);
}

function extractJsonLd(html: string): JsonObject[] {
  const out: JsonObject[] = [];
  const pattern = /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  for (const match of html.matchAll(pattern)) {
    const raw = match[1];
    if (!raw) continue;
    try {
      collectJsonLdNodes(JSON.parse(raw), out);
    } catch {
      // Ignore malformed JSON-LD blocks; other blocks may still parse.
    }
  }
  return out;
}

function extractListEvents(html: string): JsonLdEvent[] {
  const nodes = extractJsonLd(html);
  const lists = nodes.filter(
    (node) => isType(node, "ItemList") && Array.isArray(node.itemListElement),
  );
  const events: JsonLdEvent[] = [];
  for (const list of lists) {
    for (const entry of list.itemListElement as unknown[]) {
      if (!isObject(entry)) continue;
      const candidate = isObject(entry.item) ? entry.item : entry;
      if (isType(candidate, "Event")) events.push(candidate as JsonLdEvent);
    }
  }
  if (events.length === 0) {
    for (const node of nodes) {
      if (isType(node, "Event")) events.push(node as JsonLdEvent);
    }
  }
  return events;
}

function findEventNode(html: string): JsonLdEvent | undefined {
  const nodes = extractJsonLd(html);
  return nodes.find((node) => isType(node, "Event") && (node.name || node.startDate)) as
    | JsonLdEvent
    | undefined;
}

function parseInstant(value: unknown): { iso: string; ms: number } | undefined {
  const text = stringValue(value);
  if (!text) return undefined;
  const ms = Date.parse(text);
  if (!Number.isFinite(ms)) return undefined;
  return { iso: new Date(ms).toISOString(), ms };
}

function decodeEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">");
}

function plainText(html: string): string {
  return decodeEntities(html.replace(/<[^>]*>/g, " "))
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).trimEnd()}…`;
}

function extractArticleHtml(html: string): string {
  const match = /<article\b[^>]*>([\s\S]*?)<\/article>/i.exec(html);
  return match?.[1] ?? "";
}

interface ArticleData {
  facts: Map<string, string>;
  paragraphs: string[];
  fullText: string;
  links: Array<{ href: string; text: string }>;
}

function extractArticleData(articleHtml: string): ArticleData {
  const facts = new Map<string, string>();
  const paragraphs: string[] = [];
  const paragraphPattern = /<p\b[^>]*>([\s\S]*?)<\/p>/gi;
  for (const match of articleHtml.matchAll(paragraphPattern)) {
    const inner = match[1] ?? "";
    if (/^\s*<small\b/i.test(inner)) continue;
    const fact = /^\s*<strong>([^<]+?):<\/strong>\s*([\s\S]*)$/i.exec(inner);
    if (fact) {
      const label = decodeEntities(fact[1] ?? "")
        .trim()
        .toLowerCase();
      const value = plainText(fact[2] ?? "");
      if (label && value && !facts.has(label)) facts.set(label, value);
      continue;
    }
    const text = plainText(inner);
    if (!text) continue;
    if (/^register\b|more info/i.test(text) && text.length <= 30) continue;
    if (/^markdown version\b/i.test(text)) continue;
    if (/^some information is collected\b/i.test(text)) continue;
    paragraphs.push(text);
  }

  const links: Array<{ href: string; text: string }> = [];
  for (const match of articleHtml.matchAll(
    /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
  )) {
    const href = decodeEntities(match[1] ?? "").trim();
    const text = plainText(match[2] ?? "");
    if (href) links.push({ href, text });
  }

  return {
    facts,
    paragraphs,
    fullText: plainText(articleHtml),
    links,
  };
}

function mapFormat(event: JsonLdEvent, locationFact: string | undefined): EventFormat {
  const rawMode = event.eventAttendanceMode;
  const mode = Array.isArray(rawMode)
    ? rawMode.map((entry) => stringValue(entry) ?? "").join(" ")
    : (stringValue(rawMode) ?? "");
  if (/mixed/i.test(mode)) return "hybrid";
  if (/online|virtual/i.test(mode)) return "online";
  if (/offline|physical|inperson/i.test(mode)) return "in-person";
  if (locationFact && /^online$|^virtual$/i.test(locationFact)) return "online";
  return "in-person";
}

function isExternalHttpUrl(value: unknown): string | undefined {
  const text = stringValue(value);
  if (!text) return undefined;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return undefined;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  if (host === SITE_HOST || host.endsWith(`.${SITE_HOST}`)) return undefined;
  return url.toString();
}

function firstOffer(event: JsonLdEvent): JsonObject | undefined {
  const raw = event.offers;
  if (Array.isArray(raw)) {
    for (const entry of raw) if (isObject(entry)) return entry;
    return undefined;
  }
  return isObject(raw) ? raw : undefined;
}

function officialUrl(event: JsonLdEvent, article: ArticleData): string | undefined {
  const offer = firstOffer(event);
  const fromOffer = isExternalHttpUrl(offer?.url);
  if (fromOffer) return fromOffer;

  for (const link of article.links) {
    if (!/register|more info|official|website|apply/i.test(link.text)) continue;
    const candidate = isExternalHttpUrl(link.href);
    if (candidate) return candidate;
  }
  for (const link of article.links) {
    const candidate = isExternalHttpUrl(link.href);
    if (candidate) return candidate;
  }

  if (isObject(event.organizer)) {
    const fromOrganizer = isExternalHttpUrl(event.organizer.url);
    if (fromOrganizer) return fromOrganizer;
  }
  return undefined;
}

function placeLocation(
  event: JsonLdEvent,
  format: EventFormat,
  fact: string | undefined,
): {
  location?: string;
  country?: string;
} {
  if (format === "online") {
    const location = fact?.trim() ? fact.trim() : "Online";
    return { location };
  }

  let location = fact?.trim() || undefined;
  let countryFromLd: string | undefined;
  const rawPlace = event.location;
  if (isObject(rawPlace)) {
    if (!location) {
      const parts = [
        stringValue(rawPlace.name),
        isObject(rawPlace.address) ? stringValue(rawPlace.address.addressLocality) : undefined,
        isObject(rawPlace.address) ? stringValue(rawPlace.address.addressRegion) : undefined,
        isObject(rawPlace.address) ? stringValue(rawPlace.address.addressCountry) : undefined,
      ]
        .filter((part): part is string => Boolean(part))
        .filter(
          (part, index, all) =>
            all.findIndex((other) => other.toLowerCase() === part.toLowerCase()) === index,
        );
      location = parts.length > 0 ? parts.join(", ") : undefined;
    }
    if (isObject(rawPlace.address)) {
      const addressCountry = stringValue(rawPlace.address.addressCountry);
      if (addressCountry && /^[A-Za-z]{2}$/.test(addressCountry)) {
        countryFromLd = addressCountry.toUpperCase();
      }
    }
  }

  let country: string | undefined = countryFromLd;
  if (location) {
    const tail = location
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean)
      .at(-1);
    if (tail && /^[A-Za-z]{2}$/.test(tail)) country = tail.toUpperCase();
  }
  return {
    ...(location ? { location } : {}),
    ...(country ? { country } : {}),
  };
}

function parsePrize(raw: string | undefined): { prize?: number; currency?: string } {
  if (!raw) return {};
  const text = raw
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text || /^(?:n\/?a|none|tba|tbd|free)$/i.test(text)) return {};
  const symbolMap: Record<string, string> = { $: "USD", "€": "EUR", "£": "GBP" };
  const codeFirst = text.match(/^([A-Z]{3})\s+([\d,]+(?:\.\d+)?)/);
  const symbolFirst = text.match(/^([$€£])\s*([\d,]+(?:\.\d+)?)/);
  const symbolLast = text.match(/([\d,]+(?:\.\d+)?)\s*([$€£])\b/);
  const currency =
    codeFirst?.[1] ??
    (symbolFirst ? symbolMap[symbolFirst[1] ?? ""] : undefined) ??
    (symbolLast ? symbolMap[symbolLast[2] ?? ""] : undefined);
  const amountText = codeFirst?.[2] ?? symbolFirst?.[2] ?? symbolLast?.[1];
  if (!amountText) return {};
  const amount = Number(amountText.replace(/,/g, ""));
  if (!Number.isFinite(amount) || amount <= 0) return {};
  return { prize: amount, ...(currency ? { currency } : {}) };
}

function parseTags(raw: string | undefined): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const part of raw.split(",")) {
    const tag = part.trim();
    if (!tag || /^(?:n\/?a|none)$/i.test(tag)) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push(tag);
  }
  return tags;
}

function splitSentences(text: string): string[] {
  return text
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"'(])/)
    .map((part) => part.trim())
    .filter(Boolean);
}

/**
 * Travel detection is sentence-scoped and deliberately excludes winner-only,
 * prize-scoped, or conditional promises, plus food/drinks-only perks.
 */
export function detectTravelSupport(sources: string[]): TravelSupport {
  const text = sources.filter(Boolean).join(" ");
  const winnerOrConditional =
    /\b(winners?|winning|prizes?|award(?:ed)?\s+to|selected\s+teams?|top\s+teams?|qualifying\s+teams?)\b|\b(subject\s+to\s+funding|subject\s+to\s+availability|if\s+funding|funding\s+permits?|depends?\s+on\s+funding)\b/i;
  const travelCovered =
    /\btravel\b(?:\s+(?:costs?|expenses?|fares?|tickets?))?\s+(?:are|is|will\s+be|would\s+be|can\s+be)?\s*(?:covered|reimbursed|paid|sponsored|provided|included)\b|\b(?:cover(?:s|ed)?|reimburs(?:e|es|ed|ing)|pay(?:s|ing)?|sponsor(?:s|ed)?|provid(?:e|es|ed|ing))\s+(?:participants'?|attendees'?|teams'?)?\s*travel\b|\bflights?\b[^.]{0,50}\b(?:covered|reimbursed|paid|sponsored)\b|\btravel\s+and\s+(?:accommodation|hotel|housing|lodging)\b[^.]{0,80}\b(?:covered|provided|included|paid)\b|\btravel\s+grants?\b|\btravel\s+stipends?\b/i;
  const accommodationCovered =
    /\b(?:accommodation|housing|lodging|hotel|hostel)\b[^.]{0,90}\b(?:sponsored|covered|provided|included|paid|free)\b|\b(?:sponsored|covered|provided|included|paid|free)\b[^.]{0,60}\b(?:accommodation|housing|lodging|hotel|hostel)\b|\bplace\s+to\s+sleep\b[^.]{0,60}\b(?:covered|provided|sponsored|included|available|free)\b|\bovernight\s+on\s+site\b/i;

  let partial = false;
  for (const sentence of splitSentences(text)) {
    if (winnerOrConditional.test(sentence)) continue;
    if (travelCovered.test(sentence)) return "covered";
    if (accommodationCovered.test(sentence)) partial = true;
  }
  return partial ? "partial" : "not-stated";
}

function eventSummary(event: JsonLdEvent): {
  name?: string;
  url?: string;
  startsAt?: { iso: string; ms: number };
  endsAt?: { iso: string; ms: number };
} {
  return {
    name: stringValue(event.name),
    url: stringValue(event.url),
    startsAt: parseInstant(event.startDate),
    endsAt: parseInstant(event.endDate),
  };
}

function isUpcoming(event: JsonLdEvent, now: Date): boolean {
  if (/cancelled|canceled/i.test(stringValue(event.eventStatus) ?? "")) return false;
  const start = parseInstant(event.startDate);
  const end = parseInstant(event.endDate);
  const latest = end ?? start;
  if (!latest) return false;
  return latest.ms >= now.getTime();
}

function parseDetail(html: string, listEvent: JsonLdEvent): RawOpportunity | undefined {
  const event = findEventNode(html);
  if (!event) return undefined;

  const articleHtml = extractArticleHtml(html);
  const article = extractArticleData(articleHtml);
  const url = officialUrl(event, article);
  const title = stringValue(event.name) ?? stringValue(listEvent.name);
  if (!title || !url) return undefined;

  const startsAt = parseInstant(event.startDate) ?? parseInstant(listEvent.startDate);
  const endsAt = parseInstant(event.endDate) ?? parseInstant(listEvent.endDate);
  const deadline = parseInstant(firstOffer(event)?.validThrough)?.iso;
  const locationFact = article.facts.get("location");
  const format = mapFormat(event, locationFact);
  const place = placeLocation(event, format, locationFact);
  const prize = parsePrize(article.facts.get("prize"));
  const themes = parseTags(article.facts.get("tags"));
  const descriptionText = article.paragraphs.join(" ").trim();
  const jsonLdDescription = stringValue(event.description) ?? "";
  const travelSupport = detectTravelSupport([descriptionText, article.fullText, jsonLdDescription]);
  const description = descriptionText ? truncate(descriptionText, 1000) : undefined;

  return {
    source: "hackathonhub",
    sourceUrl: LIST_URL,
    title,
    url,
    format,
    ...place,
    ...(startsAt ? { startsAt: startsAt.iso } : {}),
    ...(endsAt ? { endsAt: endsAt.iso } : {}),
    ...(deadline ? { deadline } : {}),
    ...prize,
    themes,
    travelSupport,
    ...(description ? { description } : {}),
    verification: startsAt && endsAt ? "verified" : "unverified",
  };
}

export const hackathonHubAdapter: SourceAdapter = {
  name: "hackathonhub",
  async fetch(ctx: FetchContext) {
    try {
      const list = await politeFetchText(ctx, LIST_URL, { accept: HTML_ACCEPT });
      const listEvents = extractListEvents(list.text);
      if (listEvents.length === 0) {
        throw new Error("Hackathon Hub list page had no Event JSON-LD entries");
      }

      const candidates = listEvents
        .filter((event) => isUpcoming(event, ctx.now))
        .map((event) => ({ event, summary: eventSummary(event) }))
        .filter((entry) => entry.summary.url)
        .filter((entry) => {
          try {
            const url = new URL(entry.summary.url ?? "");
            const host = url.hostname.toLowerCase().replace(/^www\./, "");
            return host === SITE_HOST && url.pathname.startsWith("/events/");
          } catch {
            return false;
          }
        })
        .sort((a, b) => {
          const aMs = a.summary.startsAt?.ms ?? a.summary.endsAt?.ms ?? Number.MAX_SAFE_INTEGER;
          const bMs = b.summary.startsAt?.ms ?? b.summary.endsAt?.ms ?? Number.MAX_SAFE_INTEGER;
          return aMs - bMs;
        })
        .slice(0, MAX_DETAILS);

      if (candidates.length === 0) return okResult("hackathonhub", [], ctx);

      const results = await Promise.allSettled(
        candidates.map(async (entry) => {
          const detailUrl = entry.summary.url ?? "";
          const detail = await politeFetchText(ctx, detailUrl, { accept: HTML_ACCEPT });
          return parseDetail(detail.text, entry.event);
        }),
      );

      const items: RawOpportunity[] = [];
      let skipped = 0;
      for (const result of results) {
        if (result.status === "fulfilled" && result.value) items.push(result.value);
        else skipped++;
      }

      if (items.length === 0) {
        return errorResult(
          "hackathonhub",
          new Error(`Hackathon Hub detail fetches failed (${skipped} skipped)`),
          ctx,
        );
      }
      const note =
        skipped > 0 ? `skipped ${skipped} detail page${skipped === 1 ? "" : "s"}` : undefined;
      return okResult("hackathonhub", items, ctx, note);
    } catch (error) {
      return errorResult("hackathonhub", error, ctx);
    }
  },
};
