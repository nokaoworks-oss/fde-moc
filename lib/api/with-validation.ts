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
export function errorResponse(e: unknown): NextResponse {
  // 認可で止まったものは 4xx を分ける。画面は「ログインして」と「プランを上げて」を
  // 別の案内にする必要があり、どちらも 422 で返すと区別できない。
  if (e instanceof NotAuthenticatedError)
    return NextResponse.json({ error: e.message, login: true }, { status: 401 });
  if (e instanceof NotEntitledError)
    return NextResponse.json({ error: e.message, plan: true }, { status: 403 });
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
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success)
      return NextResponse.json({ error: "invalid input" }, { status: 400 });
    try {
      return await handler(parsed.data, req);
    } catch (e) {
      return errorResponse(e);
    }
  };
}
