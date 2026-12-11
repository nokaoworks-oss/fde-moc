import { AccessView } from "@/components/access-view";
import { currentRole } from "@/lib/accounts/context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function AccessPage() {
  return <AccessView role={await currentRole()} />;
}
