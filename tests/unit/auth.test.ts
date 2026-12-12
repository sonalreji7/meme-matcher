import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  checkLoginRateLimit,
  createSessionToken,
  resetLoginRateLimit,
  verifyPassword,
  verifySessionToken,
} from "@/server/auth";

const savedPassword = process.env.ADMIN_PASSWORD;
const savedSecret = process.env.SESSION_SECRET;

beforeEach(() => {
  process.env.ADMIN_PASSWORD = "hunter2-test";
  process.env.SESSION_SECRET = "unit-test-secret";
  resetLoginRateLimit();
});

afterEach(() => {
  if (savedPassword === undefined) delete process.env.ADMIN_PASSWORD;
  else process.env.ADMIN_PASSWORD = savedPassword;
  if (savedSecret === undefined) delete process.env.SESSION_SECRET;
  else process.env.SESSION_SECRET = savedSecret;
});

describe("admin auth helpers (PROJECT §9 / Step 10)", () => {
  it("verifyPassword accepts only the exact password", () => {
    expect(verifyPassword("hunter2-test")).toBe(true);
    expect(verifyPassword("wrong")).toBe(false);
    expect(verifyPassword("")).toBe(false);
    expect(verifyPassword("hunter2-tes")).toBe(false);
  });

  it("session token round-trips and rejects tampering/expiry", () => {
    const token = createSessionToken(1_000_000);
    expect(verifySessionToken(token, 1_000_001)).toBe(true);
    expect(verifySessionToken(token, 1_000_000 + 9 * 60 * 60 * 1000)).toBe(false); // expired (8h)
    expect(verifySessionToken(`${token}x`, 1_000_001)).toBe(false);
    expect(verifySessionToken("garbage", 1_000_001)).toBe(false);
    expect(verifySessionToken(undefined)).toBe(false);
    expect(verifySessionToken(null)).toBe(false);
  });

  it("login rate limit allows 10/min then blocks", () => {
    const now = 5_000_000;
    for (let i = 0; i < 10; i++) {
      expect(checkLoginRateLimit("1.2.3.4", now)).toBe(true);
    }
    expect(checkLoginRateLimit("1.2.3.4", now)).toBe(false);
    // New window resets.
    expect(checkLoginRateLimit("1.2.3.4", now + 61_000)).toBe(true);
    // Different key unaffected.
    expect(checkLoginRateLimit("5.6.7.8", now)).toBe(true);
  });
});
