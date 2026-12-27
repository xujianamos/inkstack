import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearAccessTokenCache,
  exchangeCodeForSession,
  getAccessToken,
  getPhoneNumber,
} from "./wechat";

const APP_ID = "wxappid";
const APP_SECRET = "app-secret";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

beforeEach(() => {
  vi.stubEnv("WECHAT_APP_ID", APP_ID);
  vi.stubEnv("WECHAT_APP_SECRET", APP_SECRET);
  clearAccessTokenCache();
});

afterEach(() => {
  vi.unstubAllEnvs();
  clearAccessTokenCache();
});

describe("exchangeCodeForSession", () => {
  it("returns openid and optional unionid", async () => {
    const fetchImpl = vi.fn(async (..._args: Parameters<typeof fetch>) =>
      jsonResponse({ openid: "o-1", session_key: "sk", unionid: "un-1" }),
    );
    await expect(exchangeCodeForSession("code-1", fetchImpl as unknown as typeof fetch)).resolves.toEqual({
      ok: true,
      openid: "o-1",
      unionid: "un-1",
    });
    const url = String(fetchImpl.mock.calls[0][0]);
    expect(url).toContain("https://api.weixin.qq.com/sns/jscode2session");
    expect(url).toContain(`appid=${APP_ID}`);
    expect(url).toContain(`js_code=code-1`);
    expect(url).toContain("grant_type=authorization_code");

    const noUnion = vi.fn(async (..._args: Parameters<typeof fetch>) => jsonResponse({ openid: "o-2", session_key: "sk" }));
    await expect(exchangeCodeForSession("code-2", noUnion as unknown as typeof fetch)).resolves.toEqual({
      ok: true,
      openid: "o-2",
      unionid: null,
    });
  });

  it("maps wechat errors to a chinese message", async () => {
    const fetchImpl = vi.fn(async (..._args: Parameters<typeof fetch>) => jsonResponse({ errcode: 40029, errmsg: "invalid code" }));
    await expect(exchangeCodeForSession("bad", fetchImpl as unknown as typeof fetch)).resolves.toEqual({
      ok: false,
      error: "微信登录失败，请重试",
    });
  });

  it("fails clearly when credentials are not configured", async () => {
    vi.stubEnv("WECHAT_APP_SECRET", "");
    const fetchImpl = vi.fn();
    await expect(exchangeCodeForSession("code", fetchImpl as unknown as typeof fetch)).resolves.toEqual({
      ok: false,
      error: "未配置微信小程序凭据",
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("getAccessToken", () => {
  it("requests a stable token and caches it until cleared", async () => {
    const fetchImpl = vi.fn(async (..._args: Parameters<typeof fetch>) =>
      jsonResponse({ access_token: "at-1", expires_in: 7200 }),
    );
    await expect(getAccessToken(fetchImpl as unknown as typeof fetch)).resolves.toBe("at-1");
    await expect(getAccessToken(fetchImpl as unknown as typeof fetch)).resolves.toBe("at-1");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(String(fetchImpl.mock.calls[0][0])).toContain("https://api.weixin.qq.com/cgi-bin/stable_token");
    const init = fetchImpl.mock.calls[0][1] as RequestInit;
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({
      grant_type: "client_credential",
      appid: APP_ID,
      secret: APP_SECRET,
    });

    clearAccessTokenCache();
    await getAccessToken(fetchImpl as unknown as typeof fetch);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("returns null when the request fails", async () => {
    const fetchImpl = vi.fn(async (..._args: Parameters<typeof fetch>) => jsonResponse({ errcode: 40013, errmsg: "invalid appid" }));
    await expect(getAccessToken(fetchImpl as unknown as typeof fetch)).resolves.toBeNull();
  });
});

describe("getPhoneNumber", () => {
  function tokenFetch() {
    return vi.fn(async (..._args: Parameters<typeof fetch>) => jsonResponse({ access_token: "at-1", expires_in: 7200 }));
  }

  it("exchanges a code for the pure phone number", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ access_token: "at-1", expires_in: 7200 }))
      .mockResolvedValueOnce(
        jsonResponse({
          errcode: 0,
          phone_info: { phoneNumber: "13812345678", purePhoneNumber: "13812345678", countryCode: "86" },
        }),
      );
    await expect(getPhoneNumber("phone-code", fetchImpl as unknown as typeof fetch)).resolves.toEqual({
      ok: true,
      phone: "13812345678",
    });
    const phoneUrl = String(fetchImpl.mock.calls[1][0]);
    expect(phoneUrl).toContain("https://api.weixin.qq.com/wxa/business/getuserphonenumber");
    expect(phoneUrl).toContain("access_token=at-1");
    expect(JSON.parse(String((fetchImpl.mock.calls[1][1] as RequestInit).body))).toEqual({
      code: "phone-code",
    });
  });

  it("refreshes the access token once on errcode 40001", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ access_token: "at-old", expires_in: 7200 }))
      .mockResolvedValueOnce(jsonResponse({ errcode: 40001, errmsg: "invalid credential" }))
      .mockResolvedValueOnce(jsonResponse({ access_token: "at-new", expires_in: 7200 }))
      .mockResolvedValueOnce(
        jsonResponse({ errcode: 0, phone_info: { purePhoneNumber: "13900000000" } }),
      );
    await expect(getPhoneNumber("phone-code", fetchImpl as unknown as typeof fetch)).resolves.toEqual({
      ok: true,
      phone: "13900000000",
    });
    expect(String(fetchImpl.mock.calls[3][0])).toContain("access_token=at-new");
  });

  it("returns a chinese error for other failures and missing credentials", async () => {
    const failing = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ access_token: "at-1", expires_in: 7200 }))
      .mockResolvedValueOnce(jsonResponse({ errcode: 40029, errmsg: "invalid code" }));
    await expect(getPhoneNumber("bad", failing as unknown as typeof fetch)).resolves.toEqual({
      ok: false,
      error: "获取手机号失败，请重试",
    });

    vi.stubEnv("WECHAT_APP_ID", "");
    await expect(getPhoneNumber("bad", tokenFetch() as unknown as typeof fetch)).resolves.toEqual({
      ok: false,
      error: "未配置微信小程序凭据",
    });
  });
});
