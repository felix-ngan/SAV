import { PortalTracker } from "@/components/portal/PortalTracker";

export const dynamic = "force-dynamic";

export default async function PortalTrackPage(context: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await context.params;
  return <PortalTracker token={token} />;
}
