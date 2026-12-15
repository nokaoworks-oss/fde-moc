import { NextResponse } from "next/server";
import { ZodError, type z } from "zod";
import { DuplicateKeyError, EditLockedError, StaleWriteError } from "@/lib/datasets/store";
import { NotAuthenticatedError, NotEntitledError, isAuthConfigured, requireSession } from "@/lib/auth/session";
import { capabilityFor } from "@/lib/accounts/api-gate";
import { currentAccess } from "@/lib/accounts/context";
import { canOpen } from "@/lib/accounts/scope";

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
  if (e instanceof ZodError) {
    const first = e.issues[0];
    const where = first?.path.join(".") || "入力";
    return NextResponse.json(
      { error: `定義の形が正しくありません（${where}）` },
      { status: 422 },
    );
  }
  if (e instanceof EditLockedError)
    return NextResponse.json({ error: e.message, locked: true }, { status: 409 });
  if (e instanceof DuplicateKeyError)
    return NextResponse.json({ error: e.message }, { status: 409 });
  if (e instanceof StaleWriteError)
    return NextResponse.json({ error: e.message, stale: true }, { status: 409 });
  return NextResponse.json(
    { error: e instanceof Error ? e.message : "処理に失敗しました" },
    { status: 422 },
  );
}

async function denyIfNotAllowed(): Promise<NextResponse | null> {
  if (!isAuthConfigured()) return null;
  try {
    await requireSession();
    return null;
  } catch (e) {
    return authResponse(e) ?? errorResponse(e);
  }
}


async function denyIfNotPermitted(req: Request): Promise<NextResponse | null> {
  if (!isAuthConfigured()) return null;
  const cap = capabilityFor(new URL(req.url).pathname, req.method);
  if (cap === "any") return null;
  const access = await currentAccess();
  if (cap && canOpen(access, cap)) return null;
  return NextResponse.json(
    {
      error: `この操作（${cap ?? "不明"}）は、あなたに配られていません。アクセス管理で所属か本人に配ってもらってください。`,
      plan: true,
    },
    { status: 403 },
  );
}

function denyIfCrossSite(req: Request): NextResponse | null {
  if (req.method === "GET" || req.method === "HEAD") return null;
  const site = req.headers.get("sec-fetch-site");
  if (!site || site === "same-origin" || site === "none") return null;
  return NextResponse.json({ error: "別のサイトからの操作は受け付けません" }, { status: 403 });
}

export function withValidation<T>(
  schema: z.ZodType<T>,
  handler: (data: T, req: Request) => Promise<NextResponse>,
) {
  return async (req: Request) => {
    const denied = await denyIfNotAllowed();
    if (denied) return denied;
    const forbidden = await denyIfNotPermitted(req);
    if (forbidden) return forbidden;
    const cross = denyIfCrossSite(req);
    if (cross) return cross;
    if (!(req.headers.get("content-type") ?? "").includes("application/json"))
      return NextResponse.json({ error: "Content-Type: application/json が必要です" }, { status: 415 });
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
    if (!parsed.success)
      return NextResponse.json({ error: "invalid input" }, { status: 400 });
    try {
      return await handler(parsed.data, req);
    } catch (e) {
      return errorResponse(e);
    }
  };
}

export function withRoute<A extends unknown[]>(
  handler: (...args: A) => Promise<NextResponse>,
): (...args: A) => Promise<NextResponse> {
  return async (...args: A) => {
    const denied = await denyIfNotAllowed();
    if (denied) return denied;
    if (args[0] instanceof Request) {
      const forbidden = await denyIfNotPermitted(args[0]);
      if (forbidden) return forbidden;
      const cross = denyIfCrossSite(args[0]);
      if (cross) return cross;
    }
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
