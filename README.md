# 防災業務 Ontology デモ

「平時に使い慣れたシステムが、業務の変化に追従し、有事にそのまま活きる」を一本の筋で示すデモ。
Palantir Foundry 的な **データ統合 × Ontology × AI構造化** を、行政の防災3業務
（避難行動要支援者名簿 / 罹災証明 / 生活再建支援金）を題材に実装している。

## キーストーン（設計の軸）

オブジェクト・パイプライン・ダッシュボードを **すべて宣言的定義（`defs/**/*.json`）として表現し、
Zod で検証する**。UI / ストア / AI / CI はこの定義を唯一の真実として参照する。

- **属性追加＝定義の追記だけで完結**（物理マイグレーション不要 → 改修で冗長化しない）。
- 画面は定義から自動生成（スキーマ駆動）→ 属性を足すと一覧・詳細・集計が自動追従。
- AI は「正しい形式の定義（差分）を生成」するだけ。検証は Zod＋CI が担保。

## セットアップと実行

```bash
npm install          # 依存インストール（初回のみ）
npm run gen          # サンプルデータ生成（data/samples/）
npm run dev          # 開発サーバ起動 → http://localhost:3000
```

ブラウザで開いたら、右上の **「取込を実行」** を押す（サンプル取込→Ontology構築）。

### 自分のデータを投入する（取込画面・ノーコード）
左メニュー **「取込」** から、コードを書かずにデータを投入できます。
1. **ファイル追加** で CSV/Excel をアップロード（`data/samples/` に保存）
2. 列のプレビューを見ながら **マッピング編集**：どの列をどのオブジェクト属性／リンクに対応づけるか選ぶ
3. **取込を実行** → Ontology・集計・ルール（支援金算定など）が追従
マッピングは定義（`defs/pipelines/*.json`）として保存され、コード変更は不要。値の捏造はせず、空欄は「未設定」のままになります。

その他のコマンド:

```bash
npm run typecheck    # tsc --noEmit
npm test             # vitest（業務ロジックの単体テスト）
npm run lint         # eslint
npm run build        # 本番ビルド
```

## デモの筋（3幕）

1. **幕1 平時運用**: 「取込を実行」→ 要支援者名簿などが Ontology に。`/ontology` でグラフと一覧。
2. **幕2 変化に追従（主役）**: `/ai` で断片メモ（例「個別避難計画で医療的ケアの有無も把握することに」）
   → AIが多段問答 → 差分を確定 → `/ontology`・`/dashboard` に新属性が自動追従。
3. **幕3 有事に活きる**: `/ontology/damage_survey/<id>` で被害程度を変更 → 生活再建支援金が自動再算定。

> デモをやり直して初期状態に戻すには `git checkout defs/` で定義を戻し、再度「取込を実行」。

## アーキテクチャ（層構造）

```
defs/        宣言的定義（Gitの真実）: objects / pipelines / dashboards
lib/
  ontology/  schema(Zod) / store(DuckDB) / detail
  defs/      loader（読込・検証・差分適用）
  ingest/    CSV・Excel 取込（SheetJS）
  pipeline/  取込→正規化→ストア投入 / 連鎖再算定
  rules/     被害程度→支援金（純関数・テスト付き）
  ai/        types(契約) / mock(台本) / index(選択)
app/         画面（ホーム/オントロジー/AI/ダッシュボード/系譜）+ api（Route Handlers）
components/  shadcn/ui ベースのスキーマ駆動UI
```

技術: Next.js(App Router) / TypeScript / Tailwind v4 + shadcn/ui / DuckDB / React Flow / Recharts / Zod。

## 本番に向けて（無駄にしない設計）

- データ層・ストレージ・認証はインターフェース越し（ポート&アダプタ）。DuckDB→DWH などは裏側差し替えで対応。
- 非構造化（PDF/画像）は `lib/ingest` に別アダプタを追加する形で拡張。
- AI は `lib/ai` を `mock` → `anthropic`（`ANTHROPIC_API_KEY` 設定時）に差し替えるだけ（契約は不変）。
- `pii` フラグを属性に持たせており、将来の暗号化・アクセス制御・保持期間管理の起点になる。

合成データのみを使用（実在の個人とは無関係）。
