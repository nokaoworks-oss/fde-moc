import { NextResponse } from "next/server";
import { z } from "zod";
import { createObjectDef } from "@/lib/defs/loader";
import { withValidation } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({
  type: z.string().regex(/^[a-z][a-z0-9_]*$/), // 機械キー（英小文字・スネーク）
  label: z.string().min(1),
  icon: z.string().optional(),
  titleAttribute: z.string().optional(),
});

/**
 * ノーコードのオブジェクト型作成: 属性・リンクを持たない空の型を新規に defs/objects へ作る。
 * まっさらな基盤から最初の型を立ち上げる入口。属性・リンク・アクションは既存フローで後付けする。
 */
export const POST = withValidation(body, async (data) => {
  try {
    const created = await createObjectDef({
      ...data,
      attributes: [],
      links: [],
    });
    return NextResponse.json({ ok: true, type: created.type });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "failed" },
      { status: 409 },
    );
  }
});
