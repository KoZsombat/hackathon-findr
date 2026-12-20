import { lookup } from "node:dns/promises";
import type { RawOpportunity, SourceName } from "../normalize";
import type { FetchContext, SourceFetchResult } from "./registry";

export const USER_AGENT = "findr/1.0 (hackathon finder; respectful crawler)";
const DEFAULT_ACCEPT = "application/json,text/html;q=0.9,*/*;q=0.1";
const MAX_REDIRECTS = 3;
const MIN_HOST_INTERVAL_MS = 1_000;
const MAX_BODY_BYTES = 2 * 1024 * 1024;
type HopAuthorizer = (url: URL) => Promise<void>;

export class SourceHttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "SourceHttpError";
  }
}

export class RobotsDisallowedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RobotsDisallowedError";
  }
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

export function okResult(
  source: SourceName,
  items: RawOpportunity[],
  ctx: FetchContext,
  note?: string,
): SourceFetchResult {
  return {
    source,
    state: "ok",
    items,
    fetchedAt: ctx.now.toISOString(),
    ...(note ? { note } : {}),
  };
}

export function errorResult(
  source: SourceName,
  error: unknown,
  ctx: FetchContext,
  note?: string,
): SourceFetchResult {
  return {
    source,
    state: "error",
    items: [],
    fetchedAt: ctx.now.toISOString(),
    error: errorMessage(error),
    ...(note ? { note } : {}),
  };
}

/** Rejects non-http(s) URLs, embedded credentials and malformed URLs. */
export function assertHttpUrl(input: string): URL {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new Error(`Invalid URL: ${input}`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`Blocked non-http(s) URL: ${input}`);
  }
  if (url.username || url.password) {
    throw new Error(`Blocked URL with credentials: ${url.origin}`);
  }
  return url;
}

function isPrivateIpv4(host: string): boolean {
  const parts = host.split(".").map(Number);
  if (
    parts.length !== 4 ||
    parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)
  ) {
    return true;
  }
  const [a, b] = parts as [number, number, number, number];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

export function isPrivateHost(hostname: string): boolean {
  const host = hostname
    .trim()
    .toLowerCase()
    .replace(/^\[/, "")
    .replace(/\]$/, "")
    .replace(/\.$/, "");
  if (!host) return true;
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".home.arpa")
  ) {
    return true;
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return isPrivateIpv4(host);
  if (/^(0x[0-9a-f]+|\d+)$/i.test(host)) return true;
  if (host.includes(":")) {
    if (host === "::" || host === "::1") return true;
    if (host.startsWith("::ffff:")) return isPrivateIpv4(host.slice("::ffff:".length));
    if (/^f[cd]/i.test(host)) return true;
    if (/^fe[89ab]/i.test(host)) return true;
    if (/^ff/i.test(host)) return true;
    return false;
  }
  return false;
}

/** Rejects non-http(s), private, loopback and link-local targets (SSRF guard). */
export function assertPublicUrl(input: string): URL {
  const url = assertHttpUrl(input);
  if (isPrivateHost(url.hostname)) {
    throw new Error(`Blocked private/localhost URL: ${url.origin}`);
  }
  return url;
}

async function assertPublicHost(url: URL): Promise<URL> {
  const host = url.hostname.replace(/^\[/, "").replace(/\]$/, "");
  const isIpLiteral = /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":");
  if (isIpLiteral) return url;
  try {
    const records = await lookup(host, { all: true });
    if (records.some((record) => isPrivateHost(record.address))) {
      throw new Error(`Blocked host resolving to a private address: ${host}`);
    }
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Blocked host resolving")) throw error;
    // Let the real fetch fail for unresolvable hosts; injected/fixture fetches use synthetic hosts.
  }
  return url;
}

async function readBodyCapped(response: Response, maxBytes: number): Promise<string> {
  const declared = Number(response.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error(`Response body exceeds ${maxBytes} bytes`);
  }
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error(`Response body exceeds ${maxBytes} bytes`);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
}

interface RawFetchResult {
  status: number;
  ok: boolean;
  headers: Headers;
  text: string;
  finalUrl: string;
}

async function fetchRaw(
  ctx: FetchContext,
  input: string,
  init: RequestInit | undefined,
  authorizeHop?: HopAuthorizer,
): Promise<RawFetchResult> {
  let current = await assertPublicHost(assertPublicUrl(input));
  const timeoutMs = ctx.timeoutMs ?? 10_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const signal = init?.signal
    ? AbortSignal.any([controller.signal, init.signal])
    : controller.signal;
  const headers = new Headers(init?.headers);
  if (!headers.has("accept")) headers.set("accept", DEFAULT_ACCEPT);
  if (!headers.has("user-agent")) headers.set("user-agent", USER_AGENT);

  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      await authorizeHop?.(current);
      const response = await ctx.fetchImpl(current.toString(), {
        ...init,
        headers,
        redirect: "manual",
        signal,
      });
      const isRedirect = [301, 302, 303, 307, 308].includes(response.status);
      const location = isRedirect ? response.headers.get("location") : null;
      if (!location) {
        const text = await readBodyCapped(response, MAX_BODY_BYTES);
        return {
          status: response.status,
          ok: response.ok,
          headers: response.headers,
          text,
          finalUrl: current.toString(),
        };
      }
      await response.body?.cancel().catch(() => undefined);
      if (hop === MAX_REDIRECTS) throw new Error(`Too many redirects for ${input}`);
      let next: string;
      try {
        next = new URL(location, current).toString();
      } catch {
        throw new Error(`Invalid redirect from ${input}`);
      }
      current = await assertPublicHost(assertPublicUrl(next));
    }
    throw new Error(`Too many redirects for ${input}`);
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchText(
  ctx: FetchContext,
  url: string,
  init?: RequestInit,
): Promise<string> {
  const result = await fetchRaw(ctx, url, init);
  if (!result.ok) {
    throw new SourceHttpError(result.status, `HTTP ${result.status} for ${url}`);
  }
  return result.text;
}

export async function fetchJson<T>(ctx: FetchContext, url: string, init?: RequestInit): Promise<T> {
  const text = await fetchText(ctx, url, init);
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`Invalid JSON from ${url}`);
  }
}

export interface RateLimitOverrides {
  clock?: () => number;
  sleep?: (ms: number) => Promise<void>;
  rateLimitMs?: number;
}

/**
 * Per-host polite scheduler: serializes requests to a host and enforces at
 * least one interval between them. Injectable clock/sleep for deterministic tests.
 */
export class HostRateLimiter {
  private readonly last = new Map<string, number>();
  private readonly tail = new Map<string, Promise<void>>();

  constructor(private readonly minIntervalMs = MIN_HOST_INTERVAL_MS) {}

  async wait(host: string, opts?: RateLimitOverrides): Promise<void> {
    const key = host.toLowerCase();
    const prev = this.tail.get(key) ?? Promise.resolve();
    const gate = Promise.withResolvers<void>();
    const next = prev.then(() => gate.promise);
    this.tail.set(key, next);
    await prev;
    try {
      const clock = opts?.clock ?? Date.now;
      const sleep =
        opts?.sleep ??
        ((ms: number) => {
          const { promise, resolve } = Promise.withResolvers<void>();
          setTimeout(resolve, ms);
          return promise;
        });
      const interval = Math.max(0, opts?.rateLimitMs ?? this.minIntervalMs);
      const now = clock();
      const previous = this.last.get(key);
      const at = previous === undefined ? now : Math.max(now, previous + interval);
      if (at > now) await sleep(at - now);
      this.last.set(key, at);
    } finally {
      gate.resolve();
      if (this.tail.get(key) === next) this.tail.delete(key);
    }
  }

  reset(): void {
    this.last.clear();
    this.tail.clear();
  }
}

export const defaultRateLimiter = new HostRateLimiter(MIN_HOST_INTERVAL_MS);

export interface RobotsRule {
  allow: boolean;
  pattern: string;
}

export interface RobotsRules {
  rules: RobotsRule[];
  crawlDelayMs?: number;
}

interface RobotsGroup {
  agents: string[];
  rules: RobotsRule[];
  crawlDelay?: number;
}

const DISALLOW_ALL: RobotsRules = { rules: [{ allow: false, pattern: "/" }] };
const ROBOTS_CACHE = new Map<string, Promise<RobotsRules>>();

export function resetHttpState(): void {
  ROBOTS_CACHE.clear();
  defaultRateLimiter.reset();
}

export function parseRobotsTxt(text: string, userAgent = USER_AGENT): RobotsRules {
  const groups: RobotsGroup[] = [];
  let current: RobotsGroup | undefined;

  const flush = () => {
    if (current) groups.push(current);
    current = undefined;
  };

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) {
      flush();
      continue;
    }
    const idx = line.indexOf(":");
    if (idx <= 0) continue;
    const field = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();
    if (field === "user-agent") {
      if (!current || current.rules.length > 0) {
        flush();
        current = { agents: [], rules: [] };
      }
      current.agents.push(value.toLowerCase());
    } else if (field === "allow" || field === "disallow") {
      if (!current || !value) continue;
      current.rules.push({ allow: field === "allow", pattern: value });
    } else if (field === "crawl-delay") {
      if (!current) continue;
      const seconds = Number(value);
      if (Number.isFinite(seconds) && seconds > 0) {
        current.crawlDelay = Math.max(current.crawlDelay ?? 0, seconds);
      }
    }
  }
  flush();

  const token = userAgent.toLowerCase().split("/")[0]?.split(/\s+/)[0] ?? "findr";
  const specific = groups.filter((group) =>
    group.agents.some((agent) => agent.split("/")[0]?.trim() === token),
  );
  const chosen =
    specific.length > 0 ? specific : groups.filter((group) => group.agents.includes("*"));
  const rules = chosen.flatMap((group) => group.rules);
  const crawlSeconds = chosen.reduce((max, group) => Math.max(max, group.crawlDelay ?? 0), 0);
  return {
    rules,
    ...(crawlSeconds > 0
      ? { crawlDelayMs: Math.max(crawlSeconds * 1000, MIN_HOST_INTERVAL_MS) }
      : {}),
  };
}

function patternToRegExp(pattern: string): RegExp {
  const anchored = pattern.endsWith("$");
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const escaped = body
    .split("*")
    .map((segment) => segment.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${escaped}${anchored ? "$" : ""}`);
}

export function isPathAllowed(rules: RobotsRules, path: string): boolean {
  const target = path.startsWith("/") ? path : `/${path}`;
  let best: RobotsRule | undefined;
  let bestLength = -1;
  for (const rule of rules.rules) {
    if (!patternToRegExp(rule.pattern).test(target)) continue;
    if (rule.pattern.length > bestLength || (rule.pattern.length === bestLength && rule.allow)) {
      best = rule;
      bestLength = rule.pattern.length;
    }
  }
  return best ? best.allow : true;
}

async function loadRobots(
  ctx: FetchContext,
  origin: string,
  limiter: HostRateLimiter,
): Promise<RobotsRules> {
  const robotsUrl = `${origin}/robots.txt`;
  try {
    const host = new URL(robotsUrl).hostname;
    await limiter.wait(host, ctx);
    const result = await fetchRaw(ctx, robotsUrl, {
      headers: { accept: "text/plain,*/*;q=0.1" },
    });
    if (result.status === 404 || result.status === 410) return { rules: [] };
    if (!result.ok) return DISALLOW_ALL;
    return parseRobotsTxt(result.text);
  } catch {
    return DISALLOW_ALL;
  }
}

export function fetchRobotsRules(
  ctx: FetchContext,
  target: URL,
  limiter: HostRateLimiter = defaultRateLimiter,
): Promise<RobotsRules> {
  const origin = target.origin;
  const cached = ROBOTS_CACHE.get(origin);
  if (cached) return cached;
  const pending = loadRobots(ctx, origin, limiter);
  ROBOTS_CACHE.set(origin, pending);
  return pending;
}

export interface PoliteFetchOptions {
  checkRobots?: boolean;
  accept?: string;
  signal?: AbortSignal;
  rateLimiter?: HostRateLimiter;
}

export interface PoliteTextResult {
  text: string;
  url: string;
  status: number;
}

/** Robots-respecting, rate-limited plain-text fetch for public allowlisted pages. */
export async function politeFetchText(
  ctx: FetchContext,
  url: string,
  opts: PoliteFetchOptions = {},
): Promise<PoliteTextResult> {
  const target = assertPublicUrl(url);
  const limiter = opts.rateLimiter ?? defaultRateLimiter;
  const authorizeHop: HopAuthorizer = async (hopUrl) => {
    let crawlDelayMs: number | undefined;
    if (opts.checkRobots !== false) {
      const rules = await fetchRobotsRules(ctx, hopUrl, limiter);
      if (!isPathAllowed(rules, `${hopUrl.pathname}${hopUrl.search}`)) {
        throw new RobotsDisallowedError(`Blocked by robots.txt: ${hopUrl.toString()}`);
      }
      crawlDelayMs = rules.crawlDelayMs;
    }
    const rateLimitMs = ctx.rateLimitMs !== undefined ? ctx.rateLimitMs : crawlDelayMs;
    await limiter.wait(hopUrl.hostname, {
      clock: ctx.clock,
      sleep: ctx.sleep,
      ...(rateLimitMs !== undefined ? { rateLimitMs } : {}),
    });
  };
  const result = await fetchRaw(
    ctx,
    target.toString(),
    {
      headers: { accept: opts.accept ?? "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1" },
      ...(opts.signal ? { signal: opts.signal } : {}),
    },
    authorizeHop,
  );
  if (!result.ok) {
    throw new SourceHttpError(result.status, `HTTP ${result.status} for ${target.toString()}`);
  }
  return { text: result.text, url: result.finalUrl, status: result.status };
}

export async function politeFetchJson<T>(
  ctx: FetchContext,
  url: string,
  opts: PoliteFetchOptions = {},
): Promise<{ data: T; url: string }> {
  const { text, url: finalUrl } = await politeFetchText(ctx, url, {
    ...opts,
    accept: opts.accept ?? "application/json,*/*;q=0.1",
  });
  try {
    return { data: JSON.parse(text) as T, url: finalUrl };
  } catch {
    throw new Error(`Invalid JSON from ${url}`);
  }
}
