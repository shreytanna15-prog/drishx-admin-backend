import { NextRequest } from "next/server";
import { adminJson } from "@/app/lib/billing/admin-route";
import { billActor } from "@/app/lib/billing/bill-route";
import { handoverBill } from "@/app/lib/billing/handover-bill";

export async function POST(req: NextRequest, { params }: { params: Promise<{ invoiceId: string }> }) {
  return adminJson(req, "POST /api/finance/bills/[invoiceId]/handover", async (ctx) =>
    handoverBill((await params).invoiceId, billActor(ctx))
  );
}
