import { promises as fs } from "fs";
import path from "path";
import { aiScenarioFile, type AiScenarioFile } from "@/lib/ai/types";

/** AI シナリオ台本（defs）を読み込み・検証する（server専用）。 */
export async function loadScenarios(): Promise<AiScenarioFile> {
  const p = path.join(process.cwd(), "defs", "ai-scenarios.json");
  return aiScenarioFile.parse(JSON.parse(await fs.readFile(p, "utf8")));
}
