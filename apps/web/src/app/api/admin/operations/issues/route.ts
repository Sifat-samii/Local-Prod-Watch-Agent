import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { resolveAnalyticsRequestContext } from "@/lib/analytics/request-context";
import { parseIssueOperationsFilters } from "@/lib/operations/query";
import { listIssueOperations } from "@/lib/operations/issues-repository";
export async function GET(req:NextRequest){try{const user=await requireSession(["admin"]);const resolved=await resolveAnalyticsRequestContext({searchParams:req.nextUrl.searchParams,user});if("error" in resolved)return NextResponse.json({error:resolved.error},{status:400});const filters=parseIssueOperationsFilters(req.nextUrl.searchParams,resolved.context.filters);return NextResponse.json(await listIssueOperations(filters,resolved.context.window,resolved.context.now,{includeOptions:req.nextUrl.searchParams.get("includeOptions")!=="false"}));}catch(e){const m=e instanceof Error?e.message:"Error";return NextResponse.json({error:m},{status:m==="UNAUTHORIZED"?401:m==="FORBIDDEN"?403:500});}}
