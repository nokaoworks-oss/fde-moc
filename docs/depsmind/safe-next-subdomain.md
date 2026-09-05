---
type: patch
title: ログイン後にワークスペースへ戻す（要件マップ側の変更）
description: safeNextPath を自分のサブドメインだけ許すように広げる。オープンリダイレクトは塞いだまま
resource: /docs/depsmind/safe-next-subdomain.md
tags: [depsmind, auth, redirect, security]
timestamp: 2026-09-05
---

# ログイン後にワークスペースへ戻す

**適用先はこのリポジトリではなく、要件マップ側（DepsMind）の `lib/safe-next.ts`。**
セキュリティに直接効く関数なので、こちらでは書き換えず、変更内容だけを置いておく。

## 何が起きているか

ワークスペース（この基盤）でセッションが切れると、画面は要件マップ側の `/login` へ送る。
そこで `?next=` に戻り先を渡したいが、現在の `safeNextPath` は**内部パスしか通さない**。

```ts
if (!next.startsWith("/")) return "/dashboard";
```

`https://workspace.depsmind.app/requirements` は `/` で始まらないので弾かれ、
ログイン後は `/dashboard` に着く。利用者は自分でワークスペースを開き直すことになる。

## なぜ単純に外部 URL を許してはいけないか

ここは**オープンリダイレクトの入口**そのもの。任意の URL を通すと、
`https://depsmind.app/login?next=https://depsmind-login.example/` のような
リンクを配られたとき、正規ドメインのログイン画面を経由して偽サイトへ送れる。
利用者から見ると「本物のログイン画面から遷移した」ので気づきにくい。

したがって **許可リスト方式**にする。しかも許可先は環境変数で与え、コードに焼かない
（本番・検証・開発でホスト名が違うため）。

## 変更（DepsMind 側 `lib/safe-next.ts`）

```ts
// ログイン後の遷移先(next)を、内部パスと「明示的に許可した自分のホスト」に限る。
// "//" や "/\\" で始まる protocol-relative URL、許可外の外部URLは拒否して既定へ。
//
// 外部を一切許さないと、別ホストに置いた業務基盤（ワークスペース）から
// ログインに送ったとき、戻り先を伝えられず必ず /dashboard に着いてしまう。
// かといって任意の URL を通すと、正規のログイン画面を踏み台にして
// 偽サイトへ誘導できる（オープンリダイレクト）。よって許可リストにする。
//
// NEXT_PUBLIC_ALLOWED_REDIRECT_HOSTS: カンマ区切りのホスト名。
// 例: "workspace.depsmind.app,workspace.staging.depsmind.app"
// 未設定なら外部は一切許さない（＝これまでと同じ挙動）。
function allowedHosts(): string[] {
  return (process.env.NEXT_PUBLIC_ALLOWED_REDIRECT_HOSTS ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
}

export function safeNextPath(next: string | null | undefined): string {
  if (!next) return "/dashboard";

  if (next.startsWith("/")) {
    // protocol-relative（//evil.example）は外部への遷移になる
    if (next.startsWith("//") || next.startsWith("/\\")) return "/dashboard";
    return next;
  }

  // 絶対URL。許可したホストの https だけ通す
  const hosts = allowedHosts();
  if (hosts.length === 0) return "/dashboard";
  let url: URL;
  try {
    url = new URL(next);
  } catch {
    return "/dashboard";
  }
  // http は許さない（許すと中間者が書き換えられる）。localhost だけは開発のため例外にしない
  //   ―― 例外を作ると本番の設定ミスで通ってしまう。開発は内部パスで足りる。
  if (url.protocol !== "https:") return "/dashboard";
  // ホスト名は完全一致で見る。endsWith による部分一致は
  // "evil-depsmind.app" が "depsmind.app" に一致してしまうので使わない。
  if (!hosts.includes(url.hostname.toLowerCase())) return "/dashboard";
  return url.toString();
}
```

### 呼び出し側で 1 つだけ注意

`app/login/page.tsx` は戻り値を内部パスとして扱っている可能性がある。
絶対 URL が返るようになるので、遷移が `router.push` なら
`window.location.assign` に変える必要があるか確認すること
（`router.push` は外部 URL を扱えない）。

## 環境変数

| 変数 | 値の例 | 意味 |
|---|---|---|
| `NEXT_PUBLIC_ALLOWED_REDIRECT_HOSTS` | `workspace.depsmind.app` | ログイン後に戻ってよい自分のホスト |

未設定なら外部は一切通らない ―― **設定を忘れても危険側に倒れない**。

## こちら側（業務基盤）の対応

ゲートのリンクを `${DEPSMIND_SITE_URL}/login?next=<現在のURL>` にする。
上の変更が入るまでは `next` が無視されて `/dashboard` に着くだけなので、
**先に入れても壊れない**（順番を気にせず適用できる）。

## 確認する項目

- `?next=/dashboard` → これまでどおり通る
- `?next=//evil.example` → `/dashboard` に落ちる
- `?next=https://evil.example` → `/dashboard` に落ちる
- `?next=https://evil-depsmind.app` → `/dashboard` に落ちる（部分一致で通らないこと）
- `?next=http://workspace.depsmind.app` → `/dashboard` に落ちる（https でない）
- `?next=https://workspace.depsmind.app/requirements` → 通る
