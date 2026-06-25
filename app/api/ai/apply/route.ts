import { NextResponse } from "next/server";
import { ontologyDiff } from "@/lib/ai/types";
import { applyDiff, readObjectDef } from "@/lib/defs/loader";
import { setAttributeForAll } from "@/lib/ontology/store";
import { recomputePayments } from "@/lib/pipeline/run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// id から決定的に enum 値を選ぶ（チャートが分布として動くようにバックフィル）
function deterministicPick(id: string, options: string[]): string {
  const h = [...id].reduce((s, c) => s + c.charCodeAt(0), 0);
  return options[h % options.length];
}

/**
 * POST { diff } → 「確定」。AI提案を defs に適用し、既存データへ値をバックフィルする。
 * これにより一覧/詳細/ダッシュボード（スキーマ駆動）が即座に追従する。
 */
export async function POST(req: Request) {
  const parsed = ontologyDiff.safeParse((await req.json())?.diff);
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid diff" }, { status: 400 });
  }

  const applied = await applyDiff(parsed.data);

  for (const { objectType, added } of applied) {
    if (added.length === 0) continue;
    const def = await readObjectDef(objectType);
    for (const name of added) {
      // 第2次調査の「再調査後の被害程度」は手動操作で設定するためバックフィルしない
      if (objectType === "damage_survey" && name === "damage_level_revised") continue;
      const attr = def.attributes.find((a) => a.name === name);
      if (!attr) continue;
      if (attr.type === "boolean") {
        await setAttributeForAll(objectType, name, () => false);
      } else if (attr.type === "enum" && attr.options?.length) {
        await setAttributeForAll(objectType, name, (o) =>
          deterministicPick(o.id, attr.options!),
        );
      }
    }
  }

  await recomputePayments();
  return NextResponse.json({ ok: true, applied });
}
