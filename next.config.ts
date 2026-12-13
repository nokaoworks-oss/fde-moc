import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // DuckDB のネイティブバインディングはバンドルせず、実行時に node_modules から読む
  serverExternalPackages: ["@duckdb/node-api", "@duckdb/node-bindings"],
  // コンテナ配布用: 実行に必要な依存だけを .next/standalone にまとめる
  output: "standalone",
  // 左下の「N」（Next.js の開発ツール）は英語で、翻訳する設定が無い。開発中だと分かる印は
  // サイドバーの赤（components/app-shell.tsx）に置き換えた。コンパイル・実行時のエラーは
  // 非表示でも Next.js が画面に出す。
  devIndicators: false,
  experimental: {
    // 脆弱性が公表されたら、ビルドを止めて知らせる（`next upgrade --agent=security` が設定するもの）。
    // 黙って古いまま動き続けるより、うるさく壊れるほうがよい ―― 設定の既定と同じ考え方
    agentUpgrade: "security",
  },
};

export default nextConfig;
