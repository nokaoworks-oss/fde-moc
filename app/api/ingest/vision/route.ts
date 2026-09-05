import { NextResponse } from "next/server";
import { loadRegistry } from "@/lib/defs/loader";
import { indexObjects } from "@/lib/ontology/schema";
import { getVisionExtractor } from "@/lib/ai";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED = /^(image\/(png|jpe?g|webp|gif)|application\/pdf)$/;

/**
 * 非構造化取込: 画像/PDF をアップロード → Vision で対象オブジェクトの属性を抽出。
 * 抽出するだけ（まだ確定しない）。属性定義(defs)を Vision に渡す＝schema-driven。
 */
async function postRoute(req: Request) {
  // 送られてきたものが multipart でないと formData() は投げる。
  // 兄弟の取込ルートと同じく受け止めて 400 にする（500 だと送った側は
  // 自分の送り方が原因だと分からない）
  const form = await req.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: "file required" }, { status: 400 });
  const file = form.get("file");
  const objectType = String(form.get("object") ?? "");
  if (!(file instanceof File))
    return NextResponse.json({ error: "file required" }, { status: 400 });
  if (!ALLOWED.test(file.type))
    return NextResponse.json(
      { error: "画像(png/jpg/webp/gif)または PDF のみ" },
      { status: 400 },
    );

  const reg = await loadRegistry();
  const def = indexObjects(reg.objects)[objectType];
  if (!def)
    return NextResponse.json({ error: "unknown object" }, { status: 400 });

  const dataBase64 = Buffer.from(await file.arrayBuffer()).toString("base64");
  const extraction = await getVisionExtractor().extract({
    source: { filename: file.name, mediaType: file.type, dataBase64 },
    object: objectType,
    attributes: def.attributes,
  });

  // 抽出値に属性ラベルを添えて返す（UIの確認表示用）
  const labelOf = new Map(def.attributes.map((a) => [a.name, a.label]));
  return NextResponse.json({
    object: objectType,
    objectLabel: def.label,
    fields: extraction.fields.map((f) => ({
      attribute: f.attribute,
      label: labelOf.get(f.attribute) ?? f.attribute,
      value: f.value,
    })),
    note: extraction.note,
  });
}

export const POST = withRoute(postRoute);
