export type Track = "online" | "flyout" | "hungary";
export type EventFormat = "online" | "in-person" | "hybrid";
export type TravelSupport = "covered" | "partial" | "not-stated";
export type Verification = "verified" | "unverified";
export type SourceName =
  "devpost" | "mlh" | "hackclub" | "taikai" | "hackathonhub" | "university" | "search";

export interface RawOpportunity {
  source: SourceName;
  sourceUrl: string;
  title: string;
  url: string;
  format: EventFormat;
  location?: string;
  country?: string;
  startsAt?: string;
  endsAt?: string;
  deadline?: string;
  prize?: number;
  currency?: string;
  themes?: string[];
  travelSupport?: TravelSupport;
  verification?: Verification;
  description?: string;
}

export interface Opportunity {
  id: string;
  title: string;
  url: string;
  sourceUrl: string;
  sources: Array<{ name: SourceName; url: string }>;
  track: Track;
  format: EventFormat;
  location?: string;
  country?: string;
  startsAt?: string;
  endsAt?: string;
  deadline?: string;
  prize?: number;
  currency?: string;
  themes: string[];
  description?: string;
  travelSupport: TravelSupport;
  verification: Verification;
  fetchedAt: string;
  lastCheckedAt: string;
}

const HUNGARY_LOCATION =
  /(hungary|magyarorsz|budapest|debrecen|szeged|pécs|pecs|győr|gyor|miskolc|székesfehérvár|szekesfehervar|kecskemét|kecskemet|esztergom|sopron|veszprém|veszprem|nyíregyháza|nyiregyhaza|szombathely|szolnok|békéscsaba|bekescsaba|tatabánya|tatabanya|kaposvár|kaposvar|eger|zalaegerszeg)/i;

export function classifyTrack(format: EventFormat, country?: string, location?: string): Track {
  if (format === "online") return "online";
  if (country?.toUpperCase() === "HU" || (location ? HUNGARY_LOCATION.test(location) : false)) {
    return "hungary";
  }
  return "flyout";
}

export function canonicalizeUrl(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return trimmed;

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return trimmed;
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") return trimmed;

  url.hash = "";
  url.hostname = url.hostname.toLowerCase().replace(/^www\./, "");
  if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, "");

  const kept = [...url.searchParams.entries()]
    .filter(([key]) => {
      const lower = key.toLowerCase();
      return (
        !lower.startsWith("utm_") && !["ref", "fbclid", "gclid", "mc_cid", "mc_eid"].includes(lower)
      );
    })
    .sort(([a], [b]) => a.localeCompare(b));
  url.search = "";
  for (const [key, value] of kept) url.searchParams.append(key, value);

  return url.toString();
}

function idFor(key: string): string {
  const hash = new Bun.CryptoHasher("sha256").update(key).digest("hex").slice(0, 12);
  return `op_${hash}`;
}

function validUrl(input: string): boolean {
  try {
    const url = new URL(input);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export function normalizeOpportunity(raw: RawOpportunity, opts: { now: Date }): Opportunity {
  const url = validUrl(raw.url) ? canonicalizeUrl(raw.url) : raw.url.trim();
  const sourceUrl = validUrl(raw.sourceUrl) ? canonicalizeUrl(raw.sourceUrl) : raw.sourceUrl.trim();
  const hashKey = validUrl(raw.url)
    ? url
    : `${raw.source}|${raw.title.trim().toLowerCase()}|${raw.startsAt ?? raw.endsAt ?? ""}`;
  const startsAt = raw.startsAt;
  const endsAt = raw.endsAt;
  const hasDate = Boolean(startsAt || endsAt);
  const timestamp = opts.now.toISOString();

  return {
    id: idFor(hashKey),
    title: raw.title.trim(),
    url,
    sourceUrl,
    sources: [{ name: raw.source, url: sourceUrl }],
    track: classifyTrack(raw.format, raw.country, raw.location),
    format: raw.format,
    location: raw.location?.trim() || undefined,
    country: raw.country?.trim().toUpperCase() || undefined,
    startsAt,
    endsAt,
    deadline: raw.deadline,
    prize: raw.prize,
    currency: raw.currency,
    themes: [...new Set((raw.themes ?? []).map((t) => t.trim()).filter(Boolean))],
    description: raw.description?.trim() || undefined,
    travelSupport: raw.travelSupport ?? "not-stated",
    verification: raw.verification ?? (hasDate ? "verified" : "unverified"),
    fetchedAt: timestamp,
    lastCheckedAt: timestamp,
  };
}

export function normalizeAndDedupe(raws: RawOpportunity[], opts: { now: Date }): Opportunity[] {
  const byId = new Map<string, Opportunity>();

  for (const rawItem of raws) {
    const item = normalizeOpportunity(rawItem, opts);
    const existing = byId.get(item.id);
    if (!existing) {
      byId.set(item.id, item);
      continue;
    }

    for (const source of item.sources) {
      if (!existing.sources.some((s) => s.name === source.name && s.url === source.url)) {
        existing.sources.push(source);
      }
    }
    existing.location ??= item.location;
    existing.country ??= item.country;
    existing.startsAt ??= item.startsAt;
    existing.endsAt ??= item.endsAt;
    existing.deadline ??= item.deadline;
    existing.prize ??= item.prize;
    existing.currency ??= item.currency;
    existing.description ??= item.description;
    existing.themes = [...new Set([...existing.themes, ...item.themes])];
    if (existing.travelSupport === "not-stated" && item.travelSupport !== "not-stated") {
      existing.travelSupport = item.travelSupport;
    }
    if (existing.verification === "unverified" && item.verification === "verified") {
      existing.verification = "verified";
    }
  }

  return [...byId.values()];
}

function timestamp(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? undefined : parsed;
}

export function partitionCatalog(
  items: Opportunity[],
  now: Date,
): { confirmed: Opportunity[]; needsVerification: Opportunity[] } {
  const nowMs = now.getTime();
  const confirmed: Opportunity[] = [];
  const needsVerification: Opportunity[] = [];

  for (const item of items) {
    const start = timestamp(item.startsAt);
    const end = timestamp(item.endsAt);
    const latest = end ?? start;

    if (latest !== undefined && latest < nowMs) continue;
    if (item.verification !== "verified" || start === undefined || latest === undefined) {
      needsVerification.push(item);
    } else {
      confirmed.push(item);
    }
  }

  confirmed.sort((a, b) => {
    const byStart =
      (timestamp(a.startsAt) ?? Number.MAX_SAFE_INTEGER) -
      (timestamp(b.startsAt) ?? Number.MAX_SAFE_INTEGER);
    return byStart !== 0 ? byStart : a.title.localeCompare(b.title);
  });
  needsVerification.sort((a, b) => a.title.localeCompare(b.title));

  return { confirmed, needsVerification };
}
