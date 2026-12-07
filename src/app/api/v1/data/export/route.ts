import { NextResponse } from "next/server";
import { requireStaffPermission } from "@/infrastructure/auth/session";
import { exportOrganizationDataBundle } from "@/domain/data/export-service";
import { handleApiError } from "../../_helpers";

export async function GET() {
  try {
    const session = await requireStaffPermission("data:export");
    const bundle = await exportOrganizationDataBundle({
      organizationId: session.organizationId,
      actorUserId: session.userId,
      actorName: session.fullName,
      actorRole: session.role,
    });

    return new NextResponse(JSON.stringify(bundle, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="sav-export-${session.organizationSlug}.json"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
