import { NextResponse } from "next/server";
import { requireStaffPermission } from "@/infrastructure/auth/session";
import { getOrganizationReport } from "@/domain/reports/service";
import { handleApiError } from "../../_helpers";

export async function GET() {
  try {
    const session = await requireStaffPermission("report:read");
    const report = await getOrganizationReport(session.organizationId);
    return NextResponse.json(report);
  } catch (err) {
    return handleApiError(err);
  }
}
