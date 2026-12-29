import { NextRequest } from "next/server";
import { adminJson, readJson } from "@/app/lib/billing/admin-route";
import {
  deleteGstProfile,
  setDefaultGstProfile,
  updateGstProfile,
} from "@/app/lib/finance/gst-profiles";

type Params = { params: Promise<{ id: string }> };

export async function PUT(req: NextRequest, { params }: Params) {
  return adminJson(req, "PUT /api/finance/gst-profiles/[id]", async (ctx) => {
    const { id } = await params;
    return updateGstProfile(id, await readJson(req), ctx);
  });
}

/** Marks this profile as the default. */
export async function PATCH(req: NextRequest, { params }: Params) {
  return adminJson(req, "PATCH /api/finance/gst-profiles/[id]", async (ctx) => {
    const { id } = await params;
    return setDefaultGstProfile(id, ctx);
  });
}

export async function DELETE(req: NextRequest, { params }: Params) {
  return adminJson(req, "DELETE /api/finance/gst-profiles/[id]", async (ctx) => {
    const { id } = await params;
    return deleteGstProfile(id, ctx);
  });
}
