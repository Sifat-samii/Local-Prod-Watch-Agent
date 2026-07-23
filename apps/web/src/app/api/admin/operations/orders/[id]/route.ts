import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { ADMIN_ORDERS_READ_ROLES } from "@/lib/role-access";
import { getOrderOperationsDetail } from "@/lib/operations/order-detail";
export async function GET(req:NextRequest,ctx:{params:Promise<{id:string}>}){try{await requireSession(ADMIN_ORDERS_READ_ROLES);const {id}=await ctx.params;const data=await getOrderOperationsDetail(id,req.nextUrl.searchParams.get("tab")||"overview");return data?NextResponse.json(data):NextResponse.json({error:"Not found"},{status:404});}catch(e){const m=e instanceof Error?e.message:"Error";return NextResponse.json({error:m},{status:m==="UNAUTHORIZED"?401:m==="FORBIDDEN"?403:500});}}
