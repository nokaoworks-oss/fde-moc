import { promises as fs } from "fs";
import path from "path";
import {
  aiScenarioFile,
  visionSampleFile,
  type AiScenarioFile,
  type VisionSampleFile,
} from "@/lib/ai/types";
import { defsDir } from "@/lib/branches/git";

/** AI シナリオ台本（defs）を読み込み・検証する（server専用）。 */
export async function loadScenarios(): Promise<AiScenarioFile> {
  const p = path.join(await defsDir(), "ai-scenarios.json");
  return aiScenarioFile.parse(JSON.parse(await fs.readFile(p, "utf8")));
}

/** Vision 台本（defs）を読み込み・検証する（server専用）。無ければ空。 */
export async function loadVisionSamples(): Promise<VisionSampleFile> {
  const p = path.join(await defsDir(), "vision-samples.json");
  try {
    return visionSampleFile.parse(JSON.parse(await fs.readFile(p, "utf8")));
  } catch {
    return { samples: [] };
  }
}
