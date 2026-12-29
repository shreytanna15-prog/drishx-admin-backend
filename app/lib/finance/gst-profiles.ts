import type { Prisma } from "@prisma/client";
import { prisma, withDbRetry } from "@/app/lib/prisma";
import { AuditAction, AuditModule } from "@/app/lib/audit";
import { BillingError } from "@/app/lib/billing/billing-error";
import { billingAudit, type BillingAudit } from "@/app/lib/billing/audit";
import { getCompanyFinanceSettings, toGstProfileRef } from "./company-settings";
import { parseGstProfileInput } from "./gst-profile-rules";

type Tx = Prisma.TransactionClient;

const usageInclude = {
  _count: { select: { lensProducts: true, extraItems: true } },
} satisfies Prisma.GstProfileInclude;

function serialize(p: Prisma.GstProfileGetPayload<{ include: typeof usageInclude }>) {
  return {
    ...toGstProfileRef(p),
    isDefault: p.isDefault,
    lensProductCount: p._count.lensProducts,
    extraItemCount: p._count.extraItems,
  };
}

const GST_TX = { maxWait: 15_000, timeout: 60_000 } as const;

export async function lockGstProfiles(tx: Tx) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('gst-profiles'))`;
}

async function syncSettings(tx: Tx, profile: { hsnCode: string; gstRatePercent: unknown }) {
  await tx.companyFinanceSettings.update({
    where: { id: "default" },
    data: {
      defaultHsnCode: profile.hsnCode,
      defaultGstRatePercent: Number(profile.gstRatePercent),
    },
  });
}

/** Settings → default profile. */
export async function syncDefaultGstProfileFromSettings(
  tx: Tx,
  settings: { defaultHsnCode: string; defaultGstRatePercent: unknown }
) {
  await lockGstProfiles(tx);
  const data = {
    hsnCode: settings.defaultHsnCode,
    gstRatePercent: Number(settings.defaultGstRatePercent),
  };
  const current = await tx.gstProfile.findFirst({ where: { isDefault: true } });
  if (current) {
    await tx.gstProfile.update({ where: { id: current.id }, data });
    return;
  }
  await tx.gstProfile.create({
    data: { ...data, name: "Default lens GST", isDefault: true },
  });
}

export async function listGstProfiles() {
  const rows = await withDbRetry(() =>
    prisma.gstProfile.findMany({
      include: usageInclude,
      orderBy: [{ isDefault: "desc" }, { name: "asc" }],
    })
  );
  return rows.map(serialize);
}

async function assertNameFree(tx: Tx, name: string, exceptId?: string) {
  const clash = await tx.gstProfile.findFirst({
    where: { name: { equals: name, mode: "insensitive" }, ...(exceptId ? { id: { not: exceptId } } : {}) },
    select: { id: true },
  });
  if (clash) throw new BillingError("A GST profile with this name already exists.", 409, "GST_PROFILE_EXISTS");
}

export async function createGstProfile(body: Record<string, unknown>, audit: BillingAudit) {
  const input = parseGstProfileInput(body);
  return withDbRetry(async () => {
    await getCompanyFinanceSettings();
    return prisma.$transaction(async (tx) => {
      await lockGstProfiles(tx);
      await assertNameFree(tx, input.name);
      if (input.isDefault) {
        await tx.gstProfile.updateMany({ where: { isDefault: true }, data: { isDefault: false } });
      }
      const created = await tx.gstProfile.create({ data: input, include: usageInclude });
      if (created.isDefault) await syncSettings(tx, created);
      await billingAudit(tx, audit, {
        action: AuditAction.GST_PROFILE_CREATED,
        module: AuditModule.FINANCE,
        entityType: "GstProfile",
        entityId: created.id,
        message: `GST profile ${created.name} created`,
        context: input,
      });
      return serialize(created);
    }, GST_TX);
  });
}

export async function updateGstProfile(id: string, body: Record<string, unknown>, audit: BillingAudit) {
  const input = parseGstProfileInput(body);
  return withDbRetry(async () => {
    await getCompanyFinanceSettings();
    return prisma.$transaction(async (tx) => {
      await lockGstProfiles(tx);
      const current = await tx.gstProfile.findUnique({ where: { id } });
      if (!current) throw new BillingError("GST profile not found.", 404, "NOT_FOUND");
      await assertNameFree(tx, input.name, id);
      if (input.isDefault && !current.isDefault) {
        await tx.gstProfile.updateMany({ where: { isDefault: true }, data: { isDefault: false } });
      }
      const updated = await tx.gstProfile.update({
        where: { id },
        data: { ...input, isDefault: current.isDefault || input.isDefault },
        include: usageInclude,
      });
      if (updated.isDefault) await syncSettings(tx, updated);
      await billingAudit(tx, audit, {
        action: AuditAction.GST_PROFILE_UPDATED,
        module: AuditModule.FINANCE,
        entityType: "GstProfile",
        entityId: id,
        message: `GST profile ${updated.name} updated`,
        context: { before: toGstProfileRef(current), after: toGstProfileRef(updated) },
      });
      return serialize(updated);
    }, GST_TX);
  });
}

export async function setDefaultGstProfile(id: string, audit: BillingAudit) {
  return withDbRetry(async () => {
    await getCompanyFinanceSettings();
    return prisma.$transaction(async (tx) => {
      await lockGstProfiles(tx);
      const current = await tx.gstProfile.findUnique({ where: { id } });
      if (!current) throw new BillingError("GST profile not found.", 404, "NOT_FOUND");
      if (!current.isDefault) {
        await tx.gstProfile.updateMany({ where: { isDefault: true }, data: { isDefault: false } });
      }
      const updated = await tx.gstProfile.update({
        where: { id },
        data: { isDefault: true },
        include: usageInclude,
      });
      await syncSettings(tx, updated);
      await billingAudit(tx, audit, {
        action: AuditAction.GST_PROFILE_UPDATED,
        module: AuditModule.FINANCE,
        entityType: "GstProfile",
        entityId: id,
        message: `GST profile ${updated.name} set as default`,
      });
      return serialize(updated);
    }, GST_TX);
  });
}

export async function deleteGstProfile(id: string, audit: BillingAudit) {
  return withDbRetry(() =>
    prisma.$transaction(async (tx) => {
      await lockGstProfiles(tx);
      const current = await tx.gstProfile.findUnique({ where: { id }, include: usageInclude });
      if (!current) throw new BillingError("GST profile not found.", 404, "NOT_FOUND");
      if (current.isDefault) {
        throw new BillingError("The default GST profile cannot be deleted.", 409, "GST_PROFILE_DEFAULT");
      }
      if (current._count.lensProducts > 0 || current._count.extraItems > 0) {
        throw new BillingError(
          "This GST profile is in use. Move its products and extra items to another profile first.",
          409,
          "GST_PROFILE_IN_USE"
        );
      }
      await tx.gstProfile.delete({ where: { id } });
      await billingAudit(tx, audit, {
        action: AuditAction.GST_PROFILE_DELETED,
        module: AuditModule.FINANCE,
        entityType: "GstProfile",
        entityId: id,
        message: `GST profile ${current.name} deleted`,
        context: toGstProfileRef(current),
      });
      return { ok: true };
    }, GST_TX)
  );
}

const nameOnly = { select: { name: true } } as const;

export async function listGstProductOverrides(params: { q?: string; page?: number; limit?: number }) {
  const page = Math.max(1, Math.floor(params.page || 1));
  const limit = Math.min(100, Math.max(1, Math.floor(params.limit || 20)));
  const terms = (params.q ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 6);
  const where: Prisma.LensProductWhereInput = {
    isActive: true,
    AND: terms.map((term) => {
      const match = { name: { contains: term, mode: "insensitive" as const } };
      return {
        OR: [
          { family: match },
          { base: match },
          { material: match },
          { index: match },
          { color: match },
          { coating: match },
          { diameter: match },
        ],
      };
    }),
  };
  const [rows, total] = await withDbRetry(() =>
    Promise.all([
      prisma.lensProduct.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        select: {
          id: true,
          gstProfileId: true,
          family: nameOnly,
          base: nameOnly,
          material: nameOnly,
          index: nameOnly,
          color: nameOnly,
          coating: nameOnly,
          diameter: nameOnly,
          progressiveType: nameOnly,
        },
      }),
      prisma.lensProduct.count({ where }),
    ])
  );
  return {
    items: rows.map((r) => ({
      id: r.id,
      gstProfileId: r.gstProfileId,
      family: r.family.name,
      label: [r.base, r.material, r.index, r.color, r.coating, r.diameter, r.progressiveType]
        .flatMap((a) => (a ? [a.name] : []))
        .join(" · "),
    })),
    page,
    limit,
    total,
    hasMore: page * limit < total,
  };
}

export async function assignGstProfileToProduct(
  lensProductId: string,
  gstProfileId: string | null,
  audit: BillingAudit
) {
  return withDbRetry(() =>
    prisma.$transaction(async (tx) => {
      await lockGstProfiles(tx);
      const product = await tx.lensProduct.findUnique({ where: { id: lensProductId }, select: { id: true, gstProfileId: true } });
      if (!product) throw new BillingError("Lens product not found.", 404, "NOT_FOUND");
      if (gstProfileId) {
        const profile = await tx.gstProfile.findUnique({ where: { id: gstProfileId }, select: { id: true } });
        if (!profile) throw new BillingError("GST profile not found.", 404, "NOT_FOUND");
      }
      await tx.lensProduct.update({ where: { id: lensProductId }, data: { gstProfileId } });
      await billingAudit(tx, audit, {
        action: AuditAction.GST_PROFILE_ASSIGNED,
        module: AuditModule.FINANCE,
        entityType: "LensProduct",
        entityId: lensProductId,
        message: gstProfileId ? "GST profile assigned to lens product" : "Lens product GST override cleared",
        context: { before: product.gstProfileId, after: gstProfileId },
      });
      return { id: lensProductId, gstProfileId };
    }, GST_TX)
  );
}
