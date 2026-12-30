# Meeting notes (agent context)

**Audience:** Engineers and AI agents starting a session after a client call  
**This folder:** Cleaned, project-only context from client meetings. Filler, survey prompts, and secrets are omitted.  
**Not this folder:** Module SoT plans. Those stay in `docs/product-grouping/`, `docs/finance/`, `docs/orders/`, and related folders until a meeting explicitly overrides them **and** product lead confirms.

## How to use

1. Read the dated meeting file first when the current work comes from that call.
2. Then read the matching module SoT (`context.md` / developer plan).
3. If the meeting and a locked SoT disagree, **stop and ask**. Do not silently pick a side. After sign-off, amend the module `context.md` in the same change as the code.
4. Do not treat Gemini auto-summaries as more accurate than these cleaned notes.

## Index

| Date | File | Why it exists |
|------|------|----------------|
| Backlog | [../MODULE-WORK-BREAKDOWN.md](../MODULE-WORK-BREAKDOWN.md) | Consolidated end-to-end module backlog (Catalog, Stock/Procurement, Finance, Orders/Web/Mobile, Landing/Ops) across Dec 23 + Dec 29 meetings |
| 2026-12-23 | [2026-12-23-catalog-grouping-billing.md](./2026-12-23-catalog-grouping-billing.md) | Catalog range×axis cards, grouping identity, order UI, finance/billing, naming/mapping, launch ops |
| 2026-12-29 | [2026-12-29-gst-inclusive-procurement-finance-mobile.md](./2026-12-29-gst-inclusive-procurement-finance-mobile.md) | GST-inclusive pricing, PO/Excel/PDF fixes, Busy-aligned ledgers/CN/DN/payables/receivables, physical order sheets, web/mobile order flow, Jan 2 / Bharat Mandapam timeline |

## Rules for later meetings

- One dated markdown file per meeting: `YYYY-MM-DD-short-topic.md`.
- Keep client intent, decisions, work IDs, conflicts, and open questions.
- Decode transcript errors (`crypto` → Kryptok, `access` → axis, `mattress` → matrix, `DNS` → D-U-N-S, `wil` → bill).
- Never store API keys, passwords, or D-U-N-S digits here.
- Same-day ops (landing publish, developer enrolment) belong in an ops section so catalog agents do not treat them as schema work.
