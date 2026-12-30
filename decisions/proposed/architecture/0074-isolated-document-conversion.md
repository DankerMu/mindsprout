---
id: 0074
title: Convert one document into ordered evidence inside the offline app image
kind: architecture
status: proposed
date: 2026-12-30
---

# Convert one document into ordered evidence inside the offline app image

## Problem

Text extraction loses scans and charts. Sending arbitrary office files to a vendor would tie format coverage to the selected model and expose the original file.

## Decision

M7 D2 extends the contents of the [0058 app image](../../implemented/architecture/0058-deployment-by-offline-bundle.md). The AI application accepts ordered parts through a port. Its infrastructure adapter verifies one file's format, decodes UTF-8 MD or TXT literally, and converts genuine DOC and DOCX to PDF with LibreOffice. Poppler and bundled CJK fonts serve both converted and supplied PDFs. Preserve page order and table structure. Include a page image for scans, figures, tables and uncertain reading order. AI interprets the material.

Enforce the `document-intake` limits while reading and expanding. Confine conversion before opening untrusted bytes. Use one unprivileged job per app container, with a private workspace and profile, bounded processes, memory and time, and no network, macros, external updates or inherited secrets. Kill descendants on cancellation, purge temporary files on every exit and clear abandoned jobs on restart. Fail closed on incomplete conversion or isolation failure.

## Alternatives considered

A hosted conversion service needs connectivity the intranet lacks. Browser-only extraction leaves old Word formats and rendering dependent on the client. A separate OCR service needs evidence that the selected model cannot handle scans.

## Consequences

- **Compatibility.** Retain three Compose services, the same ports and the offline bundle. The host needs no office installation. No deployment authority changes.
- **Exit.** Verify package inventory, redistribution obligations and disconnected conversion of all five formats on the candidate image. Require repeatable evidence, readable Chinese glyphs, isolation and cleanup after timeout, abort and restart.
- **Rollback.** Withdraw file entry first, drain conversion jobs and remove transient files before reverting the converter. Preserve direct text Import and map readers.
