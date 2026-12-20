import type { RawOpportunity, SourceName } from "../normalize";
import type { FetchContext, SourceFetchResult } from "./registry";

export class SourceHttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "SourceHttpError";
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

export async function fetchText(
  ctx: FetchContext,
  url: string,
  init?: RequestInit,
): Promise<string> {
  const controller = new AbortController();
  const timeoutMs = ctx.timeoutMs ?? 10_000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const signal = init?.signal ? AbortSignal.any([controller.signal, init.signal]) : timeoutSignal;

  try {
    const response = await ctx.fetchImpl(url, {
      ...init,
      signal,
      headers: {
        accept: "application/json,text/html;q=0.9,*/*;q=0.1",
        ...(init?.headers ?? {}),
      },
    });
    if (!response.ok) {
      throw new SourceHttpError(response.status, `HTTP ${response.status} for ${url}`);
    }
    return await response.text();
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchJson<T>(ctx: FetchContext, url: string, init?: RequestInit): Promise<T> {
  const text = await fetchText(ctx, url, init);
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`Invalid JSON from ${url}`);
  }
}
