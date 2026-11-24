import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // DuckDB のネイティブバインディングはバンドルせず、実行時に node_modules から読む
  serverExternalPackages: ["@duckdb/node-api", "@duckdb/node-bindings"],
  // コンテナ配布用: 実行に必要な依存だけを .next/standalone にまとめる
  output: "standalone",
  experimental: {
    // 脆弱性が公表されたら、ビルドを止めて知らせる（`next upgrade --agent=security` が設定するもの）。
    // 黙って古いまま動き続けるより、うるさく壊れるほうがよい ―― 設定の既定と同じ考え方
    agentUpgrade: "security",
  },
};

export default nextConfig;
