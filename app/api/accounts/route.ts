import { NextResponse } from "next/server";
import { z } from "zod";
import { withRoute, withValidation } from "@/lib/api/with-validation";
import { listMembers, putMember, removeMember } from "@/lib/accounts/store";
import { currentRole, requireCapability } from "@/lib/accounts/context";
import { wouldOrphan } from "@/lib/accounts/roles";
import { currentSession, isAuthConfigured } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 作業空間の名簿。
 *
 * **ログインは作れない。** 認証は発行元（Supabase）が持つので、ここでできるのは
 * 「すでにログインできる人に、この作業空間での役割を与える」ことだけ。
 */

async function getRoute() {
  // 自分の役割を見るだけなら誰でも通す（見える範囲を本人が知れないと困る）
  const role = await currentRole();
  const session = await currentSession();
  return NextResponse.json({
    authConfigured: isAuthConfigured(),
    me: session
      ? { userId: session.userId, email: session.email, displayName: session.displayName, role }
      : { userId: "", email: "", displayName: "", role },
    members: role === "admin" ? await listMembers() : [],
  });
}

const putBody = z.object({
  userId: z.string().min(1),
  email: z.string().email().or(z.literal("")).default(""),
  /** 発行元が持っている氏名の写し。本人がログインすれば上書きされる。 */
  displayName: z.string().max(100).default(""),
  role: z.enum(["admin", "member"]),
});

async function putRoute(body: z.infer<typeof putBody>) {
  await requireCapability("admin:members");
  // 最後の管理者を降格させると、誰も管理できない作業空間ができる
  if (body.role === "member" && wouldOrphan(await listMembers(), body.userId)) {
    return NextResponse.json(
      { error: "最後の管理者は一般ユーザーにできません。先に別の管理者を追加してください" },
      { status: 409 },
    );
  }
  return NextResponse.json({ ok: true, member: await putMember(body) });
}

const deleteBody = z.object({ userId: z.string().min(1) });

async function deleteRoute(body: z.infer<typeof deleteBody>) {
  await requireCapability("admin:members");
  if (wouldOrphan(await listMembers(), body.userId)) {
    return NextResponse.json(
      { error: "最後の管理者は外せません。先に別の管理者を追加してください" },
      { status: 409 },
    );
  }
  await removeMember(body.userId);
  return NextResponse.json({ ok: true });
}

export const GET = withRoute(getRoute);
export const PUT = withValidation(putBody, putRoute);
export const DELETE = withValidation(deleteBody, deleteRoute);
