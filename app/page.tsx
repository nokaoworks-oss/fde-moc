import Link from "next/link";
import { Upload, Boxes, LayoutDashboard, ShieldCheck, ArrowRight, Check } from "lucide-react";
import { listDatasets } from "@/lib/datasets/store";
import { loadRegistry } from "@/lib/defs/loader";
import { countByType } from "@/lib/ontology/store";
import { isAccessError } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 入口。
 *
 * ここは長いあいだ空白だった。左に 13 個の項目が並んでいるだけで、初めて開いた人が
 * 「どれから触ればいいのか」を知る手がかりが無かった ―― 作れる道具があっても、
 * 入口が無ければ誰も辿り着けない。
 *
 * 案内は **いまの中身から作る**。決め打ちのチュートリアルにすると、実際の状態と
 * ずれていく（できていないものを「完了」と表示するのが一番たちが悪い）。
 */

type Step = {
  n: string;
  title: string;
  lead: string;
  detail: string;
  href: string;
  linkLabel: string;
  icon: typeof Upload;
  done: boolean;
  status: string;
};

export default async function Home() {
  // まっさらな環境（DB も定義も無い）でも案内を出したいので失敗は空に倒す。
  // ただし「入る資格が無い」は空に倒さない ―― 空にすると「まだ何もありません」と
  // 表示され、見せてもらえないことと何も無いことの区別がつかなくなる。
  const orEmpty = <T,>(p: Promise<T>, fallback: T): Promise<T> =>
    p.catch((e) => {
      if (isAccessError(e)) throw e;
      return fallback;
    });

  const [datasets, reg, counts] = await Promise.all([
    orEmpty(listDatasets(), []),
    orEmpty(loadRegistry(), null),
    orEmpty(countByType(), {} as Record<string, number>),
  ]);

  const sources = datasets.filter((d) => d.pipelineId === undefined);
  const objectCount = Object.values(counts).reduce((a, n) => a + n, 0);
  const types = reg?.objects.length ?? 0;
  const apps = reg?.dashboards.length ?? 0;
  const checks = reg?.checks.length ?? 0;

  const steps: Step[] = [
    {
      n: "1",
      title: "データを取り込む",
      lead: "CSV・Excel・画像/PDF・API から、まず「持っている表」を置く。",
      detail:
        "取り込んだ表はそのまま残り、加工は別のデータセットとして作られる。元データを壊さないので、間違えてもやり直せる。",
      href: "/sources",
      linkLabel: "データ取り込みへ",
      icon: Upload,
      done: sources.length > 0,
      status: sources.length > 0 ? `取込元 ${sources.length}件 / 派生 ${datasets.length - sources.length}件` : "まだありません",
    },
    {
      n: "2",
      title: "意味をつける（オントロジー）",
      lead: "表の行を「勘定科目」「受注」のような“もの”にして、互いにつなぐ。",
      detail:
        "ここで型と属性を決めると、画面・帳票・検証はすべてその定義から作られる。属性を足しても表の作り直しは要らない。",
      href: "/ontology",
      linkLabel: "オントロジーへ",
      icon: Boxes,
      done: types > 0,
      status: types > 0 ? `${types}種類 / ${objectCount.toLocaleString()}件` : "まだありません",
    },
    {
      n: "3",
      title: "業務アプリを作る",
      lead: "一覧・集計・グラフ・伝票入力をウィジェットとして並べる。",
      detail:
        "コードは書かない。並べた結果は定義として保存され、元データが変われば自動で追随する。",
      href: "/dashboard",
      linkLabel: "ワークショップへ",
      icon: LayoutDashboard,
      done: apps > 0,
      status: apps > 0 ? `${apps}個のアプリ` : "まだありません",
    },
    {
      n: "4",
      title: "疑う仕組みを持つ",
      lead: "「入っている値が妥当か」を条件として宣言しておく。",
      detail:
        "見つけても自動では直さない。挙げるだけにして、直すかどうかの判断は人に残す ―― システムが辻褄を合わせにいくと、誰もその結果を検証しなくなる。",
      href: "/ci",
      linkLabel: "検証（CI/CD）へ",
      icon: ShieldCheck,
      done: checks > 0,
      status: checks > 0 ? `${checks}本のルール` : "まだありません",
    },
  ];

  const next = steps.find((s) => !s.done);

  return (
    <div className="max-w-4xl space-y-8">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">はじめに</h1>
        <p className="text-sm text-muted-foreground mt-1">
          表を取り込み、意味をつけ、業務アプリにするまでをコードなしで行う仕組みです。
          下の順に進めます。表示している件数はいまの中身そのものです。
        </p>
      </div>

      {next && (
        <div className="rounded-lg border bg-accent/40 px-4 py-3 text-sm">
          <span className="text-muted-foreground">次にやること: </span>
          <Link href={next.href} className="font-medium underline underline-offset-2">
            {next.n}. {next.title}
          </Link>
        </div>
      )}

      <ol className="space-y-3">
        {steps.map((s) => (
          <li key={s.n}>
            <div
              className={
                "rounded-lg border px-4 py-3.5 " +
                (s.done ? "" : "border-primary/40 bg-primary/[0.03]")
              }
            >
              <div className="flex items-start gap-3">
                <div
                  className={
                    "mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-medium " +
                    (s.done
                      ? "bg-primary/10 text-primary"
                      : "border border-primary/40 text-primary")
                  }
                >
                  {s.done ? <Check className="size-4" /> : s.n}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                    <span className="font-medium">{s.title}</span>
                    <span className="text-xs text-muted-foreground tabular-nums">{s.status}</span>
                  </div>
                  <p className="text-sm text-muted-foreground mt-1">{s.lead}</p>
                  <p className="text-xs text-muted-foreground mt-1">{s.detail}</p>
                  <Link
                    href={s.href}
                    className="mt-2 inline-flex items-center gap-1 text-xs text-primary hover:opacity-70"
                  >
                    {s.linkLabel}
                    <ArrowRight className="size-3.5" />
                  </Link>
                </div>
                <s.icon className="size-4 shrink-0 text-muted-foreground" />
              </div>
            </div>
          </li>
        ))}
      </ol>

      <div className="rounded-lg border px-4 py-3.5 space-y-2">
        <div className="text-sm font-medium">知っておくと迷いにくいこと</div>
        <ul className="text-xs text-muted-foreground space-y-1.5">
          <li>
            <span className="text-foreground">作ったものは全部「定義」として残ります。</span>{" "}
            画面で作った型・アプリ・検証ルールはファイルになり、
            <Link href="/repository" className="underline underline-offset-2">
              リポジトリ
            </Link>
            で差分を確認できます。誰が何を変えたかを追えます。
          </li>
          <li>
            <span className="text-foreground">試すときはブランチを切ります。</span>{" "}
            <Link href="/branching" className="underline underline-offset-2">
              ブランチ管理
            </Link>
            で作業空間を分ければ、定義もデータも本番に影響しません。
          </li>
          <li>
            <span className="text-foreground">おかしい値は消さずに挙げます。</span>{" "}
            検証に引っかかった値は自動で直さず「要確認」として出ます。直すかどうかは人が決めます。
          </li>
          <li>
            <span className="text-foreground">変更は履歴に残ります。</span>{" "}
            行の追加・訂正・削除は、いつ誰が何をどう変えたかが記録されます。
          </li>
        </ul>
      </div>
    </div>
  );
}
