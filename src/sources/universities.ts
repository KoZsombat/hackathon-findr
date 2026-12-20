import { readFileSync } from "node:fs";
import type { EventFormat, RawOpportunity } from "../normalize";
import {
  assertPublicUrl,
  errorMessage,
  errorResult,
  okResult,
  politeFetchJson,
  politeFetchText,
} from "./http";
import type { FetchContext, SourceAdapter, SourceFetchResult } from "./registry";

export type SeedParserKind =
  "jsonld-events" | "tec-json" | "links" | "prose-detail" | "prose-leads";

export interface UniversitySeed {
  id: string;
  url: string;
  parser: SeedParserKind;
  keywords: string;
  maxDetails: number;
  country?: string;
  followLinks?: boolean;
  linkPattern?: string;
}

interface SitesConfig {
  seeds: UniversitySeed[];
}

function loadSeeds(): UniversitySeed[] {
  const raw = readFileSync(new URL("./sites.json", import.meta.url), "utf8");
  const parsed = JSON.parse(raw) as SitesConfig;
  if (!Array.isArray(parsed.seeds)) throw new Error("sites.json: missing seeds array");
  return parsed.seeds;
}

export const UNIVERSITY_SEEDS: UniversitySeed[] = loadSeeds();

const HTML_ACCEPT = "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1";
const MAX_ITEMS_PER_SEED = 12;
const MAX_TEXT = 20_000;

const EN_MONTHS: Record<string, number> = {
  january: 1,
  jan: 1,
  february: 2,
  feb: 2,
  march: 3,
  mar: 3,
  april: 4,
  apr: 4,
  may: 5,
  june: 6,
  jun: 6,
  july: 7,
  jul: 7,
  august: 8,
  aug: 8,
  september: 9,
  sept: 9,
  sep: 9,
  october: 10,
  oct: 10,
  november: 11,
  nov: 11,
  december: 12,
  dec: 12,
};

const HU_MONTHS: Record<string, number> = {
  január: 1,
  januárban: 1,
  jan: 1,
  február: 2,
  februárban: 2,
  febr: 2,
  feb: 2,
  március: 3,
  márciusban: 3,
  márc: 3,
  április: 4,
  áprilisban: 4,
  ápr: 4,
  május: 5,
  májusban: 5,
  máj: 5,
  június: 6,
  júniusban: 6,
  jún: 6,
  július: 7,
  júliusban: 7,
  júl: 7,
  augusztus: 8,
  augusztusban: 8,
  aug: 8,
  szeptember: 9,
  szeptemberben: 9,
  szept: 9,
  október: 10,
  októberben: 10,
  okt: 10,
  november: 11,
  novemberben: 11,
  nov: 11,
  december: 12,
  decemberben: 12,
  dec: 12,
};

const EN_MONTH_RE = Object.keys(EN_MONTHS)
  .sort((a, b) => b.length - a.length)
  .join("|");
const HU_MONTH_RE = Object.keys(HU_MONTHS)
  .sort((a, b) => b.length - a.length)
  .join("|");

const HU_CITIES = [
  "Budapest",
  "Debrecen",
  "Szeged",
  "Pécs",
  "Győr",
  "Miskolc",
  "Székesfehérvár",
  "Kecskemét",
  "Esztergom",
  "Sopron",
  "Veszprém",
  "Nyíregyháza",
  "Szombathely",
  "Szolnok",
  "Békéscsaba",
  "Tatabánya",
  "Kaposvár",
  "Eger",
  "Zalaegerszeg",
  "Salgótarján",
  "Gödöllő",
];

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "-",
  mdash: "-",
  hellip: "...",
  aacute: "á",
  eacute: "é",
  iacute: "í",
  oacute: "ó",
  uacute: "ú",
  ouml: "ö",
  uuml: "ü",
  odblacute: "ő",
  udblacute: "ű",
  Aacute: "Á",
  Eacute: "É",
  Iacute: "Í",
  Oacute: "Ó",
  Uacute: "Ú",
  Ouml: "Ö",
  Uuml: "Ü",
  Odblacute: "Ő",
  Udblacute: "Ű",
};

function decodeEntities(input: string): string {
  return input.replace(/&(#x?[0-9a-f]+|[a-z][a-z0-9]+);/gi, (match, body: string) => {
    if (body.startsWith("#")) {
      const code =
        body.startsWith("#x") || body.startsWith("#X")
          ? Number.parseInt(body.slice(2), 16)
          : Number.parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : match;
    }
    return NAMED_ENTITIES[body] ?? NAMED_ENTITIES[body.toLowerCase()] ?? match;
  });
}

function stripHtml(html: string): string {
  const withoutBlocks = html
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, " ");
  return withoutBlocks.replace(/<[^>]+>/g, " ");
}

function normalizeWhitespace(input: string): string {
  return input.replace(/\s+/g, " ").trim();
}

function plainText(html: string): string {
  return normalizeWhitespace(decodeEntities(stripHtml(html)));
}

function cleanProse(input: string, max = 500): string {
  const text = plainText(
    input.replace(/\[[a-zA-Z_][^\]]*\]/g, " ").replace(/\\r\\n|\\n|\\r/g, " "),
  );
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

function capText(input: string, max: number): string {
  const text = normalizeWhitespace(input);
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

function extractMeta(html: string, key: string): string {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const propFirst = new RegExp(
    `<meta\\b[^>]*(?:property|name)\\s*=\\s*["']${escaped}["'][^>]*\\bcontent\\s*=\\s*(?:"([^"]*)"|'([^']*)')`,
    "i",
  );
  const contentFirst = new RegExp(
    `<meta\\b[^>]*\\bcontent\\s*=\\s*(?:"([^"]*)"|'([^']*)')[^>]*(?:property|name)\\s*=\\s*["']${escaped}["']`,
    "i",
  );
  const match = html.match(propFirst) ?? html.match(contentFirst);
  const value = match?.[1] ?? match?.[2];
  return value ? decodeEntities(value) : "";
}

function extractTitleInfo(html: string): { title: string; rawTitle: string } {
  const ogTitle = plainText(extractMeta(html, "og:title") || extractMeta(html, "twitter:title"));
  const titleTag = plainText(html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "");
  const h1 = plainText(html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? "");
  const rawTitle = capText(h1 || ogTitle || titleTag, 500);
  let title = rawTitle;
  if (title.includes(" | ")) title = title.split(" | ")[0] ?? title;
  return { title: capText(title, 300), rawTitle };
}

function extractContentText(html: string): string {
  const article = html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i)?.[1];
  const main = article ? undefined : html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1];
  const body = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i)?.[1];
  const source = article ?? main ?? body ?? html;
  return capText(plainText(source), MAX_TEXT);
}

interface Anchor {
  url: string;
  text: string;
}

function extractAnchors(html: string, baseUrl: string): Anchor[] {
  const anchors: Anchor[] = [];
  const anchorRe = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  for (const match of html.matchAll(anchorRe)) {
    const attrs = match[1] ?? "";
    const hrefMatch = attrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const rawHref = decodeEntities(hrefMatch?.[1] ?? hrefMatch?.[2] ?? hrefMatch?.[3] ?? "").trim();
    if (!rawHref || rawHref.startsWith("#")) continue;
    if (/^(javascript|mailto|tel|data):/i.test(rawHref)) continue;
    let resolved: URL;
    try {
      resolved = assertPublicUrl(new URL(rawHref, baseUrl).toString());
    } catch {
      continue;
    }
    const text = plainText(match[2] ?? "");
    const titleAttr = attrs.match(/\btitle\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    const titleText = titleAttr
      ? plainText(decodeEntities(titleAttr[1] ?? titleAttr[2] ?? ""))
      : "";
    const label = capText(text || titleText, 300);
    anchors.push({ url: resolved.toString(), text: label });
  }
  return anchors;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function collectEventNodes(value: unknown, out: Record<string, unknown>[]): void {
  if (Array.isArray(value)) {
    for (const entry of value) collectEventNodes(entry, out);
    return;
  }
  if (!isRecord(value)) return;
  const type = value["@type"];
  const types = Array.isArray(type) ? type : typeof type === "string" ? [type] : [];
  if (types.some((entry) => typeof entry === "string" && entry.toLowerCase().includes("event"))) {
    out.push(value);
  }
  if (Array.isArray(value["@graph"])) collectEventNodes(value["@graph"], out);
}

function extractJsonLdEvents(html: string): Record<string, unknown>[] {
  const events: Record<string, unknown>[] = [];
  const scriptRe =
    /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  for (const match of html.matchAll(scriptRe)) {
    const body = (match[1] ?? "").trim();
    if (!body) continue;
    try {
      collectEventNodes(JSON.parse(body) as unknown, events);
    } catch {
      // Ignore malformed JSON-LD blocks.
    }
  }
  return events;
}

function utcDateIso(
  year: number,
  month: number,
  day: number,
  endOfDay: boolean,
): string | undefined {
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return undefined;
  if (!Number.isInteger(month) || month < 1 || month > 12) return undefined;
  if (!Number.isInteger(day) || day < 1 || day > 31) return undefined;
  const stamp = endOfDay
    ? Date.UTC(year, month - 1, day, 23, 59, 59, 0)
    : Date.UTC(year, month - 1, day, 0, 0, 0, 0);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return undefined;
  }
  return new Date(stamp).toISOString();
}

function monthNumber(word: string | undefined, map: Record<string, number>): number | undefined {
  if (!word) return undefined;
  return map[word.toLowerCase()];
}

interface DateRange {
  startsAt?: string;
  endsAt?: string;
}

function buildRange(
  year1: number,
  month1: number,
  day1: number,
  year2 = year1,
  month2 = month1,
  day2 = day1,
): DateRange {
  const startsAt = utcDateIso(year1, month1, day1, false);
  const endsAt = utcDateIso(year2, month2, day2, true);
  if (!startsAt || !endsAt) return {};
  if (Date.parse(endsAt) < Date.parse(startsAt)) return {};
  return { startsAt, endsAt };
}

function stripDeadlineSentences(text: string): string {
  const sentences = text.split(/(?<=[.!?])\s+|\n+/);
  const kept = sentences.filter(
    (sentence) =>
      !/(?:\bapply\b|\bapplication\b|\bregister\b|\bregistration\b|\bdeadline\b|jelentkez|határidő|hatarido)/i.test(
        sentence,
      ),
  );
  return kept.join(" ");
}

export function parseProseDateRange(rawText: string): DateRange {
  const text = stripDeadlineSentences(rawText.replace(/\u00a0/g, " ").replace(/[–—]/g, "-"));

  const isoRange =
    /(\d{4})-(\d{1,2})-(\d{1,2})\s*(?:-|to|through)\s*(\d{4})-(\d{1,2})-(\d{1,2})/i.exec(text);
  if (isoRange) {
    const range = buildRange(
      Number(isoRange[1]),
      Number(isoRange[2]),
      Number(isoRange[3]),
      Number(isoRange[4]),
      Number(isoRange[5]),
      Number(isoRange[6]),
    );
    if (range.startsAt) return range;
  }

  const enDayRange = new RegExp(
    `(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:-|to|through|and)\\s*(\\d{1,2})(?:st|nd|rd|th)?\\s+(${EN_MONTH_RE})\\s*,?\\s*(\\d{4})`,
    "iu",
  ).exec(text);
  if (enDayRange) {
    const month = monthNumber(enDayRange[3], EN_MONTHS);
    if (month) {
      const range = buildRange(
        Number(enDayRange[4]),
        month,
        Number(enDayRange[1]),
        Number(enDayRange[4]),
        month,
        Number(enDayRange[2]),
      );
      if (range.startsAt) return range;
    }
  }

  const enMonthRange = new RegExp(
    `(\\d{1,2})(?:st|nd|rd|th)?\\s+(${EN_MONTH_RE})\\s*(?:-|to|through)\\s*(\\d{1,2})(?:st|nd|rd|th)?\\s+(${EN_MONTH_RE})\\s*,?\\s*(\\d{4})`,
    "iu",
  ).exec(text);
  if (enMonthRange) {
    const month1 = monthNumber(enMonthRange[2], EN_MONTHS);
    const month2 = monthNumber(enMonthRange[4], EN_MONTHS);
    if (month1 && month2) {
      const range = buildRange(
        Number(enMonthRange[5]),
        month1,
        Number(enMonthRange[1]),
        Number(enMonthRange[5]),
        month2,
        Number(enMonthRange[3]),
      );
      if (range.startsAt) return range;
    }
  }

  const enSingle = new RegExp(
    `(\\d{1,2})(?:st|nd|rd|th)?\\s+(${EN_MONTH_RE})\\s*,?\\s*(\\d{4})`,
    "iu",
  ).exec(text);
  if (enSingle) {
    const month = monthNumber(enSingle[2], EN_MONTHS);
    if (month) {
      const range = buildRange(Number(enSingle[3]), month, Number(enSingle[1]));
      if (range.startsAt) return range;
    }
  }

  const enMonthFirst = new RegExp(
    `(${EN_MONTH_RE})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:\\s*(?:-|to|through)\\s*(\\d{1,2})(?:st|nd|rd|th)?)?\\s*,?\\s*(\\d{4})`,
    "iu",
  ).exec(text);
  if (enMonthFirst) {
    const month = monthNumber(enMonthFirst[1], EN_MONTHS);
    if (month) {
      const day2 = enMonthFirst[3] ? Number(enMonthFirst[3]) : Number(enMonthFirst[2]);
      const range = buildRange(
        Number(enMonthFirst[4]),
        month,
        Number(enMonthFirst[2]),
        Number(enMonthFirst[4]),
        month,
        day2,
      );
      if (range.startsAt) return range;
    }
  }

  const huYearFirst = new RegExp(
    `(\\d{4})\\.\\s*(${HU_MONTH_RE})\\s*(\\d{1,2})(?:\\.)?(?:\\s*\\.?\\s*(?:-|to|és|es)\\s*(\\d{1,2})(?:\\.)?)?\\.?`,
    "iu",
  ).exec(text);
  if (huYearFirst) {
    const month = monthNumber(huYearFirst[2], HU_MONTHS);
    if (month) {
      const day2 = huYearFirst[4] ? Number(huYearFirst[4]) : Number(huYearFirst[3]);
      const range = buildRange(
        Number(huYearFirst[1]),
        month,
        Number(huYearFirst[3]),
        Number(huYearFirst[1]),
        month,
        day2,
      );
      if (range.startsAt) return range;
    }
  }

  const huMonthFirst = new RegExp(
    `(${HU_MONTH_RE})\\s+(\\d{1,2})(?:\\.)?(?:\\s*\\.?\\s*(?:-|to|és|es)\\s*(\\d{1,2})(?:\\.)?)?\\.?\\s*(\\d{4})`,
    "iu",
  ).exec(text);
  if (huMonthFirst) {
    const month = monthNumber(huMonthFirst[1], HU_MONTHS);
    if (month) {
      const day2 = huMonthFirst[3] ? Number(huMonthFirst[3]) : Number(huMonthFirst[2]);
      const range = buildRange(
        Number(huMonthFirst[4]),
        month,
        Number(huMonthFirst[2]),
        Number(huMonthFirst[4]),
        month,
        day2,
      );
      if (range.startsAt) return range;
    }
  }

  const huNumeric = /(\d{4})\.\s*(\d{1,2})\.\s*(\d{1,2})\.(?:\s*(?:-|to)\s*(\d{1,2})\.?)?/.exec(
    text,
  );
  if (huNumeric) {
    const day2 = huNumeric[4] ? Number(huNumeric[4]) : Number(huNumeric[3]);
    const range = buildRange(
      Number(huNumeric[1]),
      Number(huNumeric[2]),
      Number(huNumeric[3]),
      Number(huNumeric[1]),
      Number(huNumeric[2]),
      day2,
    );
    if (range.startsAt) return range;
  }

  const isoSingle = /(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text);
  if (isoSingle) {
    const range = buildRange(Number(isoSingle[1]), Number(isoSingle[2]), Number(isoSingle[3]));
    if (range.startsAt) return range;
  }

  return {};
}

export function parseProseDeadline(rawText: string): string | undefined {
  const text = rawText.replace(/\u00a0/g, " ").replace(/[–—]/g, "-");
  const markerRe =
    /\b(?:apply|application|applications|register|registration|deadline|submit)\b|jelentkez[^\s.]*|határidő|hatarido/gi;
  for (const match of text.matchAll(markerRe)) {
    const start = match.index ?? 0;
    const window = text.slice(start, start + 180);
    const explicitCue =
      /\b(?:by|before|until|no later than|due|clos(?:e|es|ing))\b|határidő|hatarido|jelentkez|\big\b/i;
    if (!explicitCue.test(window)) continue;

    const enDay = new RegExp(
      `(\\d{1,2})(?:st|nd|rd|th)?\\s+(${EN_MONTH_RE})\\s*,?\\s*(\\d{4})`,
      "iu",
    ).exec(window);
    if (enDay) {
      const month = monthNumber(enDay[2], EN_MONTHS);
      if (month) {
        const iso = utcDateIso(Number(enDay[3]), month, Number(enDay[1]), true);
        if (iso) return iso;
      }
    }

    const enMonth = new RegExp(
      `(${EN_MONTH_RE})\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s*(\\d{4})`,
      "iu",
    ).exec(window);
    if (enMonth) {
      const month = monthNumber(enMonth[1], EN_MONTHS);
      if (month) {
        const iso = utcDateIso(Number(enMonth[3]), month, Number(enMonth[2]), true);
        if (iso) return iso;
      }
    }

    const huYear = new RegExp(`(\\d{4})\\.\\s*(${HU_MONTH_RE})\\s*(\\d{1,2})(?:\\.)?`, "iu").exec(
      window,
    );
    if (huYear) {
      const month = monthNumber(huYear[2], HU_MONTHS);
      if (month) {
        const iso = utcDateIso(Number(huYear[1]), month, Number(huYear[3]), true);
        if (iso) return iso;
      }
    }

    const huMonth = new RegExp(`(${HU_MONTH_RE})\\s+(\\d{1,2})(?:\\.)?\\s*(\\d{4})`, "iu").exec(
      window,
    );
    if (huMonth) {
      const month = monthNumber(huMonth[1], HU_MONTHS);
      if (month) {
        const iso = utcDateIso(Number(huMonth[3]), month, Number(huMonth[2]), true);
        if (iso) return iso;
      }
    }
  }
  return undefined;
}

function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const CITY_PATTERNS = HU_CITIES.map((city) => ({
  city,
  re: new RegExp(
    `(?:^|[^\\p{L}])${escapeRegExp(city)}(?:en|ben|ban|ból|ből|ról|ről|nál|nél|ra|re|ba|be|on|ön|ot|et|ért|ként|ul|ül|val|vel|hoz|hez|höz|i)?(?=$|[^\\p{L}])`,
    "iu",
  ),
}));

function inferLocation(text: string, explicit?: string): string | undefined {
  const hint = normalizeWhitespace(explicit ?? "");
  if (hint && hint !== "," && !/^[,\s]+$/.test(hint))
    return capText(hint.replace(/,\s*$/, ""), 120);
  for (const { city, re } of CITY_PATTERNS) {
    if (re.test(text)) return city;
  }
  return undefined;
}

function inferCountry(text: string, explicit?: string): string | undefined {
  if (explicit) {
    const upper = explicit.trim().toUpperCase();
    if (/^[A-Z]{2}$/.test(upper)) return upper;
    if (/hungary|magyarorsz/i.test(explicit)) return "HU";
  }
  if (/\b(?:hungary|magyarország|magyarorszag)\b/i.test(text)) return "HU";
  for (const { re } of CITY_PATTERNS) {
    if (re.test(text)) return "HU";
  }
  return undefined;
}

function inferFormat(text: string, attendanceMode?: unknown): EventFormat {
  const mode = typeof attendanceMode === "string" ? attendanceMode.toLowerCase() : "";
  if (mode.includes("mixed") || mode.includes("hybrid")) return "hybrid";
  if (mode.includes("virtual") || mode.includes("online")) return "online";
  if (mode.includes("offline") || mode.includes("physical") || mode.includes("onsite")) {
    return "in-person";
  }
  if (/\bhybrid\b/i.test(text)) return "hybrid";
  const online = /\b(?:online|virtual|remote)\b/i.test(text);
  const onsite = /\b(?:in[- ]person|on-?site|offline|physical)\b/i.test(text);
  if (online && onsite) return "hybrid";
  if (online) return "online";
  return "in-person";
}

function safeHttpUrl(input: string, base?: string): string | undefined {
  const trimmed = input.trim();
  if (!trimmed) return undefined;
  try {
    const resolved = base ? new URL(trimmed, base).toString() : trimmed;
    return assertPublicUrl(resolved).toString();
  } catch {
    return undefined;
  }
}

function jsonLdLocation(location: unknown): { location?: string; country?: string } {
  if (typeof location === "string") {
    const value = cleanProse(location, 160);
    return value ? { location: value } : {};
  }
  if (Array.isArray(location)) {
    for (const entry of location) {
      const parsed = jsonLdLocation(entry);
      if (parsed.location || parsed.country) return parsed;
    }
    return {};
  }
  if (!isRecord(location)) return {};
  const address = location.address;
  let locality: string | undefined;
  let country: string | undefined;
  if (typeof address === "string") {
    locality = cleanProse(address, 160);
  } else if (isRecord(address)) {
    const localValue = address.addressLocality ?? address.addressRegion ?? address.streetAddress;
    if (typeof localValue === "string") locality = cleanProse(localValue, 120);
    const countryValue = address.addressCountry;
    if (typeof countryValue === "string") {
      country = countryValue.trim();
    } else if (isRecord(countryValue) && typeof countryValue.name === "string") {
      country = countryValue.name.trim();
    }
  }
  if (!locality && typeof location.name === "string") locality = cleanProse(location.name, 120);
  return {
    ...(locality ? { location: locality } : {}),
    ...(country ? { country } : {}),
  };
}

function parseSchemaDate(value: unknown, endOfDay: boolean): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (dateOnly)
    return utcDateIso(Number(dateOnly[1]), Number(dateOnly[2]), Number(dateOnly[3]), endOfDay);
  const naiveDateTime = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?$/.exec(
    trimmed,
  );
  if (naiveDateTime) {
    return zonedDateTimeToIso(
      Number(naiveDateTime[1]),
      Number(naiveDateTime[2]),
      Number(naiveDateTime[3]),
      Number(naiveDateTime[4]),
      Number(naiveDateTime[5]),
      Number(naiveDateTime[6] ?? 0),
      "Europe/Budapest",
    );
  }
  const parsed = Date.parse(trimmed);
  if (Number.isNaN(parsed)) return undefined;
  return new Date(parsed).toISOString();
}

function isPastItem(item: RawOpportunity, now: Date): boolean {
  const latest = item.endsAt ?? item.startsAt;
  if (!latest) return false;
  const stamp = Date.parse(latest);
  return Number.isFinite(stamp) && stamp < now.getTime();
}

function keywordTester(seed: UniversitySeed): (text: string) => boolean {
  let re: RegExp;
  try {
    re = new RegExp(seed.keywords, "i");
  } catch {
    throw new Error(`Invalid keyword filter for seed ${seed.id}`);
  }
  return (text: string) => re.test(text);
}

function mapJsonLdEvent(
  node: Record<string, unknown>,
  seed: UniversitySeed,
  seedUrl: string,
  fallbackUrl: string,
  matchesKeywords: (text: string) => boolean,
): RawOpportunity | undefined {
  const nameRaw =
    typeof node.name === "string" ? node.name : typeof node.title === "string" ? node.title : "";
  const title = cleanProse(nameRaw, 300);
  if (!title) return undefined;

  const offers = isRecord(node.offers) ? node.offers : undefined;
  const rawUrl =
    (typeof node.url === "string" && node.url) ||
    (typeof offers?.url === "string" && offers.url) ||
    fallbackUrl ||
    seedUrl;
  const url = safeHttpUrl(rawUrl, seedUrl);
  if (!url) return undefined;

  const description = cleanProse(typeof node.description === "string" ? node.description : "", 500);
  const locationInfo = jsonLdLocation(node.location);
  const locationText = [
    title,
    description,
    url,
    locationInfo.location ?? "",
    typeof node.keywords === "string" ? node.keywords : "",
  ].join(" ");
  if (!matchesKeywords(locationText)) return undefined;

  const startsAt = parseSchemaDate(node.startDate, false);
  let endsAt = parseSchemaDate(node.endDate, true);
  if (startsAt && !endsAt) {
    endsAt =
      typeof node.startDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(node.startDate.trim())
        ? parseSchemaDate(node.startDate, true)
        : startsAt;
  }
  if (startsAt && endsAt && Date.parse(endsAt) < Date.parse(startsAt)) endsAt = undefined;
  const dates = startsAt ? { startsAt, ...(endsAt ? { endsAt } : {}) } : endsAt ? { endsAt } : {};
  const verified = Boolean(startsAt && endsAt && Date.parse(endsAt) >= Date.parse(startsAt));

  const location = inferLocation(locationText, locationInfo.location);
  const country = inferCountry(locationText, locationInfo.country ?? seed.country);
  const format = inferFormat(locationText, node.eventAttendanceMode);
  const keywords =
    typeof node.keywords === "string"
      ? node.keywords
          .split(/[,;]/)
          .map((entry) => entry.trim())
          .filter(Boolean)
          .slice(0, 8)
      : [];

  return {
    source: "university",
    sourceUrl: seedUrl,
    title,
    url,
    format,
    ...(location ? { location } : {}),
    ...(country ? { country } : {}),
    ...dates,
    ...(keywords.length > 0 ? { themes: keywords } : {}),
    ...(description ? { description } : {}),
    verification: verified ? "verified" : "unverified",
  };
}

function zonedOffsetMs(guessUtcMs: number, timeZone: string): number {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const parts = formatter.formatToParts(new Date(guessUtcMs));
  const get = (type: string): number =>
    Number(parts.find((part) => part.type === type)?.value ?? "0");
  const asUtc = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour"),
    get("minute"),
    get("second"),
  );
  return asUtc - guessUtcMs;
}

function zonedDateTimeToIso(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  timeZone: string,
): string | undefined {
  if (!utcDateIso(year, month, day, false)) return undefined;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59 || second < 0 || second > 59)
    return undefined;
  const guess = Date.UTC(year, month - 1, day, hour, minute, second);
  try {
    const offset = zonedOffsetMs(guess, timeZone);
    const result = guess - offset;
    const offset2 = zonedOffsetMs(result, timeZone);
    return new Date(guess - offset2).toISOString();
  } catch {
    const offset = zonedOffsetMs(guess, "Europe/Budapest");
    return new Date(guess - offset).toISOString();
  }
}

function parseTecDateTime(value: unknown, timeZone: string, endOfDay: boolean): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(trimmed);
  if (match) {
    if (match[4] === undefined) {
      return utcDateIso(Number(match[1]), Number(match[2]), Number(match[3]), endOfDay);
    }
    return zonedDateTimeToIso(
      Number(match[1]),
      Number(match[2]),
      Number(match[3]),
      Number(match[4]),
      Number(match[5] ?? 0),
      Number(match[6] ?? 0),
      timeZone,
    );
  }
  const parsed = Date.parse(trimmed);
  return Number.isNaN(parsed) ? undefined : new Date(parsed).toISOString();
}

async function parseJsonLdSeed(
  ctx: FetchContext,
  seed: UniversitySeed,
  matchesKeywords: (text: string) => boolean,
): Promise<RawOpportunity[]> {
  const { text, url } = await politeFetchText(ctx, seed.url, { accept: HTML_ACCEPT });
  const inlineNodes = extractJsonLdEvents(text);
  const items: RawOpportunity[] = [];
  for (const node of inlineNodes) {
    const mapped = mapJsonLdEvent(node, seed, seed.url, url, matchesKeywords);
    if (mapped) items.push(mapped);
    if (items.length >= MAX_ITEMS_PER_SEED) break;
  }

  if (seed.followLinks && items.length === 0) {
    const allowLink = seed.linkPattern ? new RegExp(seed.linkPattern, "i") : /./;
    const seedHost = new URL(url).hostname;
    const seen = new Set<string>([url]);
    const candidates: Anchor[] = [];
    for (const anchor of extractAnchors(text, url)) {
      if (anchor.url === url || seen.has(anchor.url)) continue;
      let target: URL;
      try {
        target = new URL(anchor.url);
      } catch {
        continue;
      }
      if (target.hostname !== seedHost) continue;
      if (!allowLink.test(anchor.url) && !allowLink.test(anchor.text)) continue;
      seen.add(anchor.url);
      candidates.push(anchor);
      if (candidates.length >= seed.maxDetails) break;
    }
    for (const candidate of candidates) {
      let detailText: string;
      try {
        detailText = (await politeFetchText(ctx, candidate.url, { accept: HTML_ACCEPT })).text;
      } catch {
        continue;
      }
      for (const node of extractJsonLdEvents(detailText)) {
        const mapped = mapJsonLdEvent(node, seed, seed.url, candidate.url, matchesKeywords);
        if (mapped) items.push(mapped);
        if (items.length >= MAX_ITEMS_PER_SEED) break;
      }
      if (items.length >= MAX_ITEMS_PER_SEED) break;
    }
  }

  return items;
}

interface TecVenue {
  city?: string;
  venue?: string;
  address?: string;
  country?: string;
}

function tecVenue(value: unknown): { location?: string; country?: string } {
  if (!isRecord(value)) return {};
  const venue = value as TecVenue;
  const city = typeof venue.city === "string" ? cleanProse(venue.city, 120) : "";
  const name = typeof venue.venue === "string" ? cleanProse(venue.venue, 160) : "";
  const address = typeof venue.address === "string" ? cleanProse(venue.address, 160) : "";
  const location = city || name || address;
  const country = typeof venue.country === "string" ? venue.country.trim() : undefined;
  return { ...(location ? { location } : {}), ...(country ? { country } : {}) };
}

async function parseTecJsonSeed(
  ctx: FetchContext,
  seed: UniversitySeed,
  matchesKeywords: (text: string) => boolean,
): Promise<RawOpportunity[]> {
  const target = new URL(seed.url);
  target.searchParams.set("start_date", ctx.now.toISOString().slice(0, 10));
  if (!target.searchParams.has("per_page")) target.searchParams.set("per_page", "50");
  const { data } = await politeFetchJson<{ events?: unknown[] }>(ctx, target.toString());
  const rows = Array.isArray(data.events) ? data.events : [];
  const items: RawOpportunity[] = [];

  for (const row of rows) {
    if (!isRecord(row)) continue;
    const title = cleanProse(typeof row.title === "string" ? row.title : "", 300);
    if (!title) continue;
    const description = cleanProse(typeof row.description === "string" ? row.description : "", 500);
    const rawUrl = typeof row.url === "string" ? row.url : "";
    const url = safeHttpUrl(rawUrl, seed.url) ?? seed.url;
    const venue = tecVenue(row.venue);
    const categoryText = Array.isArray(row.categories)
      ? row.categories
          .map((category) =>
            isRecord(category) && typeof category.name === "string" ? category.name : "",
          )
          .filter(Boolean)
          .join(" ")
      : "";
    const filterText = [title, description, url, venue.location ?? "", categoryText].join(" ");
    if (!matchesKeywords(filterText)) continue;

    const timezone =
      typeof row.timezone === "string" && row.timezone ? row.timezone : "Europe/Budapest";
    const startsAt = parseTecDateTime(row.start_date, timezone, false);
    let endsAt = parseTecDateTime(row.end_date, timezone, true);
    if (startsAt && !endsAt) endsAt = startsAt;
    if (startsAt && endsAt && Date.parse(endsAt) < Date.parse(startsAt)) endsAt = undefined;
    const dates = startsAt ? { startsAt, ...(endsAt ? { endsAt } : {}) } : endsAt ? { endsAt } : {};
    const verified = Boolean(startsAt && endsAt && Date.parse(endsAt) >= Date.parse(startsAt));

    const location = inferLocation(filterText, venue.location);
    const country = inferCountry(filterText, venue.country ?? seed.country);
    const format = inferFormat(filterText);
    const categories = Array.isArray(row.categories)
      ? row.categories
          .map((category) =>
            isRecord(category) && typeof category.name === "string" ? category.name.trim() : "",
          )
          .filter(Boolean)
          .slice(0, 6)
      : [];

    items.push({
      source: "university",
      sourceUrl: seed.url,
      title,
      url,
      format,
      ...(location ? { location } : {}),
      ...(country ? { country } : {}),
      ...dates,
      ...(categories.length > 0 ? { themes: categories } : {}),
      ...(description ? { description } : {}),
      verification: verified ? "verified" : "unverified",
    });
    if (items.length >= MAX_ITEMS_PER_SEED) break;
  }
  return items;
}

interface ProseParseInput {
  html: string;
  pageUrl: string;
  sourceUrl: string;
  seed: UniversitySeed;
  matchesKeywords: (text: string) => boolean;
  fallbackTitle?: string;
}

function parseProsePage(input: ProseParseInput): RawOpportunity | undefined {
  const { html, pageUrl, sourceUrl, seed, matchesKeywords, fallbackTitle } = input;
  const { title, rawTitle } = extractTitleInfo(html);
  const metaDescription = plainText(
    extractMeta(html, "og:description") || extractMeta(html, "description"),
  );
  const contentText = extractContentText(html);
  const filterText = `${rawTitle} ${metaDescription} ${pageUrl} ${contentText.slice(0, 2000)}`;
  if (!matchesKeywords(filterText)) return undefined;

  const finalTitle = title || capText(fallbackTitle ?? "", 300);
  if (!finalTitle) return undefined;

  const dateText = `${rawTitle} ${metaDescription} ${contentText}`;
  const range = parseProseDateRange(dateText);
  let deadline = parseProseDeadline(dateText);
  if (
    deadline &&
    range.startsAt &&
    range.endsAt &&
    [range.startsAt, range.endsAt].some((edge) => edge.slice(0, 10) === deadline?.slice(0, 10))
  ) {
    deadline = undefined;
  }
  const verified = Boolean(range.startsAt && range.endsAt);
  const location = inferLocation(`${filterText} ${dateText}`, undefined);
  const country = inferCountry(`${filterText} ${dateText}`, seed.country);
  const format = inferFormat(`${rawTitle} ${contentText}`);
  const description = metaDescription
    ? cleanProse(metaDescription, 400)
    : cleanProse(contentText.slice(0, 400), 400);

  return {
    source: "university",
    sourceUrl,
    title: finalTitle,
    url: pageUrl,
    format,
    ...(location ? { location } : {}),
    ...(country ? { country } : {}),
    ...(verified ? range : {}),
    ...(deadline ? { deadline } : {}),
    ...(description ? { description } : {}),
    themes: [],
    verification: verified ? "verified" : "unverified",
  };
}

async function parseProseDetailSeed(
  ctx: FetchContext,
  seed: UniversitySeed,
  matchesKeywords: (text: string) => boolean,
): Promise<RawOpportunity[]> {
  const { text, url } = await politeFetchText(ctx, seed.url, { accept: HTML_ACCEPT });
  const jsonLd = extractJsonLdEvents(text);
  if (jsonLd.length > 0) {
    const mapped = jsonLd
      .map((node) => mapJsonLdEvent(node, seed, seed.url, url, matchesKeywords))
      .filter((item): item is RawOpportunity => Boolean(item));
    if (mapped.length > 0) return mapped;
  }
  const page = parseProsePage({
    html: text,
    pageUrl: url,
    sourceUrl: seed.url,
    seed,
    matchesKeywords,
  });
  return page ? [page] : [];
}

function isArticleCandidate(anchor: Anchor, seedHost: string, seedUrl: string): boolean {
  if (anchor.url === seedUrl) return false;
  let target: URL;
  try {
    target = new URL(anchor.url);
  } catch {
    return false;
  }
  if (target.hostname !== seedHost) return false;
  if (/\.(?:pdf|jpe?g|png|gif|svg|zip|docx?|xlsx?|pptx?)(?:\?|$)/i.test(target.pathname))
    return false;
  if (target.pathname === "/" || target.pathname === "") return false;
  return true;
}

async function parseLinksSeed(
  ctx: FetchContext,
  seed: UniversitySeed,
  matchesKeywords: (text: string) => boolean,
): Promise<RawOpportunity[]> {
  const { text, url } = await politeFetchText(ctx, seed.url, { accept: HTML_ACCEPT });
  const seedHost = new URL(url).hostname;
  const seen = new Set<string>([url, seed.url]);
  const candidates: Anchor[] = [];
  for (const anchor of extractAnchors(text, url)) {
    if (seen.has(anchor.url)) continue;
    if (!isArticleCandidate(anchor, seedHost, seed.url)) continue;
    if (!matchesKeywords(`${anchor.text} ${anchor.url}`)) continue;
    seen.add(anchor.url);
    candidates.push(anchor);
    if (candidates.length >= seed.maxDetails) break;
  }

  const items: RawOpportunity[] = [];
  for (const candidate of candidates) {
    let detail: { text: string; url: string };
    try {
      detail = await politeFetchText(ctx, candidate.url, { accept: HTML_ACCEPT });
    } catch {
      continue;
    }
    const parsed = parseProsePage({
      html: detail.text,
      pageUrl: detail.url,
      sourceUrl: seed.url,
      seed,
      matchesKeywords,
      fallbackTitle: candidate.text,
    });
    if (parsed) items.push(parsed);
    if (items.length >= MAX_ITEMS_PER_SEED) break;
  }
  return items;
}

async function parseProseLeadsSeed(
  ctx: FetchContext,
  seed: UniversitySeed,
  matchesKeywords: (text: string) => boolean,
): Promise<RawOpportunity[]> {
  const { text, url } = await politeFetchText(ctx, seed.url, { accept: HTML_ACCEPT });
  const seedHost = new URL(url).hostname;
  const seen = new Set<string>([url, seed.url]);
  const items: RawOpportunity[] = [];
  for (const anchor of extractAnchors(text, url)) {
    if (seen.has(anchor.url)) continue;
    if (!isArticleCandidate(anchor, seedHost, seed.url)) continue;
    if (!matchesKeywords(`${anchor.text} ${anchor.url}`)) continue;
    if (!anchor.text) continue;
    seen.add(anchor.url);
    const country = inferCountry(`${anchor.text} ${anchor.url}`, seed.country);
    items.push({
      source: "university",
      sourceUrl: seed.url,
      title: capText(anchor.text, 300),
      url: anchor.url,
      format: inferFormat(anchor.text),
      ...(country ? { country } : {}),
      themes: [],
      verification: "unverified",
    });
    if (items.length >= seed.maxDetails) break;
  }
  return items;
}

async function fetchSeed(seed: UniversitySeed, ctx: FetchContext): Promise<RawOpportunity[]> {
  const matchesKeywords = keywordTester(seed);
  let items: RawOpportunity[];
  switch (seed.parser) {
    case "jsonld-events":
      items = await parseJsonLdSeed(ctx, seed, matchesKeywords);
      break;
    case "tec-json":
      items = await parseTecJsonSeed(ctx, seed, matchesKeywords);
      break;
    case "links":
      items = await parseLinksSeed(ctx, seed, matchesKeywords);
      break;
    case "prose-detail":
      items = await parseProseDetailSeed(ctx, seed, matchesKeywords);
      break;
    case "prose-leads":
      items = await parseProseLeadsSeed(ctx, seed, matchesKeywords);
      break;
    default:
      throw new Error(`Unknown parser for seed ${seed.id}`);
  }
  return items.filter((item) => !isPastItem(item, ctx.now));
}

export function createUniversityAdapter(opts?: { seeds?: UniversitySeed[] }): SourceAdapter {
  const seeds = opts?.seeds ?? UNIVERSITY_SEEDS;
  return {
    name: "university",
    async fetch(ctx: FetchContext): Promise<SourceFetchResult> {
      const settled = await Promise.allSettled(seeds.map((seed) => fetchSeed(seed, ctx)));
      const items: RawOpportunity[] = [];
      const failures: string[] = [];
      let succeeded = 0;

      settled.forEach((result, index) => {
        if (result.status === "fulfilled") {
          succeeded++;
          items.push(...result.value);
        } else {
          const id = seeds[index]?.id ?? `seed-${index}`;
          failures.push(`${id}: ${errorMessage(result.reason)}`);
        }
      });

      if (succeeded === 0) {
        return errorResult(
          "university",
          new Error(failures[0] ?? "No university seeds configured"),
          ctx,
        );
      }
      const note =
        failures.length > 0
          ? `partial: ${failures.slice(0, 2).join("; ")}${failures.length > 2 ? ` (+${failures.length - 2} more)` : ""}`
          : undefined;
      return okResult("university", items, ctx, note);
    },
  };
}

export const universityAdapter: SourceAdapter = createUniversityAdapter();
