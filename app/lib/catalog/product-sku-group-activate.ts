/**
 * Activate validation for ProductSkuGroup.
 */

import { rangeCardKey } from "./catalog-range-card";
import {
  buildSkuGroupCellIndex,
  cellKey,
  type SkuGroupCellIndex,
  type SkuGroupCollision,
  type SkuGroupMemberBounds,
} from "./product-sku-group-cell-index";

const MONEY_EPS = 0.005;

export type ActivateMemberInput = SkuGroupMemberBounds & {
  productId: string;
  isActive: boolean;
  sellingPrice: number;
  purchasePrice?: number;
  additionId?: string | null;
  eye?: string | null;
  powerRangeId: string;
  axisId?: string | null;
};

export type ActivateProductVariant = {
  id: string;
  powerRangeId: string;
  axisId: string | null;
  isActive: boolean;
};

export type ActivateGroupInput = {
  productId: string;
  sellingPrice: number;
  primaryVariantId: string | null | undefined;
  members: ActivateMemberInput[];
  /** Active and inactive variants on the product (sibling completeness). */
  productVariants: ActivateProductVariant[];
  /** Other active groups on the same product. */
  otherActiveGroups?: Array<{
    id: string;
    label: string;
    members: SkuGroupMemberBounds[];
  }>;
  /** @deprecated Half-group check removed; kept so older callers still type-check. */
  activeProductVariantIds?: string[];
};

export type ActivateFailure = {
  code: string;
  message: string;
};

export type ActivateResult =
  | { ok: true; collisions: [] }
  | {
      ok: false;
      failures: ActivateFailure[];
      collisions: SkuGroupCollision[];
    };

function moneyEq(a: number, b: number): boolean {
  return Math.abs(a - b) < MONEY_EPS;
}

export function collapseMembersToRangeGrain(
  members: ActivateMemberInput[]
): ActivateMemberInput[] {
  const seen = new Map<string, ActivateMemberInput>();
  for (const member of members) {
    const key = rangeCardKey(member.powerRangeId, member.axisId);
    if (!seen.has(key)) seen.set(key, member);
  }
  return [...seen.values()];
}

export function findCrossGroupCollisions(
  index: SkuGroupCellIndex,
  otherMembers: SkuGroupMemberBounds[]
): SkuGroupCollision[] {
  const other = buildSkuGroupCellIndex(otherMembers);
  const skuById = new Map(otherMembers.map((m) => [m.variantId, m.skuCode ?? m.variantId]));
  const out: SkuGroupCollision[] = [];
  for (const cell of other.cells) {
    const key = cellKey(cell.axisKey, cell.sph, cell.cyl);
    const own = index.map.get(key);
    if (!own) continue;
    out.push({
      key,
      axisKey: cell.axisKey,
      sph: cell.sph,
      cyl: cell.cyl,
      variantIds: [own, cell.variantId],
      skuCodes: [own, skuById.get(cell.variantId) ?? cell.variantId],
    });
  }
  return out;
}

export function assertGroupActivatable(
  input: ActivateGroupInput
): ActivateResult {
  const failures: ActivateFailure[] = [];
  const members = input.members;
  const rangeMembers = collapseMembersToRangeGrain(members);

  if (rangeMembers.length < 2) {
    failures.push({
      code: "MIN_MEMBERS",
      message: "Activate requires at least 2 range cards.",
    });
  }

  if (!(input.sellingPrice > 0)) {
    failures.push({
      code: "GROUP_PRICE",
      message: "Group selling price must be greater than zero.",
    });
  }

  const memberIds = new Set(members.map((m) => m.variantId));
  if (!input.primaryVariantId || !memberIds.has(input.primaryVariantId)) {
    failures.push({
      code: "PRIMARY",
      message: "Primary variant must be one of the group members.",
    });
  }

  for (const m of members) {
    if (m.productId !== input.productId) {
      failures.push({
        code: "WRONG_PRODUCT",
        message: `SKU ${m.skuCode ?? m.variantId} belongs to another product.`,
      });
    }
    if (!m.isActive) {
      failures.push({
        code: "INACTIVE_MEMBER",
        message: `SKU ${m.skuCode ?? m.variantId} is inactive.`,
      });
    }
    if (!moneyEq(m.sellingPrice, input.sellingPrice)) {
      failures.push({
        code: "PRICE_MISMATCH",
        message: `Selling price mismatch: SKU ${m.skuCode ?? m.variantId} has ${m.sellingPrice.toFixed(2)}, group has ${input.sellingPrice.toFixed(2)}.`,
      });
    }
  }

  const selectedCards = new Set(
    members.map((m) => rangeCardKey(m.powerRangeId, m.axisId))
  );
  for (const variant of input.productVariants) {
    if (!variant.isActive) continue;
    const key = rangeCardKey(variant.powerRangeId, variant.axisId);
    if (selectedCards.has(key) && !memberIds.has(variant.id)) {
      failures.push({
        code: "INCOMPLETE_RANGE_CARD",
        message:
          "Every active child SKU of a selected range must be in the group.",
      });
      break;
    }
  }

  const index = buildSkuGroupCellIndex(rangeMembers);
  if (index.collisions.length > 0) {
    for (const c of index.collisions.slice(0, 8)) {
      failures.push({
        code: "COLLISION",
        message: `Collision at SPH ${c.sph.toFixed(2)} / CYL ${c.cyl.toFixed(2)} between ${c.skuCodes.join(" and ")}.`,
      });
    }
  }

  const crossCollisions: SkuGroupCollision[] = [];
  for (const other of input.otherActiveGroups ?? []) {
    const overlap = findCrossGroupCollisions(index, other.members);
    if (overlap.length === 0) continue;
    crossCollisions.push(...overlap);
    const c = overlap[0]!;
    failures.push({
      code: "CROSS_GROUP_COLLISION",
      message: `Overlaps active group "${other.label}" at SPH ${c.sph.toFixed(2)} / CYL ${c.cyl.toFixed(2)} (${overlap.length} power cell(s)).`,
    });
  }

  if (failures.length > 0) {
    return {
      ok: false,
      failures,
      collisions: [...index.collisions, ...crossCollisions],
    };
  }
  return { ok: true, collisions: [] };
}
