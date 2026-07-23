import { NextRequest, NextResponse } from "next/server";
import { loginUserByEmployeeId, setSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  findSeedEmployeeById,
  getLoginRoleForDesignation,
} from "@/lib/employee-directory";
import {
  checkLoginRateLimit,
  loginRateLimitKey,
  recordFailedLogin,
  recordSuccessfulLogin,
} from "@/lib/login-rate-limit";
import { isSameOriginRequest } from "@/lib/request-security";

function getClientId(req: NextRequest): string {
  const forwardedFor = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwardedFor || req.headers.get("x-real-ip") || "local";
}

export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) {
    return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  }

  const body = await req.json();
  const employeeId = String(body.employeeId ?? "").trim();
  const { password } = body;
  if (!employeeId || !password) {
    return NextResponse.json({ error: "Employee ID and password required" }, { status: 400 });
  }

  const rateLimitKey = loginRateLimitKey(getClientId(req), employeeId);
  const limit = checkLoginRateLimit(rateLimitKey);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too many login attempts. Please try again later." },
      {
        status: 429,
        headers: { "Retry-After": String(limit.retryAfterSeconds) },
      }
    );
  }

  const dbEmployee = await prisma.employee.findUnique({ where: { employeeId } });
  const employee = dbEmployee ?? findSeedEmployeeById(employeeId);
  if (!employee) {
    const failedLimit = recordFailedLogin(rateLimitKey);
    return NextResponse.json(
      { error: "Invalid credentials" },
      {
        status: 401,
        headers: failedLimit.allowed ? undefined : { "Retry-After": String(failedLimit.retryAfterSeconds) },
      }
    );
  }

  if (dbEmployee && dbEmployee.isActive === false) {
    return NextResponse.json({ error: "This employee account is inactive" }, { status: 403 });
  }

  if (!getLoginRoleForDesignation(employee.designation)) {
    return NextResponse.json({ error: "This employee is not allowed to sign in" }, { status: 403 });
  }

  const user = await loginUserByEmployeeId(employeeId, password);
  if (!user) {
    const failedLimit = recordFailedLogin(rateLimitKey);
    return NextResponse.json(
      { error: "Invalid credentials" },
      {
        status: 401,
        headers: failedLimit.allowed ? undefined : { "Retry-After": String(failedLimit.retryAfterSeconds) },
      }
    );
  }
  recordSuccessfulLogin(rateLimitKey);
  await setSession(user);
  return NextResponse.json({ user });
}
