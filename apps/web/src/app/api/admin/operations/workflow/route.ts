import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { parseWorkflowOperationsFilters } from "@/lib/operations/query";
import { listWorkflowOperations } from "@/lib/operations/workflow-repository";
export async function GET(req: NextRequest) { try { await requireSession(["admin"]); return NextResponse.json(await listWorkflowOperations(parseWorkflowOperationsFilters(req.nextUrl.searchParams), { includeOptions: req.nextUrl.searchParams.get("includeOptions") !== "false" })); } catch (e) { const m=e instanceof Error?e.message:"Error"; return NextResponse.json({error:m},{status:m==="UNAUTHORIZED"?401:m==="FORBIDDEN"?403:500}); } }
