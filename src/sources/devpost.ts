import type { RawOpportunity } from "../normalize";
import { errorResult, fetchJson, okResult } from "./http";
import type { FetchContext, SourceAdapter } from "./registry";

const BASE = "https://devpost.com/api/hackathons";
const PER_PAGE = 40;
const MAX_PAGES = 10;

interface DevpostHackathon {
  id?: number;
  title?: string;
  url?: string;
  displayed_location?: { icon?: string; location?: string };
  open_state?: string;
  submission_period_dates?: string;
  themes?: Array<{ id?: number; name?: string }>;
  prize_amount?: string;
  organization_name?: string;
}

interface DevpostResponse {
  hackathons?: DevpostHackathon[];
  meta?: { total_count?: number; per_page?: number; fuzzy?: boolean };
}

const MONTHS: Record<string, number> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};

interface DatePiece {
  month?: number;
  day: number;
  year?: number;
}

function parseDatePiece(text: string, requireMonth: boolean): DatePiece | undefined {
  const trimmed = text.trim();
  const full = trimmed.match(/^([A-Za-z]{3,9})\s+(\d{1,2})(?:,\s*(\d{4}))?$/);
  if (full) {
    const month = MONTHS[full[1]?.slice(0, 3).toLowerCase() ?? ""];
    const day = Number(full[2]);
    if (month === undefined || !Number.isFinite(day) || day < 1 || day > 31) return undefined;
    return { month, day, ...(full[3] ? { year: Number(full[3]) } : {}) };
  }
  if (requireMonth) return undefined;
  const dayOnly = trimmed.match(/^(\d{1,2})(?:,\s*(\d{4}))?$/);
  if (!dayOnly) return undefined;
  const day = Number(dayOnly[1]);
  if (!Number.isFinite(day) || day < 1 || day > 31) return undefined;
  return { day, ...(dayOnly[2] ? { year: Number(dayOnly[2]) } : {}) };
}

function validDate(year: number, month: number, day: number): boolean {
  const date = new Date(Date.UTC(year, month, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month && date.getUTCDate() === day
  );
}

export function parseDevpostDates(dates: string | undefined): {
  startsAt?: string;
  endsAt?: string;
} {
  if (!dates) return {};
  const parts = dates
    .trim()
    .split(/\s+[-–]\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length === 0 || parts.length > 2) return {};

  const start = parseDatePiece(parts[0] ?? "", true);
  if (!start || start.month === undefined) return {};
  const end = parts.length === 2 ? parseDatePiece(parts[1] ?? "", false) : start;
  if (!end) return {};

  const endMonth = end.month ?? start.month;
  const endYear = end.year ?? start.year ?? new Date().getUTCFullYear();
  const startYear = start.year ?? (start.month > endMonth ? endYear - 1 : endYear);
  if (!validDate(startYear, start.month, start.day) || !validDate(endYear, endMonth, end.day)) {
    return {};
  }

  const endStamp = Date.UTC(endYear, endMonth, end.day, 23, 59, 59, 0);
  const startStamp = Date.UTC(startYear, start.month, start.day, 0, 0, 0, 0);
  return { startsAt: new Date(startStamp).toISOString(), endsAt: new Date(endStamp).toISOString() };
}

function parsePrize(prizeHtml: string | undefined): { prize?: number; currency?: string } {
  if (!prizeHtml) return {};
  const text = prizeHtml
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const symbolFirst = text.match(/([$€£])\s*([\d,]+(?:\.\d+)?)/);
  const symbolLast = symbolFirst ? undefined : text.match(/([\d,]+(?:\.\d+)?)\s*([$€£])/);
  const symbol = symbolFirst?.[1] ?? symbolLast?.[2];
  const amountText = symbolFirst?.[2] ?? symbolLast?.[1];
  if (!symbol || !amountText) return {};
  const amount = Number(amountText.replace(/,/g, ""));
  if (!Number.isFinite(amount)) return {};
  const currency = symbol === "$" ? "USD" : symbol === "€" ? "EUR" : "GBP";
  return { prize: amount, currency };
}

function mapHackathon(hack: DevpostHackathon): RawOpportunity | undefined {
  const title = hack.title?.trim();
  const url = hack.url?.trim();
  if (!title || !url) return undefined;

  const location = hack.displayed_location?.location?.trim() || undefined;
  const format = location && /online|virtual/i.test(location) ? "online" : "in-person";
  const dates = parseDevpostDates(hack.submission_period_dates);
  const prize = parsePrize(hack.prize_amount);
  const themes = (hack.themes ?? []).map((theme) => theme.name?.trim()).filter(Boolean) as string[];

  return {
    source: "devpost",
    sourceUrl: BASE,
    title,
    url,
    format,
    ...(location ? { location } : {}),
    ...dates,
    ...prize,
    themes,
    ...(hack.organization_name?.trim() ? { description: hack.organization_name.trim() } : {}),
    verification: dates.endsAt ? "verified" : "unverified",
  };
}

async function fetchAll(ctx: FetchContext): Promise<RawOpportunity[]> {
  const items: RawOpportunity[] = [];
  let totalPages = 1;

  for (let page = 1; page <= MAX_PAGES; page++) {
    const params = new URLSearchParams();
    params.append("status[]", "open");
    params.append("status[]", "upcoming");
    params.set("page", String(page));
    params.set("per_page", String(PER_PAGE));
    const payload = await fetchJson<DevpostResponse>(ctx, `${BASE}?${params.toString()}`);
    const rows = Array.isArray(payload.hackathons) ? payload.hackathons : [];
    for (const row of rows) {
      const mapped = mapHackathon(row);
      if (mapped) items.push(mapped);
    }

    const perPage = payload.meta?.per_page ?? PER_PAGE;
    const total = payload.meta?.total_count ?? rows.length;
    totalPages = Math.max(1, Math.ceil(total / Math.max(1, perPage)));
    if (rows.length < perPage || page >= totalPages) break;
  }

  return items;
}

export const devpostAdapter: SourceAdapter = {
  name: "devpost",
  async fetch(ctx: FetchContext) {
    try {
      return okResult("devpost", await fetchAll(ctx), ctx);
    } catch (error) {
      return errorResult("devpost", error, ctx);
    }
  },
};
