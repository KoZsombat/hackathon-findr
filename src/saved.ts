export const SAVED_COOKIE = "findr_saved";
export const MAX_SAVED_IDS = 50;
const MAX_AGE_SECONDS = 2_592_000;
const ID_PATTERN = /^op_[a-f0-9]{12}$/;

export function isValidOpportunityId(id: string): boolean {
  return ID_PATTERN.test(id);
}

export function parseSavedCookie(header: string | null): string[] {
  if (!header) return [];
  let raw: string | undefined;
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === SAVED_COOKIE) {
      raw = rest.join("=");
      break;
    }
  }
  if (!raw) return [];

  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    decoded = raw;
  }

  const ids: string[] = [];
  for (const token of decoded.split(".")) {
    const id = token.trim();
    if (!isValidOpportunityId(id) || ids.includes(id)) continue;
    ids.push(id);
    if (ids.length >= MAX_SAVED_IDS) break;
  }
  return ids;
}

export function serializeSavedCookie(ids: string[], opts?: { secure?: boolean }): string {
  const clean = ids.filter(isValidOpportunityId).slice(-MAX_SAVED_IDS);
  const value = clean.join(".");
  const maxAge = clean.length > 0 ? MAX_AGE_SECONDS : 0;
  return `${SAVED_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${opts?.secure ? "; Secure" : ""}`;
}

export function toggleSavedCookie(
  header: string | null,
  id: string,
  opts?: { secure?: boolean },
): { ids: string[]; saved: boolean; setCookie: string } {
  const current = parseSavedCookie(header);
  if (!isValidOpportunityId(id)) {
    return { ids: current, saved: false, setCookie: serializeSavedCookie(current, opts) };
  }

  const existing = current.includes(id);
  let next: string[];
  if (existing) {
    next = current.filter((item) => item !== id);
  } else {
    const trimmed = current.length >= MAX_SAVED_IDS ? current.slice(1) : current;
    next = [...trimmed, id];
  }

  return { ids: next, saved: !existing, setCookie: serializeSavedCookie(next, opts) };
}
