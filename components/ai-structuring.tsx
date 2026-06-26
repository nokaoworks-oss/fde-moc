"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Sparkles, Loader2, Check, User, Bot } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type {
  StructureResponse,
  OntologyDiff,
  ChatTurn,
} from "@/lib/ai/types";

type Turn = { role: "user" | "assistant"; content: string; rationale?: string };

export function AiStructuring() {
  const router = useRouter();
  const [examples, setExamples] = useState<string[]>([]);
  const [memo, setMemo] = useState("");
  const [started, setStarted] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [proposal, setProposal] = useState<
    Extract<StructureResponse, { kind: "proposal" }> | null
  >(null);
  const [selected, setSelected] = useState<boolean[]>([]);
  const [loading, setLoading] = useState(false);
  const [applied, setApplied] = useState<
    { objectType: string; added: string[] }[] | null
  >(null);

  useEffect(() => {
    fetch("/api/ai/examples")
      .then((r) => r.json())
      .then((d) => setExamples(d.examples ?? []));
  }, []);

  async function step(history: Turn[]) {
    setLoading(true);
    try {
      const res = await fetch("/api/ai/structure", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          memo,
          history: history.map(({ role, content }) => ({ role, content }) as ChatTurn),
        }),
      });
      const data: StructureResponse = await res.json();
      if (data.kind === "question") {
        setTurns([
          ...history,
          { role: "assistant", content: data.question, rationale: data.rationale },
        ]);
      } else {
        setTurns(history);
        setProposal(data);
        setSelected(data.diff.addAttributes.map(() => true));
      }
    } finally {
      setLoading(false);
    }
  }

  function submitMemo() {
    if (!memo.trim()) return;
    setStarted(true);
    step([]);
  }

  function answer(text: string) {
    if (!text.trim()) return;
    step([...turns, { role: "user", content: text }]);
  }

  async function confirm() {
    if (!proposal) return;
    const diff: OntologyDiff = {
      addAttributes: proposal.diff.addAttributes.filter((_, i) => selected[i]),
    };
    setLoading(true);
    try {
      const res = await fetch("/api/ai/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ diff }),
      });
      const data = await res.json();
      setApplied(data.applied ?? []);
      router.refresh();
    } finally {
      setLoading(false);
    }
  }

  function restart() {
    setMemo("");
    setStarted(false);
    setTurns([]);
    setProposal(null);
    setApplied(null);
  }

  const awaiting = started && !proposal && turns.at(-1)?.role === "assistant";

  return (
    <div className="max-w-3xl space-y-5">
      {!started && (
        <Card>
          <CardContent className="pt-6 space-y-3">
            <label className="text-sm text-muted-foreground">
              現場の断片メモを入力してください（業務の変化を一言で）
            </label>
            <Textarea
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              rows={3}
              placeholder="例: 個別避難計画で医療的ケアの有無も把握することになった"
            />
            <div className="flex flex-wrap gap-2">
              {examples.map((ex) => (
                <button
                  key={ex}
                  onClick={() => setMemo(ex)}
                  className="text-xs rounded-full border px-3 py-1 text-muted-foreground hover:text-foreground"
                >
                  {ex}
                </button>
              ))}
            </div>
            <Button onClick={submitMemo} disabled={!memo.trim()}>
              <Sparkles className="size-4" /> AIに相談する
            </Button>
          </CardContent>
        </Card>
      )}

      {started && (
        <div className="space-y-3">
          <Bubble role="user" content={memo} />
          {turns.map((t, i) => (
            <Bubble key={i} role={t.role} content={t.content} rationale={t.rationale} />
          ))}

          {loading && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> AIが考えています…
            </div>
          )}

          {awaiting && !loading && <AnswerBox onSend={answer} />}

          {proposal && !applied && (
            <Card className="border-primary/50">
              <CardContent className="pt-6 space-y-4">
                <div className="flex items-center gap-2 text-sm font-medium">
                  <Sparkles className="size-4 text-primary" /> 変更提案（差分）
                </div>
                <p className="text-sm text-muted-foreground">{proposal.summary}</p>
                <div className="space-y-2">
                  {proposal.diff.addAttributes.map((a, i) => (
                    <label
                      key={`${a.objectType}.${a.attribute.name}`}
                      className="flex items-center gap-3 rounded-md border p-3 text-sm cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={selected[i] ?? false}
                        onChange={(e) =>
                          setSelected((s) =>
                            s.map((v, j) => (j === i ? e.target.checked : v)),
                          )
                        }
                      />
                      <Badge variant="secondary" className="text-[10px]">
                        {a.objectType}
                      </Badge>
                      <span className="font-medium">＋ {a.attribute.label}</span>
                      <span className="text-muted-foreground text-xs">
                        {a.attribute.type}
                        {a.attribute.options ? `（${a.attribute.options.join("/")}）` : ""}
                      </span>
                    </label>
                  ))}
                </div>
                <div className="flex gap-2">
                  <Button onClick={confirm} disabled={loading || !selected.some(Boolean)}>
                    {loading ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
                    差分を確定する
                  </Button>
                  <Button variant="ghost" onClick={restart}>
                    やり直す
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          {applied && (
            <Card className="border-primary/50">
              <CardContent className="pt-6 space-y-3">
                <div className="flex items-center gap-2 text-sm font-medium text-primary">
                  <Check className="size-4" /> Ontology に反映しました
                </div>
                <ul className="text-sm text-muted-foreground space-y-1">
                  {applied.map((a) => (
                    <li key={a.objectType}>
                      {a.objectType}: {a.added.join("、") || "（変更なし）"}
                    </li>
                  ))}
                </ul>
                <p className="text-sm">
                  一覧・詳細・
                  <Link href="/dashboard" className="text-primary">
                    ダッシュボード
                  </Link>
                  ・
                  <Link href="/lineage" className="text-primary">
                    系譜
                  </Link>
                  に自動で追従しました。スキーマ駆動なので画面コードの修正は不要です。
                </p>
                <Button variant="ghost" onClick={restart}>
                  もう一度
                </Button>
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}

function Bubble({
  role,
  content,
  rationale,
}: {
  role: "user" | "assistant";
  content: string;
  rationale?: string;
}) {
  const isUser = role === "user";
  return (
    <div className={`flex gap-3 ${isUser ? "flex-row-reverse" : ""}`}>
      <div className="mt-1 shrink-0 rounded-full border p-1.5">
        {isUser ? <User className="size-3.5" /> : <Bot className="size-3.5 text-primary" />}
      </div>
      <div
        className={`rounded-lg border px-3 py-2 text-sm max-w-[85%] ${
          isUser ? "bg-secondary" : "bg-card"
        }`}
      >
        <div>{content}</div>
        {rationale && (
          <div className="text-xs text-muted-foreground mt-1.5 border-t pt-1.5">
            {rationale}
          </div>
        )}
      </div>
    </div>
  );
}

function AnswerBox({ onSend }: { onSend: (text: string) => void }) {
  const [text, setText] = useState("");
  return (
    <div className="flex gap-2">
      <Textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={2}
        placeholder="回答を入力（例: はい、その通りです）"
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            onSend(text);
            setText("");
          }
        }}
      />
      <Button
        onClick={() => {
          onSend(text);
          setText("");
        }}
      >
        送信
      </Button>
    </div>
  );
}
