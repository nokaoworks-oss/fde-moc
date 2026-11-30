import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { hasServiceToken } from "./service-auth";

/**
 * サービス間の関門。
 *
 * ここは **住民でも職員でもない相手**が通る唯一の入口で、cookie もセッションも無い。
 * 緩めば、合言葉を知らない相手が台帳に行を足せる。
 */

const req = (auth?: string) =>
  new Request("http://localhost/api/service/rows", {
    method: "POST",
    headers: auth ? { authorization: auth } : {},
  });

const SECRET = "s3cret-token-value";

beforeEach(() => {
  process.env.FDEMOC_SERVICE_TOKEN = SECRET;
});
afterAll(() => {
  delete process.env.FDEMOC_SERVICE_TOKEN;
});

describe("hasServiceToken", () => {
  it("合言葉が合えば通す", () => {
    expect(hasServiceToken(req(`Bearer ${SECRET}`))).toBe(true);
  });

  it("Bearer が無くても値が合えば通す（書き方の揺れを拒まない）", () => {
    expect(hasServiceToken(req(SECRET))).toBe(true);
  });

  it("違う合言葉は通さない", () => {
    expect(hasServiceToken(req("Bearer wrong-token-value"))).toBe(false);
  });

  it("前方が一致しているだけでは通さない", () => {
    expect(hasServiceToken(req(`Bearer ${SECRET.slice(0, 5)}`))).toBe(false);
    expect(hasServiceToken(req(`Bearer ${SECRET}x`))).toBe(false);
  });

  it("ヘッダが無ければ通さない", () => {
    expect(hasServiceToken(req())).toBe(false);
    expect(hasServiceToken(req(""))).toBe(false);
    expect(hasServiceToken(req("Bearer "))).toBe(false);
  });

  it("**設定を忘れていたら誰も通さない**（開いたまま動かない）", () => {
    delete process.env.FDEMOC_SERVICE_TOKEN;
    expect(hasServiceToken(req("Bearer anything"))).toBe(false);
    expect(hasServiceToken(req())).toBe(false);
  });

  it("空の合言葉を設定しても誰も通さない", () => {
    process.env.FDEMOC_SERVICE_TOKEN = "";
    expect(hasServiceToken(req("Bearer "))).toBe(false);
    expect(hasServiceToken(req())).toBe(false);
  });
});
