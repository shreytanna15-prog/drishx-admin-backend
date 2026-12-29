import { NextRequest } from "next/server";
import { adminJson, readJson } from "@/app/lib/billing/admin-route";
import { parseBillQuoteInput } from "@/app/lib/billing/bill-input";
import { quoteBill } from "@/app/lib/billing/quote-bill";

export async function POST(req: NextRequest) {
  return adminJson(req, "POST /api/finance/bills/quote", async () =>
    quoteBill(parseBillQuoteInput(await readJson(req)))
  );
}
