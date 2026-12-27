import { SignJWT, jwtVerify } from "jose";

export const USER_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60;

function getSecret(): string {
  return (
    (process.env.WECHAT_TOKEN_SECRET ?? "").trim() ||
    (process.env.AUTH_SECRET ?? "").trim()
  );
}

export async function signUserToken(userId: string): Promise<string> {
  const secret = getSecret();
  if (!secret) {
    throw new Error("缺少 token 签名密钥");
  }
  const key = new TextEncoder().encode(secret);
  return new SignJWT({ via: "wechat" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + USER_TOKEN_TTL_SECONDS)
    .sign(key);
}

export async function verifyUserToken(
  token: string,
): Promise<{ userId: string } | null> {
  const secret = getSecret();
  if (!secret) return null;
  try {
    const key = new TextEncoder().encode(secret);
    const { payload } = await jwtVerify(token, key, { algorithms: ["HS256"] });
    if (typeof payload.sub !== "string" || payload.sub === "") return null;
    return { userId: payload.sub };
  } catch {
    return null;
  }
}
