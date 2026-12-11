import { NextResponse } from "next/server";
import { search } from "@/lib/ontology/store";
import { loadRegistry } from "@/lib/defs/loader";
import { indexObjects } from "@/lib/ontology/schema";
import { withRoute } from "@/lib/api/with-validation";
import { filterReadable } from "@/lib/accounts/context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/search?q= → 全オブジェクト横断検索（属性JSONの部分一致） */
async function getRoute(req: Request) {
  const q = new URL(req.url).searchParams.get("q")?.trim();
  if (!q) return NextResponse.json({ results: [] });
  // 横断検索は型をまたぐ。ここで絞らないと、配っていない型・配っていない地区の
  // 氏名が検索結果のタイトルとして出てしまう
  const hits = await filterReadable(await search(q));
  const idx = indexObjects((await loadRegistry()).objects);
  const results = hits.map((h) => {
    const def = idx[h.type];
    const title = def?.titleAttribute && h.attrs[def.titleAttribute]
      ? String(h.attrs[def.titleAttribute])
      : h.id;
    return { type: h.type, typeLabel: def?.label ?? h.type, id: h.id, title };
  });
  return NextResponse.json({ results });
}

export const GET = withRoute(getRoute);
