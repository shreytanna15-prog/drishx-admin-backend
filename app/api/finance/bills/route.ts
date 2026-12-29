import { NextRequest } from "next/server";
import { adminJson, readJson } from "@/app/lib/billing/admin-route";
import { billActor, parseBillRequest } from "@/app/lib/billing/bill-route";
import { createBill } from "@/app/lib/billing/create-bill";

export async function POST(req: NextRequest) {
  return adminJson(
    req,
    "POST /api/finance/bills",
    async (ctx) => createBill(await parseBillRequest(await readJson(req)), billActor(ctx)),
    201
  );
}
