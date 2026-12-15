import { timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import { ZodError, type z } from "zod";
import { errorResponse } from "@/lib/api/with-validation";
import { runWithTenant, LOCAL_TENANT, isValidTenantId } from "@/lib/tenants/context";

function secret(): string {
  return process.env.FDEMOC_SERVICE_TOKEN ?? "";
}

function tenant(): string {
  const t = process.env.FDEMOC_SERVICE_TENANT ?? "";
  return t && isValidTenantId(t) ? t : LOCAL_TENANT;
}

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
