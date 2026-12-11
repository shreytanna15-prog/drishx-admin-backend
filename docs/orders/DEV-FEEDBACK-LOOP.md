# Dev feedback loop — plan ↔ code ↔ edges

**Audience:** Engineers  
**Why this exists:** Docs cannot list every edge case that only appears while writing and running code. That is normal. The cutover still gets to a **full perfect fit** by treating the docs as the **living plan**, not a one-shot encyclopedia.

---

## What docs are for

| Docs do | Docs do not |
|---------|-------------|
| Lock product decisions (LIVE, tabs, keep legacy, finance later) | Pretend every runtime edge is already known |
| Map phases, files, must-preserve ops | Replace reading the code |
| Hold ACCEPTANCE + inventory as the **checklist that grows** | Stay frozen after day one |

---

## The loop (mandatory on every cutover PR)

```text
1. Read phase doc + PRESERVE + inventory for the slice
2. Implement against that plan
3. While coding / testing, discover an edge case or path
4. Same PR: add it to CODE-PATH-INVENTORY (if new surface)
            + ACCEPTANCE-EDGE-CASES (checkbox)
            + phase "Edge cases" / Done when if it belongs there
5. Fix the code to satisfy the new checkbox
6. Do not merge with "we'll document later"
```

**Rule:** Undocumented edge found in code = **doc bug in the same PR**, not a follow-up ticket that gets lost.

---

## What counts as “discovered in code”

- New API branch / role gate / error code  
- Client screen still on legacy or NON_LIVE  
- Concurrent / race / freeze / partial batch behaviour  
- Cancel / pack / procurement interaction you hit while testing  
- Serializer blank label / dual-read miss  
- Anything that would surprise QA on staging  

Finance money redesign still stays out — note it under finance project, do not expand cutover scope.

---

## Phase owners still start from the plan

| When | Use |
|------|-----|
| Starting a phase | Phase doc + PRESERVE + inventory rows for that phase |
| Mid-phase surprise | Loop above |
| Phase “done” | Phase Done when + ACCEPTANCE sections for that phase |
| Cutover “done” | [GO-CRITERIA.md](./GO-CRITERIA.md) Gates 0–4 |

---

## Perfect fit definition

**Perfect fit** = plan was followed + every edge found in code was written back into ACCEPTANCE/inventory + staging Gate 3 green.

Not = “first draft of docs predicted the universe.”
