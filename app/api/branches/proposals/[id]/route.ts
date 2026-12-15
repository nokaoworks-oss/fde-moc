import { NextResponse } from "next/server";
import { z } from "zod";
import { getProposal, setProposalStatus, setBranchStatus } from "@/lib/branches/store";
import { diffAgainstMain, conflictsWithMain, mergeIntoMain } from "@/lib/branches/git";
import { withRoute } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function getRoute(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const proposal = await getProposal(id);
  if (!proposal) return NextResponse.json({ error: "不明な提案です" }, { status: 404 });
  const [{ changes, patch }, conflicts] = await Promise.all([
    diffAgainstMain(proposal.branch),
    conflictsWithMain(proposal.branch),
  ]);
  return NextResponse.json({ proposal, changes, patch, conflicts });
}

const mergeBody = z.object({
  resolutions: z.record(z.string(), z.enum(["main", "branch"])).default({}),
});

async function postRoute(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const parsed = mergeBody.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "invalid input" }, { status: 400 });

  const proposal = await getProposal(id);
  if (!proposal) return NextResponse.json({ error: "不明な提案です" }, { status: 404 });
  if (proposal.status === "merged")
    return NextResponse.json({ error: "この提案はマージ済みです" }, { status: 409 });

  const { changes } = await diffAgainstMain(proposal.branch);
  if (changes.length === 0)
    return NextResponse.json({ error: "変更がありません" }, { status: 409 });

  const conflicts = await conflictsWithMain(proposal.branch);
  const unresolved = conflicts.filter((f) => !parsed.data.resolutions[f]);
  if (unresolved.length)
    return NextResponse.json(
      { error: "衝突の解決が必要です", conflicts: unresolved },
      { status: 409 },
    );

  await mergeIntoMain(
    proposal.branch,
    parsed.data.resolutions,
    `提案「${proposal.title}」をマージ（${proposal.branch} → main）`,
  );
  await setProposalStatus(id, "merged");
  await setBranchStatus(proposal.branch, "inactive");
  return NextResponse.json({ ok: true, merged: changes.length });
}

export const GET = withRoute(getRoute);

export const POST = withRoute(postRoute);
