import { NextResponse } from "next/server";
import { z } from "zod";
import { createObjectDef } from "@/lib/defs/loader";
import { withValidation, withRoute } from "@/lib/api/with-validation";
import { deleteObjectDef } from "@/lib/defs/loader";
import { deleteObjectsOfType } from "@/lib/ontology/store";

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

/**
 * オブジェクト型を削除する（?type=）。
 * 参照が残っていれば消さずに 409 で一覧を返す ―― 参照を残したまま型を消すと、
 * パイプラインや業務アプリが存在しない型を指したまま壊れるため。
 */
async function deleteRoute(req: Request) {
  const type = new URL(req.url).searchParams.get("type");
  if (!type) return NextResponse.json({ error: "type required" }, { status: 400 });
  const r = await deleteObjectDef(type);
  if (!r.ok)
    return NextResponse.json(
      {
        error: "この型を参照している定義が残っています。先にそちらを削除してください",
        references: r.references,
      },
      { status: 409 },
    );
  const removed = await deleteObjectsOfType(type);
  return NextResponse.json({ ok: true, removedInstances: removed });
}

export const DELETE = withRoute(deleteRoute);
