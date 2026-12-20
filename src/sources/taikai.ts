import type { EventFormat, RawOpportunity } from "../normalize";
import { errorResult, fetchJson, okResult } from "./http";
import type { FetchContext, SourceAdapter } from "./registry";

const ENDPOINT = "https://api.taikai.network/api/graphql";
const SOURCE_URL = ENDPOINT;
const PER_PAGE = 100;

interface TaikaiCurrency {
  name?: string;
}

interface TaikaiNamed {
  name?: string;
  title?: string;
}

interface TaikaiStep {
  name?: string;
  startDate?: string | null;
}

interface TaikaiChallenge {
  id?: string;
  name?: string;
  slug?: string;
  shortDescription?: string;
  eventAttendanceMode?: string;
  isPublic?: boolean;
  startParticipantRegistrationDate?: string | null;
  endParticipantRegistrationDate?: string | null;
  prize?: number | null;
  prizeCurrency?: TaikaiCurrency | null;
  organization?: { name?: string; slug?: string } | null;
  currentStep?: TaikaiStep | null;
  steps?: TaikaiStep[] | null;
  participantsCount?: number | null;
  projectsCount?: number | null;
  categories?: TaikaiNamed[] | null;
  industries?: TaikaiNamed[] | null;
  tags?: TaikaiNamed[] | null;
}

interface TaikaiResponse {
  data?: { challenges?: TaikaiChallenge[] | null };
  errors?: Array<{ message?: string }>;
}

const CHALLENGE_FIELDS = `
  id
  name
  slug
  shortDescription
  eventAttendanceMode
  isPublic
  startParticipantRegistrationDate
  endParticipantRegistrationDate
  prize
  prizeCurrency { name }
  organization { name slug }
  currentStep { name startDate }
  steps { name startDate }
  participantsCount
  projectsCount
  categories { name }
  industries { title }
  tags { title }
`;

// TAIKAI's filtered challenges query returns zero rows when an explicit `page: 1`
// is sent; omit `page` and keep one bounded request instead of paginating.
function challengesQuery(nowIso: string): string {
  return `
query OpenChallenges {
  challenges(
    where: {
      publishInfo: { state: { equals: ACTIVE } }
      OR: [
        { endParticipantRegistrationDate: { gte: "${nowIso}" } }
        { startParticipantRegistrationDate: { gte: "${nowIso}" } }
      ]
    }
    orderBy: { order: desc }
    perPage: ${PER_PAGE}
  ) {
    ${CHALLENGE_FIELDS}
  }
}`;
}

function queryUrl(nowIso: string): string {
  const url = new URL(ENDPOINT);
  url.searchParams.set("query", challengesQuery(nowIso));
  return url.toString();
}

function parseInstant(value: string | null | undefined): { iso: string; ms: number } | undefined {
  if (!value) return undefined;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return undefined;
  return { iso: new Date(ms).toISOString(), ms };
}

function mapFormat(mode: string | undefined, fallbackText?: string): EventFormat {
  switch (mode?.toUpperCase()) {
    case "VIRTUAL":
    case "ONLINE":
      return "online";
    case "MIXED":
    case "HYBRID":
      return "hybrid";
    case "INPERSON":
    case "IN_PERSON":
    case "PHYSICAL":
      return "in-person";
    default:
      return fallbackText && /\bonline\b|\bvirtual\b/i.test(fallbackText) ? "online" : "in-person";
  }
}

function cleanText(input: string | undefined, max = 500): string | undefined {
  if (!input) return undefined;
  const cleaned = input
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return undefined;
  return cleaned.length > max ? `${cleaned.slice(0, max - 1).trimEnd()}…` : cleaned;
}

function solutionThemes(challenge: TaikaiChallenge): string[] {
  const raw = [
    ...(challenge.industries ?? []).map((entry) => entry.title ?? entry.name),
    ...(challenge.tags ?? []).map((entry) => entry.title ?? entry.name),
    ...(challenge.categories ?? []).map((entry) => entry.name ?? entry.title),
  ];
  const seen = new Set<string>();
  const themes: string[] = [];
  for (const item of raw) {
    const value = item?.trim();
    if (!value) continue;
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    themes.push(value);
  }
  return themes;
}

function mapChallenge(challenge: TaikaiChallenge, now: Date): RawOpportunity | undefined {
  const title = challenge.name?.trim();
  const slug = challenge.slug?.trim();
  const orgSlug = challenge.organization?.slug?.trim();
  if (!title || !slug || !orgSlug) return undefined;

  const url = `https://taikai.network/en/${encodeURIComponent(orgSlug)}/hackathons/${encodeURIComponent(slug)}/`;
  const stepDates = [
    challenge.currentStep?.startDate,
    ...(challenge.steps ?? []).map((step) => step.startDate),
  ]
    .map(parseInstant)
    .filter((value): value is { iso: string; ms: number } => Boolean(value));
  const registrationDates = [
    challenge.startParticipantRegistrationDate,
    challenge.endParticipantRegistrationDate,
  ]
    .map(parseInstant)
    .filter((value): value is { iso: string; ms: number } => Boolean(value));
  const dateCandidates = [...stepDates, ...registrationDates];

  if (dateCandidates.length === 0) return undefined;
  const starts = dateCandidates.reduce((min, entry) => (entry.ms < min.ms ? entry : min));
  const endPool = stepDates.length > 0 ? stepDates : registrationDates;
  const ends = endPool.reduce((max, entry) => (entry.ms > max.ms ? entry : max));
  if (ends.ms < now.getTime()) return undefined;

  const deadline = parseInstant(challenge.endParticipantRegistrationDate)?.iso;
  const format = mapFormat(challenge.eventAttendanceMode, `${challenge.shortDescription ?? ""}`);
  const description = cleanText(challenge.shortDescription);
  const prize =
    typeof challenge.prize === "number" && Number.isFinite(challenge.prize) && challenge.prize > 0
      ? challenge.prize
      : undefined;
  const currency = prize
    ? challenge.prizeCurrency?.name?.trim().toUpperCase() || undefined
    : undefined;
  const themes = solutionThemes(challenge);

  return {
    source: "taikai",
    sourceUrl: SOURCE_URL,
    title,
    url,
    format,
    startsAt: starts.iso,
    endsAt: ends.iso,
    ...(deadline ? { deadline } : {}),
    ...(prize !== undefined ? { prize } : {}),
    ...(currency ? { currency } : {}),
    themes,
    ...(description ? { description } : {}),
    verification: "verified",
  };
}

export const taikaiAdapter: SourceAdapter = {
  name: "taikai",
  async fetch(ctx: FetchContext) {
    try {
      const nowIso = ctx.now.toISOString();
      const payload = await fetchJson<TaikaiResponse>(ctx, queryUrl(nowIso), {
        headers: { accept: "application/json" },
      });
      if (payload.errors && payload.errors.length > 0) {
        const message = payload.errors
          .map((entry) => entry.message?.trim())
          .filter(Boolean)
          .join("; ");
        throw new Error(`TAIKAI GraphQL error: ${message || "unknown GraphQL error"}`);
      }
      const rows = Array.isArray(payload.data?.challenges) ? payload.data.challenges : [];

      const items = rows
        .map((row) => mapChallenge(row, ctx.now))
        .filter((item): item is RawOpportunity => Boolean(item));
      return okResult("taikai", items, ctx);
    } catch (error) {
      return errorResult("taikai", error, ctx);
    }
  },
};
