import { NextRequest } from "next/server";
import { adminJson } from "@/app/lib/billing/admin-route";
import { setExtraItemImage } from "@/app/lib/extra-items/service";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return adminJson(req, "POST /api/admin/extra-items/[id]/image", async (ctx) => {
    const form = await req.formData().catch(() => null);
    return setExtraItemImage((await params).id, form?.get("file"), ctx);
  });
}
