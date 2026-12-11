import { NextResponse } from "next/server";
import { getObjects, upsertObject, getObject } from "@/lib/ontology/store";
import { loadRegistry } from "@/lib/defs/loader";
import { applyRules } from "@/lib/rules/engine";
import { fireInstanceTriggers } from "@/lib/triggers/engine";
import { withRoute } from "@/lib/api/with-validation";
import { requireObject, visibleRows } from "@/lib/accounts/context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/objects?type=<type>[&limit=<n>] → そのtypeのオブジェクト
 *
 * **`limit` を省いたら全件。** 既にエージェント 8 体がここを「全件が返る口」として
 * 使っている（`docs/agents/index.md`）ので、既定を絞ると
 * 「未申請者を全員抽出する」が黙って先頭だけを見るようになる
 * ―― 件数が合わないことに誰も気づかない、一番たちの悪い壊れ方。
 * 絞るのは **呼ぶ側が明示したときだけ**。`/api/datasets/{id}?limit=` と同じ形。
 *
 * **絞るのは権限で行を落とした後。** 先に SQL で 50 件取ってから権限で 30 件
 * 落とすと、50 件頼んだ相手に 20 件返しておいて「これで 50 件分だ」と思わせる。
 * 代わりに `total` を必ず返すので、続きがあるかは呼ぶ側が判断できる。
 */
async function getRoute(req: Request) {
  const sp = new URL(req.url).searchParams;
  const type = sp.get("type");
  if (!type) return NextResponse.json({ error: "type required" }, { status: 400 });

  const raw = sp.get("limit");
  const limit = raw === null ? null : Number(raw);
  if (limit !== null && (!Number.isInteger(limit) || limit < 1))
    return NextResponse.json({ error: "limit must be a positive integer" }, { status: 400 });

  // 配られていない型は空で返さず止める（「無い」と「見せない」を区別する）。
  // 行は絞って返す ―― こちらは「無い」として返すしかない（その行の存在自体を見せない）
  const access = await requireObject(type);
  const visible = await visibleRows(type, await getObjects(type), access);
  const objects = limit === null ? visible : visible.slice(0, limit);
  return NextResponse.json({ objects, total: visible.length });
}

/**
 * POST /api/objects  { type, id, key, value }
 * 単一属性を更新し、defs のルールを再適用（依存する派生属性が自動追従する）。
 * 特定の業務型をコードで分岐しない（汎用）。
 */
async function postRoute(req: Request) {
  const { type, id, key, value } = await req.json();
  if (!type || !id || !key) {
    return NextResponse.json({ error: "type,id,key required" }, { status: 400 });
  }
  const access = await requireObject(type);
  const obj = await getObject(type, id);
  if (!obj) return NextResponse.json({ error: "not found" }, { status: 404 });
  // 見えない行は書き換えもさせない。読めないものを id だけで更新できては意味がない
  if ((await visibleRows(type, [obj], access)).length === 0)
    return NextResponse.json({ error: "not found" }, { status: 404 });
  const prev = { ...obj.attrs };
  obj.attrs[key] = value;
  await upsertObject(type, id, obj.attrs);

  const reg = await loadRegistry();
  const recomputed = await applyRules(reg.rules);
  // 属性変化トリガー: この状態への遷移で自動化部品を発火（対象の最新値で評価）
  const after = (await getObject(type, id))?.attrs ?? obj.attrs;
  const fired = await fireInstanceTriggers(reg, "object.changed", type, id, after, prev);
  return NextResponse.json({ ok: true, recomputed, fired });
}

export const GET = withRoute(getRoute);

export const POST = withRoute(postRoute);
