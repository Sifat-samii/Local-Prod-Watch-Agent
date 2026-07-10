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

export type { SessionUser };

const SESSION_COOKIE = "pt_session";
const SESSION_MAX_AGE = 60 * 60 * 24 * 7;
const SESSION_MAX_AGE_MS = SESSION_MAX_AGE * 1000;
const SEEDED_LOGIN_PASSWORD = "password";

type SessionPayload = SessionUser & {
  exp: number;
};

function isUserRole(role: string): role is UserRole {
  return role === "admin" || role === "shift_incharge";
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
    return { id: parsed.id, username: parsed.username, role: parsed.role as UserRole };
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

  const employeeId = employeeIdFromAssignmentLabel(user.username);
  if (employeeId) {
    const employee = await prisma.employee.findUnique({ where: { employeeId } });
    const role = employee ? getLoginRoleForDesignation(employee.designation) : null;
    if (!role || user.role !== role) return null;
  }

  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) return null;
  return { id: user.id, username: user.username, role: user.role as UserRole };
}

export async function loginUserByEmployeeId(employeeId: string, password: string): Promise<SessionUser | null> {
  const normalizedEmployeeId = employeeId.trim();
  if (!normalizedEmployeeId) return null;

  const dbEmployee = await prisma.employee.findUnique({ where: { employeeId: normalizedEmployeeId } });
  const seedEmployee = findSeedEmployeeById(normalizedEmployeeId);
  const employee = dbEmployee ?? seedEmployee;
  if (!employee) return null;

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

    return { id: createdUser.id, username: createdUser.username, role: createdUser.role as UserRole };
  }

  if (user.role !== role) return null;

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

  return { id: user.id, username: user.username, role: user.role as UserRole };
}

export async function setSession(user: SessionUser) {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, encodeSession(user), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: SESSION_MAX_AGE,
    path: "/",
  });
}

export async function clearSession() {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE);
}

export async function validateSessionUser(session: SessionUser): Promise<SessionUser | null> {
  const user = await prisma.user.findUnique({
    where: { id: session.id },
    select: { id: true, username: true, role: true },
  });

  if (!user || !isUserRole(user.role)) return null;

  const employeeId = employeeIdFromAssignmentLabel(user.username);
  if (employeeId) {
    const employee = await prisma.employee.findUnique({
      where: { employeeId },
      select: { designation: true },
    });
    const role = employee ? getLoginRoleForDesignation(employee.designation) : null;
    if (role !== user.role) return null;
  }

  return {
    id: user.id,
    username: user.username,
    role: user.role,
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
