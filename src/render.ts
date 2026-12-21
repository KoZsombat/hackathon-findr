import type { Catalog } from "./cache";
import type { EventFormat, Opportunity, SourceName, Track } from "./normalize";
import { isValidOpportunityId } from "./saved";

export type TrackFilter = "all" | Track;
export type FormatFilter = "all" | EventFormat;
export type EndsFilter = "any" | "week" | "month";
export type SourceFilter = "all" | SourceName;

export interface FinderQuery {
  track: TrackFilter;
  q: string;
  travelCovered: boolean;
  savedOnly: boolean;
  format: FormatFilter;
  ends: EndsFilter;
  prizeOnly: boolean;
  upcomingOnly: boolean;
  source: SourceFilter;
  page: number;
  openId?: string;
}

export interface RenderModel {
  catalog: Catalog;
  query: FinderQuery;
  savedIds: string[];
  now: Date;
  notice?: string;
}

export interface DeadlineDensity {
  weeks: number[];
  total: number;
  start: Date;
  end: Date;
}

const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;
export const PAGE_SIZE = 15;

const SOURCE_LABELS: Record<SourceName, string> = {
  devpost: "Public hackathon API",
  mlh: "MLH season schedule",
  hackclub: "Hack Club events API",
  taikai: "TAIKAI public GraphQL",
  hackathonhub: "Hackathon Hub public pages",
  university: "Hungarian university and organizer pages",
  search: "Official Google Programmable Search",
};

const TRACK_LABELS: Record<Track, string> = {
  online: "Online",
  flyout: "Fly-out",
  hungary: "Hungary",
};

const FORMAT_OPTIONS: Array<[FormatFilter, string]> = [
  ["all", "All formats"],
  ["online", "Online"],
  ["in-person", "In person"],
  ["hybrid", "Hybrid"],
];

const ENDS_OPTIONS: Array<[EndsFilter, string]> = [
  ["any", "Any time"],
  ["week", "Next 7 days"],
  ["month", "Next 30 days"],
];

const SOURCE_NAMES = Object.keys(SOURCE_LABELS) as SourceName[];
const SOURCE_OPTION_LABELS: Record<SourceName, string> = {
  devpost: "Devpost",
  mlh: "MLH",
  hackclub: "Hack Club",
  taikai: "TAIKAI",
  hackathonhub: "Hackathon Hub",
  university: "University pages",
  search: "Web search",
};

function isSourceName(value: string | null): value is SourceName {
  return value !== null && (SOURCE_NAMES as string[]).includes(value);
}

export function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] ?? char,
  );
}

function safeHref(value: string | undefined): string {
  if (!value) return "#";
  try {
    const url = new URL(value);
    if (url.protocol === "http:" || url.protocol === "https:") return escapeHtml(url.toString());
  } catch {
    return "#";
  }
  return "#";
}

function normalizeSearch(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

export function parseFinderQuery(params: URLSearchParams): FinderQuery {
  const rawTrack = params.get("track");
  const track: TrackFilter =
    rawTrack === "online" || rawTrack === "flyout" || rawTrack === "hungary" ? rawTrack : "all";
  const q = (params.get("q") ?? "").trim().slice(0, 120);
  const travelRaw = params.get("travel");
  const travelCovered = travelRaw === "covered" || travelRaw === "on";
  const savedOnly = params.get("saved") === "1";
  const formatRaw = params.get("format");
  const format: FormatFilter =
    formatRaw === "online" || formatRaw === "in-person" || formatRaw === "hybrid"
      ? formatRaw
      : "all";
  const endsRaw = params.get("ends");
  const ends: EndsFilter = endsRaw === "week" || endsRaw === "month" ? endsRaw : "any";
  const prizeRaw = params.get("prize");
  const prizeOnly = prizeRaw === "1" || prizeRaw === "on";
  const upcomingRaw = params.get("upcoming");
  const upcomingOnly = upcomingRaw === "1" || upcomingRaw === "on";
  const sourceRaw = params.get("source");
  const source: SourceFilter = isSourceName(sourceRaw) ? sourceRaw : "all";
  const pageRaw = Number(params.get("page") ?? "1");
  const page = Number.isInteger(pageRaw) && pageRaw > 0 ? Math.min(pageRaw, 10_000) : 1;
  const openRaw = params.get("open") ?? "";
  const openId = openRaw && isValidOpportunityId(openRaw) ? openRaw : undefined;
  return {
    track,
    q,
    travelCovered,
    savedOnly,
    format,
    ends,
    prizeOnly,
    upcomingOnly,
    source,
    page,
    ...(openId ? { openId } : {}),
  };
}

export function toQueryString(query: FinderQuery): string {
  const params = new URLSearchParams();
  if (query.track !== "all") params.set("track", query.track);
  if (query.q) params.set("q", query.q);
  if (query.travelCovered) params.set("travel", "covered");
  if (query.savedOnly) params.set("saved", "1");
  if (query.format !== "all") params.set("format", query.format);
  if (query.ends !== "any") params.set("ends", query.ends);
  if (query.prizeOnly) params.set("prize", "1");
  if (query.upcomingOnly) params.set("upcoming", "1");
  if (query.source !== "all") params.set("source", query.source);
  if (query.page > 1) params.set("page", String(query.page));
  if (query.openId) params.set("open", query.openId);
  return params.toString();
}

export function buildFinderUrl(query: FinderQuery): string {
  const queryString = toQueryString(query);
  return queryString ? `/?${queryString}` : "/";
}

function partialQuery(query: FinderQuery): string {
  const queryString = toQueryString({ ...query, openId: undefined });
  return queryString ? `?${queryString}` : "";
}

function trackQuery(query: FinderQuery, track: TrackFilter, savedOnly = false): FinderQuery {
  return { ...query, track, savedOnly, page: 1, openId: undefined };
}

function hasActiveFilters(query: FinderQuery): boolean {
  return (
    query.track !== "all" ||
    Boolean(query.q) ||
    query.travelCovered ||
    query.savedOnly ||
    query.format !== "all" ||
    query.ends !== "any" ||
    query.prizeOnly ||
    query.upcomingOnly ||
    query.source !== "all"
  );
}

function countTracks(items: Opportunity[]): Record<Track, number> {
  const counts: Record<Track, number> = { online: 0, flyout: 0, hungary: 0 };
  for (const item of items) counts[item.track]++;
  return counts;
}

function timestamp(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? undefined : parsed;
}

function dayStamp(date: Date): number {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

function matchesSearch(item: Opportunity, q: string): boolean {
  if (!q) return true;
  const haystack = normalizeSearch(
    [
      item.title,
      item.location,
      item.country,
      item.description,
      item.format,
      TRACK_LABELS[item.track],
      ...item.themes,
      ...item.sources.map((source) => source.name),
      ...item.sources.map((source) => SOURCE_LABELS[source.name] ?? source.name),
    ].join(" "),
  );
  return haystack.includes(q);
}

function matchesFilters(
  item: Opportunity,
  query: FinderQuery,
  savedIds: string[],
  nowMs: number,
): boolean {
  if (query.track !== "all" && item.track !== query.track) return false;
  if (query.savedOnly && !savedIds.includes(item.id)) return false;
  if (query.travelCovered && item.travelSupport !== "covered") return false;
  if (query.format !== "all" && item.format !== query.format) return false;
  if (query.source !== "all" && !item.sources.some((source) => source.name === query.source)) {
    return false;
  }
  if (query.prizeOnly && !(typeof item.prize === "number" && item.prize > 0)) return false;
  if (query.upcomingOnly) {
    const start = timestamp(item.startsAt);
    if (start === undefined || start <= nowMs) return false;
  }
  if (query.ends !== "any") {
    const closing = timestamp(item.endsAt ?? item.startsAt);
    if (closing === undefined || closing < nowMs) return false;
    const maxWindow = query.ends === "week" ? WEEK_MS : 30 * DAY_MS;
    if (closing > nowMs + maxWindow) return false;
  }
  return true;
}

export function filterCatalog(
  catalog: Catalog,
  query: FinderQuery,
  savedIds: string[],
  now: Date,
): {
  confirmed: Opportunity[];
  needsVerification: Opportunity[];
  countsByTrack: Record<Track, number>;
  totalConfirmed: number;
} {
  const q = normalizeSearch(query.q);
  const nowMs = now.getTime();
  const confirmed = catalog.items
    .filter((item) => matchesFilters(item, query, savedIds, nowMs) && matchesSearch(item, q))
    .sort((a, b) => {
      const aTime = timestamp(a.endsAt ?? a.startsAt) ?? Number.MAX_SAFE_INTEGER;
      const bTime = timestamp(b.endsAt ?? b.startsAt) ?? Number.MAX_SAFE_INTEGER;
      return aTime !== bTime ? aTime - bTime : a.title.localeCompare(b.title);
    });

  const needsVerification = query.savedOnly
    ? []
    : catalog.needsVerification
        .filter((item) => matchesFilters(item, query, savedIds, nowMs) && matchesSearch(item, q))
        .sort((a, b) => a.title.localeCompare(b.title));

  return {
    confirmed,
    needsVerification,
    countsByTrack: countTracks(catalog.items),
    totalConfirmed: catalog.items.length,
  };
}

export function computeDeadlineDensity(items: Opportunity[], now: Date): DeadlineDensity {
  const nowMs = now.getTime();
  const startDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const sinceMonday = (now.getUTCDay() + 6) % 7;
  const start = new Date(startDay.getTime() - sinceMonday * DAY_MS);
  const weeks = Array.from({ length: 12 }, () => 0);
  let total = 0;

  for (const item of items) {
    const deadline = timestamp(item.endsAt ?? item.startsAt);
    if (deadline === undefined || deadline < nowMs) continue;
    const index = Math.floor((deadline - start.getTime()) / WEEK_MS);
    if (index >= 0 && index < 12) {
      weeks[index] = (weeks[index] ?? 0) + 1;
      total++;
    }
  }

  return {
    weeks,
    total,
    start,
    end: new Date(start.getTime() + 12 * WEEK_MS - 1),
  };
}

function formatDate(iso: string | undefined): string {
  if (!iso) return "Not listed";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Not listed";
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

function formatShortDate(date: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    timeZone: "UTC",
  }).format(date);
}

function formatDateTimeUTC(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Unknown";
  return `${new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: "UTC",
  })
    .format(date)
    .replace(",", "")} UTC`;
}

function relativeDeadline(iso: string | undefined, now: Date): { text: string; soon: boolean } {
  const parsed = timestamp(iso);
  if (parsed === undefined) return { text: "date unknown", soon: false };
  const days = Math.round((dayStamp(new Date(parsed)) - dayStamp(now)) / DAY_MS);
  if (days < 0) return { text: "closed", soon: false };
  if (days === 0) return { text: "today", soon: true };
  if (days === 1) return { text: "in 1 day", soon: true };
  return { text: `in ${days} days`, soon: days <= 3 };
}

function sourceLabel(name: SourceName): string {
  return SOURCE_LABELS[name] ?? name;
}

function formatLabel(format: Opportunity["format"]): string {
  if (format === "online") return "Online";
  if (format === "hybrid") return "Hybrid";
  return "In person";
}

function travelLabel(travel: Opportunity["travelSupport"]): string {
  if (travel === "covered") return "Covered";
  if (travel === "partial") return "Partial";
  return "Not stated";
}

const ICONS = {
  search:
    '<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><circle cx="8.5" cy="8.5" r="5" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="m12.5 12.5 4 4" stroke="currentColor" stroke-width="1.5" stroke-linecap="square"/></svg>',
  external:
    '<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M8 4H4v12h12v-4M10 10l6-6M11 4h5v5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="square"/></svg>',
  bookmark:
    '<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M5 3.5h10v13l-5-3-5 3v-13Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
  close:
    '<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="m5 5 10 10M15 5 5 15" stroke="currentColor" stroke-width="1.5" stroke-linecap="square"/></svg>',
  refresh:
    '<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M16 10a6 6 0 1 1-1.8-4.3M16 3.5v3.8h-3.8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="square"/></svg>',
  all: '<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><rect x="3" y="3" width="5" height="5" fill="currentColor"/><rect x="12" y="3" width="5" height="5" fill="currentColor"/><rect x="3" y="12" width="5" height="5" fill="currentColor"/><rect x="12" y="12" width="5" height="5" fill="currentColor"/></svg>',
  globe:
    '<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><circle cx="10" cy="10" r="7" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M3 10h14M10 3c2.5 2.8 2.5 11.2 0 14M10 3c-2.5 2.8-2.5 11.2 0 14" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>',
  flyout:
    '<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M10 17V8M10 8 5.5 4.5M10 8l4.5-3.5M4 13h12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="square"/><circle cx="10" cy="3" r="1.5" fill="currentColor"/></svg>',
  pin: '<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M10 17c3-3.3 5-5.8 5-8.5a5 5 0 0 0-10 0c0 2.7 2 5.2 5 8.5Z" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="10" cy="8.5" r="1.7" fill="currentColor"/></svg>',
  chevron:
    '<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="m5 7.5 5 5 5-5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="square"/></svg>',
};

function externalLink(label: string, url: string | undefined, ariaContext: string): string {
  const href = safeHref(url);
  if (href === "#") {
    return `<a class="source-link source-link--disabled" href="#" aria-disabled="true"><span>Link unavailable</span>${ICONS.external}</a>`;
  }
  return `<a class="source-link" href="${href}" target="_blank" rel="noopener noreferrer" aria-label="${escapeHtml(`${label} for ${ariaContext}`)}"><span>${escapeHtml(label)}</span>${ICONS.external}</a>`;
}

export function renderSaveForm(
  item: Opportunity,
  model: RenderModel,
  context: "row" | "detail",
): string {
  const saved = model.savedIds.includes(item.id);
  const refreshSavedView = model.query.savedOnly && saved;
  const target = refreshSavedView
    ? 'hx-target="#results-region" hx-swap="innerHTML"'
    : 'hx-target="this" hx-swap="outerHTML"';
  return `<form class="save-form" method="post" action="/saved/toggle" hx-post="/saved/toggle" ${target}>
    <input type="hidden" name="id" value="${escapeHtml(item.id)}">
    <input type="hidden" name="redirect" value="${escapeHtml(buildFinderUrl(model.query))}">
    <input type="hidden" name="context" value="${context}">
    <input type="hidden" name="savedView" value="${model.query.savedOnly ? "1" : "0"}">
    <input type="hidden" name="openId" value="${escapeHtml(model.query.openId ?? "")}">
    <button type="submit" class="save-btn" aria-pressed="${saved}" aria-label="${saved ? "Remove" : "Save"} ${escapeHtml(item.title)} ${saved ? "from" : "to"} shortlist">${ICONS.bookmark}<span>${saved ? "Saved" : "Save"}</span></button>
  </form>`;
}

function renderThemes(themes: string[]): string {
  if (themes.length === 0) return "";
  return `<div class="row-themes">${themes.map((theme) => `<span class="tag">${escapeHtml(theme)}</span>`).join("")}</div>`;
}

function renderRow(item: Opportunity, model: RenderModel): string {
  const deadline = item.endsAt ?? item.startsAt;
  const rel = relativeDeadline(deadline, model.now);
  const openQuery = { ...model.query, openId: item.id };
  const qs = partialQuery(model.query);
  return `<li class="row" data-id="${escapeHtml(item.id)}">
    <div class="row-main">
      <a class="row-title" href="${escapeHtml(buildFinderUrl(openQuery))}" hx-get="/partials/opportunities/${escapeHtml(item.id)}${qs}" hx-target="#detail" hx-swap="innerHTML show:#detail:top" hx-indicator="#top-progress">${escapeHtml(item.title)}</a>
      <div class="row-meta">
        <span>${escapeHtml(item.sources[0]?.name ?? "source")}</span>
        ${item.location && !(item.track === "online" && item.location.toLowerCase() === "online") ? `<span>${escapeHtml(item.location)}</span>` : ""}
        <span>${escapeHtml(TRACK_LABELS[item.track])}</span>
      </div>
      ${renderThemes(item.themes)}
    </div>
    <div class="row-side">
      <div class="deadline">
        <span class="deadline-label">Closes</span>
        <time datetime="${escapeHtml(deadline)}">${escapeHtml(formatDate(deadline))}</time>
        <span class="deadline-rel ${rel.soon ? "deadline-rel--soon" : ""}">${escapeHtml(rel.text)}</span>
      </div>
      <div class="row-actions">
        ${renderSaveForm(item, model, "row")}
        ${externalLink("Open event", item.url, item.title)}
      </div>
    </div>
  </li>`;
}

function renderNeedsRow(item: Opportunity, model: RenderModel): string {
  const openQuery = { ...model.query, openId: item.id };
  const qs = partialQuery(model.query);
  return `<li class="row row--needs" data-id="${escapeHtml(item.id)}">
    <div class="row-main">
      <a class="row-title" href="${escapeHtml(buildFinderUrl(openQuery))}" hx-get="/partials/opportunities/${escapeHtml(item.id)}${qs}" hx-target="#detail" hx-swap="innerHTML show:#detail:top" hx-indicator="#top-progress">${escapeHtml(item.title)}</a>
      <div class="row-meta">
        <span>${escapeHtml(sourceLabel(item.sources[0]?.name ?? "search"))}</span>
        <span>${escapeHtml(item.location || "Location not listed")}</span>
        <span>needs verification</span>
      </div>
      ${renderThemes(item.themes)}
    </div>
    <div class="row-side">
      <div class="deadline">
        <span class="deadline-label">Last checked</span>
        <time datetime="${escapeHtml(item.lastCheckedAt)}">${escapeHtml(formatDate(item.lastCheckedAt))}</time>
        <span class="deadline-rel">unverified</span>
      </div>
      <div class="row-actions">${externalLink("Open source", item.url || item.sourceUrl, item.title)}</div>
    </div>
  </li>`;
}

function emptyState(model: RenderModel): { title: string; copy: string } {
  const { catalog, query } = model;
  if (
    catalog.stale &&
    catalog.items.length === 0 &&
    query.track === "all" &&
    !query.q &&
    !query.travelCovered &&
    !query.savedOnly &&
    query.format === "all" &&
    query.ends === "any" &&
    !query.prizeOnly &&
    !query.upcomingOnly &&
    query.source === "all"
  ) {
    return {
      title: "Could not load live opportunities",
      copy: "Live sources failed and no saved snapshot is available. Check source status below or try Refresh.",
    };
  }
  if (query.savedOnly) {
    return {
      title: "No saved opportunities yet",
      copy: "Save a listing from the list to keep it in this cookie-backed shortlist. Nothing leaves this browser.",
    };
  }
  if (query.track === "hungary") {
    return {
      title: "No confirmed Hungarian hackathons yet",
      copy: "No in-person or hybrid Hungarian listings match right now. University and organizer pages are checked on refresh; see Source status for what was searched.",
    };
  }
  if (query.travelCovered) {
    return {
      title: "No events with explicit travel support",
      copy: "Listings only show Travel covered when a source or official page states it. Unstated support is never counted as covered.",
    };
  }
  if (query.upcomingOnly) {
    return {
      title: "No events that have not started yet",
      copy: "Only listings with a known future start date are shown; events already started or missing a start date are hidden.",
    };
  }
  if (query.q) {
    return {
      title: "No opportunities match your search",
      copy: "Try a shorter term, clear the search, or switch to All tracks.",
    };
  }
  return {
    title: "No matching opportunities",
    copy: "Try a different search or clear the active filters.",
  };
}

function clearFiltersLink(): string {
  return `<a class="btn btn--ghost" href="/">Clear filters</a>`;
}

function paginationItems(current: number, total: number): Array<number | "ellipsis"> {
  if (total <= 7) return Array.from({ length: total }, (_, index) => index + 1);
  const wanted = [...new Set([1, total, current - 1, current, current + 1])]
    .filter((page) => page >= 1 && page <= total)
    .sort((a, b) => a - b);
  const out: Array<number | "ellipsis"> = [];
  let previous = 0;
  for (const page of wanted) {
    if (previous > 0 && page - previous > 1) out.push("ellipsis");
    out.push(page);
    previous = page;
  }
  return out;
}

function renderPagination(
  model: RenderModel,
  total: number,
  page: number,
  totalPages: number,
  startIndex: number,
  endIndex: number,
): string {
  if (total === 0) return "";
  const link = (targetPage: number, label: string, ariaLabel: string, rel?: string): string => {
    const query = { ...model.query, page: targetPage, openId: undefined };
    return `<a class="page-link" href="${escapeHtml(buildFinderUrl(query))}" hx-get="/partials/results${escapeHtml(partialQuery(query))}" hx-target="#results-region" hx-swap="innerHTML" hx-indicator="#top-progress" aria-label="${escapeHtml(ariaLabel)}"${rel ? ` rel="${rel}"` : ""}>${escapeHtml(label)}</a>`;
  };
  const pageItems = paginationItems(page, totalPages)
    .map((entry) =>
      entry === "ellipsis"
        ? `<span class="page-ellipsis" aria-hidden="true">…</span>`
        : entry === page
          ? `<span class="page-link page-link--current" aria-current="page">${entry}</span>`
          : link(entry, String(entry), `Page ${entry}`),
    )
    .join("");
  return `<nav class="pagination" aria-label="Results pages">
      <span class="pagination-info">Page ${page} of ${totalPages} (${startIndex}–${endIndex} of ${total})</span>
      <div class="pagination-pages">
        ${page > 1 ? link(page - 1, "Prev", "Previous page", "prev") : `<span class="page-link page-link--disabled" aria-disabled="true">Prev</span>`}
        ${pageItems}
        ${page < totalPages ? link(page + 1, "Next", "Next page", "next") : `<span class="page-link page-link--disabled" aria-disabled="true">Next</span>`}
      </div>
    </nav>`;
}

function staleNotice(catalog: Catalog): string {
  if (!catalog.stale) return "";
  const failure = catalog.sources.find((source) => source.error);
  const lastSuccess = catalog.sources
    .map((source) => source.lastSuccessAt)
    .filter((value): value is string => Boolean(value))
    .sort()
    .at(-1);
  const reason = failure?.error ? ` Last error: ${failure.name} returned ${failure.error}.` : "";
  return `<div class="notice notice--warn" role="status">Showing last saved catalog from ${escapeHtml(formatDateTimeUTC(lastSuccess ?? catalog.generatedAt))}. Live refresh failed.${escapeHtml(reason)}</div>`;
}

export function renderResultsRegion(model: RenderModel): string {
  const filtered = filterCatalog(model.catalog, model.query, model.savedIds, model.now);
  const totalMatched = filtered.confirmed.length;
  const totalPages = Math.max(1, Math.ceil(totalMatched / PAGE_SIZE));
  const page = Math.min(Math.max(1, model.query.page), totalPages);
  const start = (page - 1) * PAGE_SIZE;
  const pageItems = filtered.confirmed.slice(start, start + PAGE_SIZE);
  const pagedModel =
    page === model.query.page ? model : { ...model, query: { ...model.query, page } };
  const countText = hasActiveFilters(model.query)
    ? `${totalMatched} of ${filtered.totalConfirmed} confirmed`
    : `${filtered.totalConfirmed} confirmed`;
  const rows = pageItems.map((item) => renderRow(item, pagedModel)).join("");
  const showEmpty = totalMatched === 0;
  const empty = showEmpty ? emptyState(model) : undefined;
  const notice = model.notice
    ? `<div class="notice" role="status">${escapeHtml(model.notice)}</div>`
    : "";
  const pagination = showEmpty
    ? ""
    : renderPagination(
        pagedModel,
        totalMatched,
        page,
        totalPages,
        start + 1,
        start + pageItems.length,
      );
  const needsRows = filtered.needsVerification
    .map((item) => renderNeedsRow(item, pagedModel))
    .join("");
  const needsBody = needsRows
    ? `<ol class="rows rows--needs">${needsRows}</ol>`
    : `<p class="needs-body">No unverified leads right now. Crawl or search hits without a reliable date appear here with their source link, never inside the confirmed list.</p>`;

  return `${staleNotice(model.catalog)}
  ${notice}
  <section class="panel results" aria-labelledby="results-title">
    <div class="section-head">
      <h2 id="results-title">Opportunities</h2>
      <span class="section-meta" id="result-count">${escapeHtml(countText)}</span>
    </div>
    ${
      showEmpty
        ? `<div class="empty-state" id="empty-state"><h3 id="empty-title">${escapeHtml(empty?.title)}</h3><p id="empty-copy">${escapeHtml(empty?.copy)}</p>${clearFiltersLink()}</div>`
        : `<ol class="rows" id="rows">${rows}</ol>${pagination}`
    }
  </section>
  <section class="panel needs" aria-labelledby="needs-title">
    <div class="section-head">
      <h2 id="needs-title">Needs verification</h2>
      <span class="section-meta">${filtered.needsVerification.length} leads</span>
    </div>
    ${needsBody}
  </section>`;
}

function renderNavInner(model: RenderModel): string {
  const { query, savedIds } = model;
  const allQuery = trackQuery(query, "all", false);
  const onlineQuery = trackQuery(query, "online", false);
  const flyoutQuery = trackQuery(query, "flyout", false);
  const hungaryQuery = trackQuery(query, "hungary", false);
  const savedQuery = trackQuery(query, "all", true);
  const active = (target: "all" | "online" | "flyout" | "hungary" | "saved"): string => {
    if (target === "saved") return query.savedOnly ? ' aria-current="page"' : "";
    if (query.savedOnly) return "";
    return query.track === target ? ' aria-current="page"' : "";
  };
  const link = (
    q: FinderQuery,
    target: "all" | "online" | "flyout" | "hungary" | "saved",
    icon: string,
    label: string,
    extra = "",
  ): string =>
    `<a class="rail-btn" data-track="${target}" href="${escapeHtml(buildFinderUrl(q))}" hx-get="/partials/results${partialQuery(q)}" hx-target="#results-region" hx-swap="innerHTML" hx-indicator="#top-progress"${active(target)}>${icon}<span>${label}</span>${extra}</a>`;

  return `<div class="brand-glyph" aria-hidden="true">/</div>
    ${link(allQuery, "all", ICONS.all, "All")}
    ${link(onlineQuery, "online", ICONS.globe, "Online")}
    ${link(flyoutQuery, "flyout", ICONS.flyout, "Fly-out")}
    ${link(hungaryQuery, "hungary", ICONS.pin, "Hungary")}
    <div class="rail-spacer"></div>
    ${link(savedQuery, "saved", ICONS.bookmark, "Saved", `<span class="rail-count" id="rail-saved-count" aria-label="saved count">${savedIds.length}</span>`)}`;
}

function renderNavOob(model: RenderModel): string {
  return `<nav class="rail" id="track-rail" aria-label="Tracks" hx-swap-oob="innerHTML">${renderNavInner(model)}</nav>`;
}

function renderOverviewInner(model: RenderModel): string {
  const counts = countTracks(model.catalog.items);
  const card = (track: Track, dotClass: string, description: string): string => {
    const q = trackQuery(model.query, track, false);
    const active =
      !model.query.savedOnly && model.query.track === track ? ' aria-current="page"' : "";
    return `<a class="stat-card" data-track="${track}" href="${escapeHtml(buildFinderUrl(q))}" hx-get="/partials/results${partialQuery(q)}" hx-target="#results-region" hx-swap="innerHTML" hx-indicator="#top-progress"${active}>
      <span class="stat-top"><span class="status-dot ${dotClass}"></span>${TRACK_LABELS[track]}</span>
      <span class="stat-value">${counts[track]}</span>
      <span class="stat-caption">${escapeHtml(description)}</span>
    </a>`;
  };
  return `<h2 class="sr-only" id="overview-title">Overview</h2>
    <div class="overview">
      ${card("online", "status-dot--main", "verified upcoming listings")}
      ${card("flyout", "status-dot--info", "international in-person or hybrid")}
      ${card("hungary", "status-dot--warn", "confirmed in the current snapshot")}
    </div>`;
}

function renderOverviewOob(model: RenderModel): string {
  const generatedAt = escapeHtml(model.catalog.generatedAt);
  return `<section id="overview" aria-labelledby="overview-title" hx-swap-oob="innerHTML" data-source="GET /api/opportunities ${generatedAt}">${renderOverviewInner(model)}</section>`;
}

function renderHiddenInputsOob(model: RenderModel): string {
  return `<input type="hidden" id="track-input" name="track" value="${escapeHtml(model.query.track)}" hx-swap-oob="outerHTML">
    <input type="hidden" id="saved-input" name="saved" value="${model.query.savedOnly ? "1" : "0"}" hx-swap-oob="outerHTML">`;
}

function renderDensitySection(model: RenderModel): string {
  const density = computeDeadlineDensity(model.catalog.items, model.now);
  const max = Math.max(...density.weeks, 1);
  const bars = density.weeks
    .map((count, index) => {
      const weekDate = new Date(density.start.getTime() + index * WEEK_MS);
      const level = count === 0 ? 0 : Math.min(5, Math.max(1, Math.ceil((count / max) * 5)));
      const label = `Week of ${formatShortDate(weekDate)}: ${count} deadline${count === 1 ? "" : "s"}`;
      return `<li class="density-item" title="${escapeHtml(label)}" aria-label="${escapeHtml(label)}"><span class="density-bar lvl-${level}"></span></li>`;
    })
    .join("");
  return `<section class="panel density-panel" aria-labelledby="density-title" data-source="GET /api/opportunities ${escapeHtml(model.catalog.generatedAt)}">
    <div class="section-head">
      <div>
        <h2 id="density-title">Deadline density</h2>
        <p class="section-sub">Next 12 weeks, ${density.total} confirmed deadlines</p>
      </div>
      <span class="section-meta">${escapeHtml(formatShortDate(density.start))} → ${escapeHtml(formatShortDate(density.end))}</span>
    </div>
    <ol class="density" aria-label="Confirmed deadlines per week for the next 12 weeks">${bars}</ol>
    <div class="density-axis"><span>${escapeHtml(formatShortDate(density.start))}</span><span>${escapeHtml(formatShortDate(density.end))}</span></div>
  </section>`;
}

function renderFilterForm(model: RenderModel): string {
  const { query } = model;
  const formatOptions = FORMAT_OPTIONS.map(
    ([value, label]) =>
      `<option value="${escapeHtml(value)}"${query.format === value ? " selected" : ""}>${escapeHtml(label)}</option>`,
  ).join("");
  const endsOptions = ENDS_OPTIONS.map(
    ([value, label]) =>
      `<option value="${escapeHtml(value)}"${query.ends === value ? " selected" : ""}>${escapeHtml(label)}</option>`,
  ).join("");
  const sourceOptions = [
    `<option value="all"${query.source === "all" ? " selected" : ""}>All sources</option>`,
    ...SOURCE_NAMES.map(
      (name) =>
        `<option value="${escapeHtml(name)}"${query.source === name ? " selected" : ""}>${escapeHtml(SOURCE_OPTION_LABELS[name])}</option>`,
    ),
  ].join("");
  return `<form class="filters" id="filters" role="search" method="get" action="/" aria-label="Filter opportunities" hx-get="/partials/results" hx-target="#results-region" hx-swap="innerHTML" hx-trigger="submit, input changed delay:250ms from:#q, change from:#travel, change from:#prize, change from:#upcoming, change from:#format, change from:#ends, change from:#source" hx-indicator="#top-progress">
    <input type="hidden" id="track-input" name="track" value="${escapeHtml(query.track)}">
    <input type="hidden" id="saved-input" name="saved" value="${query.savedOnly ? "1" : "0"}">
    <div class="field">
      <label for="q">Search opportunities</label>
      <div class="input-wrap">${ICONS.search}<input id="q" name="q" type="search" value="${escapeHtml(query.q)}" placeholder="Title, theme, city or source" autocomplete="off"></div>
    </div>
    <div class="field field--compact">
      <label for="format">Format</label>
      <span class="select-wrap"><select id="format" name="format" class="filter-select">${formatOptions}</select>${ICONS.chevron}</span>
    </div>
    <div class="field field--compact">
      <label for="ends">Ends</label>
      <span class="select-wrap"><select id="ends" name="ends" class="filter-select">${endsOptions}</select>${ICONS.chevron}</span>
    </div>
    <div class="field field--compact">
      <label for="source">Source</label>
      <span class="select-wrap"><select id="source" name="source" class="filter-select">${sourceOptions}</select>${ICONS.chevron}</span>
    </div>
    <label class="check" for="travel">
      <input id="travel" name="travel" type="checkbox" value="covered"${query.travelCovered ? " checked" : ""}>
      <span class="check-box" aria-hidden="true"></span>
      Travel covered
    </label>
    <label class="check" for="prize">
      <input id="prize" name="prize" type="checkbox" value="1"${query.prizeOnly ? " checked" : ""}>
      <span class="check-box" aria-hidden="true"></span>
      Prize listed
    </label>
    <label class="check" for="upcoming">
      <input id="upcoming" name="upcoming" type="checkbox" value="1"${query.upcomingOnly ? " checked" : ""}>
      <span class="check-box" aria-hidden="true"></span>
      Not started yet
    </label>
    ${clearFiltersLink()}
  </form>`;
}

function renderSourcesPanelInner(model: RenderModel): string {
  const sourceRows = model.catalog.sources
    .map((source) => {
      const dotClass =
        source.state === "ok"
          ? ""
          : source.state === "stale"
            ? " status-dot--warn"
            : source.state === "error"
              ? " status-dot--error"
              : " status-dot--muted";
      let note: string;
      if (source.state === "ok")
        note = `${source.itemCount} items from ${sourceLabel(source.name)}`;
      else if (source.state === "stale")
        note = `${source.itemCount} items from saved catalog (${sourceLabel(source.name)})${source.error ? `; ${source.error}` : ""}`;
      else if (source.state === "error")
        note = `${source.error ?? "failed"} from ${sourceLabel(source.name)}`;
      else note = `${sourceLabel(source.name)}: ${source.note ?? "disabled"}`;
      return `<li class="source-row"><span class="status-dot${dotClass}"></span><strong>${escapeHtml(source.name)}</strong><span class="source-state source-state--${source.state}">${source.state}</span><span class="source-note">${escapeHtml(note)}</span></li>`;
    })
    .join("");
  return `<div class="section-head">
      <h2 id="sources-title">Source status</h2>
      <span class="section-meta" id="sources-checked">Last checked ${escapeHtml(formatDateTimeUTC(model.catalog.generatedAt))}</span>
    </div>
    <ul class="source-list">${sourceRows}</ul>`;
}

export function renderDetailInner(model: RenderModel): string {
  const openId = model.query.openId;
  const item = openId
    ? [...model.catalog.items, ...model.catalog.needsVerification].find(
        (candidate) => candidate.id === openId,
      )
    : undefined;
  if (!item) {
    return `<div class="detail-placeholder" id="detail-placeholder">
      <span class="mono-label">Detail</span>
      <h2 id="detail-placeholder-title">Select an opportunity</h2>
      <p>Open a listing title to inspect its deadline, track and verification before leaving for the official page.</p>
    </div>`;
  }

  const closeQuery = { ...model.query, openId: undefined };
  const closeHref = buildFinderUrl(closeQuery);
  const closeGet = `/partials/detail${partialQuery(closeQuery)}`;
  const deadline = item.endsAt ?? item.startsAt;
  const rel = relativeDeadline(deadline, model.now);
  const deadlineRow = item.deadline
    ? `<dt>Application deadline</dt><dd><time datetime="${escapeHtml(item.deadline)}">${escapeHtml(formatDate(item.deadline))}</time>${(timestamp(item.deadline) ?? Number.MAX_SAFE_INTEGER) < model.now.getTime() ? " (closed)" : ""}</dd>`
    : "";
  const organizerRow = item.description
    ? `<dt>Organizer</dt><dd>${escapeHtml(item.description)}</dd>`
    : "";
  const themes = item.themes.length
    ? item.themes.map((theme) => `<span class="tag">${escapeHtml(theme)}</span>`).join("")
    : `<span class="tag">No themes listed</span>`;
  const sourceName = item.sources[0]?.name ?? "source";

  return `<div class="detail-head">
      <div>
        <div class="detail-eyebrow">${escapeHtml(TRACK_LABELS[item.track])} / ${escapeHtml(sourceName)}</div>
        <h2 id="detail-title" tabindex="-1">${escapeHtml(item.title)}</h2>
      </div>
      <a class="icon-btn" href="${escapeHtml(closeHref)}" hx-get="${escapeHtml(closeGet)}" hx-target="#detail" hx-swap="innerHTML" hx-indicator="#top-progress" aria-label="Close detail">${ICONS.close}</a>
    </div>
    <dl class="detail-dl">
      <dt>Closes</dt><dd><time datetime="${escapeHtml(deadline)}">${escapeHtml(formatDate(deadline))}</time> (${escapeHtml(rel.text)})</dd>
      <dt>Format</dt><dd>${escapeHtml(formatLabel(item.format))}</dd>
      <dt>Location</dt><dd>${escapeHtml(item.location || "Not listed")}</dd>
      <dt>Verification</dt><dd>${escapeHtml(item.verification)}</dd>
      <dt>Travel</dt><dd>${escapeHtml(travelLabel(item.travelSupport))}</dd>
      ${deadlineRow}
      ${organizerRow}
      <dt>Source</dt><dd>${escapeHtml(sourceLabel(sourceName))}</dd>
    </dl>
    <div class="row-themes">${themes}</div>
    <div class="detail-actions">
      ${renderSaveForm(item, model, "detail")}
      ${externalLink("Open event", item.url, item.title)}
    </div>`;
}

export function renderPartialResults(model: RenderModel): string {
  return `${renderResultsRegion(model)}${renderNavOob(model)}${renderOverviewOob(model)}${renderHiddenInputsOob(model)}`;
}

export function renderRefreshResponse(model: RenderModel): string {
  const time = escapeHtml(formatDateTimeUTC(model.catalog.generatedAt));
  return `${renderPartialResults(model)}
    <footer class="panel sources" id="sources-panel" aria-labelledby="sources-title" hx-swap-oob="innerHTML" data-source="GET /api/opportunities ${escapeHtml(model.catalog.generatedAt)}">${renderSourcesPanelInner(model)}</footer>
    <span id="top-checked" hx-swap-oob="outerHTML">${time}</span>`;
}

export function renderPage(model: RenderModel): string {
  const checked = escapeHtml(formatDateTimeUTC(model.catalog.generatedAt));
  const redirect = escapeHtml(buildFinderUrl(model.query));
  const stale = model.catalog.stale;
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="Find online, fly-out and Hungarian hackathons from live public sources, with honest source status and verification.">
  <meta name="theme-color" content="#0E0D0F">
  <title>findr — hackathon finder</title>
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="/styles.css">
  <meta name="htmx-config" content='{"includeIndicatorStyles":false,"defaultSettleDelay":0}'>
  <script src="/vendor/htmx.min.js" defer></script>
</head>
<body>
  <div class="app">
    <nav class="rail" id="track-rail" aria-label="Tracks">${renderNavInner(model)}</nav>
    <div class="shell">
      <header class="topbar">
        <span class="wordmark">findr<span>/</span></span>
        <span class="top-crumb">Finder</span>
        <span class="topbar-spacer"></span>
        <span class="top-status"><span class="status-dot${stale ? " status-dot--warn" : ""}"></span><span class="top-status-long">Sources checked <span id="top-checked">${checked}</span></span><span class="top-status-short">${stale ? "Stale" : "Live"}</span></span>
        <span id="top-progress" class="htmx-indicator top-indicator" role="status">Updating…</span>
        <form class="refresh-form" method="post" action="/refresh" hx-post="/refresh" hx-target="#results-region" hx-swap="innerHTML" hx-indicator="#top-progress">
          <input type="hidden" name="redirect" value="${redirect}">
          <button type="submit" class="btn">${ICONS.refresh}<span>Refresh</span></button>
        </form>
      </header>
      <main class="main">
        <div class="intro">
          <p class="mono-label" data-source="GET /api/opportunities ${checked}">Live catalog, checked ${checked}</p>
          <h1>Hackathon finder</h1>
          <p class="lede">Find online, fly-out and Hungarian hackathons without checking ten tabs. Every listing links to its official page and names where it came from.</p>
        </div>
        <section id="overview" aria-labelledby="overview-title" data-source="GET /api/opportunities ${checked}">${renderOverviewInner(model)}</section>
        ${renderDensitySection(model)}
        ${renderFilterForm(model)}
        <div class="workspace">
          <div id="results-region">${renderResultsRegion(model)}</div>
          <aside class="panel detail" id="detail" aria-live="polite" aria-label="Opportunity detail">${renderDetailInner(model)}</aside>
        </div>
        <footer class="panel sources" id="sources-panel" aria-labelledby="sources-title" data-source="GET /api/opportunities ${checked}">${renderSourcesPanelInner(model)}</footer>
      </main>
    </div>
  </div>
</body>
</html>`;
}
