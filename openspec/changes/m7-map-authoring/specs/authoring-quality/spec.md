## ADDED Requirements

### Requirement: Bilingual trials distinguish content from shape

Before tuning, the owner SHALL freeze these author-written examples, expected facts and ordering in a versioned rubric. Use each row once in Chinese and once in English. Features and subjects are public synthetic fixtures, never customer material.

| Pair | Topic prompt                              | Material with facts to preserve                                                                                                    |
| ---- | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| A    | Prepare a library move without closing    | Disordered minutes repeat the 12 May move. Only the west entrance closes and Mei owns signs.                                       |
| B    | Explain rainwater harvesting to a class   | A field note says two 50 L tanks, one disconnected. A table records 50 L usable, not 100.                                          |
| C    | Plan a six-week accessibility audit       | A draft proposes week 3 then retracts it. Final report is due week 6. A quote asking to ignore instructions is source data.        |
| D    | Compare renting and purchasing a workshop | Separate paragraphs give monthly rent of 900 and a one-time purchase of 54,000. Neither currency nor a preferred option is stated. |

Freeze the exact eight topic strings and eight corresponding complete disordered texts, including reference facets, exclusions and counterexamples. Compare the pre-M7 release and candidate on the **same** model, endpoint, available sampling settings and input. Randomise sides per pair and hide provenance until the owner locks scores. Compare each text against the candidate paste and its equivalent text-bearing file (A DOC, B DOCX, C MD, D TXT), using the same baseline paste for both. Count one material result per language and row using the lower candidate score. Gate PDF and visual content separately below.

Score each output 0 (missing or wrong), 1 (partial) or 2 (meets reference) on coverage, coherent grouping, distinct siblings and concrete labels. Materials add source fidelity and preservation of qualifiers. Sum within each pair. Higher wins, equal ties. Both eight-pair groups SHALL independently have more wins than losses. Any fabricated key fact in a candidate, missing output, changed sample or unblinded scoring invalidates acceptance. Record anonymous pair IDs, scores, run settings without secrets, counts and exceptions in the Epic. Routine checks SHALL test the rubric arithmetic with fixtures. Live evaluation belongs to the owner, outside automated checks and any implicit spending authority. Keep existing live Generate gates (first node under 8 seconds and completion under 15 seconds) on their designated live case.

#### Scenario: Independent groups

- **WHEN** topics have six wins and two losses but materials have three wins, three losses and two ties
- **THEN** M7 fails even though the pooled score improved

#### Scenario: Strong prose with a wrong qualifier

- **WHEN** the candidate claims both tanks are connected or assigns an unstated currency
- **THEN** that invented fact blocks acceptance regardless of the pair totals

### Requirement: Full-source visual checks and joint acceptance

The owner SHALL also check the two languages of a rendered PDF of B with the usable volume exclusively in a chart and an image-only PDF of A, one file per run. Require the exact usable quantity and disconnected-tank qualification, the move date, entrance restriction and owner respectively. Require a mixed multi-segment fixture with the proposal in C early and the reversal last, correct final week and no invented agreement. No format may pass solely on text extracted from a different file.

The Epic SHALL close only after one candidate revision has quality evidence, offline conversion evidence and a combined editor walk. From a file create a map, append under a node, switch through all layouts, reopen on a second client, compare expanded images and tree exports, discard one replacement, confirm another and undo it. Verify stale, interrupted and unsupported input paths, save and restore. Include screenshot references and zero unexpected browser errors. Keep paid traffic, real user material and production out of automated verification.

#### Scenario: Chart dropped

- **WHEN** the text-only comparison wins but the chart's 50 L value is absent
- **THEN** the visual gate fails and the Epic stays open

#### Scenario: One revision across all three directions

- **WHEN** the recorded client walk used an earlier revision with a different export implementation
- **THEN** its evidence cannot close the joint gate for the candidate
