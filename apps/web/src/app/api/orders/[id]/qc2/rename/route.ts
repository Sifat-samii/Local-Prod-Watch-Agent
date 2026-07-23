import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { FLOOR_LEAD_ROLES } from "@/lib/role-access";
import { renameFinalDoneFiles, type Qc2RenameMode, type Qc2RenameRequestItem } from "@/lib/qc2-rename";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireSession(FLOOR_LEAD_ROLES);
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const mode: Qc2RenameMode = body.mode === "execute" ? "execute" : "dry_run";
    const renames: Qc2RenameRequestItem[] = Array.isArray(body.renames) ? body.renames : [];

    const result = await renameFinalDoneFiles(id, renames, {
      mode,
      triggeredById: session.id,
    });

    if (!result.ok && result.error === "Order not found") {
      return NextResponse.json({ error: result.error }, { status: 404 });
    }
    if (!result.ok && result.renamed === 0 && result.failed === 0) {
      // Nothing valid to do (bad input / no delivered files / no path).
      return NextResponse.json({ ...result }, { status: 400 });
    }
    if (!result.ok) {
      return NextResponse.json({ ...result }, { status: 207 });
    }

    return NextResponse.json(result);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error";
    if (msg === "UNAUTHORIZED") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (msg === "FORBIDDEN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
