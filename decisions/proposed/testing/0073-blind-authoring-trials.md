---
id: 0073
title: Compare authored maps in separate blind topic and material trials
kind: testing
status: proposed
date: 2026-12-30
---

# Compare authored maps in separate blind topic and material trials

## Problem

A fast, valid tree can repeat headings, lose a qualification or invent a date. A better topic outline could also mask worse results on supplied material.

## Decision

M7 D1 gives the owner two independent comparisons. Before tuning Generate or Import, freeze the bilingual prompts, texts, reference facts and scoring rules. Randomise sides, match the model, endpoint and available sampling settings, and conceal provenance until scoring is locked. Compare each candidate paste and equivalent file with the same baseline paste. Count the lower candidate score once.

Score coverage, grouping, distinct siblings and concrete labels. For materials also score fidelity and qualifiers. Each group needs more wins than losses. Fabricated key facts, missing outputs, changed samples or unblinded scoring fail acceptance. Check scans, chart-only facts and corrections across segments separately.

## Alternatives considered

A pooled score can hide a regression in one group. A model judge adds a second model's preferences and cost. Raising the node caps or retrying weak answers would change the comparison.

## Consequences

- **Compatibility.** Keep the existing output caps and [topic latency limits](../../implemented/process/0043-relax-m3-live-latency-targets.md). Routine tests use recorded scores and mock transports. Owner trials confer no new [live-test permission](../../implemented/process/0039-opt-in-local-live-ai-acceptance.md).
- **Exit.** Require the owner's locked scores and visual checks on the same revision as the other M7 acceptance evidence. Record anonymous IDs and outcomes without source content or secrets.
- **Rollback.** Hold a failing candidate. Revert the affected instruction or correct the defect and repeat acceptance on a newly pinned revision with the frozen keys.
