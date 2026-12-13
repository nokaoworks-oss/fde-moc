import type { Capability } from "./capabilities";

/**
 * API の経路と、それに要る権限。
 *
 * **ルートごとに書かない。** 70 本あるので、1 本ずつ付けると必ず付け忘れが出る。
 * 付け忘れは「権限が無い人に通ってしまう」側に倒れるので、気づけない。
 * ラッパー（`lib/api/with-validation.ts`）の 1 か所で引くようにしてある ――
 * 未ログインの判定（`denyIfNotAllowed`）がそこに置かれているのと同じ理由。
 *
 * **表に無い経路は通さない。** 新しい経路を足して書き忘れたとき、
 * 「一般ユーザーが使えない」として現れる。うるさいが直せる。
 * 既定を通す側にすると、書き忘れが静かな穴になる。
 *
 * `service/*` はここを通らない（合言葉で入る別サービス用。人のログインを持たない）。
 */

/** 読み取りと書き込みで要る権限が違うことがある（例: ダッシュボードは誰でも見るが、直すのは管理者）。 */
type Entry = {
  prefix: string;
  read: Capability | "any";
  write: Capability | "any";
};

function e(prefix: string, read: Capability | "any", write?: Capability | "any"): Entry {
  return { prefix, read, write: write ?? read };
}

const TABLE: Entry[] = [
  // 自分の役割を知る経路は誰でも通す（書き込みはルートの中で別途確かめている）
  e("/api/accounts", "any", "any"),
  e("/api/status", "any"),

  // 所属・業務・付与。**付与で配れない権限**なので、管理者だけが触れる
  e("/api/access", "admin:members"),

  /*
   * `/api/public/*` はこの表に **載せない**。
   *
   * あそこはログインしていない人が開く唯一の口で、`withValidation` / `withRoute` を
   * 通さないので、この表は参照されない。載せると「ここで守られている」と読めてしまう
   * ―― 実際に守っているのは口の中（鍵の照合・作業空間の固定・行を出すウィジェットの除去）。
   * 新しい公開の口を足すときは、その中で同じ 4 つを自分で書くこと。
   */

  // 完成したデータを読む・使う
  e("/api/registry", "ontology:read"),
  e("/api/objects", "ontology:read", "ontology:edit"),
  e("/api/object", "ontology:read", "ontology:edit"),
  e("/api/files", "ontology:read", "data:enter"),
  e("/api/dashboard", "ontology:read", "ontology:edit"),
  // 登録アプリの記録。読むのは見えている人、書くのは「入力してよい」と配られた人。
  // 書き込み先は口の中でアプリの定義から決める（リクエストでは受けない）
  e("/api/dashboard/records", "ontology:read", "data:enter"),
  e("/api/export", "ontology:read"),
  e("/api/search", "ontology:read"),
  e("/api/actions/run", "ontology:read"),
  e("/api/flows/run", "ontology:read"),
  e("/api/triggers/fire", "ontology:read"),
  e("/api/defs/print", "ontology:read", "ontology:edit"),

  e("/api/analysis", "analysis"),
  e("/api/issues", "issues"),

  // raw と加工（業務で使う人には見せない）
  e("/api/datasets", "data:raw"),
  e("/api/ingest", "data:raw"),
  e("/api/connections", "data:raw"),
  e("/api/pipelines", "data:raw"),
  // 来歴の全体図は raw のデータセット名・列名・行数をそのまま出すので raw 側
  e("/api/lineage", "data:raw"),
  // 切り出した来歴ファイル 1 本だけ。業務担当者が「この数字はどこから来たか」を見る口。
  // **どのファイルを開いてよいか**は口の中で `canOpenLineageView` が決める
  e("/api/lineage/view", "ontology:read"),
  e("/api/ai", "data:raw"),
  e("/api/checks", "data:raw"),
  // 検証の結果（issue 管理に出す）と「確認済み」。結果は口の中で権限（型・行）で絞る。
  // ルールの定義・下見（/api/checks, /api/checks/preview）は raw のまま
  e("/api/checks/hits", "issues"),
  // 確認済みの一覧（メモを含む）は raw のまま。付ける・外すだけを業務の担当者にも開く
  e("/api/checks/ack", "data:raw", "issues"),
  e("/api/materializations", "data:raw"),
  e("/api/history", "data:raw"),

  // 型・属性・関係の定義を変える
  e("/api/defs", "ontology:edit"),

  // 版と運用
  e("/api/backups", "ops"),
  e("/api/branches", "ops"),
  e("/api/builds", "ops"),
  e("/api/ci", "ops"),
  e("/api/repository", "ops"),
  e("/api/schedules", "ops"),
  e("/api/health", "ops"),
];

// 長い前置きから当てる。`/api/defs/print` が `/api/defs` に飲まれないようにする
const SORTED = [...TABLE].sort((a, b) => b.prefix.length - a.prefix.length);

const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * この経路に要る権限。表に無ければ null（＝通さない）。
 *
 * 純関数にしてあるのは、対応表の取りこぼしを試験で見つけられるようにするため。
 */
export function capabilityFor(pathname: string, method: string): Capability | "any" | null {
  const hit = SORTED.find((x) => pathname === x.prefix || pathname.startsWith(`${x.prefix}/`));
  if (!hit) return null;
  return READ_METHODS.has(method.toUpperCase()) ? hit.read : hit.write;
}
