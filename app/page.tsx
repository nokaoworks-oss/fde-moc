import Link from "next/link";
import { loadRegistry } from "@/lib/defs/loader";
import { countByType } from "@/lib/ontology/store";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ACTS = [
  {
    n: "幕1",
    t: "平時運用",
    d: "避難行動要支援者名簿（平時の法定業務）を日常運用。散在するExcel/CSVがOntologyの再利用オブジェクトになる。",
  },
  {
    n: "幕2",
    t: "変化に追従（逆順の主役）",
    d: "現場の断片メモ → AIが多段問答で言語化を支援 → 確定でOntologyに属性追加 → 画面・集計が自動追従。",
  },
  {
    n: "幕3",
    t: "有事に活きる",
    d: "同じデータ・同じ仕組みが罹災証明→支援金へ連携。被害程度が支援金額に連鎖し、第2次調査も同じ流れで吸収。",
  },
];

export default async function Home() {
  const reg = await loadRegistry();
  const counts = await countByType();
  const total = Object.values(counts).reduce((s, n) => s + n, 0);

  return (
    <div className="max-w-5xl space-y-8">
      <section>
        <h1 className="text-2xl font-semibold tracking-tight">
          防災業務 Ontology デモ
        </h1>
        <p className="text-muted-foreground mt-2 leading-relaxed">
          宣言的定義（Git管理）× Ontology × AI構造化。
          「平時に使い慣れたシステムが、業務の変化に追従し、有事にそのまま活きる」を一本の筋で示します。
        </p>
        {total === 0 && (
          <p className="mt-3 text-sm text-primary">
            右上の「取込を実行」を押すと、サンプルデータが取り込まれ Ontology が構築されます。
          </p>
        )}
      </section>

      <section className="grid gap-4 md:grid-cols-3">
        {ACTS.map((a) => (
          <Card key={a.n}>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">
                <span className="text-primary mr-2">{a.n}</span>
                {a.t}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground leading-relaxed">
              {a.d}
            </CardContent>
          </Card>
        ))}
      </section>

      <section>
        <h2 className="text-sm font-medium text-muted-foreground mb-3">
          オブジェクト概況（取込件数）
        </h2>
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {reg.objects.map((o) => (
            <Link key={o.type} href={`/ontology?type=${o.type}`}>
              <Card className="hover:border-primary/60 transition-colors">
                <CardContent className="py-4">
                  <div className="text-xs text-muted-foreground">{o.label}</div>
                  <div className="text-2xl font-semibold mt-1 tabular-nums">
                    {counts[o.type] ?? 0}
                  </div>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
