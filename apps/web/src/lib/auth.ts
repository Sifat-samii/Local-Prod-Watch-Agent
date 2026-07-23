import { cookies } from "next/headers";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import { prisma } from "./db";
import type { UserRole, SessionUser } from "./session-types";
import {
  employeeIdFromAssignmentLabel,
  findSeedEmployeeById,
  getLoginRoleForDesignation,
} from "./employee-directory";
import { getSessionCookieAttributes } from "./session-cookie";

export type { SessionUser };

const SESSION_COOKIE = "pt_session";
const SESSION_MAX_AGE_MS = 60 * 60 * 24 * 7 * 1000;
const SEEDED_LOGIN_PASSWORD = "password";

type SessionPayload = SessionUser & {
  exp: number;
};

import { isUserRole } from "@/lib/role-access";

export function getSessionEmployeeId(session: SessionUser): string | null {
  return employeeIdFromAssignmentLabel(session.username);
}

function getSessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret) {
    throw new Error("SESSION_SECRET is required");
  }
  return secret;
}

function base64url(input: string | Buffer): string {
  return Buffer.from(input).toString("base64url");
}

function signPayload(payload: string): string {
  return crypto.createHmac("sha256", getSessionSecret()).update(payload).digest("base64url");
}

export function encodeSession(user: SessionUser, now = Date.now()): string {
  const payloadData: SessionPayload = {
    ...user,
    exp: now + SESSION_MAX_AGE_MS,
  };
  const payload = base64url(JSON.stringify(payloadData));
  return `${payload}.${signPayload(payload)}`;
}

export function decodeSession(raw: string, now = Date.now()): SessionUser | null {
  const [payload, signature] = raw.split(".");
  if (!payload || !signature) return null;

  const expected = signPayload(payload);
  const actual = Buffer.from(signature);
  const expectedBuf = Buffer.from(expected);
  if (actual.length !== expectedBuf.length || !crypto.timingSafeEqual(actual, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Partial<SessionPayload>;
    if (!parsed.id || !parsed.username || !parsed.role || typeof parsed.exp !== "number") return null;
    if (parsed.exp <= now) return null;
    return {
      id: parsed.id,
      username: parsed.username,
      role: parsed.role as UserRole,
      ...(typeof parsed.designation === "string" && parsed.designation
        ? { designation: parsed.designation }
        : {}),
    };
  } catch {
    return null;
  }
}

export async function loginUser(username: string, password: string): Promise<SessionUser | null> {
  const normalizedUsername = username.trim();
  const user =
    (await prisma.user.findUnique({ where: { username: normalizedUsername } })) ??
    (await prisma.user
      .findMany()
      .then((users) => users.find((u) => u.username.toLowerCase() === normalizedUsername.toLowerCase()) ?? null));
  if (!user) return null;

  let designation: string | undefined;
  const employeeId = employeeIdFromAssignmentLabel(user.username);
  if (employeeId) {
    const employee = await prisma.employee.findUnique({ where: { employeeId } });
    const role = employee ? getLoginRoleForDesignation(employee.designation) : null;
    if (!role) return null;
    if (user.role !== role) {
      await prisma.user.update({
        where: { id: user.id },
        data: { role },
      });
      user.role = role;
    }
    designation = employee?.designation;
  }

  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) return null;
  return {
    id: user.id,
    username: user.username,
    role: user.role as UserRole,
    ...(designation ? { designation } : {}),
  };
}

export async function loginUserByEmployeeId(employeeId: string, password: string): Promise<SessionUser | null> {
  const normalizedEmployeeId = employeeId.trim();
  if (!normalizedEmployeeId) return null;

  const dbEmployee = await prisma.employee.findUnique({ where: { employeeId: normalizedEmployeeId } });
  const seedEmployee = findSeedEmployeeById(normalizedEmployeeId);
  const employee = dbEmployee ?? seedEmployee;
  if (!employee) return null;
  if (dbEmployee && dbEmployee.isActive === false) return null;

  const role = getLoginRoleForDesignation(employee.designation);
  if (!role) return null;

  const expectedUsername = `${employee.name}_${employee.employeeId}`;
  const user =
    (await prisma.user.findUnique({ where: { username: expectedUsername } })) ??
    (await prisma.user
      .findMany()
      .then(
        (users) =>
          users.find((candidate) => employeeIdFromAssignmentLabel(candidate.username) === normalizedEmployeeId) ?? null
      ));
  if (!user) {
    if (dbEmployee || !seedEmployee || password !== SEEDED_LOGIN_PASSWORD) return null;

    await prisma.employee.upsert({
      where: { employeeId: seedEmployee.employeeId },
      create: seedEmployee,
      update: {
        name: seedEmployee.name,
        designation: seedEmployee.designation,
      },
    });

    const createdUser = await prisma.user.create({
      data: {
        username: expectedUsername,
        passwordHash: await bcrypt.hash(SEEDED_LOGIN_PASSWORD, 10),
        role,
      },
    });

    return {
      id: createdUser.id,
      username: createdUser.username,
      role: createdUser.role as UserRole,
      designation: seedEmployee.designation,
    };
  }

  if (user.role !== role) {
    await prisma.user.update({
      where: { id: user.id },
      data: { role },
    });
  }

  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) return null;

  if (!dbEmployee && seedEmployee) {
    await prisma.employee.upsert({
      where: { employeeId: seedEmployee.employeeId },
      create: seedEmployee,
      update: {
        name: seedEmployee.name,
        designation: seedEmployee.designation,
      },
    });
  }

  return {
    id: user.id,
    username: user.username,
    role,
    designation: employee.designation,
  };
}

export async function setSession(user: SessionUser) {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, encodeSession(user), getSessionCookieAttributes());
}

export async function clearSession() {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, "", getSessionCookieAttributes(0));
}

export async function validateSessionUser(session: SessionUser): Promise<SessionUser | null> {
  const user = await prisma.user.findUnique({
    where: { id: session.id },
    select: { id: true, username: true, role: true },
  });

  if (!user || !isUserRole(user.role)) return null;

  const employeeId = employeeIdFromAssignmentLabel(user.username);
  let designation: string | undefined;
  if (employeeId) {
    const employee = await prisma.employee.findUnique({
      where: { employeeId },
      select: { designation: true, isActive: true },
    });
    if (!employee || employee.isActive === false) return null;
    const role = getLoginRoleForDesignation(employee.designation);
    if (role !== user.role) return null;
    designation = employee.designation;
  }

  return {
    id: user.id,
    username: user.username,
    role: user.role,
    ...(designation ? { designation } : {}),
  };
}

export async function getSession(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const raw = cookieStore.get(SESSION_COOKIE)?.value;
  if (!raw) return null;
  const decoded = decodeSession(raw);
  if (!decoded) return null;
  return validateSessionUser(decoded);
}

export async function requireSession(roles?: UserRole[]): Promise<SessionUser> {
  const session = await getSession();
  if (!session) throw new Error("UNAUTHORIZED");
  if (roles && !roles.includes(session.role)) throw new Error("FORBIDDEN");
  return session;
}

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}
