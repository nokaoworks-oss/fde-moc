---
type: index
title: FDE_moc ナレッジ
description: 運用・デプロイ・設計判断など、コードからは読み取れない知識を置く場所
tags: [okf, knowledge]
timestamp: 2026-08-23
---

# FDE_moc ナレッジ

`defs/*.json` が機械可読な定義を担うのに対し、ここは**人向けの説明・文脈・運用知見**を担う。
Open Knowledge Format (OKF v0.1) に倣い、YAML フロントマター＋Markdown 本文で書く。

## 目次

- [手元の PC で動かす](/run-on-local-pc.md) — 現在の運用。外に出さずに会計アプリを常時使う
- [他の人にも使ってもらうとき](/deploy-to-server.md) — Cloudflare Tunnel + Access で認証を前に立てて公開する
- [データの永続化とバックアップ](/data-durability.md) — どこに何が保存され、何をどう戻すか
