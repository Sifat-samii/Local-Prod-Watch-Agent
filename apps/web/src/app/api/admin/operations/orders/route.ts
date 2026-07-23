import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { ADMIN_ORDERS_READ_ROLES } from "@/lib/role-access";
import { parseOrderOperationsFilters } from "@/lib/operations/query";
import { listOrderOperations } from "@/lib/operations/orders-repository";
export async function GET(req:NextRequest){try{await requireSession(ADMIN_ORDERS_READ_ROLES);return NextResponse.json(await listOrderOperations(parseOrderOperationsFilters(req.nextUrl.searchParams),{includeOptions:req.nextUrl.searchParams.get("includeOptions")!=="false"}));}catch(e){const m=e instanceof Error?e.message:"Error";return NextResponse.json({error:m},{status:m==="UNAUTHORIZED"?401:m==="FORBIDDEN"?403:500});}}
