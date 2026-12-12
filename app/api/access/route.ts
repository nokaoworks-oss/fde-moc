import { NextResponse } from "next/server";
import { z } from "zod";
import { withRoute } from "@/lib/api/with-validation";
import { loadRegistry } from "@/lib/defs/loader";
import { condition } from "@/lib/ontology/schema";
import { listMembers } from "@/lib/accounts/store";
import {
  allMemberGroups,
  listGrants,
  listGroups,
  listScopes,
  putGrant,
  putGroup,
  putScope,
  removeGrant,
  removeGroup,
  removeScope,
  setMemberGroups,
} from "@/lib/accounts/access-store";
import {
  dashboardLeaks,
  danglingScopeRefs,
  unassignedObjects,
  GRANTABLE,
  isGrantable,
} from "@/lib/accounts/scope";
import type { Capability } from "@/lib/accounts/capabilities";
import { matchIdpGroups } from "@/lib/accounts/idp";
import { listPublic, publicTenant, publish, unpublish } from "@/lib/publish/store";
import { buildSnapshot } from "@/lib/publish/page";
import { writePublicFile, removePublicFile } from "@/lib/publish/files";
import { publishDirFor } from "@/lib/storage/paths";
import {
  danglingPublications,
  groupRisk,
  isPublishable,
  whyNotPublishable,
} from "@/lib/publish/view";
import { computeDashboard } from "@/lib/dashboard/compute";
import { currentTenant } from "@/lib/tenants/context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 所属・業務・付与の読み書き（管理者だけ。関門は `api-gate.ts`）。
 *
 * 一覧には **取りこぼしの点検結果も併せて返す**。付与の画面は「配ったもの」しか
 * 映さないので、配り忘れ（どの業務にも入っていない型）や、消えた型を指したままの
 * 業務は、見ているだけでは気づけない。
 */

/** 業務アプリ id → そのアプリが読むオブジェクト型。 */
function dashboardObjectMap(
  dashboards: { id: string; tiles: { object: string }[] }[],
): Map<string, string[]> {
  return new Map(dashboards.map((d) => [d.id, [...new Set(d.tiles.map((t) => t.object))]]));
}

/**
 * 公開する前に人に見せるもの。
 *
 * 「どのウィジェットが出るか」と「まとまりが小さくないか」を**実データで**数えて返す。
 * 小さいまとまりを機械で伏せない ―― 死者数のように小さくても公表すべき数はあるし、
 * 逆に 5 件でも特定される場合がある。数を見せて、人に決めさせる。
 *
 * **絞り込みも必ず出す。** 絞り込みの選択肢は実在値の一覧なので、
 * 氏名のような属性に付いていると、選択肢そのものが名簿になる
 * （ウィジェットの区分だけ見せて、ここを見せていなかった）。
 */
async function publishPreview(dashboardId: string) {
  const dash = await computeDashboard(dashboardId, {});
  if (!dash) return null;
  return {
    title: dash.title,
    tiles: dash.tiles.map((t) => ({
      title: t.title || t.objectLabel,
      viz: t.viz,
      object: t.object,
      publishable: isPublishable(t.viz),
      reason: whyNotPublishable(t.viz),
      risk: groupRisk(("data" in t ? t.data : []) ?? []),
    })),
    params: dash.params.map((p) => ({
      label: p.label,
      count: p.options.length,
      // 中身も数件見せる。件数だけだと「43 件」が年度なのか氏名なのか分からない
      sample: p.options.slice(0, 3),
    })),
  };
}

async function getRoute(req: Request) {
  const preview = new URL(req.url).searchParams.get("preview");
  if (preview) {
    const pv = await publishPreview(preview);
    return pv
      ? NextResponse.json(pv)
      : NextResponse.json({ error: "not found" }, { status: 404 });
  }

  const [reg, groups, scopes, grants, members, memberGroups] = await Promise.all([
    loadRegistry(),
    listGroups(),
    listScopes(),
    listGrants(),
    listMembers(),
    allMemberGroups(),
  ]);
  const published = await listPublic();
  // 公開を受け持つ作業空間でなければ、公開しても誰も開けない。黙って効かないより、言う
  const tenant = await currentTenant();
  const objects = reg.objects.map((o) => ({
    type: o.type,
    label: o.label,
    // 行の条件を画面で書くために、属性の名前・表示名・型を渡す
    attributes: o.attributes.map((a) => ({ name: a.name, label: a.label, type: a.type })),
  }));
  const dashboards = reg.dashboards.map((d) => ({ id: d.id, label: d.title }));
  const lineageViews = reg.lineageViews.map((v) => ({ id: v.id, label: v.label, nodes: v.nodeIds.length }));
  return NextResponse.json({
    groups,
    scopes,
    grants,
    members,
    memberGroups,
    objects,
    dashboards,
    lineageViews,
    grantable: GRANTABLE,
    published,
    // 書き出し先。別サーバに配るのはこのフォルダ
    publicDir: publishDirFor(publicTenant()),
    publicEnabled: tenant === publicTenant(),
    // 配ったものだけを映していると気づけないもの
    warnings: {
      dangling: danglingScopeRefs(
        scopes,
        objects.map((o) => o.type),
        dashboards.map((d) => d.id),
        lineageViews.map((v) => v.id),
      ),
      unassigned: unassignedObjects(
        scopes,
        objects.map((o) => o.type),
      ),
      leaks: dashboardLeaks(scopes, dashboardObjectMap(reg.dashboards)),
      stalePublications: danglingPublications(published, dashboards.map((d) => d.id)),
      // IdP から届いているのに、どの所属にも対応していないグループ。
      // 黙って捨てると「SSO を設定したのに所属が付かない」の原因が分からない
      unmappedIdpGroups: matchIdpGroups(
        [...new Set(members.flatMap((m) => m.idpGroups))],
        groups,
      ).unmatched,
    },
  });
}

const subject = z.object({ kind: z.enum(["group", "user"]), id: z.string().min(1) });

const putBody = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("group"),
    id: z.string().min(1),
    label: z.string().min(1),
    /** IdP での呼ばれ方。1 つでも書くと、その所属は IdP が決める。 */
    idpKeys: z.array(z.string()).default([]),
  }),
  z.object({
    kind: z.literal("scope"),
    id: z.string().min(1),
    label: z.string().min(1),
    objects: z.array(z.string().min(1)).default([]),
    dashboards: z.array(z.string().min(1)).default([]),
    lineageViews: z.array(z.string().min(1)).default([]),
    /** 型ごとの「見えてよい行」。書かなければその型は全行。 */
    rows: z.record(z.string(), z.array(condition)).optional(),
  }),
  z.object({
    kind: z.literal("grant"),
    subject,
    capabilities: z.array(z.string()).default([]),
    scopes: z.array(z.string().min(1)).default([]),
  }),
  z.object({
    kind: z.literal("memberGroups"),
    userId: z.string().min(1),
    groupIds: z.array(z.string().min(1)).default([]),
  }),
  z.object({
    kind: z.literal("publish"),
    dashboardId: z.string().min(1),
    note: z.string().default(""),
    /**
     * 画面に出ていた「公開されるウィジェットの数」。食い違ったら止める。
     * 画面を開いたあとに定義が変わって、見たより多くが世に出るのを防ぐ
     * （一斉送信と同じ構え ―― 確認の文言では足りない。数が変わるのは画面の外）。
     */
     seenTiles: z.number().int().min(0),
  }),
]);

async function putRoute(req: Request) {
  const parsed = putBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid input" }, { status: 400 });
  const b = parsed.data;

  if (b.kind === "group") await putGroup({ id: b.id, label: b.label, idpKeys: b.idpKeys });
  else if (b.kind === "scope")
    await putScope({
      id: b.id,
      label: b.label,
      objects: b.objects,
      dashboards: b.dashboards,
      lineageViews: b.lineageViews,
      rows: b.rows,
    });
  else if (b.kind === "memberGroups") await setMemberGroups(b.userId, b.groupIds);
  else if (b.kind === "publish") {
    const pv = await publishPreview(b.dashboardId);
    // 先頭のアプリにすり替わらなくなったので、ここで初めて「無い」が届く
    if (!pv)
      return NextResponse.json(
        { error: `業務アプリ「${b.dashboardId}」は見つかりません。` },
        { status: 404 },
      );
    const now = pv.tiles.filter((t) => t.publishable).length;
    if (now !== b.seenTiles)
      return NextResponse.json(
        {
          error: `公開されるウィジェットの数が、画面に出ていた ${b.seenTiles} 件から ${now} 件に変わりました。もう一度確かめてください。`,
        },
        { status: 409 },
      );
    // **公開する中身は、ここで写しを取って固める。** 公開ページは開くたびに
    // 計算し直さない ―― いま確かめた件数のまま出し続ける。変えるには
    // もう一度ここを通って、そのときの件数を確かめてもらう。
    const snap = await buildSnapshot(b.dashboardId);
    if (!snap)
      return NextResponse.json(
        { error: `業務アプリ「${b.dashboardId}」は見つかりません。` },
        { status: 404 },
      );
    const row = await publish(b.dashboardId, b.note, JSON.stringify(snap));
    // 写しを固めるのと **同じ瞬間に** 静的 HTML も書き出す。別サーバに配る側は
    // このフォルダを配るだけでよく、アプリも DB も要らない
    await writePublicFile(row.key, { ...snap, note: row.note, snapshotAt: row.snapshotAt });
    return NextResponse.json({ ok: true, published: row });
  }
  else {
    // 配れない権限（admin:members）が混じっていたら断る。黙って落とすと、
    // 画面では付いているように見えて効かない ―― どちらか分からないほうが危ない
    const bad = b.capabilities.filter((c) => !isGrantable(c as Capability));
    if (bad.length)
      return NextResponse.json(
        {
          error: `「${bad.join("、")}」は付与では配れません。名簿と権限を変える力は管理者の役割そのものなので、必要な人はアカウント管理で管理者にしてください。`,
        },
        { status: 400 },
      );
    await putGrant({
      subject: b.subject,
      capabilities: b.capabilities as Capability[],
      scopes: b.scopes,
    });
  }
  return NextResponse.json({ ok: true });
}

const deleteBody = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("group"), id: z.string().min(1) }),
  z.object({ kind: z.literal("scope"), id: z.string().min(1) }),
  z.object({ kind: z.literal("grant"), subject }),
  z.object({ kind: z.literal("publish"), dashboardId: z.string().min(1) }),
]);

async function deleteRoute(req: Request) {
  const parsed = deleteBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid input" }, { status: 400 });
  const b = parsed.data;
  if (b.kind === "group") await removeGroup(b.id);
  else if (b.kind === "scope") await removeScope(b.id);
  else if (b.kind === "publish") {
    // 書き出したファイルを先に消す。**残すと、止めたのに静的配信から出続ける。**
    const row = (await listPublic()).find((x) => x.dashboardId === b.dashboardId);
    if (row) await removePublicFile(row.key);
    await unpublish(b.dashboardId);
  }
  else await removeGrant(b.subject);
  return NextResponse.json({ ok: true });
}

export const GET = withRoute(getRoute);
export const PUT = withRoute(putRoute);
export const DELETE = withRoute(deleteRoute);
