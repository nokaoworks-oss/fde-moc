"use client";

import { useEffect, useMemo, useState } from "react";
import {
  GitBranch,
  GitFork,
  Plus,
  Loader2,
  Check,
  Trash2,
  X,
  FileDiff,
  AlertTriangle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { switchBranch, useCurrentBranch } from "@/lib/use-branch";

type Branch = {
  name: string;
  createdBy: string;
  createdAt: string;
  status: "active" | "inactive";
  parent: string;
};
type Proposal = {
  id: string;
  branch: string;
  title: string;
  note: string;
  status: "open" | "merged";
  createdBy: string;
  createdAt: string;
};

const fmt = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
};

/**
 * Global Branching: 全アプリ横断のブランチ（作業空間）を管理する。
 * いつ・誰が・どんなブランチを切ったかを一覧し、branch→main の提案(proposal)を作る。
 */
export function BranchingView() {
  const [tab, setTab] = useState<"branches" | "proposals">("branches");
  const [branches, setBranches] = useState<Branch[] | null>(null);
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const current = useCurrentBranch();
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("active");
  const [creatorFilter, setCreatorFilter] = useState("all");
  const [q, setQ] = useState("");
  const [creating, setCreating] = useState(false);
  const [proposalFor, setProposalFor] = useState<Branch | null>(null);
  const [reviewing, setReviewing] = useState<Proposal | null>(null);

  async function load() {
    const [b, p] = await Promise.all([
      (await fetch("/api/branches")).json(),
      (await fetch("/api/branches/proposals")).json(),
    ]);
    setBranches(b.branches ?? []);
    setProposals(p.proposals ?? []);
  }
  useEffect(() => {
    Promise.all([
      fetch("/api/branches").then((r) => r.json()),
      fetch("/api/branches/proposals").then((r) => r.json()),
    ])
      .then(([b, p]) => {
        setBranches(b.branches ?? []);
        setProposals(p.proposals ?? []);
      })
      .catch(() => setBranches([]));
  }, []);

  const creators = useMemo(
    () => [...new Set((branches ?? []).map((b) => b.createdBy))],
    [branches],
  );
  const proposalCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of proposals)
      if (p.status === "open") m.set(p.branch, (m.get(p.branch) ?? 0) + 1);
    return m;
  }, [proposals]);

  const filtered = (branches ?? []).filter((b) => {
    if (statusFilter !== "all" && b.status !== statusFilter) return false;
    if (creatorFilter !== "all" && b.createdBy !== creatorFilter) return false;
    if (q && !b.name.toLowerCase().includes(q.toLowerCase())) return false;
    return true;
  });

  async function toggleStatus(b: Branch) {
    await fetch("/api/branches", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: b.name, status: b.status === "active" ? "inactive" : "active" }),
    });
    await load();
  }

  async function remove(b: Branch) {
    // 削除を先に済ませる（先に切り替えると再読込で DELETE が飛ばない）
    await fetch(`/api/branches?name=${encodeURIComponent(b.name)}`, { method: "DELETE" });
    if (current === b.name) return switchBranch("main");
    await load();
  }

  if (!branches) return <div className="text-sm text-muted-foreground">読込中…</div>;

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-4 border-b">
        <button
          onClick={() => setTab("branches")}
          className={"pb-2 text-sm " + (tab === "branches" ? "border-b-2 border-primary font-medium" : "text-muted-foreground")}
        >
          ブランチ
        </button>
        <button
          onClick={() => setTab("proposals")}
          className={"pb-2 text-sm " + (tab === "proposals" ? "border-b-2 border-primary font-medium" : "text-muted-foreground")}
        >
          提案（{proposals.filter((p) => p.status === "open").length}）
        </button>
      </div>

      {tab === "branches" ? (
        <>
          {/* フィルタ行 */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium mr-2">ブランチ</span>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
              className="h-9 rounded-md border bg-background px-2 text-sm"
            >
              <option value="all">状態: すべて</option>
              <option value="active">状態: アクティブ</option>
              <option value="inactive">状態: 非アクティブ</option>
            </select>
            <select
              value={creatorFilter}
              onChange={(e) => setCreatorFilter(e.target.value)}
              className="h-9 rounded-md border bg-background px-2 text-sm"
            >
              <option value="all">作成者: すべて</option>
              {creators.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="検索…" className="h-9 w-48" />
            <div className="ml-auto">
              <Button size="sm" onClick={() => setCreating(true)}>
                <GitFork className="size-4" /> New
              </Button>
            </div>
          </div>

          {creating && (
            <NewBranchForm
              parent={current}
              onDone={async (name) => {
                setCreating(false);
                await load();
                if (name) switchBranch(name);
              }}
              onCancel={() => setCreating(false)}
            />
          )}

          <div className="rounded-lg border overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-xs">BRANCH NAME</TableHead>
                  <TableHead className="text-xs">ステータス</TableHead>
                  <TableHead className="text-xs">CREATED BY</TableHead>
                  <TableHead className="text-xs">作成日時</TableHead>
                  <TableHead className="text-xs">PROPOSALS</TableHead>
                  <TableHead className="text-xs w-10" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((b) => (
                  <TableRow key={b.name} className={current === b.name ? "bg-accent/40" : ""}>
                    <TableCell className="text-sm">
                      <button onClick={() => switchBranch(b.name)} className="inline-flex items-center gap-2 hover:text-primary">
                        <GitBranch className="size-3.5 text-muted-foreground" />
                        {b.name}
                        {current === b.name && (
                          <Badge variant="secondary" className="text-[10px]">現在</Badge>
                        )}
                      </button>
                    </TableCell>
                    <TableCell>
                      <button onClick={() => toggleStatus(b)} disabled={b.name === "main"}>
                        <Badge
                          variant="secondary"
                          className={"text-[10px] " + (b.status === "active" ? "text-primary" : "text-muted-foreground")}
                        >
                          {b.status === "active" ? "アクティブ" : "非アクティブ"}
                        </Badge>
                      </button>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">{b.createdBy}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{fmt(b.createdAt)}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        {(proposalCount.get(b.name) ?? 0) > 0 && (
                          <Badge variant="secondary" className="text-[10px]">{proposalCount.get(b.name)}</Badge>
                        )}
                        {b.name !== "main" && (
                          <Button size="sm" variant="outline" className="h-7" onClick={() => setProposalFor(b)}>
                            <Plus className="size-3" /> Create proposal…
                          </Button>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      {b.name !== "main" && (
                        <button onClick={() => remove(b)} className="text-muted-foreground hover:text-destructive" aria-label="削除">
                          <Trash2 className="size-3.5" />
                        </button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
                {filtered.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center text-sm text-muted-foreground py-8">
                      条件に合うブランチがありません。
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>

          <p className="text-xs text-muted-foreground">
            ブランチは全アプリ横断の作業空間です。名前をクリックすると、その空間へ切り替わります（右上の切替と連動）。
          </p>
        </>
      ) : (
        <div className="space-y-2">
          {proposals.length === 0 ? (
            <p className="text-sm text-muted-foreground">提案はありません。ブランチ一覧の「Create proposal」から作成できます。</p>
          ) : (
            proposals.map((p) => (
              <Card key={p.id}>
                <CardContent className="py-3 flex items-start gap-3">
                  <Check className={"size-4 mt-0.5 " + (p.status === "merged" ? "text-primary" : "opacity-0")} />
                  <div className="flex-1 min-w-0">
                    <div className={"text-sm " + (p.status === "merged" ? "text-muted-foreground" : "")}>{p.title}</div>
                    {p.note && <p className="text-xs text-muted-foreground mt-0.5">{p.note}</p>}
                  </div>
                  <Badge variant="secondary" className="text-[10px] shrink-0 inline-flex items-center gap-1">
                    <GitBranch className="size-3" />{p.branch} → main
                  </Badge>
                  <span className="text-[10px] text-muted-foreground shrink-0">{p.createdBy}・{fmt(p.createdAt)}</span>
                  {p.status === "merged" ? (
                    <Badge variant="secondary" className="text-[10px] shrink-0 text-primary">マージ済み</Badge>
                  ) : (
                    <Button size="sm" variant="outline" className="h-7 shrink-0" onClick={() => setReviewing(p)}>
                      <FileDiff className="size-3" /> 差分を見る
                    </Button>
                  )}
                </CardContent>
              </Card>
            ))
          )}
        </div>
      )}

      {proposalFor && (
        <ProposalDialog
          branch={proposalFor}
          onDone={async () => {
            setProposalFor(null);
            await load();
            setTab("proposals");
          }}
          onCancel={() => setProposalFor(null)}
        />
      )}

      {reviewing && (
        <ReviewDialog
          proposal={reviewing}
          onMerged={async () => {
            setReviewing(null);
            await load();
          }}
          onClose={() => setReviewing(null)}
        />
      )}
    </div>
  );
}

function NewBranchForm({
  parent,
  onDone,
  onCancel,
}: {
  parent: string;
  onDone: (name?: string) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState("");
  const [by, setBy] = useState("あなた");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    if (!name.trim()) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/branches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), createdBy: by.trim() || "あなた", parent }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "作成に失敗しました");
        return;
      }
      onDone(data.branch.name);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="border-primary/40">
      <CardContent className="pt-6 space-y-3">
        <div className="text-sm font-medium">新しいブランチ（{parent} から分岐）</div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-sm">
            <span className="text-muted-foreground text-xs">ブランチ名</span>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="例: 20260704_分析" />
          </label>
          <label className="grid gap-1 text-sm">
            <span className="text-muted-foreground text-xs">作成者</span>
            <Input value={by} onChange={(e) => setBy(e.target.value)} />
          </label>
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <div className="flex gap-2">
          <Button size="sm" onClick={submit} disabled={busy || !name.trim()}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : <GitFork className="size-4" />}
            作成して切り替え
          </Button>
          <Button size="sm" variant="ghost" onClick={onCancel}>キャンセル</Button>
        </div>
      </CardContent>
    </Card>
  );
}

type DefChange = { status: "added" | "modified" | "deleted"; path: string };
const CHANGE_LABEL: Record<DefChange["status"], string> = {
  added: "追加",
  modified: "変更",
  deleted: "削除",
};
const CHANGE_STYLE: Record<DefChange["status"], string> = {
  added: "text-emerald-700 dark:text-emerald-400",
  modified: "text-amber-700 dark:text-amber-400",
  deleted: "text-destructive",
};

/** unified diff の行を色分けする（+ 追加 / - 削除 / @@ 位置）。 */
function diffLineClass(line: string): string {
  if (line.startsWith("+++") || line.startsWith("---")) return "text-muted-foreground";
  if (line.startsWith("@@")) return "text-primary";
  if (line.startsWith("+")) return "text-emerald-700 dark:text-emerald-400";
  if (line.startsWith("-")) return "text-destructive";
  if (line.startsWith("diff ")) return "text-foreground font-medium";
  return "text-muted-foreground";
}

/**
 * 提案のレビュー: 「何が変わるのか」を見せてからマージする。
 * マージするのは定義だけ。ブランチのデータ（検証用・誤りを含み得る）は持ち込まない。
 */
function ReviewDialog({
  proposal,
  onMerged,
  onClose,
}: {
  proposal: Proposal;
  onMerged: () => void;
  onClose: () => void;
}) {
  const [data, setData] = useState<{
    changes: DefChange[];
    patch: string;
    conflicts: string[];
  } | null>(null);
  const [picks, setPicks] = useState<Record<string, "main" | "branch">>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch(`/api/branches/proposals/${proposal.id}`)
      .then((r) => r.json())
      .then((d) => {
        setData({ changes: d.changes ?? [], patch: d.patch ?? "", conflicts: d.conflicts ?? [] });
        setPicks(Object.fromEntries((d.conflicts ?? []).map((f: string) => [f, "branch"])));
      })
      .catch(() => setError("差分を取得できませんでした"));
  }, [proposal.id]);

  async function merge() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/branches/proposals/${proposal.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resolutions: picks }),
      });
      const body = await res.json();
      if (!res.ok) {
        setError(body.error ?? "マージに失敗しました");
        return;
      }
      onMerged();
    } finally {
      setBusy(false);
    }
  }

  const empty = data !== null && data.changes.length === 0;

  return (
    <div className="fixed inset-0 z-50 bg-black/30 flex items-center justify-center p-4" onClick={onClose}>
      <Card className="w-full max-w-3xl max-h-[85vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
        <CardContent className="pt-6 space-y-3 overflow-auto">
          <div className="flex items-center justify-between">
            <div className="text-sm font-medium inline-flex items-center gap-2">
              <FileDiff className="size-4" />{proposal.title}
              <Badge variant="secondary" className="text-[10px] inline-flex items-center gap-1">
                <GitBranch className="size-3" />{proposal.branch} → main
              </Badge>
            </div>
            <button onClick={onClose} className="text-muted-foreground hover:text-foreground"><X className="size-4" /></button>
          </div>

          {!data ? (
            <p className="text-sm text-muted-foreground">差分を計算中…</p>
          ) : empty ? (
            <p className="text-sm text-muted-foreground">
              定義の変更がありません。このブランチではデータだけを触ったか、変更が既に main に入っています。
            </p>
          ) : (
            <>
              <div className="rounded-md border divide-y">
                {data.changes.map((c) => (
                  <div key={c.path} className="flex items-center gap-2 px-3 py-1.5 text-sm">
                    <span className={"text-[10px] w-8 shrink-0 " + CHANGE_STYLE[c.status]}>
                      {CHANGE_LABEL[c.status]}
                    </span>
                    <span className="font-mono text-xs truncate">{c.path}</span>
                  </div>
                ))}
              </div>

              {data.conflicts.length > 0 && (
                <div className="rounded-md border border-destructive/40 p-3 space-y-2">
                  <div className="text-sm font-medium text-destructive inline-flex items-center gap-1.5">
                    <AlertTriangle className="size-4" />
                    分岐後に main 側でも変わったファイルがあります
                  </div>
                  <p className="text-xs text-muted-foreground">
                    ファイルごとにどちらを採用するか選んでください（JSON の行単位では混ぜません）。
                  </p>
                  {data.conflicts.map((f) => (
                    <div key={f} className="flex items-center gap-2">
                      <span className="font-mono text-xs flex-1 truncate">{f}</span>
                      {(["main", "branch"] as const).map((side) => (
                        <button
                          key={side}
                          onClick={() => setPicks((p) => ({ ...p, [f]: side }))}
                          className={
                            "rounded-md border px-2 py-1 text-xs " +
                            (picks[f] === side ? "border-primary text-primary" : "text-muted-foreground")
                          }
                        >
                          {side === "main" ? "main を採る" : "ブランチを採る"}
                        </button>
                      ))}
                    </div>
                  ))}
                </div>
              )}

              <pre className="rounded-md border bg-muted/30 p-3 text-[11px] leading-relaxed overflow-auto max-h-72">
                {data.patch.split("\n").map((line, i) => (
                  <div key={i} className={diffLineClass(line)}>{line || " "}</div>
                ))}
              </pre>

              <p className="text-xs text-muted-foreground">
                マージされるのは定義だけです。ブランチのデータは持ち込まれません。反映後は main で再ビルドしてください。
              </p>
            </>
          )}

          {error && <p className="text-sm text-destructive">{error}</p>}

          <div className="flex gap-2">
            <Button size="sm" onClick={merge} disabled={busy || !data || empty}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
              main にマージ
            </Button>
            <Button size="sm" variant="ghost" onClick={onClose}>閉じる</Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function ProposalDialog({
  branch,
  onDone,
  onCancel,
}: {
  branch: Branch;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState(`${branch.name} を main に反映`);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!title.trim()) return;
    setBusy(true);
    try {
      await fetch("/api/branches/proposals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ branch: branch.name, title: title.trim(), note: note.trim() }),
      });
      onDone();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/30 flex items-center justify-center p-4" onClick={onCancel}>
      <Card className="w-full max-w-lg" onClick={(e) => e.stopPropagation()}>
        <CardContent className="pt-6 space-y-3">
          <div className="flex items-center justify-between">
            <div className="text-sm font-medium inline-flex items-center gap-2">
              <GitBranch className="size-4" />提案: {branch.name} → main
            </div>
            <button onClick={onCancel} className="text-muted-foreground hover:text-foreground"><X className="size-4" /></button>
          </div>
          <label className="grid gap-1 text-sm">
            <span className="text-muted-foreground text-xs">タイトル</span>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className="grid gap-1 text-sm">
            <span className="text-muted-foreground text-xs">説明（任意）</span>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} className="rounded-md border bg-background px-3 py-2 text-sm" />
          </label>
          <div className="flex gap-2">
            <Button size="sm" onClick={submit} disabled={busy || !title.trim()}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
              提案を作成
            </Button>
            <Button size="sm" variant="ghost" onClick={onCancel}>キャンセル</Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
