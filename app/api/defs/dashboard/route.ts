import { NextResponse } from "next/server";
import { z } from "zod";
import { dashboardTile, dashboardParam, indexObjects } from "@/lib/ontology/schema";
import { loadRegistry, setDashboard, deleteDashboard } from "@/lib/defs/loader";
import { getDatasetMeta } from "@/lib/datasets/store";
import { withValidation, withRoute } from "@/lib/api/with-validation";
import { ensureGroup, writePipelineDef } from "@/lib/defs/loader";
import { addDatasetColumns } from "@/lib/datasets/store";
import { runObjectify } from "@/lib/pipeline/objectify";
import { columnForNewField, fieldTileProblem } from "@/lib/dashboard/fields";
import type { PipelineDef } from "@/lib/ontology/schema";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const putBody = z.object({
  id: z.string().regex(/^[a-z][a-z0-9_]*$/, "英小文字・数字・_ が使えます"),
  title: z.string().optional(),
  group: z.string().optional(),
  joinApp: z.string().optional(),
  description: z.string().optional(),
  params: z.array(dashboardParam).optional(),
  tiles: z.array(dashboardTile),
});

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
  const stored = reg.dashboards.find((d) => d.id === data.id);
  const entry = stored?.purpose === "entry" ? stored.entry : undefined;
  const entryDataset = entry ? await getDatasetMeta(entry.dataset) : null;
  const newColumns = new Set<string>();
  for (const t of data.tiles) {
    if (t.viz === "field") {
      if (!entry || !entryDataset)
        return NextResponse.json(
          { error: `${t.title}: 入力項目は登録アプリにだけ置けます（このアプリは参照アプリです）` },
          { status: 400 },
        );
      if (!t.field)
        return NextResponse.json({ error: `${t.title}: 入力項目の設定がありません` }, { status: 400 });
      const keyColumn = entryDataset.keyColumn ?? entryDataset.columns[0]?.name ?? "";
      const problem = fieldTileProblem(t.title, t.field, entryDataset.columns, {
        column: keyColumn,
        mode: entry.key.mode,
      });
      if (problem) return NextResponse.json({ error: problem }, { status: 400 });
      if (t.field.create) {
        const name = t.title.trim();
        if (newColumns.has(name))
          return NextResponse.json({ error: `${t.title}: 同じ名前の新しい項目が重複しています` }, { status: 400 });
        newColumns.add(name);
      }
      continue;
    }
    const objDef = idx[t.object];
    if (!objDef)
      return NextResponse.json({ error: `未知の型 ${t.object}` }, { status: 400 });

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
    for (const srt of t.sort ?? [])
      if (srt.attribute !== "__value" && !attrs.has(srt.attribute))
        return NextResponse.json({ error: `${t.title}: 並び替え属性 ${srt.attribute} が ${t.object} に無い` }, { status: 400 });
  }

  const pipe =
    entry &&
    reg.pipelines.find(
      (p): p is Extract<PipelineDef, { kind: "objectify" }> =>
        p.kind === "objectify" && p.source === entry.dataset,
    );
  const additions = data.tiles
    .filter((t) => t.viz === "field" && t.field?.create)
    .map((t) => columnForNewField(t.title, t.field!));
  if (entry && additions.length > 0) {
    await addDatasetColumns(entry.dataset, additions);
    if (pipe) {
      const next = {
        ...pipe,
        map: [...pipe.map, ...additions.map((c) => ({ attribute: c.name, column: c.name }))],
      };
      await writePipelineDef(next);
      await runObjectify(next);
    }
  }
  const tiles = data.tiles.map((t) =>
    t.viz !== "field" || !t.field
      ? t
      : {
          ...t,
          object: pipe ? pipe.target : t.object,
          field: t.field.create
            ? { ...t.field, create: false, column: t.title.trim() }
            : t.field,
        },
  );

  const { joinApp, ...rest } = data;
  if (joinApp && data.group) await ensureGroup(joinApp, data.group);
  await setDashboard({ ...rest, tiles });
  return NextResponse.json({ ok: true, added: additions.length });
});

async function deleteRoute(req: Request) {
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });
  await deleteDashboard(id);
  return NextResponse.json({ ok: true });
}

export const DELETE = withRoute(deleteRoute);
