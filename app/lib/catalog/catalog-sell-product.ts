/**
 * Sell-product view of a parent: each active SKU group is one product,
 * and every remaining range × axis card is its own product. Client-safe.
 */

import {
  collapseVariantsToRangeCards,
  rangeCardKey,
  type CatalogRangeCard,
  type RangeCardVariantInput,
} from "./catalog-range-card";

export type SellGroupInput = {
  id: string;
  label: string;
  sellingPrice: number;
  memberVariantIds: string[];
};

export type SellProduct<T extends RangeCardVariantInput = RangeCardVariantInput> =
  | {
      kind: "group";
      key: string;
      groupId: string;
      label: string;
      sellingPrice: number;
      cards: CatalogRangeCard<T>[];
      childVariantIds: string[];
      isActive: boolean;
    }
  | {
      kind: "range";
      key: string;
      label: string;
      sellingPrice: number;
      card: CatalogRangeCard<T>;
      childVariantIds: string[];
      isActive: boolean;
    };

export function sellGroupKey(groupId: string): string {
  return `sku-group:${groupId}`;
}

export function collapseToSellProducts<T extends RangeCardVariantInput>(
  variants: T[],
  groups: SellGroupInput[]
): SellProduct<T>[] {
  const cards = collapseVariantsToRangeCards(variants);
  const cardKeyByVariant = new Map(
    variants.map((v) => [v.id, rangeCardKey(v.powerRangeId, v.axisId)])
  );
  const cardByKey = new Map(cards.map((c) => [c.key, c]));
  const grouped = new Set<string>();
  const out: SellProduct<T>[] = [];

  for (const group of groups) {
    const keys = [
      ...new Set(
        group.memberVariantIds.flatMap((id) => {
          const key = cardKeyByVariant.get(id);
          return key ? [key] : [];
        })
      ),
    ];
    const members = keys.flatMap((key) => {
      const card = cardByKey.get(key);
      if (!card || grouped.has(key)) return [];
      grouped.add(key);
      return [card];
    });
    if (members.length === 0) continue;
    out.push({
      kind: "group",
      key: sellGroupKey(group.id),
      groupId: group.id,
      label: group.label,
      sellingPrice: group.sellingPrice,
      cards: members,
      childVariantIds: members.flatMap((c) => c.childVariantIds),
      isActive: members.some((c) => c.isActive),
    });
  }

  for (const card of cards) {
    if (grouped.has(card.key)) continue;
    out.push({
      kind: "range",
      key: card.key,
      label: card.displayName,
      sellingPrice: card.sellingPrice,
      card,
      childVariantIds: card.childVariantIds,
      isActive: card.isActive,
    });
  }
  return out;
}
