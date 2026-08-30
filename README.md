# Ontology Platform（ノーコード / スキーマ駆動）

「平時に使い慣れたシステムが、業務の変化に追従する」を一本の筋で示す、ドメイン非依存の
**データ統合 × Ontology × AI構造化** プラットフォーム。オブジェクト型・属性・リンク・アクション・
帳票・ダッシュボードを、コードではなく **宣言的定義（`defs/**/*.json`）** として組み立てる。
特定業務を前提に**しない**（初期状態はまっさら＝型ゼロ）。

## キーストーン（設計の軸）

オブジェクト・パイプライン・ダッシュボードを **すべて宣言的定義（`defs/**/*.json`）として表現し、
Zod で検証する**。UI / ストア / AI / CI はこの定義を唯一の真実として参照する。

- **属性追加＝定義の追記だけで完結**（物理マイグレーション不要 → 改修で冗長化しない）。
- 画面は定義から自動生成（スキーマ駆動）→ 属性を足すと一覧・詳細・集計が自動追従。
- AI は「正しい形式の定義（差分）を生成」するだけ。検証は Zod＋CI が担保。
- 業務固有の型名・属性名・金額・文言をコードに直書きしない（汎用＝コード／個別業務＝defs）。

## セットアップと実行

```bash
npm install          # 依存インストール（初回のみ）
npm run dev          # 開発サーバ起動 → http://localhost:3000
```

初期状態は **まっさら**（オブジェクト型ゼロ）。次の順で自分のオントロジーを組み立てる。

### はじめかた（すべてノーコード）
1. **`/ontology`** →「オブジェクト型を追加」で最初の型を作る（例: 顧客 / customer）。
2. 作った型に **属性 / 関係（リンク） / アクション** をフォームから追加。
3. データ投入は 2通り:
   - **`/`（取込）**: CSV/Excel をアップロード →「マッピング編集」で列を属性/リンクに対応づけ →「取込を実行」。
   - **`/vision`（非構造化取込）**: 画像/PDF をアップロード → Vision が対象型の属性を抽出（`ANTHROPIC_API_KEY` があれば本物、無ければモック）。
4. **`/ai`（AI構造化）**: 現場の断片メモから、AIが属性追加の差分を提案（台本は `defs/ai-scenarios.json`）。
5. **`/dashboard`・`/lineage`・`/ci`**: 集計タイル・データ来歴・定義の整合性検証。

その他のコマンド:

```bash
npm run typecheck    # tsc --noEmit
npm test             # vitest（汎用エンジンの単体テスト）
npm run lint         # eslint
npm run build        # 本番ビルド
```

## アーキテクチャ（層構造）

```
defs/        宣言的定義（Gitの真実）: objects / pipelines / dashboards / rules / actions / flows / documents
lib/
  ontology/  schema(Zod) / store(DuckDB) / detail / traverse
  defs/      loader（読込・検証・差分適用・型作成）
  ingest/    CSV・Excel 取込（SheetJS）
  pipeline/  取込→正規化→ストア投入 / 連鎖再算定
  rules/     源泉値→派生値（純関数・テスト付き汎用エンジン）
  ai/        types(契約) / mock(台本) / anthropic(本物) / vision / index(選択)
  ci/        定義の整合性検証（デプロイゲート）
app/         画面（オントロジー/取込/非構造化取込/AI/ダッシュボード/系譜/検証）+ api（Route Handlers）
components/  shadcn/ui ベースのスキーマ駆動UI
```

技術: Next.js(App Router) / TypeScript / Tailwind v4 + shadcn/ui / DuckDB / React Flow / Recharts / Zod。

## データの置き場所とデプロイ

業務データ（DuckDB）・ブランチ用 Git・バックアップは、プロジェクト外の永続領域に置く
（既定は Windows `%LOCALAPPDATA%\fdemoc` / Linux `~/.local/share/fdemoc`、`FDEMOC_DATA_DIR` で変更可）。
`/backups` 画面から世代バックアップの取得・復元ができる。

- [手元の PC で動かす](knowledge/run-on-local-pc.md)（日常利用は `scripts/start-local.ps1`）
- [データの永続化とバックアップ](knowledge/data-durability.md)
- [他の人にも使ってもらうとき](knowledge/deploy-to-server.md)

`git` バイナリと永続ディスクが要るため、サーバーレス（Vercel 等）では動かない。

## 本番に向けて（無駄にしない設計）

- データ層・ストレージ・認証はインターフェース越し（ポート&アダプタ）。DuckDB→DWH などは裏側差し替えで対応。
- 非構造化（PDF/画像）は `lib/ai`（VisionExtractor 契約）越しに mock ↔ 本物を差し替え。
- AI は `lib/ai` を `mock` → `anthropic`（`ANTHROPIC_API_KEY` 設定時）に差し替えるだけ（契約は不変）。
- `pii` フラグを属性に持たせており、将来の暗号化・アクセス制御・保持期間管理の起点になる。

値の捏造はしない（空欄は「未設定」のまま。実データは取込/手入力で埋まる）。
