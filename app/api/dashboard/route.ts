import { NextResponse } from "next/server";
import { loadRegistry } from "@/lib/defs/loader";
import { indexObjects } from "@/lib/ontology/schema";
import { getObjects, aggregate } from "@/lib/ontology/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** ダッシュボード定義(main)を実データで集計して返す。定義駆動なのでタイル追加はdefs編集のみ。 */
export async function GET() {
  const reg = await loadRegistry();
  const idx = indexObjects(reg.objects);
  const dash = reg.dashboards.find((d) => d.id === "main") ?? reg.dashboards[0];
  if (!dash) return NextResponse.json({ title: "（定義なし）", tiles: [] });

  const tiles = await Promise.all(
    dash.tiles.map(async (t) => {
      const objDef = idx[t.object];
      const objectLabel = objDef?.label ?? t.object;
      if (t.viz === "stat") {
        const objs = await getObjects(t.object);
        return { ...t, objectLabel, value: objs.length };
      }
      const attrLabel = t.groupBy
        ? objDef?.attributes.find((a) => a.name === t.groupBy)?.label ?? t.groupBy
        : "";
      const data = t.groupBy ? await aggregate(t.object, t.groupBy) : [];
      return { ...t, objectLabel, attrLabel, data };
    }),
  );

  return NextResponse.json({ title: dash.title, tiles });
}
