@AGENTS.md

# プロジェクト規約（改修で冗長化・保守困難にしないために）

このアプリは **宣言的定義（defs/）をキーストーン** とする。機能追加は原則「コードを足す」のではなく
「定義を足す」。コードを書く前に、まず定義（スキーマ）で表現できないかを問うこと。

## 鉄則
- **単一の真実**: オブジェクト/属性/リンクの型は `lib/ontology/schema.ts`（Zod）のみ。UI・ストア・AI・CIは全てここを参照。複製しない。
- **属性は物理カラムにしない**: ストア（`lib/ontology/store.ts`）は汎用 objects/links に JSON 保持。属性追加でテーブル変更や分岐コードを足さない。
- **業務ロジック・AI台本も宣言的に**: 連鎖/算定は `defs/rules/*.json`＋汎用エンジン（`lib/rules/engine.ts`,`evaluate.ts`）、AIの問答は `defs/ai-scenarios.json`＋汎用モック。**特定の型名・属性名・金額・文言をコードに直書きしない**。型固有の `if (type === ...)` 分岐も置かない（汎用＝コード／個別業務＝defs を厳守）。
- **計算結果を実データに書き戻すときは宣言する**: パイプラインは読み取り専用なので、計算結果を業務データ
  として残すには取込元へ書き戻す（＝確定）。書き戻した行は実データになりパイプラインの管理から外れるため、
  上流が変われば古くなる。`defs` の `output.materializeInto` で確定先を宣言すること。宣言があれば
  `lib/datasets/materialize.ts` が「計算結果 vs 確定済み」を突き合わせ、CI・業務アプリ・帳票に食い違いが出る。
  宣言を忘れると **黙って古い数字が残る**（会計の年次繰越で実際に踏んだ）。
- **取り込んだ値を正しいと前提にしない**: 人が入れた値には誤りが混じる。構造の検証（貸借一致など）
  だけでなく、内容の妥当性を疑う仕組みを持つ。判定条件は `defs/checks/*.json` に宣言し、汎用エンジン
  （`lib/checks/engine.ts`）が評価する。**見つけても自動では直さない** ―― システムが辻褄を合わせに
  いくと、その結果を誰も検証しなくなる。挙げるだけにして判断は人に残す。
  導出ロジックを書いたときは「使っている数件で辻褄が合った」を検証と呼ばないこと
  （科目区分をコードの数値範囲で導出して、残高ゼロの科目が全部誤分類のまま検算が通った）。
- **外から来た構造を、そのまま定義にしない**: 要件マップ（DepsMind）から取り込む型・属性は
  `lib/mindmap/propose.ts` が **提案までしか作らない**。確定は人が画面で行う。素通しにすると
  「AIが書いた文字列をAIが型付けして、誰も検証しないまま実装の唯一の真実になる」。
  読み替えの規約（何階層目が型か、どの語がどの型か）は `defs/settings/requirement-mapping.json`
  に置き、コードに分岐を足さない。突き合わせの鍵は表示名ではなく **出所のノードid**
  （`defSource`）―― 名前は書き換えられるので鍵にできない。
- **値の捏造をしない**: 属性追加時に偽の値で埋めない（実データ＝取込/手入力で埋まる）。
- **層を越えない**: `defs`(設定) → `lib`(純粋ロジック・副作用なし) → `app/api`(IO) → `components`(UI)。`lib/rules` は純関数＋テスト同梱。
- **境界は必ず Zod 検証**: API入力・defs読込は parse する。`any` 禁止。
- **server専用モジュール**（fs/duckdb を使う `lib/ontology/store.ts`,`lib/defs/loader.ts`,`lib/ingest`,`lib/pipeline`）は Route Handler / Server Component からのみ import。クライアントに持ち込まない。
- **AIは契約越し**: `lib/ai/types.ts` の `StructuringEngine` を実装する。mock/本物を差し替えても呼び出し側は不変に保つ。
- **スキーマ駆動UIを壊さない**: 画面は定義から描画する。特定オブジェクト専用のハードコードUIを足さない（追従性が失われる）。
- **画面横断の共通コードは共通部品にする**: 複数の画面・機能で同じ振る舞いをするコードは共通モジュールに抽出し、各画面は import して使う。画面固有の差分だけを個別に記述する。「同じロジックを2箇所以上にコピーしない」を徹底する。主な共通部品:
  - `components/graph-parts.tsx` — グラフ系画面の共通（位置永続化 `loadPos`/`savePos`・自動レイアウト `layoutNodes`・ノード色 `KIND_COLORS`/`nodeStyle`・右クリックメニュー `useGraphContextMenu`・凡例 `GraphLegend`）
  - `lib/api/with-validation.ts` — APIルートの入力検証＋エラーハンドリングラッパー `withValidation(schema, handler)`
  - `lib/utils.ts` の `generateId(prefix, length?)` — ID生成
  - `components/ui/styled-select.tsx` — 統一セレクトボックス `StyledSelect`
  - `components/attr-value-inputs.tsx` — 属性選択・値入力 `AttrSelect`/`ValueInput`
  - `components/chart-parts.tsx` — グラフ描画・VizPicker 等

## 参考思想: Open Knowledge Format (OKF) — AI時代の知識表現

**全機能に強制適用するルールではない。** 「知識（データ/システムを取り巻くメタ情報・文脈・知見）を、人もエージェントも
ツールなしで読めて、Gitで差分管理でき、組織・時間を越えて持ち運べる形で残す」という指針。本プロジェクトの
キーストーン（宣言的定義＝Gitの唯一の真実）と同じ系譜であり、**知識・ドキュメント・メタ情報を足すときの第一候補**
として検討する（不要なら採用しない）。

- **既存方針との接続**: `defs/*.json`＝機械可読な構造化定義。これに対し OKF は「人向けの説明・文脈・運用知見」を
  受け持つ層。両者は競合せず補完する（OKF はドメインスキーマを *参照* し、置き換えない）。
- **採用するときの最小作法**（OKF v0.1 準拠）:
  - 知識は「YAMLフロントマター＋Markdown本文」の `.md` ファイル群（=Knowledge Bundle）で表す。専用SDK・中央レジストリ不要。
  - フロントマターの必須は `type` のみ。推奨は `title`/`description`/`resource`/`tags`/`timestamp`。未知キーは保持（壊さない）。
  - 概念間は通常の Markdown リンク（バンドルroot基準の `/path.md` を推奨）。リンク切れは「未執筆の知識」として許容。
  - `index.md`（目次・段階的開示）/`log.md`（更新履歴, `YYYY-MM-DD`）は予約名。本文は見出し・表・コードブロックで構造化。
  - 主張の出典は本文末の `# Citations` に番号付きで列挙。
- **消費側の構え**: 欠落フィールド・未知 `type`・リンク切れで*拒否しない*（寛容に best-effort で読む）。
- **本プロジェクトでの想定適用先（必要に応じて）**: オントロジー各型の運用知見・プレイブック・データ来歴の人向け注釈、
  外部リファレンスの取り込み（`references/`）、エージェント向けの自己記述的なナレッジ出力など。コード分岐ではなく
  「定義＋知識ファイル」を足す方向で考える。

## 既知の制約
- 永続データの物理パスは `lib/storage/paths.ts` に集約（`FDEMOC_DATA_DIR` で上書き可、既定は
  Windows なら `%LOCALAPPDATA%/fdemoc`）。DB・ブランチ用 Git・バックアップはすべてこの下。
  プロジェクト内に置かないのは、dev の Turbopack 監視がロック中DBを読みパニックするため。
- DBファイルのコピーは OS の copy を使わない。Windows ではロック中で EBUSY になり、WAL 未反映分も
  取り逃す。DuckDB の `COPY FROM DATABASE`（`exportAllDatabases`）を使う。
- DuckDB ネイティブは `next.config.ts` の `serverExternalPackages` で外部化済み。
- SheetJS は `XLSX.read(buffer)` を使う（`readFile` はバンドル環境で fs を解決できない）。

- 作業空間（テナント）の分離は **物理パスだけ**で行う（`lib/storage/paths.ts`）。呼び出し側に
  テナントを配らない。単体インストール（`LOCAL_TENANT`）のパスは分離前と同一なので、手元の
  データは移動しない。認可の関門は `lib/tenants/context.ts` の `currentTenant()` ―― Next 16 の
  proxy（旧 middleware）は公式に「認可の解決策として使うな」とされているので置かない。
- 認証は要件マップ側（Supabase）に委ねる。**認証を切るフラグは作らない**。`SUPABASE_URL` と
  `SUPABASE_ANON_KEY` があれば必ず検証する（フラグがあると本番で立っていた事故が必ず起きる）。
  特権キー（service_role）はこちらに置かない。詳細は `docs/depsmind/index.md`。
- **「入ってよいか」の判定だけは defs に置かない**（この規約の唯一の例外）。
  defs は作業空間ごとに持ち、その作業空間の人が画面から編集できるので、
  `allowPlans` を defs に置くと利用者が自分に権限を与えられる。
  **入ってよいかを判定するものを、入る側が書き換えられてはいけない。**
  よって `FDEMOC_ALLOWED_PLANS`（環境変数）に置く。defs へ「原則どおりに」移さないこと。
- 設定の既定は「忘れたときにうるさく壊れる」側へ倒す。`FDEMOC_ALLOWED_PLANS` 未設定なら
  誰も入れない。`WITH_SAMPLE_DEFS` 未指定なら見本を同梱しない。静かな失敗は残るが、
  うるさい失敗は直る。

## 変更後の検証
`npm run typecheck && npm run lint && npm test && npm run build` を通す。E2Eは「/ontology で型を新規作成→属性/リンク/アクションを追加→取込（CSV/Excel）または /vision（画像/PDF）でデータ投入→defs/rules による派生値の再算定」を確認。
