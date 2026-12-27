import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { put, del } = vi.hoisted(() => ({ put: vi.fn(), del: vi.fn() }));
vi.mock("@vercel/blob", () => ({ put, del }));

const { update } = vi.hoisted(() => ({ update: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: { user: { update } } }));

const { getApiUser, unauthorizedResponse } = vi.hoisted(() => ({
  getApiUser: vi.fn(),
  unauthorizedResponse: () => Response.json({ error: "请先登录" }, { status: 401 }),
}));
vi.mock("@/lib/api/client-auth", () => ({ getApiUser, unauthorizedResponse }));

import { POST as avatarRoute } from "@/app/api/v1/me/avatar/route";

const BASE = "https://blog.example.com";
const USER = { id: "u1", name: "微信用户", image: null, phone: null, role: "USER" };
const BLOB_URL = "https://abc.public.blob.vercel-storage.com/avatars/1-abc.png";
const OLD_BLOB_URL = "https://abc.public.blob.vercel-storage.com/avatars/old.png";

function uploadRequest(file?: File) {
  const form = new FormData();
  if (file) form.append("file", file);
  const request = new Request(`${BASE}/api/v1/me/avatar`, { method: "POST", body: form });
  return request;
}

beforeEach(() => {
  vi.clearAllMocks();
  del.mockResolvedValue(undefined);
  vi.stubEnv("NEXT_PUBLIC_APP_URL", BASE);
  vi.stubEnv("BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_test");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("POST /api/v1/me/avatar", () => {
  it("returns 401 when not authenticated", async () => {
    getApiUser.mockResolvedValue(null);
    const res = await avatarRoute(uploadRequest(new File(["x"], "a.png", { type: "image/png" })));
    expect(res.status).toBe(401);
    expect(put).not.toHaveBeenCalled();
  });

  it("returns 500 with the configuration error when blob is not configured", async () => {
    getApiUser.mockResolvedValue(USER);
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "");
    vi.stubEnv("BLOB_STORE_ID", "");
    const res = await avatarRoute(uploadRequest(new File(["x"], "a.png", { type: "image/png" })));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toContain("未配置 Vercel Blob");
    expect(put).not.toHaveBeenCalled();
  });

  it("rejects missing, oversized and unsupported files", async () => {
    getApiUser.mockResolvedValue(USER);

    const missing = await avatarRoute(uploadRequest());
    expect(missing.status).toBe(400);
    await expect(missing.json()).resolves.toEqual({ error: "请选择要上传的图片" });

    const huge = new File([new Uint8Array(4 * 1024 * 1024 + 1)], "big.png", { type: "image/png" });
    const oversized = await avatarRoute(uploadRequest(huge));
    expect(oversized.status).toBe(400);
    await expect(oversized.json()).resolves.toEqual({ error: "图片大小不能超过 4MB" });

    const wrongType = await avatarRoute(uploadRequest(new File(["x"], "a.txt", { type: "text/plain" })));
    expect(wrongType.status).toBe(400);
    await expect(wrongType.json()).resolves.toEqual({ error: "仅支持 JPG、PNG、WebP、GIF 格式的图片" });
    expect(put).not.toHaveBeenCalled();
  });

  it("uploads to blob, updates the user and returns the proxied avatar url", async () => {
    getApiUser.mockResolvedValue(USER);
    put.mockResolvedValue({ url: BLOB_URL });
    update.mockResolvedValue({ ...USER, image: BLOB_URL });

    const res = await avatarRoute(uploadRequest(new File(["img"], "a.png", { type: "image/png" })));

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      data: {
        id: "u1",
        name: "微信用户",
        image: `${BASE}/api/v1/images?url=${encodeURIComponent(BLOB_URL)}`,
        phone: null,
        role: "USER",
      },
    });
    const [path, body, options] = put.mock.calls[0];
    expect(path).toMatch(/^avatars\/\d+-[0-9a-f]{8}\.png$/);
    expect(Buffer.isBuffer(body)).toBe(true);
    expect(options).toEqual({ access: "public", contentType: "image/png", addRandomSuffix: false });
    expect(update).toHaveBeenCalledWith({ where: { id: "u1" }, data: { image: BLOB_URL } });
  });

  it("uses a suffixed BLOB_READ_WRITE_TOKEN variable when the exact name is missing", async () => {
    getApiUser.mockResolvedValue(USER);
    put.mockResolvedValue({ url: BLOB_URL });
    update.mockResolvedValue({ ...USER, image: BLOB_URL });
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "");
    vi.stubEnv("BLOB_READ_WRITE_TOKEN_2", "vercel_blob_rw_prefixed");

    const res = await avatarRoute(uploadRequest(new File(["img"], "a.png", { type: "image/png" })));

    expect(res.status).toBe(200);
    const [, , options] = put.mock.calls[0];
    expect(options).toMatchObject({ token: "vercel_blob_rw_prefixed" });
  });

  it("returns 502 when the upload fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    getApiUser.mockResolvedValue(USER);
    put.mockRejectedValue(new Error("blob down"));
    const res = await avatarRoute(uploadRequest(new File(["img"], "a.png", { type: "image/png" })));
    expect(res.status).toBe(502);
    await expect(res.json()).resolves.toEqual({ error: "上传失败,请稍后重试" });
    expect(update).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it("deletes the previous managed blob avatar best-effort", async () => {
    getApiUser.mockResolvedValue({ ...USER, image: OLD_BLOB_URL });
    put.mockResolvedValue({ url: BLOB_URL });
    update.mockResolvedValue({ ...USER, image: BLOB_URL });
    const res = await avatarRoute(uploadRequest(new File(["img"], "a.png", { type: "image/png" })));
    expect(res.status).toBe(200);
    expect(del).toHaveBeenCalledWith(OLD_BLOB_URL);
  });

  it("skips cleanup for non-managed images and tolerates cleanup failures", async () => {
    getApiUser.mockResolvedValue({ ...USER, image: "/images/a.svg" });
    put.mockResolvedValue({ url: BLOB_URL });
    update.mockResolvedValue({ ...USER, image: BLOB_URL });
    const first = await avatarRoute(uploadRequest(new File(["img"], "a.png", { type: "image/png" })));
    expect(first.status).toBe(200);
    expect(del).not.toHaveBeenCalled();

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    getApiUser.mockResolvedValue({ ...USER, image: OLD_BLOB_URL });
    del.mockRejectedValueOnce(new Error("del failed"));
    const second = await avatarRoute(uploadRequest(new File(["img"], "a.png", { type: "image/png" })));
    expect(second.status).toBe(200);
    errorSpy.mockRestore();
  });
});
