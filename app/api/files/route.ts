import { NextResponse } from "next/server";
import { withRoute } from "@/lib/api/with-validation";
import { currentUser } from "@/lib/users/context";
import { MAX_FILE_BYTES, saveFile } from "@/lib/ontology/records";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/files（multipart/form-data の file）→ { id, name, size }
 * 業務アプリの「添付ファイル」項目の実体を受ける。1 つずつ、上限 10MB。
 * 記録に結びつけるのは、そのあとの POST /api/objects/record（ここは置くだけ）。
 */
async function postRoute(req: Request) {
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File))
    return NextResponse.json({ error: "file required" }, { status: 400 });
  if (file.size === 0) return NextResponse.json({ error: "空のファイルは添付できません" }, { status: 400 });
  if (file.size > MAX_FILE_BYTES)
    return NextResponse.json(
      { error: `ファイルが大きすぎます（上限 ${MAX_FILE_BYTES / 1024 / 1024}MB）` },
      { status: 413 },
    );
  const ref = await saveFile({
    name: file.name,
    mime: file.type || "application/octet-stream",
    data: new Uint8Array(await file.arrayBuffer()),
    user: await currentUser(),
  });
  return NextResponse.json(ref);
}
export const POST = withRoute(postRoute);
