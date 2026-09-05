import { NextResponse } from "next/server";
import { z } from "zod";
import {
  listBranches,
  createBranch,
  setBranchStatus,
  deleteBranch,
} from "@/lib/branches/store";
import { withValidation, withRoute } from "@/lib/api/with-validation";
import { isValidBranchName } from "@/lib/branches/context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** ブランチ一覧 */
async function getRoute() {
  return NextResponse.json({ branches: await listBranches() });
}

const postBody = z.object({
  // ブランチ名はファイル名にも git ref にもなる。妥当性の定義は一箇所（context）に置く。
  name: z.string().refine(isValidBranchName, "英数・かな漢字・_.- が使えます"),
  createdBy: z.string().optional(),
  parent: z.string().optional(),
});

/** ブランチ作成 */
export const POST = withValidation(postBody, async (data) => {
  try {
    const branch = await createBranch({
      name: data.name,
      createdBy: data.createdBy ?? "あなた",
      parent: data.parent,
    });
    return NextResponse.json({ ok: true, branch });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "作成に失敗しました" },
      { status: 409 },
    );
  }
});

const patchBody = z.object({
  name: z.string().min(1),
  status: z.enum(["active", "inactive"]),
});

/** アクティブ/非アクティブ切替 */
export const PATCH = withValidation(patchBody, async (data) => {
  const ok = await setBranchStatus(data.name, data.status);
  return NextResponse.json({ ok });
});

/** ブランチ削除（?name=） */
async function deleteRoute(req: Request) {
  const name = new URL(req.url).searchParams.get("name");
  if (!name) return NextResponse.json({ error: "name required" }, { status: 400 });
  const ok = await deleteBranch(name);
  return NextResponse.json({ ok }, { status: ok ? 200 : 400 });
}

export const GET = withRoute(getRoute);

export const DELETE = withRoute(deleteRoute);
