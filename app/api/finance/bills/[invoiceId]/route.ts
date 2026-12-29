import { NextRequest } from "next/server";
import { adminJson, readJson } from "@/app/lib/billing/admin-route";
import { billActor, parseBillRequest } from "@/app/lib/billing/bill-route";
import { getSavedBill } from "@/app/lib/billing/saved-bill";
import { updateBill } from "@/app/lib/billing/update-bill";

type Params = { params: Promise<{ invoiceId: string }> };

export async function GET(req: NextRequest, { params }: Params) {
  return adminJson(req, "GET /api/finance/bills/[invoiceId]", async () => getSavedBill((await params).invoiceId));
}

export async function PUT(req: NextRequest, { params }: Params) {
  return adminJson(req, "PUT /api/finance/bills/[invoiceId]", async (ctx) => {
    const { invoiceId } = await params;
    return updateBill(invoiceId, await parseBillRequest(await readJson(req), invoiceId), billActor(ctx));
  });
}
