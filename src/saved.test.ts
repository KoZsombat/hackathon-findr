import { describe, expect, test } from "bun:test";
import {
  isValidOpportunityId,
  MAX_SAVED_IDS,
  parseSavedCookie,
  SAVED_COOKIE,
  serializeSavedCookie,
  toggleSavedCookie,
} from "./saved";

const a = "op_aaaaaaaaaaaa";
const b = "op_bbbbbbbbbbbb";
const c = "op_cccccccccccc";

describe("saved cookie helpers", () => {
  test("validates opportunity ids", () => {
    expect(isValidOpportunityId(a)).toBe(true);
    expect(isValidOpportunityId("op_123")).toBe(false);
    expect(isValidOpportunityId("<script>")).toBe(false);
  });

  test("parses the saved cookie among other cookies and ignores junk", () => {
    expect(parseSavedCookie(`theme=dark; ${SAVED_COOKIE}=${a}.${b}; other=1`)).toEqual([a, b]);
    expect(parseSavedCookie(`${SAVED_COOKIE}=${a}.bad.${a}.${b}`)).toEqual([a, b]);
    expect(parseSavedCookie("theme=dark")).toEqual([]);
    expect(parseSavedCookie(null)).toEqual([]);
  });

  test("caps parsed ids at the limit", () => {
    const ids = Array.from(
      { length: MAX_SAVED_IDS + 5 },
      (_, index) => `op_${index.toString(16).padStart(12, "0")}`,
    );
    expect(parseSavedCookie(`${SAVED_COOKIE}=${ids.join(".")}`)).toHaveLength(MAX_SAVED_IDS);
  });

  test("serializes an HttpOnly SameSite=Lax cookie and adds Secure on https", () => {
    const plain = serializeSavedCookie([a, b]);
    expect(plain).toBe(
      `${SAVED_COOKIE}=${a}.${b}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`,
    );
    expect(serializeSavedCookie([a], { secure: true })).toContain("; Secure");
    const cleared = serializeSavedCookie([]);
    expect(cleared).toContain("Max-Age=0");
  });

  test("adds a new id and removes an existing id", () => {
    const added = toggleSavedCookie(null, a);
    expect(added).toEqual({
      ids: [a],
      saved: true,
      setCookie: `${SAVED_COOKIE}=${a}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`,
    });

    const removed = toggleSavedCookie(`${SAVED_COOKIE}=${a}.${b}`, a);
    expect(removed.ids).toEqual([b]);
    expect(removed.saved).toBe(false);
    expect(removed.setCookie).toContain(`${SAVED_COOKIE}=${b};`);
  });

  test("dropping the last id clears the cookie", () => {
    const removed = toggleSavedCookie(`${SAVED_COOKIE}=${a}`, a);
    expect(removed.ids).toEqual([]);
    expect(removed.saved).toBe(false);
    expect(removed.setCookie).toContain(`${SAVED_COOKIE}=;`);
    expect(removed.setCookie).toContain("Max-Age=0");
  });

  test("keeps the newest ids when saving past the limit", () => {
    const ids = Array.from(
      { length: MAX_SAVED_IDS },
      (_, index) => `op_${index.toString(16).padStart(12, "0")}`,
    );
    const result = toggleSavedCookie(`${SAVED_COOKIE}=${ids.join(".")}`, c);
    expect(result.ids).toHaveLength(MAX_SAVED_IDS);
    expect(result.ids[0]).not.toBe(ids[0]);
    expect(result.ids.at(-1)).toBe(c);
  });
});
