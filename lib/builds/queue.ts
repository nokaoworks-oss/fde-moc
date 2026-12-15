import { runBuild } from "@/lib/builds/run";
import type { Build } from "@/lib/builds/store";

export async function submitBuild(input: {
  target: string;
  executor: string;
  branch: string;
}): Promise<Build> {
  return runBuild(input);
}
