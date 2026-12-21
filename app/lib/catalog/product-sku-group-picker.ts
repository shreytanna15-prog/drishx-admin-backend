/**
 * Storefront / admin create-order power picker DTO for ProductSkuGroup.
 */

import { prisma } from "../prisma";
import {
  allowedCylBySphFromIndex,
  axisKeyFor,
  buildSkuGroupCellIndex,
  PRODUCT_SKU_GROUP_POWER_STEP,
  type SkuGroupMemberBounds,
} from "./product-sku-group-cell-index";
import { isProductSkuGroupingEnabled } from "./product-sku-group-feature-flags";
import { steppedRange } from "./lens-product-range";

function num(d: { toNumber?: () => number } | number): number {
  return typeof d === "number" ? d : Number(d);
}

export type GroupedPickerDto =
  | {
      groupingEnabled: boolean;
      mode: "legacy_list";
      /** Set when an ACTIVE group could not be used and the safe legacy list was served. */
      degraded?: {
        reason: "COLLISION" | "INSUFFICIENT_MEMBERS";
        productId: string;
        groupId: string;
        messages: string[];
      };
    }
  | {
      groupingEnabled: true;
      mode: "grouped";
      group: {
        id: string;
        productId: string;
        label: string;
        primaryVariantId: string | null;
        sellingPrice: number;
        axes: number[];
        sphMin: number;
        sphMax: number;
        cylMin: number;
        cylMax: number;
        members: Array<{
          variantId: string;
          sphMin: number;
          sphMax: number;
          cylMin: number;
          cylMax: number;
          axis: number | null;
        }>;
      };
      sphValues: number[];
      allowedCylBySph: Record<string, number[]>;
      /** Per-axis maps when multiple axes exist. Key = axisKey ("NA" | "90" | …). */
      allowedCylBySphByAxis: Record<string, Record<string, number[]>>;
    };

export async function getProductPowerPicker(
  productId: string
): Promise<GroupedPickerDto> {
  const groupingEnabled = isProductSkuGroupingEnabled();
  if (!groupingEnabled) {
    return { groupingEnabled: false, mode: "legacy_list" };
  }

  const group = await prisma.productSkuGroup.findUnique({
    where: { productId },
    include: {
      product: {
        select: {
          base: { select: { name: true } },
          coating: { select: { name: true } },
        },
      },
      members: {
        orderBy: { sortOrder: "asc" },
        include: {
          variant: {
            select: {
              id: true,
              skuCode: true,
              isActive: true,
              sphMin: true,
              sphMax: true,
              cylMin: true,
              cylMax: true,
              axis: true,
            },
          },
        },
      },
    },
  });

  if (!group || !group.isActive) {
    return { groupingEnabled: true, mode: "legacy_list" };
  }

  const activeMembers = group.members.filter((m) => m.variant.isActive);
  if (activeMembers.length < 2) {
    console.warn(`[sku-group-health] ${group.id} active with <2 active members; serving legacy list`);
    return {
      groupingEnabled: true,
      mode: "legacy_list",
      degraded: {
        reason: "INSUFFICIENT_MEMBERS",
        productId: group.productId,
        groupId: group.id,
        messages: ["Active group has fewer than 2 active member variants."],
      },
    };
  }

  const bounds: SkuGroupMemberBounds[] = activeMembers.map((m) => ({
    variantId: m.variant.id,
    skuCode: m.variant.skuCode,
    sphMin: num(m.variant.sphMin),
    sphMax: num(m.variant.sphMax),
    cylMin: num(m.variant.cylMin),
    cylMax: num(m.variant.cylMax),
    axis: m.variant.axis,
  }));

  const index = buildSkuGroupCellIndex(bounds);
  if (index.collisions.length > 0) {
    // Corrupt active group — fall back rather than sell wrong SKU, but say why.
    console.warn(`[sku-group-health] ${group.id} has ${index.collisions.length} colliding cell(s); serving legacy list`);
    return {
      groupingEnabled: true,
      mode: "legacy_list",
      degraded: {
        reason: "COLLISION",
        productId: group.productId,
        groupId: group.id,
        messages: ["Active group has overlapping power ranges (collision)."],
      },
    };
  }

  let sphMin = Infinity;
  let sphMax = -Infinity;
  let cylMin = Infinity;
  let cylMax = -Infinity;
  const axisSet = new Set<number>();
  for (const m of bounds) {
    sphMin = Math.min(sphMin, m.sphMin);
    sphMax = Math.max(sphMax, m.sphMax);
    cylMin = Math.min(cylMin, m.cylMin);
    cylMax = Math.max(cylMax, m.cylMax);
    if (m.axis != null) axisSet.add(m.axis);
  }

  const axes = [...axisSet].sort((a, b) => a - b);
  const axisKeys =
    axes.length > 0 ? axes.map((a) => axisKeyFor(a)) : ["NA"];

  const allowedCylBySphByAxis: Record<string, Record<string, number[]>> = {};
  for (const ak of axisKeys) {
    allowedCylBySphByAxis[ak] = allowedCylBySphFromIndex(index, ak);
  }

  const primaryAxisKey = axisKeys[0]!;
  const allowedCylBySph = allowedCylBySphByAxis[primaryAxisKey] ?? {};
  const sphValues = steppedRange(sphMin, sphMax, PRODUCT_SKU_GROUP_POWER_STEP);

  const label =
    group.name?.trim() ||
    [group.product.base?.name, group.product.coating?.name]
      .map((p) => p?.trim())
      .filter(Boolean)
      .join(" ") ||
    "Grouped product";

  return {
    groupingEnabled: true,
    mode: "grouped",
    group: {
      id: group.id,
      productId: group.productId,
      label,
      primaryVariantId: group.primaryVariantId,
      sellingPrice: num(group.sellingPrice),
      axes,
      sphMin,
      sphMax,
      cylMin,
      cylMax,
      members: bounds.map((m) => ({
        variantId: m.variantId,
        sphMin: m.sphMin,
        sphMax: m.sphMax,
        cylMin: m.cylMin,
        cylMax: m.cylMax,
        axis: m.axis ?? null,
      })),
    },
    sphValues,
    allowedCylBySph,
    allowedCylBySphByAxis,
  };
}
