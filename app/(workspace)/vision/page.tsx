import { VisionIngest } from "@/components/vision-ingest";

export default function VisionPage() {
  return (
    <div className="space-y-6">
      <h1 className="text-xl font-semibold tracking-tight">非構造化取込</h1>
      <VisionIngest />
    </div>
  );
}
