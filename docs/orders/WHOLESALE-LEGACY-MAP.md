# WHOLESALE — Legacy → Catalog map

**Generated:** 2026-12-16T10:28:14.896Z
**Script:** `npx tsx scripts/compare-wholesale-legacy-to-catalog.ts --write-md`

## Summary

| Metric | Count |
| --- | ---: |
| Legacy wholesale facets (SV/KT/Progressive, enabled) | 66 |
| Storefront cards (SV/KT/V2) | 24 |
| Catalog products (cutover families) | 9 |
| Active variants | 1190 |
| Power leaves | 2562 |
| Legacy facets with brand-name hint match to a card | 46 |
| Legacy facets with no brand-name card hint | 20 |
| Cards with zero matched products | 14 |

## Mapping notes

- Cutover wholesale buy path is **catalog-native** (`lensProductPowerId` / power matrix).
- Legacy `lensId` remains only for historical cart lines and non-cutover fallbacks.
- Brand/card name match is a **hint**, not a hard FK — open mismatches need catalog ops review.

## Open mismatches — legacy facets without card name hint

| Family | Brand | Category | Item | Coating | Lens rows |
| --- | --- | --- | --- | --- | ---: |
| SV | NIGHT DRIVE | BLUE CUT SV | NIGHT DRIVE | PURPLE | 7 |
| SV | Magnus | PG BR Green | PG SV Hi-index | GREEN | 5 |
| SV | Green | BRC |  | GREEN | 1 |
| SV | test | Dynamic | test | test | 1 |
| SV | Magnus | BRC | MAGNUS 1.67  | CLIK COAT | 4 |
| SV | MARI BLU | BLUE CUT SV | MARI-BLUE | INVISIBLE BLUE EXTRA WHITE | 28 |
| SV | BLU-GUARD | BLUE CUT SV | BLU-GUARD | GREEN ASPHERIC DESIGN | 41 |
| SV | ASH | BLUE CUT | BLUE CUT | GREEN | 5 |
| SV | ZION | DUAL COATING | DUAL COATING | DARK BLU/CRYSTAL GREEN | 13 |
| SV | Magnus | BRC | MAGNUS 1.67  | GREEN | 13 |
| SV | 1.61 MR8 | DUAL COATING | DUAL COATING | MR8 | 5 |
| SV | test2 | Dynamic | test2 | test coating | 1 |
| SV | NIGHT DRIVE | BLUE CUT SV | NIGHT DRIVE | MAGENTA NIGHT DRIVE | 8 |
| SV | Magnus | BRC | MAGNUS 1.74 | GREEN | 8 |
| KT | Invisio | BRC KT Invisio |  | Light Blue | 3 |
| KT | TESLA GREEN | BR HMC KT |  | GREEN | 26 |
| KT | TESLA GREEN | BR HMC KT | CROSS | GREEN | 2 |
| KT | VIOLET KT | BRC KT | CROSS | BLUE | 1 |
| KT | VIOLET KT | BRC KT |  | BLUE | 36 |
| V2 | 9+4 Design | PHOTO BROWN BR PROG | PHOTO BROWN BR PROG | Clik | 2 |

## Cards with zero products

| Family | Card | Products | Variants | Powers |
| --- | --- | ---: | ---: | ---: |
| KT | PG HC KT | 0 | 0 | 0 |
| KT | BRC KT | 0 | 0 | 0 |
| KT | PG BRC KT | 0 | 0 | 0 |
| SV | BRC | 0 | 0 | 0 |
| SV | Poly BRC | 0 | 0 | 0 |
| SV | PG BRC | 0 | 0 | 0 |
| SV | PG Poly BRC | 0 | 0 | 0 |
| SV | H/C | 0 | 0 | 0 |
| SV | PG H/C | 0 | 0 | 0 |
| SV | BRC 1.67 | 0 | 0 | 0 |
| V2 | HC V2 | 0 | 0 | 0 |
| V2 | PG HC V2 | 0 | 0 | 0 |
| V2 | PG BRC V2 | 0 | 0 | 0 |
| V2 | PG Poly BRC V2 | 0 | 0 | 0 |

## How to re-run

```bash
npx tsx scripts/compare-wholesale-legacy-to-catalog.ts --write-md
```
