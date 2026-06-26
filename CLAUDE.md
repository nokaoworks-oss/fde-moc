@AGENTS.md

# プロジェクト規約（改修で冗長化・保守困難にしないために）

このアプリは **宣言的定義（defs/）をキーストーン** とする。機能追加は原則「コードを足す」のではなく
「定義を足す」。コードを書く前に、まず定義（スキーマ）で表現できないかを問うこと。

## 鉄則
- **単一の真実**: オブジェクト/属性/リンクの型は `lib/ontology/schema.ts`（Zod）のみ。UI・ストア・AI・CIは全てここを参照。複製しない。
- **属性は物理カラムにしない**: ストア（`lib/ontology/store.ts`）は汎用 objects/links に JSON 保持。属性追加でテーブル変更や分岐コードを足さない。
- **業務ロジック・AI台本も宣言的に**: 連鎖/算定は `defs/rules/*.json`＋汎用エンジン（`lib/rules/engine.ts`,`evaluate.ts`）、AIの問答は `defs/ai-scenarios.json`＋汎用モック。**特定の型名・属性名・金額・文言をコードに直書きしない**。型固有の `if (type === ...)` 分岐も置かない（汎用＝コード／個別業務＝defs を厳守）。
- **値の捏造をしない**: 属性追加時に偽の値で埋めない（実データ＝取込/手入力で埋まる）。
- **層を越えない**: `defs`(設定) → `lib`(純粋ロジック・副作用なし) → `app/api`(IO) → `components`(UI)。`lib/rules` は純関数＋テスト同梱。
- **境界は必ず Zod 検証**: API入力・defs読込は parse する。`any` 禁止。
- **server専用モジュール**（fs/duckdb を使う `lib/ontology/store.ts`,`lib/defs/loader.ts`,`lib/ingest`,`lib/pipeline`）は Route Handler / Server Component からのみ import。クライアントに持ち込まない。
- **AIは契約越し**: `lib/ai/types.ts` の `StructuringEngine` を実装する。mock/本物を差し替えても呼び出し側は不変に保つ。
- **スキーマ駆動UIを壊さない**: 画面は定義から描画する。特定オブジェクト専用のハードコードUIを足さない（追従性が失われる）。

## 既知の制約
- DuckDB ファイルは `os.tmpdir()/fdemoc-ontology/` に置く（プロジェクト内に置くと dev の Turbopack 監視がロック中DBを読みパニックする）。
- DuckDB ネイティブは `next.config.ts` の `serverExternalPackages` で外部化済み。
- SheetJS は `XLSX.read(buffer)` を使う（`readFile` はバンドル環境で fs を解決できない）。

## 変更後の検証
`npm run typecheck && npm run lint && npm test && npm run build` を通す。E2Eは「取込を実行→/ai で幕2→/ontology の被害程度変更で支援金再算定」を確認。
