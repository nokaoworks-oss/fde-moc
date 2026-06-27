import { NextResponse } from "next/server";
import { saveSampleFile, inspectFile } from "@/lib/ingest";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** ファイルアップロード: data/samples に保存し、列・シートを返す。 */
export async function POST(req: Request) {
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "file required" }, { status: 400 });
  }
  if (!/\.(csv|xlsx|xls)$/i.test(file.name)) {
    return NextResponse.json({ error: "csv/xlsx のみ" }, { status: 400 });
  }
  saveSampleFile(file.name, Buffer.from(await file.arrayBuffer()));
  const ins = inspectFile(file.name);
  return NextResponse.json({
    ok: true,
    file: file.name,
    columns: ins.columns,
    sheets: ins.sheets,
  });
}
