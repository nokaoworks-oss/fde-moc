import { NextResponse } from "next/server";
import type { z } from "zod";
import { DuplicateKeyError, EditLockedError, StaleWriteError } from "@/lib/datasets/store";
import { NotAuthenticatedError, NotEntitledError } from "@/lib/auth/session";

/**
 * 書き込みが業務ルールで止まったときの応答。
 *
 * 締め・主キー重複・後勝ちはどれも「入力が悪いのではなく、その操作が今は成立しない」
 * ので 409（衝突）で返す。判定はストア側の 1 か所で行い、ここはそれを HTTP に
 * 写すだけ ―― ルートごとに条件を書くと、経路が増えたときに付け忘れる。
 */
/**
 * 認可で止まったものを HTTP に写す。該当しなければ null。
 *
 * 401 と 403 を分けるのは、画面が「ログインして」と「プランを上げて」を別の案内に
 * する必要があるため。ひとまとめにすると、料金を払えば解決する人がログインを試し続ける。
 */
function authResponse(e: unknown): NextResponse | null {
  if (e instanceof NotAuthenticatedError)
    return NextResponse.json({ error: e.message, login: true }, { status: 401 });
  if (e instanceof NotEntitledError)
    return NextResponse.json({ error: e.message, plan: true }, { status: 403 });
  return null;
}

export function errorResponse(e: unknown): NextResponse {
  const auth = authResponse(e);
  if (auth) return auth;
  if (e instanceof EditLockedError)
    return NextResponse.json({ error: e.message, locked: true }, { status: 409 });
  if (e instanceof DuplicateKeyError)
    return NextResponse.json({ error: e.message }, { status: 409 });
  // 読んだあとに先を越された。画面は読み直しを促す（黙って上書きさせない）
  if (e instanceof StaleWriteError)
    return NextResponse.json({ error: e.message, stale: true }, { status: 409 });
  return NextResponse.json(
    { error: e instanceof Error ? e.message : "処理に失敗しました" },
    { status: 422 },
  );
}

export function withValidation<T>(
  schema: z.ZodType<T>,
  handler: (data: T, req: Request) => Promise<NextResponse>,
) {
  return async (req: Request) => {
    let parsed: ReturnType<typeof schema.safeParse>;
    try {
      parsed = schema.safeParse(await req.json().catch(() => null));
    } catch (e) {
      // 検証そのものが落ちることがある。入れ子が深い JSON を渡されると
      // Zod の再帰がスタックを使い切る（実測で深さ 2,000〜3,000 で RangeError）。
      // 「入力が悪い」として 400 で返す ―― 500 にすると、送った側は
      // 自分の入力が原因だと分からず、サーバの不調を疑って待ってしまう。
      if (e instanceof RangeError)
        return NextResponse.json(
          { error: "入力が大きすぎるか、入れ子が深すぎます" },
          { status: 400 },
        );
      throw e;
    }
    if (!parsed.success)
      return NextResponse.json({ error: "invalid input" }, { status: 400 });
    try {
      return await handler(parsed.data, req);
    } catch (e) {
      return errorResponse(e);
    }
  };
}

/**
 * 入力を取らない経路（GET など）を包む。
 *
 * 認可の関門はデータの置き場所を決める瞬間（lib/tenants/context.ts）にあり、
 * そこから例外が飛ぶ。**包まないと Next がそれを 500 にする** ―― データは漏れないが、
 * 画面は「サーバが壊れた」と「ログインが切れた」を区別できず、案内が出せない。
 *
 * 認可以外は 500 のまま返す。errorResponse の既定（422＝入力が悪い）に倒さないのは、
 * ここには入力が無いため。入力が無いのに「入力が悪い」と言うと、原因を探す先を誤らせる。
 */
export function withRoute<A extends unknown[]>(
  handler: (...args: A) => Promise<NextResponse>,
): (...args: A) => Promise<NextResponse> {
  return async (...args: A) => {
    try {
      return await handler(...args);
    } catch (e) {
      const auth = authResponse(e);
      if (auth) return auth;
      console.error("[route]", e);
      return NextResponse.json({ error: "処理に失敗しました" }, { status: 500 });
    }
  };
}
