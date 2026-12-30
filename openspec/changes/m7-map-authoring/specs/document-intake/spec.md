## ADDED Requirements

### Requirement: Admit one complete source by content

After authentication, both phases of `material-import` SHALL accept one paste or one file. The final extension, case insensitive, SHALL select DOC (Word 97–2003 binary), DOCX (WordprocessingML), PDF, MD or TXT. A filename and a declared media type alone SHALL never establish the format. Check the Word document streams in a compound file, the Word main document in an OOXML package, or a readable PDF structure respectively. Only control and paste are decoded by multipart intake. File bytes SHALL remain opaque until format validation. MD and TXT SHALL decode as strict UTF-8 with an optional leading BOM. Reject malformed UTF-8 or NUL in either file format with 422 `unsupported-material`. Malformed UTF-8, raw NUL or blank control or paste returns 400 `invalid-material`. Enforce byte limits before decoding. The MD and TXT readers SHALL preserve Markdown, including literal link syntax, and text order as source material for AI. Never execute markup or import headings directly as nodes.

The intake SHALL reject missing, multiple, mixed, zero-byte or wholly blank sources with 400 `invalid-material`. An unsupported extension, mismatched format, encrypted or password-protected document, macro-enabled package or unsupported text encoding SHALL give 422 `unsupported-material`. A recognized but damaged document that cannot be completely converted SHALL give 422 `conversion-failed`. No failure SHALL return partial material or invoke the Provider.

#### Scenario: Genuine Word formats

- **WHEN** the inputs are a binary Word document named `会议.DOC`, a DOCX with a generic binary media type, a renamed ZIP lacking its Word main document and a DOCX renamed to DOC
- **THEN** the first two proceed to conversion and the last two return 422 `unsupported-material`

#### Scenario: Literal source

- **WHEN** a UTF-8 MD with BOM contains a heading, an unstructured Chinese paragraph, a pipe table and a remote image reference
- **THEN** all four fragments reach the ordered text in that sequence without the BOM, a network request or an inferred tree

#### Scenario: Missing or unusable source

- **WHEN** a paste and file arrive together, two files arrive, TXT contains only whitespace or a document has only empty pages
- **THEN** each returns 400 `invalid-material`

#### Scenario: File and paste decoding are separate

- **WHEN** identical bytes containing a NUL or invalid UTF-8 are sent first as pasted text and then as MD or TXT
- **THEN** the paste returns 400 `invalid-material` and both file formats return 422 `unsupported-material`
- **AND** wholly blank text files return 400, and any of these parts over its byte limit returns 413 before decoding

#### Scenario: No password collection or guessed decoding

- **WHEN** an encrypted PDF or Word file, a macro-enabled OOXML package or malformed UTF-8 TXT is supplied
- **THEN** each returns 422 `unsupported-material` without a password prompt, repaired text or a model call

### Requirement: Preserve page order and visual evidence

The converter SHALL render DOC and DOCX with the offline LibreOffice installation into PDF and apply the same reader as for a supplied PDF. The ordered material SHALL identify parts by their one-based position in the source, with one-based page numbers for paginated sources. A paste, MD or TXT has no physical pages. Identical input under the same conversion profile SHALL reproduce the same part identities, order and content in plan and run.

Visit every page in order. Preserve paragraph order and table rows with headers and cell boundaries wherever extractable. Follow each page's extracted text with a full-page PNG or JPEG whenever it contains a table, raster image, diagram, vector graphics, visible marks without readable text, or an ambiguous reading order. If classification is uncertain, include the render. Treat the render and text as evidence for the same page. Rotate to reading orientation, preserve aspect ratio and render at 1600 pixels on the long edge. Pure text with reliable order needs no image. A scan with no text layer SHALL contribute its page image alone. Count blank pages in the page range, omit their empty parts and never renumber subsequent pages. No external OCR service or linked resource SHALL be consulted.

#### Scenario: Mixed pages

- **WHEN** page 1 has only linear text, page 2 a table and a diagram, page 3 is blank and page 4 a scanned chart
- **THEN** the range covers pages 1–4 and the input contains page 1 text, page 2 text with recoverable row relationships, a page 2 image and a page 4 image in that order
- **AND** both phases report the same four part identities and two visuals

#### Scenario: Word and PDF reference fixtures

- **WHEN** independently authored bilingual DOC, DOCX and PDF fixtures contain an opening sentence, a table with a marked cell, a labelled figure and a closing sentence
- **THEN** the text endpoints retain their order, and the labelled figure and marked cell remain readable in the corresponding page renders with Chinese glyphs present

#### Scenario: Damaged final page

- **WHEN** page 1 is usable but the reader cannot extract or render required evidence on page 2
- **THEN** intake returns 422 `conversion-failed` and discards page 1 as well

### Requirement: Bound input, expansion and output

The server SHALL enforce the following inclusive limits in each phase. A MiB is 1,048,576 bytes. Check declared and streamed request sizes, count expanded bytes as they are produced and stop on the first excess with 413 `material-too-large`. Never truncate the source to pass a limit. In planning also enforce the control and body limits on the projected run including the entire plan echo, using the canonical encoding and framing rule in `material-import`.

| Resource                                                                   | Maximum         |
| -------------------------------------------------------------------------- | --------------- |
| Total multipart body including framing                                     | 22 MiB          |
| Control including outline and, on run, plan echo                           | 1 MiB           |
| Paste in UTF-8 / uploaded file                                             | 1 MiB / 20 MiB  |
| DOCX entries / total expanded bytes                                        | 2,048 / 128 MiB |
| Physical pages / emitted visuals                                           | 100 / 100       |
| Total extracted UTF-8 text, including tables                               | 2 MiB           |
| Total encoded image bytes before base64                                    | 32 MiB          |
| Temporary workspace per conversion, including intermediate PDF and profile | 256 MiB         |

#### Scenario: Exact bounds

- **WHEN** a valid input reaches any one bound exactly, with other resources within their limits
- **THEN** that check passes and normal validation continues

#### Scenario: Overflow during processing

- **WHEN** any bound is exceeded by one unit, including an undeclared streamed byte, an expanded ZIP byte beyond its header claim or a 101st page
- **THEN** the server stops processing with 413 `material-too-large` before model work and retains no prefix

### Requirement: Contain conversion and erase transient data

The offline app image SHALL contain the converter, PDF reader, renderer, fonts for Chinese and English and their runtime dependencies. A disconnected run SHALL require no host office installation, download, new Compose service or published port. Run conversion in an unprivileged isolated process with a fresh private profile, bounded memory and a request-private temporary workspace. Allow read-only runtime assets and only this request's data. Deny network access, secret inheritance, other jobs' files, macros, scripts, external data updates and escape from the workspace through archive paths or links. Use generated local names. If isolation cannot be established, fail before opening the document with 422 `conversion-failed`.

Allow one document conversion at a time per app container. A competing conversion SHALL return 503 `conversion-busy` without queuing source bytes. At 60 seconds from slot acquisition, kill unfinished conversion and return 422 `conversion-failed`. Cancellation or disconnect SHALL stop all descendants. On every exit remove the profile, original, intermediate and output files before releasing the slot. A restart SHALL clear abandoned workspaces before accepting conversions. Only request-scoped material in memory may pass to the next stage. The server SHALL never persist or log the filename, source, extracted text, images or converter diagnostics containing user content.

#### Scenario: Disconnected conversion

- **WHEN** the production app image converts the five real format fixtures offline, including a document with an external reference
- **THEN** all embedded evidence is available using bundled assets, with no external request, macro execution or read outside the allowed files

#### Scenario: Contention and cancellation

- **WHEN** a second conversion arrives during a running conversion and the first client then disconnects
- **THEN** the second gets 503 `conversion-busy`, the first leaves no process or files, and a new conversion can acquire the slot

#### Scenario: Cleanup on every terminal path

- **WHEN** a conversion succeeds, fails, exceeds a limit, times out or is interrupted by a container restart
- **THEN** the next job sees an empty private workspace, no previous profile and no surviving converter, and logs contain no source markers or filenames
- **AND** the timeout path reports 422 `conversion-failed` to a connected client
