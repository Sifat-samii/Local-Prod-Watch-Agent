import type { PrismaClient } from "@prisma/client";
import { normalizeTargetKey, resolveCategoryTimings, type CategoryTimingsInput } from "./client-target-times";

export const COMPLETED_ORDER_STATUSES = new Set(["qc_done", "final_qc", "final_qc_completed", "ready_to_upload"]);

export function isActiveOrderStatus(status: string): boolean {
  return !COMPLETED_ORDER_STATUSES.has(status);
}

export function clientNameMatches(clientNameKey: string, clientName: string | null | undefined): boolean {
  if (!clientName?.trim()) return false;
  return normalizeTargetKey(clientName) === clientNameKey;
}

type ClientOrderStatsInput = {
  clientName: string | null;
  status: string;
  registeredAt: Date;
};

export function computeClientOrderStats(
  nameKey: string,
  orders: ClientOrderStatsInput[]
) {
  const matched = orders.filter((o) => clientNameMatches(nameKey, o.clientName));
  const totalOrders = matched.length;
  const activeOrders = matched.filter((o) => isActiveOrderStatus(o.status)).length;
  const completedOrders = matched.filter((o) => COMPLETED_ORDER_STATUSES.has(o.status)).length;
  const lastOrderDate =
    matched.length > 0
      ? matched.reduce((max, o) => (o.registeredAt > max ? o.registeredAt : max), matched[0]!.registeredAt)
      : null;

  return { totalOrders, activeOrders, completedOrders, lastOrderDate };
}

export async function ensureClientForName(prisma: PrismaClient, name: string) {
  const trimmed = name.trim();
  const nameKey = normalizeTargetKey(trimmed);
  return prisma.client.upsert({
    where: { nameKey },
    create: { name: trimmed, nameKey, status: "active" },
    update: { name: trimmed },
  });
}

export async function syncClientsFromExistingData(prisma: PrismaClient): Promise<number> {
  const [targetRows, orderClients, mainOrderClients] = await Promise.all([
    prisma.clientCategoryTargetTime.findMany({
      distinct: ["clientNameKey"],
      select: { clientName: true },
    }),
    prisma.order.findMany({ where: { clientName: { not: null } }, select: { clientName: true }, distinct: ["clientName"] }),
    prisma.mainOrder.findMany({ where: { clientName: { not: null } }, select: { clientName: true }, distinct: ["clientName"] }),
  ]);

  const names = new Set<string>();
  for (const row of targetRows) names.add(row.clientName);
  for (const row of orderClients) if (row.clientName) names.add(row.clientName);
  for (const row of mainOrderClients) if (row.clientName) names.add(row.clientName);

  let count = 0;
  for (const name of names) {
    await ensureClientForName(prisma, name);
    count++;
  }

  const clients = await prisma.client.findMany({ select: { id: true, nameKey: true } });
  const clientIdByKey = new Map(clients.map((c) => [c.nameKey, c.id]));

  const unlinked = await prisma.clientCategoryTargetTime.findMany({
    where: { clientId: null },
    select: { id: true, clientNameKey: true },
  });

  for (const row of unlinked) {
    const clientId = clientIdByKey.get(row.clientNameKey);
    if (clientId) {
      await prisma.clientCategoryTargetTime.update({
        where: { id: row.id },
        data: { clientId },
      });
    }
  }

  return count;
}

export async function getClientOrderStats(prisma: PrismaClient, nameKey: string) {
  const orders = await prisma.order.findMany({
    where: { clientName: { not: null } },
    select: { clientName: true, status: true, registeredAt: true },
  });

  return computeClientOrderStats(nameKey, orders);
}

export async function getGlobalClientSummary(prisma: PrismaClient) {
  const [totalClients, totalCategories, orders] = await Promise.all([
    prisma.client.count(),
    prisma.clientCategoryTargetTime.count(),
    prisma.order.findMany({
      where: { clientName: { not: null } },
      select: { status: true },
    }),
  ]);

  const totalOrdersLinked = orders.length;
  const activeOrders = orders.filter((o) => isActiveOrderStatus(o.status)).length;

  return { totalClients, totalCategories, totalOrdersLinked, activeOrders };
}

export type CreateClientInput = {
  name: string;
  code?: string | null;
  contactPerson?: string | null;
  email?: string | null;
  phone?: string | null;
  status?: string | null;
};

export function validateCreateClientInput(input: CreateClientInput) {
  const name = input.name?.trim();
  if (!name) throw new Error("Client name is required");

  const status = (input.status?.trim() || "active").toLowerCase();
  if (status !== "active" && status !== "inactive") {
    throw new Error("Status must be active or inactive");
  }

  return {
    name,
    nameKey: normalizeTargetKey(name),
    code: input.code?.trim() || null,
    contactPerson: input.contactPerson?.trim() || null,
    email: input.email?.trim() || null,
    phone: input.phone?.trim() || null,
    status,
  };
}

export type UpsertCategoryInput = CategoryTimingsInput & {
  imageCategory: string;
};

export function validateUpsertCategoryInput(input: UpsertCategoryInput) {
  const imageCategory = input.imageCategory?.trim();
  if (!imageCategory) throw new Error("Category name is required");

  const timings = resolveCategoryTimings(input);
  return {
    imageCategory,
    imageCategoryKey: normalizeTargetKey(imageCategory),
    ...timings,
  };
}
