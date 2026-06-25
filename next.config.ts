import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // DuckDB のネイティブバインディングはバンドルせず、実行時に node_modules から読む
  serverExternalPackages: ["@duckdb/node-api", "@duckdb/node-bindings"],
};

export default nextConfig;
