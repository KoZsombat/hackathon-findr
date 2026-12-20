import type { RawOpportunity, SourceName } from "../normalize";
import { devpostAdapter } from "./devpost";
import { hackathonHubAdapter } from "./hackathonhub";
import { hackclubAdapter } from "./hackclub";
import { mlhAdapter } from "./mlh";
import { createSearchAdapter } from "./search";
import { taikaiAdapter } from "./taikai";
import { universityAdapter } from "./universities";

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface FetchContext {
  fetchImpl: FetchLike;
  now: Date;
  timeoutMs?: number;
  /** Injectable scheduler/clock for deterministic rate-limit tests. */
  sleep?: (ms: number) => Promise<void>;
  clock?: () => number;
  rateLimitMs?: number;
}

export interface SourceFetchResult {
  source: SourceName;
  state: "ok" | "error" | "disabled";
  items: RawOpportunity[];
  fetchedAt: string;
  error?: string;
  note?: string;
}

export interface SourceAdapter {
  name: SourceName;
  fetch(ctx: FetchContext): Promise<SourceFetchResult>;
}

export type SourceState = "ok" | "stale" | "error" | "disabled";

export interface SourceStatus {
  name: SourceName;
  state: SourceState;
  itemCount: number;
  fetchedAt?: string;
  lastSuccessAt?: string;
  error?: string;
  note?: string;
}

export function defaultAdapters(opts?: {
  env?: Record<string, string | undefined>;
}): SourceAdapter[] {
  const env = opts?.env ?? {};
  return [
    devpostAdapter,
    mlhAdapter,
    hackclubAdapter,
    taikaiAdapter,
    hackathonHubAdapter,
    universityAdapter,
    createSearchAdapter({ env }),
  ];
}
