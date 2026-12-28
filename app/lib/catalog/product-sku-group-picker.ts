/**
 * Storefront / admin create-order power picker DTO for ProductSkuGroup.
 */

import { Prisma } from "@prisma/client";
import { prisma } from "../prisma";
import {
  collapseVariantsToRangeCards,
  rangeCardKey,
  type RangeCardVariantInput,
} from "./catalog-range-card";
import {
  allowedCylBySphFromIndex,
  axisKeyFor,
  buildSkuGroupCellIndex,
  PRODUCT_SKU_GROUP_POWER_STEP,
  type SkuGroupMemberBounds,
} from "./product-sku-group-cell-index";
import { isProductSkuGroupingEnabled } from "./product-sku-group-feature-flags";
import { pickerModeForActiveGroupCount } from "./product-sku-group-picker-mode";
import { steppedRange } from "./lens-product-range";
import {
  skuGroupLabelFor,
  skuGroupNameProductSelect,
} from "./product-sku-group-identity";
import { buildSellPicker, type SellPickerDto } from "./product-sku-group-sell-picker";

export {
  buildSellPicker,
  type SellPickerDto,
  type SellPickerProduct,
  type SellPickerRangeOptions,
} from "./product-sku-group-sell-picker";

function num(d: { toNumber?: () => number } | number): number {
  return typeof d === "number" ? d : Number(d);
}

export { pickerModeForActiveGroupCount } from "./product-sku-group-picker-mode";

export type GroupedPickerGroup = {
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
  additions: number[];
  eyes: string[];
  members: Array<{
    variantId: string;
    sphMin: number;
    sphMax: number;
    cylMin: number;
    cylMax: number;
    axis: number | null;
    addition: number | null;
    eye: string | null;
  }>;
};

export type GroupedPickerGrouped = {
  groupingEnabled: true;
  mode: "grouped";
  group: GroupedPickerGroup;
  sphValues: number[];
  allowedCylBySph: Record<string, number[]>;
  allowedCylBySphByAxis: Record<string, Record<string, number[]>>;
};

export type GroupedPickerCard =
  | ({ kind: "group" } & Omit<GroupedPickerGrouped, "groupingEnabled" | "mode">)
  | {
      kind: "range";
      key: string;
      powerRangeId: string;
      axisId: string | null;
      axis: number | null;
      rangeLabel: string;
      displaySku: string;
      displayName: string;
      representativeVariantId: string;
      childVariantIds: string[];
      sellingPrice: number;
      sphMin: number;
      sphMax: number;
      cylMin: number;
      cylMax: number;
      additions: number[];
      eyes: string[];
    };

export type GroupedPickerDto =
  | {
      groupingEnabled: boolean;
      mode: "legacy_list";
      degraded?: {
        reason: "COLLISION" | "INSUFFICIENT_MEMBERS";
        productId: string;
        groupId: string;
        messages: string[];
      };
    }
  | GroupedPickerGrouped
  | {
      groupingEnabled: true;
      mode: "cards";
      cards: GroupedPickerCard[];
    };

const groupInclude = {
  product: { select: skuGroupNameProductSelect },
  members: {
    orderBy: { sortOrder: "asc" as const },
    include: {
      variant: {
        select: {
          id: true,
          productId: true,
          skuCode: true,
          name: true,
          isActive: true,
          sphMin: true,
          sphMax: true,
          cylMin: true,
          cylMax: true,
          axis: true,
          eye: true,
          powerRangeId: true,
          axisId: true,
          additionId: true,
          purchasePrice: true,
          sellingPrice: true,
          addition: { select: { value: true, code: true } },
        },
      },
    },
  },
};

type LoadedGroup = Prisma.ProductSkuGroupGetPayload<{
  include: typeof groupInclude;
}>;

function collapseMembersToRangeGrain<
  T extends { variant: { powerRangeId: string; axisId: string | null } },
>(members: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const member of members) {
    const key = rangeCardKey(member.variant.powerRangeId, member.variant.axisId);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(member);
  }
  return out;
}

function groupLabel(group: LoadedGroup): string {
  return skuGroupLabelFor(
    group.name,
    group.product,
    group.members.map((m) => m.variant)
  );
}

function uniqueSorted(values: number[]): number[] {
  return [...new Set(values)].sort((a, b) => a - b);
}

function buildGroupedPayload(
  group: LoadedGroup
):
  | { ok: true; payload: Omit<GroupedPickerGrouped, "groupingEnabled" | "mode"> }
  | {
      ok: false;
      reason: "COLLISION" | "INSUFFICIENT_MEMBERS";
      messages: string[];
    } {
  const activeMembers = group.members.filter((m) => m.variant.isActive);
  const rangeMembers = collapseMembersToRangeGrain(activeMembers);
  if (rangeMembers.length < 2) {
    return {
      ok: false,
      reason: "INSUFFICIENT_MEMBERS",
      messages: ["Active group has fewer than 2 range cards."],
    };
  }

  const bounds: SkuGroupMemberBounds[] = rangeMembers.map((m) => ({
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
    return {
      ok: false,
      reason: "COLLISION",
      messages: ["Active group has overlapping power ranges (collision)."],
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
  const axisKeys = axes.length > 0 ? axes.map((a) => axisKeyFor(a)) : ["NA"];
  const allowedCylBySphByAxis: Record<string, Record<string, number[]>> = {};
  for (const ak of axisKeys) {
    allowedCylBySphByAxis[ak] = allowedCylBySphFromIndex(index, ak);
  }
  const primaryAxisKey = axisKeys[0]!;
  const allowedCylBySph = allowedCylBySphByAxis[primaryAxisKey] ?? {};
  const sphValues = steppedRange(sphMin, sphMax, PRODUCT_SKU_GROUP_POWER_STEP);

  const additions = uniqueSorted(
    activeMembers.flatMap((m) =>
      m.variant.addition?.value != null ? [Number(m.variant.addition.value)] : []
    )
  );
  const eyes = [
    ...new Set(
      activeMembers.flatMap((m) => (m.variant.eye ? [m.variant.eye] : []))
    ),
  ];

  return {
    ok: true,
    payload: {
      group: {
        id: group.id,
        productId: group.productId,
        label: groupLabel(group),
        primaryVariantId: group.primaryVariantId,
        sellingPrice: num(group.sellingPrice),
        axes,
        sphMin,
        sphMax,
        cylMin,
        cylMax,
        additions,
        eyes,
        members: activeMembers.map((m) => ({
          variantId: m.variant.id,
          sphMin: num(m.variant.sphMin),
          sphMax: num(m.variant.sphMax),
          cylMin: num(m.variant.cylMin),
          cylMax: num(m.variant.cylMax),
          axis: m.variant.axis ?? null,
          addition:
            m.variant.addition?.value != null
              ? Number(m.variant.addition.value)
              : null,
          eye: m.variant.eye,
        })),
      },
      sphValues,
      allowedCylBySph,
      allowedCylBySphByAxis,
    },
  };
}

function leftoverRangeCards(
  variants: RangeCardVariantInput[],
  groupedKeys: Set<string>
): GroupedPickerCard[] {
  return collapseVariantsToRangeCards(variants)
    .filter((card) => card.isActive && !groupedKeys.has(card.key))
    .map((card) => {
      const additions = uniqueSorted(
        card.children.flatMap((child) =>
          child.addition?.value != null ? [Number(child.addition.value)] : []
        )
      );
      const eyes = [
        ...new Set(
          card.children.flatMap((child) => (child.eye ? [child.eye] : []))
        ),
      ];
      return {
        kind: "range" as const,
        key: card.key,
        powerRangeId: card.powerRangeId,
        axisId: card.axisId,
        axis: card.axis,
        rangeLabel: card.rangeLabel,
        displaySku: card.displaySku,
        displayName: card.displayName,
        representativeVariantId: card.representative.id,
        childVariantIds: card.childVariantIds,
        sellingPrice: card.sellingPrice,
        sphMin: card.representative.sphMin,
        sphMax: card.representative.sphMax,
        cylMin: card.representative.cylMin,
        cylMax: card.representative.cylMax,
        additions,
        eyes,
      };
    });
}

export async function getProductPowerPicker(
  productId: string,
  options?: { view?: string | null; rangeKey?: string | null }
): Promise<GroupedPickerDto | SellPickerDto> {
  const groupingEnabled = isProductSkuGroupingEnabled();
  if (!groupingEnabled) {
    return { groupingEnabled: false, mode: "legacy_list" };
  }

  const groups = await prisma.productSkuGroup.findMany({
    where: { productId, isActive: true },
    include: groupInclude,
    orderBy: { createdAt: "asc" },
  });

  const mode = pickerModeForActiveGroupCount(groups.length);
  if (mode === "legacy_list") {
    return { groupingEnabled: true, mode: "legacy_list" };
  }

  if (options?.view === "sell") {
    const variants = await prisma.lensProductVariant.findMany({
      where: { productId, isActive: true },
      include: { addition: { select: { code: true, value: true } } },
    });
    const product = groups[0]!.product;
    const inputs: RangeCardVariantInput[] = variants.map((v) => ({
      id: v.id,
      productId: v.productId,
      powerRangeId: v.powerRangeId,
      axisId: v.axisId,
      additionId: v.additionId,
      skuCode: v.skuCode,
      name: v.name,
      sphMin: num(v.sphMin),
      sphMax: num(v.sphMax),
      cylMin: num(v.cylMin),
      cylMax: num(v.cylMax),
      axis: v.axis,
      eye: v.eye,
      purchasePrice: num(v.purchasePrice),
      sellingPrice: num(v.sellingPrice),
      isActive: v.isActive,
      addition: v.addition
        ? { code: v.addition.code, value: num(v.addition.value) }
        : null,
      product,
    }));
    const idsByCard = new Map<string, string[]>();
    for (const v of inputs) {
      const key = rangeCardKey(v.powerRangeId, v.axisId);
      const list = idsByCard.get(key);
      if (list) list.push(v.id);
      else idsByCard.set(key, [v.id]);
    }
    const dto = buildSellPicker(
      inputs,
      groups.map((g) => ({
        id: g.id,
        productId: g.productId,
        label: groupLabel(g),
        sellingPrice: num(g.sellingPrice),
        memberVariantIds: collapseMembersToRangeGrain(g.members).flatMap(
          (m) =>
            idsByCard.get(rangeCardKey(m.variant.powerRangeId, m.variant.axisId)) ??
            []
        ),
      })),
      options.rangeKey
    );
    const present = new Set(dto.products.map((p) => p.groupId));
    const flagged = new Set(dto.degraded.map((d) => d.groupId));
    for (const g of groups) {
      if (!present.has(g.id) && !flagged.has(g.id)) {
        dto.degraded.push({
          reason: "INSUFFICIENT_MEMBERS",
          productId: g.productId,
          groupId: g.id,
          label: groupLabel(g),
          messages: ["Active group has fewer than 2 range cards."],
        });
      }
    }
    for (const d of dto.degraded) {
      console.warn(`[sku-group-health] ${d.groupId} ${d.reason}; omitting from sell picker`);
    }
    return dto;
  }

  if (mode === "grouped") {
    const group = groups[0]!;
    const built = buildGroupedPayload(group);
    if (!built.ok) {
      console.warn(
        `[sku-group-health] ${group.id} ${built.reason}; serving legacy list`
      );
      return {
        groupingEnabled: true,
        mode: "legacy_list",
        degraded: {
          reason: built.reason,
          productId: group.productId,
          groupId: group.id,
          messages: built.messages,
        },
      };
    }
    return {
      groupingEnabled: true,
      mode: "grouped",
      ...built.payload,
    };
  }

  const groupedKeys = new Set<string>();
  const cards: GroupedPickerCard[] = [];
  for (const group of groups) {
    const built = buildGroupedPayload(group);
    if (!built.ok) {
      console.warn(
        `[sku-group-health] ${group.id} ${built.reason}; omitting from cards picker`
      );
      continue;
    }
    for (const member of group.members) {
      groupedKeys.add(
        rangeCardKey(member.variant.powerRangeId, member.variant.axisId)
      );
    }
    cards.push({ kind: "group", ...built.payload });
  }

  const variants = await prisma.lensProductVariant.findMany({
    where: { productId, isActive: true },
    include: {
      addition: { select: { code: true, value: true } },
      product: {
        select: {
          family: { select: { code: true } },
          base: { select: { code: true } },
          material: { select: { code: true } },
          index: { select: { code: true } },
          color: { select: { name: true, code: true } },
          coating: { select: { name: true, code: true } },
        },
      },
    },
  });

  const rangeInputs: RangeCardVariantInput[] = variants.map((v) => ({
    id: v.id,
    productId: v.productId,
    powerRangeId: v.powerRangeId,
    axisId: v.axisId,
    additionId: v.additionId,
    skuCode: v.skuCode,
    name: v.name,
    sphMin: num(v.sphMin),
    sphMax: num(v.sphMax),
    cylMin: num(v.cylMin),
    cylMax: num(v.cylMax),
    axis: v.axis,
    eye: v.eye,
    purchasePrice: num(v.purchasePrice),
    sellingPrice: num(v.sellingPrice),
    isActive: v.isActive,
    rangeLabel: `${num(v.sphMin).toFixed(2)}/${num(v.cylMin).toFixed(2)}`,
    addition: v.addition
      ? { code: v.addition.code, value: num(v.addition.value) }
      : null,
    product: v.product,
  }));

  cards.push(...leftoverRangeCards(rangeInputs, groupedKeys));

  return { groupingEnabled: true, mode: "cards", cards };
}
