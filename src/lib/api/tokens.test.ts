import { SignJWT } from "jose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  USER_TOKEN_TTL_SECONDS,
  signUserToken,
  verifyUserToken,
} from "./tokens";

const SECRET = "test-token-secret-0123456789abcdef";
const SECRET_KEY = new TextEncoder().encode(SECRET);

beforeEach(() => {
  vi.stubEnv("WECHAT_TOKEN_SECRET", SECRET);
  vi.stubEnv("AUTH_SECRET", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("signUserToken / verifyUserToken", () => {
  it("round-trips a user id", async () => {
    const token = await signUserToken("user-1");
    await expect(verifyUserToken(token)).resolves.toEqual({ userId: "user-1" });
  });

  it("rejects tampered, malformed and wrongly-signed tokens", async () => {
    const token = await signUserToken("user-1");
    expect(await verifyUserToken(`${token}x`)).toBeNull();
    expect(await verifyUserToken("not-a-jwt")).toBeNull();

    const foreign = await new SignJWT({ via: "wechat" })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject("user-1")
      .setExpirationTime("1h")
      .sign(new TextEncoder().encode("another-secret-0123456789abcdef"));
    expect(await verifyUserToken(foreign)).toBeNull();
  });

  it("rejects expired tokens", async () => {
    const expired = await new SignJWT({ via: "wechat" })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject("user-1")
      .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
      .sign(SECRET_KEY);
    expect(await verifyUserToken(expired)).toBeNull();
  });

  it("falls back to AUTH_SECRET when WECHAT_TOKEN_SECRET is empty", async () => {
    vi.stubEnv("WECHAT_TOKEN_SECRET", "");
    vi.stubEnv("AUTH_SECRET", SECRET);
    const token = await signUserToken("user-2");
    await expect(verifyUserToken(token)).resolves.toEqual({ userId: "user-2" });
  });

  it("fails to sign and returns null to verify when no secret is configured", async () => {
    vi.stubEnv("WECHAT_TOKEN_SECRET", "");
    vi.stubEnv("AUTH_SECRET", "");
    await expect(signUserToken("user-1")).rejects.toThrow("缺少 token 签名密钥");
    expect(await verifyUserToken("anything")).toBeNull();
  });

  it("exposes a 30-day ttl constant", () => {
    expect(USER_TOKEN_TTL_SECONDS).toBe(2592000);
  });
});
