---
type: playbook
title: SSO を入れるときの確認表（Supabase 側 ＋ この基盤側）
description: 要件マップ側の Supabase に SAML/OIDC を足すとき、誰が何を確かめるかの一覧。基盤側の実装は済んでいて、残りは発行元側の設定。
tags: [sso, supabase, saml, entra-id, google-workspace, 認証]
timestamp: 2026-12-13
---

# SSO を入れるときの確認表

**この基盤側の実装は済んでいる**（2026-12-13）。残っているのは
**発行元（要件マップ側の Supabase）の設定と、その確認**。
仕組みの説明は [index.md](/docs/depsmind/index.md) の「5. SSO」にある。
ここは、手を動かすときに上から潰していく表。

## 1. Supabase 側（未確認）

- [ ] **プランを確かめる。** Supabase の 2 つのページが食い違っている
      ―― Auth の SAML ガイドは「Pro 以上」、組織 SSO のページは
      「Team / Enterprise」。後者は *Supabase ダッシュボードへのログイン* の話で、
      こちらが要るのは前者（プロジェクトの Auth に SAML を足すほう）のはず。
      **契約前に料金ページで確かめる。**
- [ ] SAML 接続を登録する（CLI か Management API。メタデータ URL ＋ 対象のメールドメイン）。
- [ ] OIDC でいくなら、カスタム OIDC プロバイダが使えるか確かめる
      （2026-04-08 から使えるという二次情報があるだけで、未確認）。
- [ ] **IdP の部署を `app_metadata.groups`（文字列の配列）に写す。**
      Admin API か Custom Access Token Hook で。
- [ ] **`user_metadata` に置かれたままにしない。** Supabase の SAML は
      IdP の属性を **既定で `user_metadata` に書く**。そこは
      **本人が `updateUser` で書き換えられる** ので、読むと利用者が
      自分の部署を名乗れる。この基盤は `app_metadata` しか見ないので、
      写し忘れると「所属が付かない」として現れる（静かには壊れない）。
- [ ] 写した結果を 1 人ぶん目で見る: `GET /auth/v1/user` の応答に
      `app_metadata.groups` が入っているか。

## 2. IdP 側（未確認）

想定は **Microsoft Entra ID と Google Workspace の両方**。

- [ ] Entra ID: グループ要求を SAML に含める。送られるのが
      **グループの objectId（GUID）か表示名か**を確かめる（既定は GUID のことが多い）。
- [ ] Google Workspace: 部署を SAML 属性として渡す。グループは別途同期が要る場合がある。
- [ ] 実際に届いた文字列を控える ―― 次の手順でそのまま貼る。

## 3. この基盤側（実装済み。設定するだけ）

- [ ] `FDEMOC_SERVICE_ADMINS` に運営者のメールを入れる
      （**常に管理者**。名簿には載らず、外せばその場で戻る）。
- [ ] アクセス管理の各所属に「IdP での呼ばれ方」を貼る。
      Entra の GUID と Google の表示名を **同じ所属に両方**書いてよい。
- [ ] 1 つでも書いた所属は **IdP が決める**ようになる。手で付けておきたい所属
      （応援職員など）には書かないこと。
- [ ] 1 人ログインしてもらい、アクセス管理の **点検**に
      「未対応の IdP グループ」が出ていないか見る。出ていたら、その文字列を
      対応する所属に足す。

## 4. 本番前の片付け

- [ ] テストユーザー 18 名を消す（[test-users.md](/docs/agents/test-users.md) に SQL）。
      消す前に `FDEMOC_SERVICE_ADMINS` を入れておけば、管理者を失わない。

# Citations

1. Supabase, "Single Sign-On with SAML 2.0 for Projects" — https://supabase.com/docs/guides/auth/sso/auth-sso-saml
2. Supabase, "Enable SSO for Your Organization"（ダッシュボードへのログインの話） — https://supabase.com/docs/guides/platform/sso
3. Supabase Splinter, "0015 rls references user_metadata"（`user_metadata` は本人が書き換えられる） — https://supabase.github.io/splinter/0015_rls_references_user_metadata
4. Supabase, "Custom Access Token Hook" — https://supabase.com/docs/guides/auth/auth-hooks/custom-access-token-hook
5. Supabase, "Configure SAML SSO"（`attribute_mapping` は `raw_user_meta_data` に入る） — https://supabase.com/docs/guides/self-hosting/self-hosted-saml-sso
