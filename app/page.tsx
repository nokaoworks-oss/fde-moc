import Link from "next/link";
import {
  Database,
  Plug,
  Table2,
  Workflow,
  Network,
  Compass,
  BarChart3,
  Share2,
  Cloud,
  Route,
  UserCog,
  KeyRound,
  GitFork,
  CheckCircle2,
  CircleDot,
  FolderTree,
  Lock,
  Archive,
  type LucideIcon,
} from "lucide-react";
import { LinkPending } from "@/components/link-pending";
import { currentTenant } from "@/lib/tenants/context";
import { currentAccess } from "@/lib/accounts/context";
import { SCREENS, type Capability } from "@/lib/accounts/capabilities";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 入口。**全体像の図だけ**を置く。説明文は置かない ――
 * 図で分かるものに文章を添えると、図のほうが読まれなくなる。
 *
 * 向きは左→右（エディタ/グラフ系の規約どおり）。
 * 中央のオントロジーだけ色で持ち上げるのは、**そこが参照権限の境界だから**。
 *
 * まだ画面が無い項目はリンクにしない。リンクに見えて何も起きないと、
 * 「壊れている」と「まだ無い」の区別がつかなくなる。
 */

type Card = { icon: LucideIcon; label: string; note: string; href?: string };

type Stage = {
  title: string;
  en: string;
  lead: string;
  cards: Card[];
  keystone?: boolean;
};

const STAGES: Stage[] = [
  {
    title: "集める",
    en: "COLLECT",
    lead: "データの取り込み",
    cards: [
      { icon: Database, label: "データ取り込み", note: "CSV・Excel・PDF", href: "/sources" },
      { icon: Plug, label: "外部データ接続", note: "外部API・ファイル連携", href: "/connections" },
    ],
  },
  {
    title: "整える",
    en: "PREPARE",
    lead: "加工・パイプライン",
    cards: [
      { icon: Table2, label: "データセット", note: "表の管理", href: "/datasets" },
      { icon: Workflow, label: "パイプライン", note: "ノーコード加工", href: "/pipelines" },
    ],
  },
  {
    title: "オントロジー",
    en: "ONTOLOGY",
    lead: "データの構造化・関係定義",
    keystone: true,
    cards: [
      { icon: Network, label: "オントロジー", note: "型・属性・関係の定義", href: "/ontology" },
    ],
  },
  {
    title: "使う",
    en: "USE",
    lead: "分析・ダッシュボード",
    cards: [
      { icon: Compass, label: "分析ボード", note: "探索・深掘り", href: "/analysis" },
      { icon: BarChart3, label: "ダッシュボード", note: "業務アプリ・帳票", href: "/dashboard" },
    ],
  },
  {
    title: "提供する",
    en: "DELIVER",
    lead: "データの共有・外部提供",
    cards: [
      // 書き出しは、出すものを見ている画面の中にある（オントロジー・分析ボード・ダッシュボード）。
      // 出す口を 1 枚の画面に集めると、対象をもう一度選び直させることになる
      { icon: Share2, label: "ファイル書き出し", note: "CSV・Excel・Markdown", href: "/ontology" },
      { icon: Cloud, label: "API・外部提供", note: "接続で送る（API・フォルダ）", href: "/connections" },
    ],
  },
];

const FOUNDATION: Card[] = [
  { icon: UserCog, label: "アカウント管理", note: "ユーザー・役割", href: "/accounts" },
  { icon: KeyRound, label: "アクセス管理", note: "権限・アクセス制御", href: "/access" },
  { icon: GitFork, label: "ブランチ管理", note: "本番と分離", href: "/branching" },
  { icon: CheckCircle2, label: "CI / CD", note: "テスト・ビルド・自動検証", href: "/ci" },
  { icon: CircleDot, label: "issue管理", note: "課題管理", href: "/issues" },
  { icon: FolderTree, label: "リポジトリ", note: "定義管理", href: "/repository" },
  { icon: Archive, label: "バックアップ", note: "復元・保存", href: "/backups" },
];

function FeatureCard({
  card,
  keystone,
  caps,
}: {
  card: Card;
  keystone?: boolean;
  caps: readonly Capability[];
}) {
  const Icon = card.icon;
  const inner = keystone ? (
    // 柱は 1 枚しかないので、列の高さいっぱいに見せる
    <>
      <Icon className="size-7 text-primary" />
      <span className="min-w-0 text-center">
        <span className="block break-keep [overflow-wrap:anywhere] text-xs font-bold leading-snug @2xl:text-sm">
          {card.label}
        </span>
        <span className="block text-[11px] leading-snug text-muted-foreground">{card.note}</span>
      </span>
    </>
  ) : (
    <>
      <Icon className="hidden size-4 shrink-0 text-primary/70 @2xl:block" />
      <span className="min-w-0">
        {/* 切り詰めず折り返す。狭いときに見出しが「外部データ…」になると何の画面か分からない */}
        <span className="block break-keep [overflow-wrap:anywhere] text-xs font-semibold leading-snug">
          {card.label}
        </span>
        <span className="block truncate text-[10px] leading-snug text-muted-foreground">
          {card.note}
        </span>
      </span>
    </>
  );
  const base = keystone
    ? "flex h-full min-h-20 flex-col items-center justify-center gap-1.5 rounded-md border border-primary/40 bg-card px-1.5 py-3 @2xl:px-2.5"
    : "flex items-center gap-1.5 rounded-md border bg-card px-2 py-1.5";
  // 画面がまだ無いものはリンクにしない。
  // **配られていない画面も同じ扱い**にする ―― 押したら断られるリンクを出すと、
  // 「壊れている」と「配られていない」の区別がつかない（図からは消さない。
  // 消すと全体像の図が人によって違う形になり、図として使えなくなる）
  const screen = card.href ? SCREENS.find((x) => x.href === card.href) : undefined;
  const locked = screen !== undefined && !caps.includes(screen.cap);
  if (!card.href || locked) {
    return (
      <div className={`${base} opacity-70`} title={locked ? "配られていません" : undefined}>
        {inner}
        {locked && <Lock className="ml-auto size-3 shrink-0 text-muted-foreground" />}
      </div>
    );
  }
  return (
    <Link href={card.href} className={`${base} transition-colors hover:border-primary/50 hover:bg-accent`}>
      {inner}
      <LinkPending className="ml-auto" />
    </Link>
  );
}

/** 工程の見出し。右向きの矢羽根にして、流れの向きを形で示す。 */
function StageHeader({ stage }: { stage: Stage }) {
  return (
    <div
      className={`stage-chevron relative rounded-md px-2.5 py-2 @2xl:rounded-none @2xl:pr-6 ${
        stage.keystone ? "bg-primary/15 text-foreground" : "bg-muted"
      }`}
    >
      <div className="@2xl:pl-1.5">
        <div className="flex flex-wrap items-baseline gap-1.5">
          {/* 日本語は途中で折れると読めない（「オントロジ／ー」）ので、語の途中で折らない */}
          <span
            className={`break-keep [overflow-wrap:anywhere] text-sm font-bold ${stage.keystone ? "text-primary" : ""}`}
          >
            {stage.title}
          </span>
          {/* 英字は飾り。狭いときは落として、見出しと説明に幅を回す */}
          <span className="hidden text-[10px] font-medium tracking-wider text-muted-foreground @2xl:inline">
            ({stage.en})
          </span>
        </div>
        <p className="break-keep [overflow-wrap:anywhere] text-[11px] leading-snug text-muted-foreground">
          {stage.lead}
        </p>
      </div>
    </div>
  );
}

export default async function Home() {
  // 入れない人をここで落とす（表示する中身が無くても、関門は外さない）。
  await currentTenant();
  const caps = (await currentAccess()).capabilities;

  return (
    <div className="mx-auto max-w-[1400px] space-y-3 py-1">
      {/* 本線: 5 工程 */}
      <div className="grid gap-x-1.5 gap-y-3 @lg:grid-cols-5">
        {STAGES.map((stage) => (
          <section
            key={stage.en}
            className={`flex flex-col gap-2 rounded-lg ${
              stage.keystone ? "border-2 border-primary/40 bg-primary/5 p-1 @2xl:p-2" : "p-0.5"
            }`}
          >
            <StageHeader stage={stage} />
            <div
              className={`flex flex-1 flex-col gap-1.5 px-1 pb-1 ${
                stage.keystone ? "" : "justify-end"
              }`}
            >
              {stage.cards.map((c) => (
                <FeatureCard key={c.label} card={c} keystone={stage.keystone} caps={caps} />
              ))}
            </div>
          </section>
        ))}
      </div>

      {/* 全工程にかかる追跡 */}
      <LineageBand caps={caps} />

      {/* 土台 */}
      <section className="space-y-2 rounded-lg border bg-muted/30 p-3">
        <div className="flex flex-wrap items-baseline gap-1.5">
          <span className="text-sm font-bold">支える</span>
          <span className="text-[10px] font-medium tracking-wider text-muted-foreground">
            (FOUNDATION)
          </span>
        </div>
        <div className="grid grid-cols-2 gap-1.5 @md:grid-cols-4 @3xl:grid-cols-7">
          {FOUNDATION.map((c) => (
            <FeatureCard key={c.label} card={c} caps={caps} />
          ))}
        </div>
      </section>
    </div>
  );
}

/** データ来歴の帯。配られていなければリンクにしない（カードと同じ扱い）。 */
function LineageBand({ caps }: { caps: readonly Capability[] }) {
  const screen = SCREENS.find((x) => x.href === "/lineage");
  const locked = screen !== undefined && !caps.includes(screen.cap);
  const inner = (
    <>
      <Route className="size-4 text-primary" />
      <span className="text-sm font-bold">データ来歴</span>
      <span className="text-[10px] font-medium tracking-wider text-muted-foreground">
        (DATA LINEAGE)
      </span>
      <span className="hidden text-[11px] text-muted-foreground sm:inline">
        どこから来た値か、全工程で辿る
      </span>
      {locked && <Lock className="size-3 text-muted-foreground" />}
    </>
  );
  const base =
    "flex items-center justify-center gap-2.5 rounded-lg border border-primary/30 bg-primary/5 px-4 py-2.5";
  if (locked)
    return (
      <div className={`${base} opacity-70`} title="配られていません">
        {inner}
      </div>
    );
  return (
    <Link href="/lineage" className={`${base} transition-colors hover:bg-primary/10`}>
      {inner}
    </Link>
  );
}
