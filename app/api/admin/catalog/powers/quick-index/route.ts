import { NextRequest } from "next/server";
import { adminJson } from "@/app/lib/billing/admin-route";
import { withDbRetry } from "@/app/lib/prisma";
import { listQuickIndexCatalogPowers } from "@/app/lib/catalog/shop-stock";

export async function GET(req: NextRequest) {
  return adminJson(req, "GET /api/admin/catalog/powers/quick-index", () =>
    withDbRetry(() => listQuickIndexCatalogPowers())
  );
}
