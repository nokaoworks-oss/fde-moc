import { timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import { ZodError, type z } from "zod";
import { errorResponse } from "@/lib/api/with-validation";
import { runWithTenant, LOCAL_TENANT, isValidTenantId } from "@/lib/tenants/context";

/**
 * 別サービスからの呼び出しを確かめる関門（server 専用）。
 *
 * 人のログイン（`withValidation` の関門）とは **別の入口**にする。
 * 呼んでくるのは住民でも職員でもなく、こちらが配ったサービス
 * （LINE 窓口など）で、cookie もセッションも持たない。
 *
 * 守る約束は 3 つ:
 *  - **合言葉が無ければ誰も通さない。** 未設定なら全部断る ―― 設定を忘れたときに
 *    開いてしまうより、動かないほうが直る（この基盤の既定の倒し方と同じ）
 *  - **どの作業空間を触るかは合言葉の側で決める。** 要求の中身から決めてはいけない。
 *    それは相手が名乗った値で、どのデータを触るかの判断材料にはできない
 *  - 比較は時間一定で行う。`===` は先頭から比べて不一致で打ち切るので、
 *    一致した文字数が応答時間に出る（総当たりの手がかりになる）
 */

/** 合言葉。未設定なら空＝すべて断る。 */
function secret(): string {
  return process.env.FDEMOC_SERVICE_TOKEN ?? "";
}

/** この入口が触る作業空間。要求ではなく設定で決める。 */
function tenant(): string {
  const t = process.env.FDEMOC_SERVICE_TENANT ?? "";
  return t && isValidTenantId(t) ? t : LOCAL_TENANT;
}

/** 合言葉が合っているか（長さ違い・未設定でも例外を投げない）。 */
export function hasServiceToken(req: Request): boolean {
  const want = secret();
  if (!want) return false;
  const got = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!got) return false;
  const a = Buffer.from(got);
  const b = Buffer.from(want);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * サービス用の経路を包む。
 *
 * 入力検証より **先**に合言葉を確かめる ―― 後に置くと、通っていない相手に
 * 「その項目は配列であるべき」といった入力の形を教えてしまう。
 */
export function withService<T>(
  schema: z.ZodType<T>,
  handler: (data: T, req: Request) => Promise<NextResponse>,
) {
  return async (req: Request) => {
    if (!hasServiceToken(req))
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    let parsed: ReturnType<typeof schema.safeParse>;
    try {
      parsed = schema.safeParse(await req.json().catch(() => null));
    } catch (e) {
      if (e instanceof RangeError)
        return NextResponse.json(
          { error: "入力が大きすぎるか、入れ子が深すぎます" },
          { status: 400 },
        );
      throw e;
    }
    if (!parsed.success) return NextResponse.json({ error: "invalid input" }, { status: 400 });
    try {
      return await runWithTenant(tenant(), () => handler(parsed.data as T, req));
    } catch (e) {
      if (e instanceof ZodError)
        return NextResponse.json({ error: "invalid input" }, { status: 400 });
      return errorResponse(e);
    }
  };
}

/** 入力を取らないサービス用の経路（GET）。 */
export function withServiceRoute(handler: (req: Request) => Promise<NextResponse>) {
  return async (req: Request) => {
    if (!hasServiceToken(req))
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    try {
      return await runWithTenant(tenant(), () => handler(req));
    } catch (e) {
      console.error("[service]", e);
      return NextResponse.json({ error: "処理に失敗しました" }, { status: 500 });
    }
  };
}
