export type WechatSessionResult =
  | { ok: true; openid: string; unionid: string | null }
  | { ok: false; error: string };

export type WechatPhoneResult =
  | { ok: true; phone: string }
  | { ok: false; error: string };

export type MsgSecCheckScene = 1 | 2 | 3 | 4;

export type MsgSecCheckResult =
  | { ok: true }
  | { ok: false; rejected: boolean };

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

async function requestMsgSecCheck(
  content: string,
  openid: string,
  scene: MsgSecCheckScene,
  token: string,
  fetchImpl: typeof fetch,
): Promise<JsonObject | null> {
  try {
    const response = await fetchImpl(
      `${WECHAT_API_BASE}/wxa/msg_sec_check?access_token=${encodeURIComponent(token)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content, version: 2, scene, openid }),
      },
    );
    if (!response.ok) return null;
    return await readJson(response);
  } catch {
    return null;
  }
}

export async function msgSecCheck(
  content: string,
  openid: string,
  scene: MsgSecCheckScene,
  fetchImpl: typeof fetch = fetch,
): Promise<MsgSecCheckResult> {
  if (!getCredentials() || openid === "") {
    return { ok: false, rejected: false };
  }

  let token = await getAccessToken(fetchImpl);
  if (!token) return { ok: false, rejected: false };

  let data = await requestMsgSecCheck(content, openid, scene, token, fetchImpl);
  if (data?.errcode === 40001) {
    clearAccessTokenCache();
    token = await getAccessToken(fetchImpl);
    if (!token) return { ok: false, rejected: false };
    data = await requestMsgSecCheck(content, openid, scene, token, fetchImpl);
  }

  if (!data) return { ok: false, rejected: false };
  const errcode = data.errcode;
  if (errcode === 87014) return { ok: false, rejected: true };
  if (typeof errcode === "number" && errcode !== 0) {
    return { ok: false, rejected: false };
  }

  const result = data.result;
  if (!result || typeof result !== "object") {
    return { ok: false, rejected: false };
  }
  const suggest = (result as JsonObject).suggest;
  if (suggest === "pass") return { ok: true };
  if (suggest === "risky" || suggest === "review") {
    return { ok: false, rejected: true };
  }
  return { ok: false, rejected: false };
}

export type SubscribeMessageData = Record<string, { value: string }>;

export type SendSubscribeMessageResult =
  | { ok: true }
  | { ok: false; error: string };

async function requestSubscribeMessageSend(
  openid: string,
  templateId: string,
  page: string,
  data: SubscribeMessageData,
  miniprogramState: string,
  token: string,
  fetchImpl: typeof fetch,
): Promise<JsonObject | null> {
  try {
    const response = await fetchImpl(
      `${WECHAT_API_BASE}/cgi-bin/message/subscribe/send?access_token=${encodeURIComponent(token)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          touser: openid,
          template_id: templateId,
          page,
          data,
          miniprogram_state: miniprogramState,
        }),
      },
    );
    if (!response.ok) return null;
    return await readJson(response);
  } catch {
    return null;
  }
}

export async function sendSubscribeMessage(
  input: {
    openid: string;
    templateId: string;
    page: string;
    data: SubscribeMessageData;
    miniprogramState?: string;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<SendSubscribeMessageResult> {
  const openid = input.openid.trim();
  const templateId = input.templateId.trim();
  const failure: SendSubscribeMessageResult = { ok: false, error: "发送订阅消息失败" };
  if (!openid || !templateId || !getCredentials()) return failure;

  const miniprogramState = (
    input.miniprogramState ??
    process.env.WECHAT_SUBSCRIBE_MINIPROGRAM_STATE ??
    ""
  ).trim() || "formal";

  let token = await getAccessToken(fetchImpl);
  if (!token) return failure;

  let data = await requestSubscribeMessageSend(
    openid,
    templateId,
    input.page,
    input.data,
    miniprogramState,
    token,
    fetchImpl,
  );
  if (data?.errcode === 40001) {
    clearAccessTokenCache();
    token = await getAccessToken(fetchImpl);
    if (!token) return failure;
    data = await requestSubscribeMessageSend(
      openid,
      templateId,
      input.page,
      input.data,
      miniprogramState,
      token,
      fetchImpl,
    );
  }

  if (!data) return failure;
  const errcode = data.errcode;
  if (typeof errcode === "number" && errcode !== 0) return failure;
  return { ok: true };
}
