import { NextResponse } from "next/server";
import { z } from "zod";
import { pipelineGraph } from "@/lib/ontology/schema";
import { previewGraphNode } from "@/lib/datasets/pipeline-graph";
import { withValidation } from "@/lib/api/with-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({
  graph: pipelineGraph,
  nodeId: z.string().min(1),
});

export const POST = withValidation(body, async ({ graph, nodeId }) => {
  return NextResponse.json(await previewGraphNode(graph, nodeId));
});
