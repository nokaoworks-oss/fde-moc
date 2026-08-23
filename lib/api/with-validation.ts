import { NextResponse } from "next/server";
import type { z } from "zod";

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
      return NextResponse.json(
        { error: e instanceof Error ? e.message : "処理に失敗しました" },
        { status: 422 },
      );
    }
  };
}
