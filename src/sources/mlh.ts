import type { RawOpportunity } from "../normalize";
import { errorMessage, errorResult, fetchText, okResult } from "./http";
import type { FetchContext, SourceAdapter } from "./registry";

interface MlhEvent {
  id?: string;
  name?: string;
  startsAt?: string;
  endsAt?: string;
  url?: string;
  websiteUrl?: string;
  location?: string;
  formatType?: string;
  formatLabel?: string;
  venueAddress?: { city?: string; state?: string; country?: string };
  customFields?: { hackathon_focus?: string[] };
}

interface MlhAppPayload {
  props?: {
    upcomingEvents?: MlhEvent[];
    pastEvents?: MlhEvent[];
  };
}

const APP_SCRIPT = /<script data-page="app" type="application\/json">([\s\S]*?)<\/script>/;

function mapFormat(event: MlhEvent): "online" | "in-person" | "hybrid" | undefined {
  const type = event.formatType?.toLowerCase();
  if (type === "physical") return "in-person";
  if (type === "digital" || type === "online") return "online";
  if (type === "hybrid" || type?.includes("hybrid")) return "hybrid";
  const label = event.formatLabel?.toLowerCase() ?? "";
  if (label.includes("online") || label.includes("digital")) return "online";
  if (label.includes("hybrid")) return "hybrid";
  if (label.includes("person") || label.includes("physical")) return "in-person";
  return undefined;
}

function eventUrl(event: MlhEvent): string | undefined {
  if (event.websiteUrl?.trim()) return event.websiteUrl.trim();
  if (event.url?.trim()) {
    try {
      return new URL(event.url, "https://www.mlh.com").toString();
    } catch {
      return undefined;
    }
  }
  return undefined;
}

function mapEvent(event: MlhEvent, sourceUrl: string): RawOpportunity | undefined {
  const title = event.name?.trim();
  const url = eventUrl(event);
  const format = mapFormat(event);
  if (!title || !url || !format) return undefined;

  const themes = (event.customFields?.hackathon_focus ?? [])
    .map((theme) => theme.trim())
    .filter(Boolean);
  const country = event.venueAddress?.country?.trim().toUpperCase() || undefined;

  return {
    source: "mlh",
    sourceUrl,
    title,
    url,
    format,
    ...(event.location?.trim() ? { location: event.location.trim() } : {}),
    ...(country ? { country } : {}),
    ...(event.startsAt ? { startsAt: event.startsAt } : {}),
    ...(event.endsAt ? { endsAt: event.endsAt } : {}),
    themes,
    verification: event.startsAt && event.endsAt ? "verified" : "unverified",
  };
}

async function fetchSeason(ctx: FetchContext, season: string): Promise<RawOpportunity[]> {
  const sourceUrl = `https://www.mlh.com/seasons/${season}/events`;
  const html = await fetchText(ctx, sourceUrl);
  const match = html.match(APP_SCRIPT);
  if (!match?.[1]) throw new Error(`MLH season payload not found for ${season}`);

  let payload: MlhAppPayload;
  try {
    payload = JSON.parse(match[1]) as MlhAppPayload;
  } catch {
    throw new Error(`Invalid MLH season payload for ${season}`);
  }
  const events = Array.isArray(payload.props?.upcomingEvents) ? payload.props.upcomingEvents : [];
  return events
    .map((event) => mapEvent(event, sourceUrl))
    .filter((event): event is RawOpportunity => Boolean(event));
}

export const mlhAdapter: SourceAdapter = {
  name: "mlh",
  async fetch(ctx: FetchContext) {
    const year = ctx.now.getUTCFullYear();
    const seasons = [String(year), String(year + 1)];
    const results = await Promise.allSettled(seasons.map((season) => fetchSeason(ctx, season)));
    const items: RawOpportunity[] = [];
    const failures: string[] = [];
    let succeeded = 0;

    for (const result of results) {
      if (result.status === "fulfilled") {
        succeeded++;
        items.push(...result.value);
      } else {
        failures.push(errorMessage(result.reason));
      }
    }

    if (succeeded === 0) {
      return errorResult("mlh", new Error(failures[0] ?? "MLH seasons unavailable"), ctx);
    }
    return okResult("mlh", items, ctx, failures.length > 0 ? `partial: ${failures[0]}` : undefined);
  },
};
