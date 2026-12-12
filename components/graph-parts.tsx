"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, ExternalLink, type LucideIcon } from "lucide-react";
import type { Node } from "@xyflow/react";

/* ---------- 位置の永続化 ---------- */

export function loadPos(key: string): Record<string, { x: number; y: number }> {
  if (typeof window === "undefined") return {};
  try {
    return JSON.parse(localStorage.getItem(key) || "{}");
  } catch {
    return {};
  }
}

export function savePos(key: string, nodes: Node[]) {
  const map = Object.fromEntries(nodes.map((n) => [n.id, n.position]));
  localStorage.setItem(key, JSON.stringify(map));
}

/* ---------- ノード色定義 ---------- */

export type GraphNodeKind =
  | "dataset"
  | "derived"
  | "pipeline"
  | "object"
  | "dashboard"
  | "app";

export const KIND_COLORS: Record<
  GraphNodeKind,
  { bg: string; border: string; label: string }
> = {
  // 色はブランドのグラデーション（スカイ → ペリウィンクル → ブラッシュ）の中から取る。
  // 取り込み→生成 は同じスカイの濃淡にして「出どころが同じ」ことを色でも示す。
  dataset: { bg: "#c3dcf7", border: "#8fc6ee", label: "取り込みデータセット" },
  derived: { bg: "#dfe9f8", border: "#aec7e4", label: "パイプライン生成データセット" },
  pipeline: { bg: "#d4cdee", border: "#b7b1e2", label: "パイプライン" },
  object: { bg: "#f9d4e3", border: "#f7bed3", label: "オントロジー" },
  dashboard: { bg: "#ecd7ee", border: "#cfa9d6", label: "ダッシュボード" },
  app: { bg: "#ecd7ee", border: "#cfa9d6", label: "業務アプリ部品" },
};

export function nodeStyle(
  kind: GraphNodeKind,
  opts?: { active?: boolean; width?: number },
): React.CSSProperties {
  const c = KIND_COLORS[kind];
  return {
    background: c.bg,
    color: "var(--foreground)",
    border: `${opts?.active ? "2" : "1"}px solid ${opts?.active ? "var(--primary)" : c.border}`,
    borderRadius: 8,
    fontSize: 11,
    padding: "6px 10px",
    width: opts?.width ?? 160,
  };
}

/* ---------- 自動レイアウト ---------- */

export type LayoutNode = { id: string; depth: number };
export type LayoutEdge = { from: string; to: string };

/**
 * つながりから各ノードの深さ（左から何列目か）を求める。
 *
 * 入ってくる辺が無いノードが 0 列目。あとは「親の最大 + 1」。
 * `layoutNodes` は深さを受け取る側なので、深さを持たないグラフ
 * （パイプラインの定義など）はこれを通してから渡す。
 *
 * 循環があっても止まらないようにしている ―― パイプラインは本来 DAG だが、
 * 壊れた定義で画面が真っ白になるより、不格好でも描けたほうが直せる。
 */
export function depthsOf(
  ids: string[],
  edges: LayoutEdge[],
): Record<string, number> {
  const parents = new Map<string, string[]>();
  for (const e of edges) parents.set(e.to, [...(parents.get(e.to) ?? []), e.from]);

  const depth: Record<string, number> = {};
  const visiting = new Set<string>();
  const walk = (id: string): number => {
    if (depth[id] !== undefined) return depth[id];
    if (visiting.has(id)) return 0; // 循環。ここで打ち切る
    visiting.add(id);
    const ps = (parents.get(id) ?? []).filter((p) => ids.includes(p));
    const d = ps.length === 0 ? 0 : Math.max(...ps.map(walk)) + 1;
    visiting.delete(id);
    depth[id] = d;
    return d;
  };
  for (const id of ids) walk(id);
  return depth;
}

/** ReactFlow の既定の曲線（bezier）の曲がり具合。制御点を水平に伸ばす割合。 */
const CURVATURE = 0.25;

/**
 * 線が、ある列の横幅のところで通る高さの幅（＝通り道）。
 *
 * 線は端から端へ直接引かれる（途中の列には寄らない）。だから「間の列に
 * 場所を空ける」だけでは足りない ―― **線が実際に通るところ**を求めて、
 * そこへノードを置かないようにする。
 * 既定の曲線は、両端から水平に伸びる制御点を持つ 3 次ベジエ。式を解かずに
 * 刻んで調べる ―― 本数も刻み数も小さいので、これで足りる。
 */
function curveBand(
  from: { x: number; y: number },
  to: { x: number; y: number },
  xFrom: number,
  xTo: number,
  nodeW: number,
  nodeH: number,
): [number, number] | null {
  const p0 = { x: from.x + nodeW, y: from.y + nodeH / 2 }; // 右端の中央から出る
  const p3 = { x: to.x, y: to.y + nodeH / 2 }; // 左端の中央へ入る
  const c = Math.abs(p3.x - p0.x) * CURVATURE;
  const at = (t: number, a: number, b: number, cc: number, d: number) => {
    const u = 1 - t;
    return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * cc + t * t * t * d;
  };
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i <= 2000; i++) {
    const t = i / 2000;
    const x = at(t, p0.x, p0.x + c, p3.x - c, p3.x);
    if (x < xFrom || x > xTo) continue;
    const y = at(t, p0.y, p0.y, p3.y, p3.y);
    lo = Math.min(lo, y);
    hi = Math.max(hi, y);
  }
  return lo === Infinity ? null : [lo, hi];
}

/**
 * 深さ（列）と、つながりの重心で並べる。**最初に描くときに重ならないこと**を
 * 受け持つ ―― ノード同士が重ならないのはもちろん、列を飛び越える線が
 * 途中の列のノードを突っ切らないようにする。
 *
 * 重なりは人には見えない ―― 線がノードを横切っていても、ただ線が引いて
 * あるようにしか見えず、つながりを読み違えたことに気づけない。
 *
 * 人があとから重なる場所へ動かすのは構わない（本人が動かしたと分かる）ので、
 * ここは最初の 1 回だけの話。
 *
 * 通り道は両端の位置が決まらないと求まらず、ノードを避けると両端も動く。
 * そこで数回だけ繰り返し、動かなくなったら止める。
 */
export function layoutNodes(
  nodes: LayoutNode[],
  edges: LayoutEdge[],
  opts?: {
    colGap?: number;
    rowGap?: number;
    originX?: number;
    originY?: number;
    nodeWidth?: number;
    nodeHeight?: number;
  },
): Record<string, { x: number; y: number }> {
  const colGap = opts?.colGap ?? 220;
  const rowGap = opts?.rowGap ?? 80;
  const originX = opts?.originX ?? 10;
  const originY = opts?.originY ?? 10;
  const nodeW = opts?.nodeWidth ?? 160;
  const nodeH = opts?.nodeHeight ?? Math.min(rowGap / 2, 48);

  const incoming = new Map<string, string[]>();
  for (const e of edges) {
    const list = incoming.get(e.to) ?? [];
    list.push(e.from);
    incoming.set(e.to, list);
  }

  const cols = new Map<number, LayoutNode[]>();
  for (const n of nodes) {
    const list = cols.get(n.depth) ?? [];
    list.push(n);
    cols.set(n.depth, list);
  }
  const depths = [...cols.keys()].sort((a, b) => a - b);
  const depthOf = new Map(nodes.map((n) => [n.id, n.depth]));

  const xOf = (depth: number) => depth * colGap + originX;

  /** 列を飛び越える線だけが通り道を作る（隣どうしは間に列が無い）。 */
  const longEdges = edges.filter((e) => {
    const a = depthOf.get(e.from);
    const b = depthOf.get(e.to);
    return a !== undefined && b !== undefined && b - a > 1;
  });

  /** 1 周ぶんの配置。`bands` はその列で避ける高さの範囲。 */
  const placeAll = (
    bands: Map<number, [number, number][]>,
  ): Record<string, { x: number; y: number }> => {
    const pos: Record<string, { x: number; y: number }> = {};
    for (const dep of depths) {
      const col = cols.get(dep)!;
      const scored = col.map((n) => {
        const srcs = (incoming.get(n.id) ?? []).map((id) => pos[id]).filter(Boolean);
        const avgY =
          srcs.length > 0 ? srcs.reduce((s, p) => s + p.y, 0) / srcs.length : null;
        return { node: n, avgY };
      });
      const withY = scored.filter((s) => s.avgY !== null).sort((a, b) => a.avgY! - b.avgY!);
      const sorted = [...withY, ...scored.filter((s) => s.avgY === null)];

      const avoid = (bands.get(dep) ?? []).slice().sort((a, b) => a[0] - b[0]);
      let nextY = originY;
      for (const { node: n, avgY } of sorted) {
        let y = avgY !== null ? Math.max(avgY, nextY) : nextY;
        // 通り道にかかるなら、その下へ退ける（かかり続ける間くり返す）
        for (let guard = 0; guard < avoid.length + 1; guard++) {
          const hit = avoid.find(([lo, hi]) => y < hi && lo < y + nodeH);
          if (!hit) break;
          y = hit[1] + rowGap - nodeH;
        }
        pos[n.id] = { x: xOf(n.depth), y };
        nextY = y + rowGap;
      }
    }
    return pos;
  };

  let pos = placeAll(new Map());
  if (longEdges.length === 0) return pos;

  /**
   * 通り道を空ける。
   *
   * ここでは重心で並べ直さない ―― 並べ直すたびに重心が動くと、避けたぶんが
   * また別の列を押して、いつまでも落ち着かない（実際に振れた）。
   * **順番を保ったまま下へ退ける**だけにする。高さは増える一方なので必ず止まる。
   */
  const push = (bands: Map<number, [number, number][]>) => {
    const moved: Record<string, { x: number; y: number }> = {};
    for (const dep of depths) {
      const col = cols.get(dep)!.slice().sort((a, b) => pos[a.id].y - pos[b.id].y);
      const avoid = (bands.get(dep) ?? []).slice().sort((a, b) => a[0] - b[0]);
      let nextY = originY;
      for (const n of col) {
        let y = Math.max(pos[n.id].y, nextY);
        for (let guard = 0; guard <= avoid.length; guard++) {
          const hit = avoid.find(([lo, hi]) => y < hi && lo < y + nodeH);
          if (!hit) break;
          y = hit[1] + (rowGap - nodeH); // 通り道の下へ、1 行ぶん空けて
        }
        moved[n.id] = { x: xOf(n.depth), y };
        nextY = y + rowGap;
      }
    }
    return moved;
  };

  /*
   * 退けると線の端も動くので、通り道も動く。追いかけ続けると落ち着かないうえに
   * 図がどんどん縦に伸びるので、**2 周で切り上げる**。
   * 乱数で作った 60 本の DAG で測った（1 ノード 160×40、既定の間隔）:
   *   0 周 線がノードを通る図 55/60・のべ 263 本・最大の高さ  490px
   *   1 周                   29/60・    112 本・           664px
   *   2 周                   22/60・     83 本・           713px  ← ここ
   *   3 周                   20/60・     68 本・           850px
   *  12 周                   11/60・     31 本・          1837px（縦に伸びすぎ）
   * ノード同士の重なりはどの周でも 0 ―― あちらは常に守られる。
   */
  for (let round = 0; round < 2; round++) {
    const bands = new Map<number, [number, number][]>();
    for (const e of longEdges) {
      const a = depthOf.get(e.from)!;
      const b = depthOf.get(e.to)!;
      for (let d = a + 1; d < b; d++) {
        const band = curveBand(pos[e.from], pos[e.to], xOf(d), xOf(d) + nodeW, nodeW, nodeH);
        if (band) bands.set(d, [...(bands.get(d) ?? []), band]);
      }
    }
    const next = push(bands);
    const same = Object.keys(next).every((id) => next[id].y === pos[id].y);
    pos = next;
    if (same) break;
  }
  return pos;
}


/* ---------- 右クリックメニュー ---------- */

export type CtxMenuState<K extends string = string> = {
  x: number;
  y: number;
  nodeId: string;
  kind: K;
  label: string;
} | null;

export function useGraphContextMenu<K extends string>() {
  const router = useRouter();
  const [ctx, setCtx] = useState<CtxMenuState<K>>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const onNodeContextMenu = useCallback(
    (event: React.MouseEvent, node: Node) => {
      event.preventDefault();
      const kind = (node.data as { kind: K }).kind;
      const label = (node.data as { label: string }).label;
      setCtx({ x: event.clientX, y: event.clientY, nodeId: node.id, kind, label });
    },
    [],
  );

  const onPaneClick = useCallback(() => setCtx(null), []);

  useEffect(() => {
    if (!ctx) return;
    const close = (e: MouseEvent) => {
      if (menuRef.current?.contains(e.target as globalThis.Node)) return;
      setCtx(null);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [ctx]);

  const go = useCallback(
    (href: string) => {
      setCtx(null);
      router.push(href);
    },
    [router],
  );

  return { ctx, setCtx, menuRef, onNodeContextMenu, onPaneClick, go };
}

/* ---------- メニュー項目 ---------- */

export function ContextMenuItem({
  icon: Icon,
  label,
  onClick,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="flex w-full items-center gap-2 px-3 py-1.5 text-sm hover:bg-accent text-left"
    >
      <Icon className="size-3.5 text-muted-foreground" />
      {label}
    </button>
  );
}

export function ContextMenuLink({
  label,
  onClick,
}: {
  label: string;
  onClick: () => void;
}) {
  return <ContextMenuItem icon={ExternalLink} label={label} onClick={onClick} />;
}

/* ---------- 凡例 ---------- */

/**
 * グラフの凡例。Foundry に合わせて **色・説明・件数** を並べ、2 列に折り返す。
 * 件数があると「赤が 6 件ある」が一目で分かる（数えなくて済む）。
 */
export function GraphLegend({
  kinds,
  labels,
  counts,
  className,
}: {
  kinds: readonly GraphNodeKind[];
  labels?: Partial<Record<GraphNodeKind, string>>;
  counts?: Partial<Record<GraphNodeKind, number>>;
  className?: string;
}) {
  return (
    <div
      className={
        "absolute top-2 right-2 z-10 rounded-md border bg-card/95 backdrop-blur px-2.5 py-1.5 shadow-sm " +
        (className ?? "")
      }
    >
      <div className="grid grid-cols-2 gap-x-3 gap-y-1">
        {kinds.map((k) => (
          <div key={k} className="flex items-center gap-1.5 text-[11px] whitespace-nowrap">
            <span
              className="inline-block size-3 rounded-sm border shrink-0"
              style={{
                background: KIND_COLORS[k].bg,
                borderColor: KIND_COLORS[k].border,
              }}
            />
            <span className="text-muted-foreground">{labels?.[k] ?? KIND_COLORS[k].label}</span>
            {counts?.[k] !== undefined && (
              <span className="text-muted-foreground/70">({counts[k]})</span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/* ---------- Foundry 風の道具箱 ---------- */

export type ToolButton = {
  icon: LucideIcon;
  label: string;
  onClick?: () => void;
  disabled?: boolean;
  active?: boolean;
  title?: string;
};

/**
 * グラフ画面の道具箱。Foundry の graph tools に合わせて
 * 「アイコンの下に小さな文字」を置き、まとまりごとに縦線で区切る。
 *
 * 画面ごとに並べ直すと見た目がずれるので、3 画面ともこれを使う。
 */
/**
 * 道具箱のボタンの見た目。
 * ポップオーバーの引き金など GraphToolbar の外に置くボタンも、同じ形にするため外に出す。
 */
export const TOOL_BTN =
  "flex flex-col items-center justify-center gap-1 px-2.5 py-1 rounded transition-colors hover:bg-accent/70 text-foreground disabled:opacity-40 disabled:cursor-not-allowed";

export const TOOL_BTN_LABEL = "text-[10px] leading-none text-muted-foreground whitespace-nowrap";

export function GraphToolbar({
  groups,
  right,
}: {
  groups: ToolButton[][];
  right?: React.ReactNode;
}) {
  return (
    <div className="flex items-stretch gap-1 rounded-md border bg-muted/40 px-2 py-1">
      {groups.map((g, gi) => (
        <Fragment key={gi}>
          {gi > 0 && <span className="w-px bg-border mx-1.5 my-1" />}
          {g.map((b) => (
            <button
              key={b.label}
              onClick={b.onClick}
              disabled={b.disabled}
              title={b.title ?? b.label}
              className={`${TOOL_BTN} ${b.active ? "bg-accent" : ""}`}
            >
              <b.icon className="size-4" />
              <span className={TOOL_BTN_LABEL}>{b.label}</span>
            </button>
          ))}
        </Fragment>
      ))}
      {right && <div className="ml-auto flex items-center gap-2 pl-2">{right}</div>}
    </div>
  );
}

/* ---------- Foundry 風のノードの札 ---------- */

/**
 * グラフのノードの見た目。
 *
 * Foundry に合わせて、上段に名前、必要なら細い仕切りを挟んで補足（列数・行数）を置く。
 * **上流・下流の開閉は札の中の端に置く** ―― 外に丸ボタンを出すと、
 * ノードが密なときに隣の札と重なって押し間違える。
 */
export function GraphNodeCard({
  icon: Icon,
  title,
  meta,
  bg,
  border,
  selected,
  badge,
  badgeTitle,
  onLeft,
  onRight,
  leftOpen,
  rightOpen,
  width,
}: {
  icon?: LucideIcon;
  title: string;
  meta?: string;
  bg: string;
  border: string;
  selected?: boolean;
  badge?: number;
  badgeTitle?: string;
  onLeft?: () => void;
  onRight?: () => void;
  leftOpen?: boolean;
  rightOpen?: boolean;
  width?: number;
}) {
  // 矢羽根は常に外向き（左＝上流、右＝下流）。Foundry と同じで、向きは変えない。
  // 畳んであるかは濃さで示す ―― 向きを変えると「どちらが上流か」が読めなくなる。
  const chevron = (dir: "left" | "right") => {
    const open = dir === "left" ? leftOpen : rightOpen;
    const C = dir === "left" ? ChevronLeft : ChevronRight;
    return (
      <button
        onClick={(e) => {
          e.stopPropagation();
          (dir === "left" ? onLeft : onRight)?.();
        }}
        title={`${dir === "left" ? "上流" : "下流"}を${open ? "折りたたむ" : "展開する"}`}
        className={`shrink-0 transition-opacity hover:opacity-100 ${open ? "opacity-45" : "opacity-100 font-bold"}`}
      >
        <C className="size-3" />
      </button>
    );
  };

  return (
    <div
      style={{
        background: bg,
        borderColor: selected ? "var(--primary)" : border,
        borderWidth: selected ? 2 : 1,
        width,
      }}
      className="relative rounded-[3px] border text-[11px] leading-tight shadow-sm overflow-hidden"
    >
      {badge !== undefined && badge > 0 && (
        <span
          className="absolute -top-1.5 -right-1.5 min-w-4 h-4 px-1 rounded-full bg-destructive text-destructive-foreground text-[9px] leading-4 text-center z-10"
          title={badgeTitle}
        >
          {badge}
        </span>
      )}
      <div className="flex items-center gap-1 px-1.5 py-1">
        {onLeft ? chevron("left") : null}
        {Icon && <Icon className="size-3 shrink-0 opacity-70" />}
        <span className="flex-1 truncate text-center" title={title}>
          {title}
        </span>
        {onRight ? chevron("right") : null}
      </div>
      {meta !== undefined && (
        <div
          className="px-1.5 py-0.5 text-[9px] text-muted-foreground border-t truncate"
          style={{ borderColor: border, background: "color-mix(in srgb, var(--card) 70%, transparent)" }}
        >
          {meta}
        </div>
      )}
    </div>
  );
}
