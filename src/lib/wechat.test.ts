import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearAccessTokenCache,
  exchangeCodeForSession,
  getAccessToken,
  getPhoneNumber,
  msgSecCheck,
  sendSubscribeMessage,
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

function mockSecFetch(secResponses: unknown[]) {
  let tokenCalls = 0;
  let secCalls = 0;
  const fn = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
    const url = String(input);
    if (url.includes("/cgi-bin/stable_token")) {
      tokenCalls += 1;
      return jsonResponse({ access_token: `token-${tokenCalls}`, expires_in: 7200 });
    }
    const body = secResponses[Math.min(secCalls, secResponses.length - 1)];
    secCalls += 1;
    return jsonResponse(body);
  });
  return { fn, tokenCalls: () => tokenCalls, secCalls: () => secCalls };
}

describe("msgSecCheck", () => {
  it("passes safe content and sends the v2 payload with openid", async () => {
    const { fn } = mockSecFetch([{ errcode: 0, result: { suggest: "pass" } }]);
    await expect(msgSecCheck("你好", "o-1", 2, fn as unknown as typeof fetch)).resolves.toEqual({
      ok: true,
    });
    const secCall = fn.mock.calls.find(([url]) => String(url).includes("/wxa/msg_sec_check"));
    expect(secCall).toBeDefined();
    expect(String(secCall?.[0])).toContain("access_token=token-1");
    expect(JSON.parse(String((secCall?.[1] as RequestInit | undefined)?.body))).toEqual({
      content: "你好",
      version: 2,
      scene: 2,
      openid: "o-1",
    });
  });

  it.each([
    ["risky", { errcode: 0, result: { suggest: "risky" } }],
    ["review", { errcode: 0, result: { suggest: "review" } }],
    ["87014", { errcode: 87014, errmsg: "risky content" }],
  ])("rejects %s content", async (_name, response) => {
    const { fn } = mockSecFetch([response]);
    await expect(msgSecCheck("bad", "o-1", 2, fn as unknown as typeof fetch)).resolves.toEqual({
      ok: false,
      rejected: true,
    });
  });

  it("retries once when the access token expired (40001)", async () => {
    const { fn, tokenCalls } = mockSecFetch([
      { errcode: 40001, errmsg: "invalid credential" },
      { errcode: 0, result: { suggest: "pass" } },
    ]);
    await expect(msgSecCheck("你好", "o-1", 2, fn as unknown as typeof fetch)).resolves.toEqual({
      ok: true,
    });
    expect(tokenCalls()).toBe(2);
  });

  it("treats service failures and empty openid as not rejected", async () => {
    const missingCreds = vi.fn();
    vi.stubEnv("WECHAT_APP_ID", "");
    await expect(
      msgSecCheck("你好", "o-1", 2, missingCreds as unknown as typeof fetch),
    ).resolves.toEqual({ ok: false, rejected: false });
    expect(missingCreds).not.toHaveBeenCalled();
    vi.stubEnv("WECHAT_APP_ID", APP_ID);

    const { fn } = mockSecFetch([{ errcode: 40003, errmsg: "invalid openid" }]);
    await expect(msgSecCheck("你好", "o-1", 2, fn as unknown as typeof fetch)).resolves.toEqual({
      ok: false,
      rejected: false,
    });

    const noResult = mockSecFetch([{ errcode: 0 }]);
    await expect(
      msgSecCheck("你好", "o-1", 2, noResult.fn as unknown as typeof fetch),
    ).resolves.toEqual({ ok: false, rejected: false });

    const failing = vi.fn(async () => {
      throw new Error("network");
    });
    await expect(
      msgSecCheck("你好", "o-1", 2, failing as unknown as typeof fetch),
    ).resolves.toEqual({ ok: false, rejected: false });

    const okToken = mockSecFetch([{ errcode: 0, result: { suggest: "pass" } }]);
    await expect(
      msgSecCheck("你好", "", 2, okToken.fn as unknown as typeof fetch),
    ).resolves.toEqual({ ok: false, rejected: false });
    expect(okToken.secCalls()).toBe(0);
  });
});

describe("sendSubscribeMessage", () => {
  it("sends the subscribe message payload with a default miniprogram_state", async () => {
    const { fn } = mockSecFetch([{ errcode: 0 }]);
    await expect(
      sendSubscribeMessage(
        {
          openid: "o-1",
          templateId: "tpl-1",
          page: "pages/post/index?slug=hello",
          data: { thing1: { value: "标题" } },
        },
        fn as unknown as typeof fetch,
      ),
    ).resolves.toEqual({ ok: true });
    const call = fn.mock.calls.find(([url]) =>
      String(url).includes("/cgi-bin/message/subscribe/send"),
    );
    expect(call).toBeDefined();
    expect(String(call?.[0])).toContain("access_token=token-1");
    expect(JSON.parse(String((call?.[1] as RequestInit | undefined)?.body))).toEqual({
      touser: "o-1",
      template_id: "tpl-1",
      page: "pages/post/index?slug=hello",
      data: { thing1: { value: "标题" } },
      miniprogram_state: "formal",
    });
  });

  it("uses an explicit or env miniprogram_state", async () => {
    vi.stubEnv("WECHAT_SUBSCRIBE_MINIPROGRAM_STATE", "trial");
    const { fn } = mockSecFetch([{ errcode: 0 }]);
    await sendSubscribeMessage(
      { openid: "o-1", templateId: "tpl-1", page: "p", data: {} },
      fn as unknown as typeof fetch,
    );
    const call = fn.mock.calls.find(([url]) =>
      String(url).includes("/cgi-bin/message/subscribe/send"),
    );
    expect(
      JSON.parse(String((call?.[1] as RequestInit | undefined)?.body)).miniprogram_state,
    ).toBe("trial");
  });

  it("retries once on 40001", async () => {
    const { fn, tokenCalls } = mockSecFetch([
      { errcode: 40001, errmsg: "invalid credential" },
      { errcode: 0 },
    ]);
    await expect(
      sendSubscribeMessage(
        { openid: "o-1", templateId: "tpl-1", page: "p", data: {} },
        fn as unknown as typeof fetch,
      ),
    ).resolves.toEqual({ ok: true });
    expect(tokenCalls()).toBe(2);
  });

  it("fails on quota/other errors, missing inputs, missing credentials and network errors", async () => {
    const quota = mockSecFetch([{ errcode: 43101, errmsg: "user refuse" }]);
    await expect(
      sendSubscribeMessage(
        { openid: "o-1", templateId: "tpl-1", page: "p", data: {} },
        quota.fn as unknown as typeof fetch,
      ),
    ).resolves.toEqual({ ok: false, error: "发送订阅消息失败" });

    const noInput = vi.fn();
    await expect(
      sendSubscribeMessage(
        { openid: "", templateId: "tpl-1", page: "p", data: {} },
        noInput as unknown as typeof fetch,
      ),
    ).resolves.toEqual({ ok: false, error: "发送订阅消息失败" });
    await expect(
      sendSubscribeMessage(
        { openid: "o-1", templateId: "  ", page: "p", data: {} },
        noInput as unknown as typeof fetch,
      ),
    ).resolves.toEqual({ ok: false, error: "发送订阅消息失败" });
    expect(noInput).not.toHaveBeenCalled();

    vi.stubEnv("WECHAT_APP_ID", "");
    await expect(
      sendSubscribeMessage(
        { openid: "o-1", templateId: "tpl-1", page: "p", data: {} },
        noInput as unknown as typeof fetch,
      ),
    ).resolves.toEqual({ ok: false, error: "发送订阅消息失败" });
    vi.stubEnv("WECHAT_APP_ID", APP_ID);

    const failing = vi.fn(async () => {
      throw new Error("network");
    });
    await expect(
      sendSubscribeMessage(
        { openid: "o-1", templateId: "tpl-1", page: "p", data: {} },
        failing as unknown as typeof fetch,
      ),
    ).resolves.toEqual({ ok: false, error: "发送订阅消息失败" });
  });
});
