import { NextRequest } from "next/server";
import { adminJson } from "@/app/lib/billing/admin-route";
import { getBillContext } from "@/app/lib/billing/bill-context";

export async function GET(req: NextRequest) {
  return adminJson(req, "GET /api/finance/bills/context", async () => {
    const params = req.nextUrl.searchParams;
    return getBillContext(params.get("customerId")?.trim() || null, params.get("date"));
  });
}
