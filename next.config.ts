import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // DuckDB のネイティブバインディングはバンドルせず、実行時に node_modules から読む
  serverExternalPackages: ["@duckdb/node-api", "@duckdb/node-bindings"],
  // コンテナ配布用: 実行に必要な依存だけを .next/standalone にまとめる
  output: "standalone",
};

export default nextConfig;
