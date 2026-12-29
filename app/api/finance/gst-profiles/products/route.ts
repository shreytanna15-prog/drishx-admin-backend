import { NextRequest } from "next/server";
import { adminJson, readJson } from "@/app/lib/billing/admin-route";
import { BillingError } from "@/app/lib/billing/billing-error";
import {
  assignGstProfileToProduct,
  listGstProductOverrides,
} from "@/app/lib/finance/gst-profiles";

export async function GET(req: NextRequest) {
  return adminJson(req, "GET /api/finance/gst-profiles/products", async () => {
    const sp = req.nextUrl.searchParams;
    return listGstProductOverrides({
      q: sp.get("q") ?? "",
      page: Number(sp.get("page")) || 1,
      limit: Number(sp.get("limit")) || 20,
    });
  });
}

export async function PUT(req: NextRequest) {
  return adminJson(req, "PUT /api/finance/gst-profiles/products", async (ctx) => {
    const body = await readJson(req);
    if (typeof body.lensProductId !== "string" || !body.lensProductId) {
      throw new BillingError("lensProductId is required.");
    }
    const gstProfileId = typeof body.gstProfileId === "string" && body.gstProfileId ? body.gstProfileId : null;
    return assignGstProfileToProduct(body.lensProductId, gstProfileId, ctx);
  });
}
