import { NextResponse } from "next/server";
import { z } from "zod";
import { dashboardTile, dashboardParam, indexObjects } from "@/lib/ontology/schema";
import { loadRegistry, setDashboard, deleteDashboard } from "@/lib/defs/loader";
import { getDatasetMeta } from "@/lib/datasets/store";
import { withValidation, withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const putBody = z.object({
  id: z.string().regex(/^[a-z][a-z0-9_]*$/, "英小文字・数字・_ が使えます"),
  title: z.string().optional(),
  // 束ねと一行説明も保存できる。setDashboard は以前から受け取れたのに、ここに無いせいで
  // 画面からも API からも設定できず、defs のファイルを直接書くしかなかった。
  // 省略時は保存済みの値を引き継ぐ（setDashboard 側で処理）。
  group: z.string().optional(),
  description: z.string().optional(),
  params: z.array(dashboardParam).optional(), // 省略時は既存の定義を保つ
  tiles: z.array(dashboardTile),
});

/**
 * 業務アプリ1つを保存（エディタの「保存」）。全ウィジェットの参照整合性を検証してから書く。
 * 1アプリ＝1ファイル（defs/dashboards/<id>.json）。
 */
export const PUT = withValidation(putBody, async (data) => {
  const reg = await loadRegistry();
  const idx = indexObjects(reg.objects);
  for (const p of data.params ?? []) {
    const o = idx[p.object];
    if (!o) return NextResponse.json({ error: `パラメータ ${p.label}: 未知の型 ${p.object}` }, { status: 400 });
    if (!o.attributes.some((a) => a.name === p.attribute))
      return NextResponse.json({ error: `パラメータ ${p.label}: 属性 ${p.attribute} が無い` }, { status: 400 });
  }
  const existing = data.params ?? (await loadRegistry()).dashboards.find((d) => d.id === data.id)?.params ?? [];
  const paramNames = new Set(existing.map((p) => p.name));
  for (const t of data.tiles) {
    const objDef = idx[t.object];
    if (!objDef)
      return NextResponse.json({ error: `未知の型 ${t.object}` }, { status: 400 });

    // 伝票入力はオントロジーではなくデータセットに書くので、検証内容が別
    if (t.viz === "form") {
      if (!t.form)
        return NextResponse.json({ error: `${t.title}: 入力設定がありません` }, { status: 400 });
      const ds = await getDatasetMeta(t.form.dataset);
      if (!ds)
        return NextResponse.json({ error: `${t.title}: 追加先データセットが存在しません` }, { status: 400 });
      if (ds.pipelineId !== undefined)
        return NextResponse.json({ error: `${t.title}: 派生データセットには入力できません` }, { status: 400 });
      const cols = new Set(ds.columns.map((c) => c.name));
      const need = [t.form.idColumn, t.form.groupColumn, ...(t.form.lineColumn ? [t.form.lineColumn] : []),
        ...t.form.header.map((f) => f.column), ...t.form.lines.map((f) => f.column),
        ...(t.form.balance ? [t.form.balance.left, t.form.balance.right] : [])];
      for (const c of need)
        if (!cols.has(c))
          return NextResponse.json({ error: `${t.title}: 列 ${c} が ${ds.name} に無い` }, { status: 400 });
      continue;
    }

    const attrs = new Set(objDef.attributes.map((a) => a.name));
    if ((t.viz === "bar" || t.viz === "pie")) {
      if (!t.groupBy || !attrs.has(t.groupBy))
        return NextResponse.json({ error: `${t.title}: グラフには実在する属性が必要です` }, { status: 400 });
    }
    if (t.viz === "table")
      for (const c of t.columns)
        if (!attrs.has(c))
          return NextResponse.json({ error: `${t.title}: 列 ${c} が ${t.object} に無い` }, { status: 400 });
    // 集計・絞り込み・並び替えが参照する属性も実在検証（壊れたタイルを defs に書かない）
    if (t.measure && t.measure.fn !== "count") {
      if (!t.measure.attribute || !attrs.has(t.measure.attribute))
        return NextResponse.json({ error: `${t.title}: 集計対象の属性が ${t.object} に無い` }, { status: 400 });
    }
    for (const f of t.filter) {
      if (f.value.startsWith("$") && !paramNames.has(f.value.slice(1)))
        return NextResponse.json({ error: `${t.title}: パラメータ ${f.value} が未定義` }, { status: 400 });
      if (!attrs.has(f.attribute))
        return NextResponse.json({ error: `${t.title}: 絞り込み属性 ${f.attribute} が ${t.object} に無い` }, { status: 400 });
    }
    // "__value" は集計値そのもので並べる特別指定（グラフ用）
    for (const srt of t.sort ?? [])
      if (srt.attribute !== "__value" && !attrs.has(srt.attribute))
        return NextResponse.json({ error: `${t.title}: 並び替え属性 ${srt.attribute} が ${t.object} に無い` }, { status: 400 });
  }

  await setDashboard(data);
  return NextResponse.json({ ok: true });
});

/** 業務アプリ削除（?id=<id>） */
async function deleteRoute(req: Request) {
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });
  await deleteDashboard(id);
  return NextResponse.json({ ok: true });
}

export const DELETE = withRoute(deleteRoute);
