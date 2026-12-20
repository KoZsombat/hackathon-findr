import { canonicalizeUrl, type RawOpportunity } from "../normalize";
import {
  assertPublicUrl,
  defaultRateLimiter,
  type HostRateLimiter,
  SourceHttpError,
  USER_AGENT,
} from "./http";
import type { FetchContext, FetchLike, SourceAdapter, SourceFetchResult } from "./registry";

const ENDPOINT = "https://www.googleapis.com/customsearch/v1";
const GOOGLE_HOST = "www.googleapis.com";
const NUM_PER_QUERY = 10;
const DEFAULT_MAX_QUERIES = 6;
const DEFAULT_MAX_ITEMS = 40;

/** Research query set (Hungarian, university and organizer coverage). */
export const SEARCH_QUERIES = [
  "hackathon Magyarország 2027",
  "hackathon Budapest 2027",
  "hackathon 2027 egyetem hallgatók jelentkezés",
  "hackathon 2027 site:bme.hu",
  "hackathon 2027 site:uni-obuda.hu OR site:nik.uni-obuda.hu OR site:amk.uni-obuda.hu",
  "hackathon 2027 site:elte.hu OR site:inf.elte.hu",
  "hackathon 2027 site:uni-corvinus.hu",
  "hackathon 2027 site:eelisa.eu BME OR Budapest",
  "hackathon 2027 site:luma.com Budapest OR Hungary",
  "hackathon 2027 site:crafthub.events",
  "hackathon 2027 site:startuphungary.io",
  "hackathon 2027 Szeged OR Debrecen OR Pécs OR Győr OR Miskolc",
  '"versenyfelhívás" OR "ötletverseny" hackathon 2027',
];

const KEYWORD_RE =
  /hackathon|hackaton|hacknight|verseny|ötletverseny|competition|innovation challenge/i;
const HUNGARY_RE = /hungary|magyarország|magyarorszag|budapest|debrecen|szeged|pécs|győr|miskolc/i;

export interface SearchAdapterOptions {
  env?: Record<string, string | undefined>;
  fetchImpl?: FetchLike;
  now?: () => Date;
  queries?: string[];
  maxQueries?: number;
  maxItems?: number;
  rateLimiter?: HostRateLimiter;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function decodeEntities(input: string): string {
  const named: Record<string, string> = {
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
    nbsp: " ",
    ndash: "-",
    mdash: "-",
    eacute: "é",
    aacute: "á",
    oacute: "ó",
  };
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
    return named[body] ?? named[body.toLowerCase()] ?? match;
  });
}

function cleanText(input: unknown, max: number): string {
  if (typeof input !== "string") return "";
  const text = decodeEntities(input.replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

function resolveKeys(env: Record<string, string | undefined> | undefined): {
  apiKey: string;
  cx: string;
  missing: string[];
} {
  const apiKey = env?.GOOGLE_CSE_API_KEY?.trim() ?? "";
  const cx = env?.GOOGLE_CSE_CX?.trim() ?? "";
  const missing: string[] = [];
  if (!apiKey) missing.push("GOOGLE_CSE_API_KEY");
  if (!cx) missing.push("GOOGLE_CSE_CX");
  return { apiKey, cx, missing };
}

function inferFormat(text: string): RawOpportunity["format"] {
  if (/\bhybrid\b/i.test(text)) return "hybrid";
  const online = /\b(?:online|virtual|remote)\b/i.test(text);
  const onsite = /\b(?:in[- ]person|on-?site|offline|physical)\b/i.test(text);
  if (online && onsite) return "hybrid";
  if (online) return "online";
  return "in-person";
}

function redact(message: string, apiKey: string): string {
  if (!apiKey) return message;
  return message
    .split(apiKey)
    .join("[redacted]")
    .split(encodeURIComponent(apiKey))
    .join("[redacted]");
}

async function fetchQuery(
  fetchImpl: FetchLike,
  apiKey: string,
  cx: string,
  query: string,
  ctx: FetchContext,
  limiter: HostRateLimiter,
): Promise<unknown[]> {
  const params = new URLSearchParams();
  params.set("key", apiKey);
  params.set("cx", cx);
  params.set("q", query);
  params.set("num", String(NUM_PER_QUERY));
  const requestUrl = assertPublicUrl(`${ENDPOINT}?${params.toString()}`);

  await limiter.wait(GOOGLE_HOST, ctx);
  const timeoutMs = ctx.timeoutMs ?? 10_000;
  const response = await fetchImpl(requestUrl.toString(), {
    method: "GET",
    redirect: "error",
    headers: { accept: "application/json", "user-agent": USER_AGENT },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    throw new SourceHttpError(response.status, `Google CSE HTTP ${response.status}`);
  }
  const text = await response.text();
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new Error(`Invalid JSON from Google CSE for query "${query}"`);
  }
  const items = isRecord(payload) ? payload.items : undefined;
  return Array.isArray(items) ? items : [];
}

export function createSearchAdapter(opts: SearchAdapterOptions = {}): SourceAdapter {
  return {
    name: "search",
    async fetch(ctx: FetchContext): Promise<SourceFetchResult> {
      const now = opts.now?.() ?? ctx.now;
      const { apiKey, cx, missing } = resolveKeys(opts.env);
      if (missing.length > 0) {
        return {
          source: "search",
          state: "disabled",
          items: [],
          fetchedAt: now.toISOString(),
          note: `Google Programmable Search disabled: missing ${missing.join(", ")}`,
        };
      }

      const fetchImpl = opts.fetchImpl ?? ctx.fetchImpl;
      const limiter = opts.rateLimiter ?? defaultRateLimiter;
      const queryPool = opts.queries ?? SEARCH_QUERIES;
      const maxQueries = Math.max(
        1,
        Math.min(opts.maxQueries ?? DEFAULT_MAX_QUERIES, queryPool.length),
      );
      const maxItems = Math.max(1, opts.maxItems ?? DEFAULT_MAX_ITEMS);
      const queries = queryPool.slice(0, maxQueries);

      const items: RawOpportunity[] = [];
      const seenUrls = new Set<string>();
      const failures: string[] = [];
      let succeeded = 0;

      for (const query of queries) {
        let rows: unknown[];
        try {
          rows = await fetchQuery(fetchImpl, apiKey, cx, query, ctx, limiter);
          succeeded++;
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          failures.push(redact(message, apiKey));
          continue;
        }

        for (const row of rows) {
          if (!isRecord(row)) continue;
          const rawLink = typeof row.link === "string" ? row.link.trim() : "";
          if (!rawLink) continue;
          let url: string;
          try {
            url = assertPublicUrl(rawLink).toString();
          } catch {
            continue;
          }
          const title = cleanText(row.title, 300);
          const snippet = cleanText(row.snippet, 400);
          if (!title) continue;

          const text = `${title} ${snippet} ${url}`;
          if (!KEYWORD_RE.test(text)) continue;
          const canonical = canonicalizeUrl(url);
          if (seenUrls.has(canonical)) continue;
          seenUrls.add(canonical);

          const format = inferFormat(text);
          const country = HUNGARY_RE.test(text) ? "HU" : undefined;
          const sourceUrl = `${ENDPOINT}?q=${encodeURIComponent(query)}`;
          items.push({
            source: "search",
            sourceUrl,
            title,
            url,
            format,
            ...(country ? { country } : {}),
            ...(snippet ? { description: snippet } : {}),
            themes: [],
            verification: "unverified",
          });
          if (items.length >= maxItems) break;
        }
        if (items.length >= maxItems) break;
      }

      if (succeeded === 0) {
        const reason = failures[0] ?? "Google Programmable Search unavailable";
        const result: SourceFetchResult = {
          source: "search",
          state: "error",
          items: [],
          fetchedAt: now.toISOString(),
          error: redact(reason, apiKey),
        };
        return result;
      }

      const note =
        failures.length > 0
          ? `partial: ${failures.slice(0, 2).join("; ")}${failures.length > 2 ? ` (+${failures.length - 2} more)` : ""}`
          : undefined;
      return {
        source: "search",
        state: "ok",
        items,
        fetchedAt: now.toISOString(),
        ...(note ? { note } : {}),
      };
    },
  };
}

export const searchAdapter: SourceAdapter = createSearchAdapter({ env: process.env });
