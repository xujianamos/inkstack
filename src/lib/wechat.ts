export type WechatSessionResult =
  | { ok: true; openid: string; unionid: string | null }
  | { ok: false; error: string };

export type WechatPhoneResult =
  | { ok: true; phone: string }
  | { ok: false; error: string };

const WECHAT_API_BASE = "https://api.weixin.qq.com";
const TOKEN_EXPIRY_MARGIN_MS = 5 * 60 * 1000;
const DEFAULT_TOKEN_TTL_SECONDS = 7200;

type JsonObject = Record<string, unknown>;

function getCredentials(): { appId: string; appSecret: string } | null {
  const appId = (process.env.WECHAT_APP_ID ?? "").trim();
  const appSecret = (process.env.WECHAT_APP_SECRET ?? "").trim();
  if (!appId || !appSecret) return null;
  return { appId, appSecret };
}

let cachedToken: { token: string; expiresAt: number } | null = null;

export function clearAccessTokenCache(): void {
  cachedToken = null;
}

async function readJson(response: Response): Promise<JsonObject | null> {
  try {
    const data = await response.json();
    return data && typeof data === "object" ? (data as JsonObject) : null;
  } catch {
    return null;
  }
}

export async function exchangeCodeForSession(
  code: string,
  fetchImpl: typeof fetch = fetch,
): Promise<WechatSessionResult> {
  const credentials = getCredentials();
  if (!credentials) {
    return { ok: false, error: "未配置微信小程序凭据" };
  }

  try {
    const params = new URLSearchParams({
      appid: credentials.appId,
      secret: credentials.appSecret,
      js_code: code,
      grant_type: "authorization_code",
    });
    const response = await fetchImpl(
      `${WECHAT_API_BASE}/sns/jscode2session?${params.toString()}`,
    );
    if (!response.ok) {
      return { ok: false, error: "微信登录失败，请重试" };
    }

    const data = await readJson(response);
    const errcode = data?.errcode;
    const openid = data?.openid;
    if (
      (typeof errcode === "number" && errcode !== 0) ||
      typeof openid !== "string" ||
      openid === ""
    ) {
      console.error(
        "WeChat jscode2session failed:",
        errcode ?? "unknown",
        data?.errmsg ?? "",
      );
      return { ok: false, error: "微信登录失败，请重试" };
    }

    const unionid =
      typeof data?.unionid === "string" && data.unionid !== ""
        ? data.unionid
        : null;
    return { ok: true, openid, unionid };
  } catch {
    console.error("WeChat jscode2session request failed");
    return { ok: false, error: "微信登录失败，请重试" };
  }
}

export async function getAccessToken(
  fetchImpl: typeof fetch = fetch,
): Promise<string | null> {
  if (
    cachedToken &&
    cachedToken.expiresAt - TOKEN_EXPIRY_MARGIN_MS > Date.now()
  ) {
    return cachedToken.token;
  }

  const credentials = getCredentials();
  if (!credentials) return null;

  try {
    const response = await fetchImpl(`${WECHAT_API_BASE}/cgi-bin/stable_token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        grant_type: "client_credential",
        appid: credentials.appId,
        secret: credentials.appSecret,
      }),
    });
    if (!response.ok) return null;

    const data = await readJson(response);
    const token = data?.access_token;
    if (typeof token !== "string" || token === "") return null;

    const expiresIn =
      typeof data?.expires_in === "number" && data.expires_in > 0
        ? data.expires_in
        : DEFAULT_TOKEN_TTL_SECONDS;
    cachedToken = {
      token,
      expiresAt: Date.now() + expiresIn * 1000,
    };
    return token;
  } catch {
    return null;
  }
}

async function requestPhoneNumber(
  code: string,
  token: string,
  fetchImpl: typeof fetch,
): Promise<JsonObject | null> {
  try {
    const response = await fetchImpl(
      `${WECHAT_API_BASE}/wxa/business/getuserphonenumber?access_token=${encodeURIComponent(token)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      },
    );
    if (!response.ok) return null;
    return await readJson(response);
  } catch {
    return null;
  }
}

function extractPhone(data: JsonObject | null): string | null {
  const info = data?.phone_info;
  if (!info || typeof info !== "object") return null;
  const phoneInfo = info as JsonObject;
  const pure = phoneInfo.purePhoneNumber;
  const full = phoneInfo.phoneNumber;
  if (typeof pure === "string" && pure !== "") return pure;
  if (typeof full === "string" && full !== "") return full;
  return null;
}

export async function getPhoneNumber(
  code: string,
  fetchImpl: typeof fetch = fetch,
): Promise<WechatPhoneResult> {
  if (!getCredentials()) {
    return { ok: false, error: "未配置微信小程序凭据" };
  }

  let token = await getAccessToken(fetchImpl);
  if (!token) {
    return { ok: false, error: "获取手机号失败，请重试" };
  }

  let data = await requestPhoneNumber(code, token, fetchImpl);
  if (data?.errcode === 40001) {
    clearAccessTokenCache();
    token = await getAccessToken(fetchImpl);
    if (!token) {
      return { ok: false, error: "获取手机号失败，请重试" };
    }
    data = await requestPhoneNumber(code, token, fetchImpl);
  }

  if (!data) {
    return { ok: false, error: "获取手机号失败，请重试" };
  }
  const errcode = data.errcode;
  if (typeof errcode === "number" && errcode !== 0) {
    return { ok: false, error: "获取手机号失败，请重试" };
  }

  const phone = extractPhone(data);
  if (!phone) {
    return { ok: false, error: "获取手机号失败，请重试" };
  }
  return { ok: true, phone };
}
