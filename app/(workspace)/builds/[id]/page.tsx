import { BuildDetailView } from "@/components/build-detail-view";

export default async function BuildDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <BuildDetailView id={id} />;
}
