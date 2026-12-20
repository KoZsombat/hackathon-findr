import type { RawOpportunity } from "../normalize";
import { errorResult, fetchJson, okResult } from "./http";
import type { FetchContext, SourceAdapter } from "./registry";

const SOURCE_URL = "https://hackathons.hackclub.com/api/events/all/";

interface HackClubEvent {
  id?: string;
  name?: string;
  website?: string;
  start?: string;
  end?: string;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  countryCode?: string | null;
  virtual?: boolean;
  hybrid?: boolean;
}

function mapEvent(event: HackClubEvent): RawOpportunity | undefined {
  const title = event.name?.trim();
  const url = event.website?.trim();
  if (!title || !url) return undefined;
  if (!/^https?:\/\//i.test(url)) return undefined;

  const format = event.hybrid ? "hybrid" : event.virtual ? "online" : "in-person";
  const location =
    [event.city, event.state, event.country]
      .map((part) => (typeof part === "string" ? part.trim() : ""))
      .filter(Boolean)
      .join(", ") || undefined;
  const country = event.countryCode?.trim().toUpperCase() || undefined;
  const hasDate = Boolean(event.start || event.end);

  return {
    source: "hackclub",
    sourceUrl: SOURCE_URL,
    title,
    url,
    format,
    ...(location && format !== "online" ? { location } : {}),
    ...(country && format !== "online" ? { country } : {}),
    ...(event.start ? { startsAt: event.start } : {}),
    ...(event.end ? { endsAt: event.end } : {}),
    themes: [],
    verification: hasDate ? "verified" : "unverified",
  };
}

function isUpcoming(event: RawOpportunity, now: Date): boolean {
  const latest = event.endsAt ?? event.startsAt;
  if (!latest) return false;
  const timestamp = Date.parse(latest);
  return Number.isFinite(timestamp) && timestamp >= now.getTime();
}

export const hackclubAdapter: SourceAdapter = {
  name: "hackclub",
  async fetch(ctx: FetchContext) {
    try {
      const events = await fetchJson<HackClubEvent[]>(ctx, SOURCE_URL);
      const rows = Array.isArray(events) ? events : [];
      const items = rows
        .map(mapEvent)
        .filter((item): item is RawOpportunity => Boolean(item))
        .filter((item) => isUpcoming(item, ctx.now));
      return okResult("hackclub", items, ctx);
    } catch (error) {
      return errorResult("hackclub", error, ctx);
    }
  },
};
