import { NextRequest, NextResponse } from "next/server";
import { getSessionOrUnauthorized } from "@/app/lib/session-auth";
import { prisma, withDbRetry } from "@/app/lib/prisma";
import {
  getCompanyFinanceSettings,
} from "@/app/lib/finance/company-settings";
import { AuditAction, AuditModule, recordAuditEvent } from "@/app/lib/audit";
import {
  lockGstProfiles,
  syncDefaultGstProfileFromSettings,
} from "@/app/lib/finance/gst-profiles";
import { parseGstRate, parseHsn } from "@/app/lib/finance/gst-profile-rules";
import { BillingError } from "@/app/lib/billing/billing-error";

export async function GET(req: NextRequest) {
  const auth = getSessionOrUnauthorized(req);
  if (!auth.session) {
    return auth.error;
  }
  const session = auth.session;
  if ((session.role !== "ADMIN" && session.role !== "EMPLOYEE")) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }
  const settings = await getCompanyFinanceSettings();
  return NextResponse.json(settings);
}

export async function PUT(req: NextRequest) {
  const auth = getSessionOrUnauthorized(req);
  if (!auth.session) {
    return auth.error;
  }
  const session = auth.session;
  if (session.role !== "ADMIN") {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }
  const body = await req.json();
  if (body.defaultHsnCode !== undefined || body.defaultGstRatePercent !== undefined) {
    const current = await getCompanyFinanceSettings();
    try {
      if (body.defaultHsnCode !== undefined && body.defaultHsnCode !== current.defaultHsnCode) {
        body.defaultHsnCode = parseHsn(body.defaultHsnCode);
      }
      if (body.defaultGstRatePercent !== undefined) {
        body.defaultGstRatePercent = parseGstRate(body.defaultGstRatePercent);
      }
    } catch (error) {
      if (error instanceof BillingError) {
        return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
      }
      throw error;
    }
  }
  let settings;
  try {
    settings = await withDbRetry(() =>
      prisma.$transaction(
        async (tx) => {
          await lockGstProfiles(tx);
          const saved = await tx.companyFinanceSettings.upsert({
            where: { id: "default" },
            create: {
              id: "default",
              legalName: body.legalName ?? "DrishX",
              tradeName: body.tradeName ?? null,
              addressLine1: body.addressLine1 ?? null,
              addressLine2: body.addressLine2 ?? null,
              city: body.city ?? null,
              state: body.state ?? "Gujarat",
              stateCode: body.stateCode ?? "24",
              pincode: body.pincode ?? null,
              gstin: body.gstin ?? null,
              pan: body.pan ?? null,
              phone: body.phone ?? null,
              email: body.email ?? null,
              invoiceSeriesPrefix: body.invoiceSeriesPrefix ?? "INV",
              defaultHsnCode: body.defaultHsnCode ?? "9001",
              defaultGstRatePercent: body.defaultGstRatePercent ?? 5,
              paymentTermsDays: body.paymentTermsDays ?? 30,
              bankName: body.bankName ?? null,
              bankAccountName: body.bankAccountName ?? null,
              bankAccountNumber: body.bankAccountNumber ?? null,
              bankIfsc: body.bankIfsc ?? null,
              invoiceFooterNotes: body.invoiceFooterNotes ?? null,
            },
            update: {
              legalName: body.legalName,
              tradeName: body.tradeName,
              addressLine1: body.addressLine1,
              addressLine2: body.addressLine2,
              city: body.city,
              state: body.state,
              stateCode: body.stateCode,
              pincode: body.pincode,
              gstin: body.gstin,
              pan: body.pan,
              phone: body.phone,
              email: body.email,
              invoiceSeriesPrefix: body.invoiceSeriesPrefix,
              defaultHsnCode: body.defaultHsnCode,
              defaultGstRatePercent: body.defaultGstRatePercent,
              paymentTermsDays: body.paymentTermsDays,
              bankName: body.bankName,
              bankAccountName: body.bankAccountName,
              bankAccountNumber: body.bankAccountNumber,
              bankIfsc: body.bankIfsc,
              invoiceFooterNotes: body.invoiceFooterNotes,
            },
          });
          await syncDefaultGstProfileFromSettings(tx, saved);
          return saved;
        },
        { maxWait: 15_000, timeout: 60_000 }
      )
    );
  } catch (error) {
    const prismaCode =
      error && typeof error === "object" && "code" in error
        ? String((error as { code?: unknown }).code ?? "")
        : "";
    if (prismaCode === "P2028") {
      return NextResponse.json(
        { error: "Database is busy. Please try again in a moment.", code: "DB_BUSY" },
        { status: 503 }
      );
    }
    throw error;
  }

  await recordAuditEvent(prisma, {
    action: AuditAction.SETTINGS_UPDATED,
    module: AuditModule.FINANCE,
    entityType: "CompanyFinanceSettings",
    entityId: "default",
    actor: {
      actorType: "HUMAN",
      actorUserId: session.userId,
      actorName: null,
    },
    message: "Company finance settings updated",
  }).catch(() => undefined);

  return NextResponse.json(settings);
}
