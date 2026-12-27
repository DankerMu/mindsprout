# map-export Specification

## Purpose

Let a user take a map out of the product as a PNG, SVG, Markdown or OPML file: where the export runs, the 导出 menu, the file each format produces, and what happens when an export fails.

## Requirements

### Requirement: Export runs in the browser from the editor's map

An export SHALL run entirely in the browser, from the map the editor holds in memory, saved or not. An export SHALL send no request, and no API route for export SHALL exist.

The 导出 menu of the editor ("The 导出 menu offers four formats in a fixed order") SHALL be the only way to export. The library SHALL offer no export control, and no control SHALL copy a map as Markdown.

An export reads the map and SHALL NOT change it: it dispatches no TreeOp.

#### Scenario: An unsaved edit is exported

- **WHEN** the user renames a node to `新标题` and chooses `Markdown` in the 导出 menu while the save status still reads 保存中…
- **THEN** the downloaded file holds `新标题`

#### Scenario: No request is sent

- **WHEN** the user chooses `PNG 图片`, `SVG 图片`, `Markdown` and `OPML` one after another
- **THEN** four files are downloaded and no network request was sent by any of the four exports

#### Scenario: The map is unchanged

- **WHEN** a map with a collapsed node is exported as `PNG 图片`
- **THEN** the node is still collapsed on the canvas, and the map and the undo history are the same as before the export

#### Scenario: The library has no export

- **WHEN** the library is shown with one map
- **THEN** the map's row has no control named 导出

#### Scenario: No export route

- **WHEN** `schemas/openapi.yaml` and the routes under `src/app/api/` are inspected
- **THEN** none of them exports a map

### Requirement: The 导出 menu offers four formats in a fixed order

At a viewport width of 640 px or more, the editor header SHALL hold a menu button 导出. It SHALL sit in place 5 of `editor-chrome` "The header holds its controls in a fixed order", the place for other capabilities' header controls, as the first control of that place, before the 版本 button (`map-versions` "The 版本 button opens the version history").

Activating 导出 SHALL open a menu with exactly these items, in this order:

1. `PNG 图片`
2. `SVG 图片`
3. `Markdown`
4. `OPML`

Choosing an item SHALL export the map in that format.

#### Scenario: Place in the header

- **WHEN** a map is open at a viewport 1280 px wide
- **THEN** the header shows 导出 after the AI status place and before 版本, the 对话 button and the session menu

#### Scenario: Menu items

- **WHEN** the user activates 导出 at a viewport 1280 px wide
- **THEN** a menu opens whose items are, in order, `PNG 图片`, `SVG 图片`, `Markdown` and `OPML`, and it has no other item

#### Scenario: Choosing a format exports

- **WHEN** the user chooses `SVG 图片` in the 导出 menu of a map titled `读书计划`
- **THEN** the browser downloads the file `读书计划.svg`

### Requirement: 导出 is an overflow menu entry below 640 px

Below 640 px, 导出 SHALL be an entry of the header's overflow menu (`responsive-viewing` "The narrow editor header collapses into an overflow menu") and SHALL NOT be in the header row. 导出 SHALL come after every entry that requirement puts in the menu and directly before the 版本 entry (`map-versions` "The 版本 button opens the version history").

Choosing 导出 SHALL open a submenu with the same four items in the same order, and each SHALL export as it does at 640 px and above.

#### Scenario: Entry in the overflow menu

- **WHEN** the user opens the overflow menu at a viewport 390 px wide
- **THEN** it offers 导出, and the header row holds no 导出 button

#### Scenario: Entry order

- **WHEN** a user who is not the administrator opens the overflow menu at a viewport 390 px wide
- **THEN** its last two entries are 导出 and then 版本, after 对话, 备注, 模型设置, the theme switch and 退出登录

#### Scenario: Entry order for the administrator

- **WHEN** the administrator opens the overflow menu at a viewport 390 px wide
- **THEN** its last two entries are 导出 and then 版本, after 管理后台 and every other entry

#### Scenario: Same four items

- **WHEN** the user chooses 导出 in the overflow menu at a viewport 390 px wide
- **THEN** a submenu opens whose items are, in order, `PNG 图片`, `SVG 图片`, `Markdown` and `OPML`, and it has no other item

#### Scenario: Export at phone width

- **WHEN** the user chooses 导出 and then `OPML` at a viewport 390 px wide, in a map titled `读书计划`
- **THEN** the browser downloads the file `读书计划.opml`

### Requirement: 导出 is disabled during an AI session

While an AI session of any kind (Generate, Grow, Import or Chat) runs, 导出 SHALL be disabled at every width: the header button at 640 px and above, and the overflow menu entry below 640 px, whose submenu then cannot be opened. It SHALL be enabled again once the session ends.

#### Scenario: Disabled for every session kind

- **WHEN** a map is open at a viewport 1280 px wide and a Generate session, a Grow session, an Import session and a Chat session each run
- **THEN** the 导出 button is disabled during each of them and enabled once the session ends

#### Scenario: Disabled in the overflow menu

- **WHEN** a Grow session runs at a viewport 390 px wide and the user opens the overflow menu
- **THEN** the 导出 entry is disabled and choosing it opens no submenu

### Requirement: Export files have fixed names and types

An export SHALL download one file, named `<name>.<ext>`, whose content has the type of its format:

| item       | `<ext>` | type            |
| ---------- | ------- | --------------- |
| `PNG 图片` | `png`   | `image/png`     |
| `SVG 图片` | `svg`   | `image/svg+xml` |
| `Markdown` | `md`    | `text/markdown` |
| `OPML`     | `opml`  | `text/x-opml`   |

`<name>` SHALL be made from the map title in these steps, in this order:

1. each of the characters `/ \ : * ? " < > |` and each control character becomes `_`. The control characters are U+0000 to U+001F and U+007F to U+009F;
2. the result is cut to its first 100 code points. A character outside the Basic Multilingual Plane is one code point and is never cut in half;
3. an empty title gives the name `mindsprout`. A title that holds only replaced characters is not empty.

The cut applies to `<name>` alone: `.<ext>` follows it whole.

#### Scenario: Name and type per format

- **WHEN** a map titled `读书计划` is exported in each of the four formats
- **THEN** the files are `读书计划.png` of type `image/png`, `读书计划.svg` of type `image/svg+xml`, `读书计划.md` of type `text/markdown` and `读书计划.opml` of type `text/x-opml`

#### Scenario: Reserved characters

- **WHEN** a map titled `a/b\c:d*e?f"g<h>i|j` is exported as `OPML`
- **THEN** the file is named `a_b_c_d_e_f_g_h_i_j.opml`

#### Scenario: Control character

- **WHEN** a map whose title is `a`, a tab character and `b` is exported as `SVG 图片`
- **THEN** the file is named `a_b.svg`

#### Scenario: C1 control characters

- **WHEN** a map whose title is `a`, the character U+007F, `b`, the character U+0085, `c`, the character U+009F and `d` is exported as `Markdown`
- **THEN** the file is named `a_b_c_d.md`

#### Scenario: Neighbours of the control ranges are kept

- **WHEN** a map whose title is `a`, a space, `~`, the character U+00A0 and `b` is exported as `Markdown`
- **THEN** the file name is that title unchanged, followed by `.md`

#### Scenario: Long title

- **WHEN** a map whose title is 120 times the letter `a` is exported as `PNG 图片`
- **THEN** the file name is 100 times the letter `a` followed by `.png`

#### Scenario: The cut counts code points

- **WHEN** a map whose title is 120 times the character U+1F600, which is two UTF-16 code units, is exported as `PNG 图片`
- **THEN** the file name is 100 times that character followed by `.png`

#### Scenario: A replaced character counts toward the cut

- **WHEN** a map whose title is 99 times the letter `a` followed by `/` and `b` is exported as `SVG 图片`
- **THEN** the file name is 99 times the letter `a` followed by `_.svg`

#### Scenario: Empty title

- **WHEN** a map whose title is empty is exported as `Markdown`
- **THEN** the file is named `mindsprout.md`

#### Scenario: A title of reserved characters is not empty

- **WHEN** a map titled `???` is exported as `Markdown`
- **THEN** the file is named `___.md`

### Requirement: A failed export raises a notice and a successful one shows nothing

A successful export SHALL show nothing besides the browser's download: it SHALL raise no notice.

A failed export SHALL download nothing and SHALL raise the editor notice `导出失败，请重试` at the level `error` (`notices` "The editor shows one levelled notice at a time").

#### Scenario: Success is silent

- **WHEN** no notice is shown and the user exports a map as `Markdown`
- **THEN** the file is downloaded and no notice is shown

#### Scenario: Failure

- **WHEN** the user chooses `PNG 图片` and the browser yields no bitmap
- **THEN** the notice `导出失败，请重试` is shown with `data-level="error"`, and no file is downloaded

### Requirement: Text formats carry every node in tree order

The Markdown and the OPML file SHALL each carry every node of the map, whether or not the node or an ancestor is collapsed. Nodes SHALL appear in tree order: the primary tree first, each node before its children and the children in child order, then each floating root with its subtree, in `roots` order.

A note is carried when it is not empty. Colours SHALL NOT be exported: a node's colour SHALL leave no trace in either file.

Each file SHALL be UTF-8 without a byte order mark, SHALL end its lines with a line feed alone, and SHALL end with exactly one line feed. The output SHALL be byte-stable: the same map SHALL give the same bytes on every export.

The scenarios of "Markdown output" and "OPML output" use the reading-plan map: a map titled `年度阅读` with

- the primary root `读书计划`, whose note is `每月读两本。`, with two children:
  - `文学`, which has one child `《活着》` whose note is the two lines `余华著。` and `读后写一篇短评。`;
  - `1. 重读 *经典* <草稿> & "笔记"`;
- one floating root `灵感` with one child `- 待整理`.

#### Scenario: Collapsed nodes are exported

- **WHEN** a map whose node `文学` is collapsed and has four descendants is exported as `Markdown` and as `OPML`
- **THEN** each file holds `文学` and its four descendants

#### Scenario: Floating roots follow the primary tree

- **WHEN** a map whose `roots` are the primary root `主题` with the child `甲`, then the floating roots `灵感` and `待办`, is exported as `Markdown` and as `OPML`
- **THEN** in each file the nodes appear in the order `主题`, `甲`, `灵感`, `待办`

#### Scenario: Colours are not exported

- **WHEN** a map is exported as `Markdown` and as `OPML`, one node is then given the colour `red`, and the map is exported again
- **THEN** each file has the same bytes before and after the colour was set

#### Scenario: Encoding and line endings

- **WHEN** the reading-plan map is exported as `Markdown` and as `OPML`
- **THEN** each file is valid UTF-8, does not start with the bytes `EF BB BF`, holds no carriage return, and ends with one line feed that no other line feed precedes directly

#### Scenario: Byte-stable

- **WHEN** the same map is exported twice in the same format, `Markdown` or `OPML`
- **THEN** the two files have the same bytes

### Requirement: Markdown output

The Markdown file SHALL have this shape:

- **Roots.** Each root, the primary root and every floating root, is one line `# <title>` with the root node's title. The map title is not written. A root's note follows as a paragraph, one line of the file per line of the note.
- **Other nodes.** Every other node is a list item `- <title>`. The children of a root are not indented; each level below them is indented two more spaces.
- **Notes of list items.** A list item's note is the item's continuation paragraph: a blank line, then the note's lines indented to the column where the item's title starts, then a blank line. The item's children follow after it.
- **Lines of a note.** An empty note is not written: its node is written as a node without a note. In a note, a CR LF pair and a lone CR each become one LF. A blank line of a note stays a blank line and is written as an empty line; the note's lines after it are indented as the lines before it, so in a list item they stay inside the item. A note line of only spaces and tabs is a blank line, and a note whose every line is blank is an empty note.
- **Blank lines.** One blank line separates a root's heading, its note, its list and the next root. Where two blank lines would meet, one is written; at the end of the file none is written, so the file ends as "Text formats carry every node in tree order" requires.
- **Line break in a title.** A line break inside a title becomes one space.
- **Escaping.** Titles and note lines SHALL read as plain text: under CommonMark and GitHub Flavored Markdown no title and no note line SHALL be read as a block construct (a heading, a list item, a quote, a code block, a table, a rule, HTML) or carry an inline mark (emphasis, strikethrough, code, a link, an image, an entity, HTML), and no backslash the rule writes SHALL show. The one link allowed is that of a mail address, as **Addresses** defines it. One rule is applied to every title, after its line breaks became spaces, and to every line of a note, in these steps. The rule has no exception: a web or mail address is escaped like any other text.
  1. the spaces and tabs the title or the note line starts with are not written, so no line is indented code;
  2. a backslash is written before each of the characters ``\ ` * _ [ ] < > # & ~ = $ % | ^ :``, wherever it stands;
  3. a backslash is written before the `.` of every `www.`, in any letter case and wherever it stands;
  4. a backslash is written before a `-` or `+` that then starts the title or the note line, and before the `.` or `)` that follows the digits it then starts with.
- **Addresses.** The `:` of step 2 and the `.` of step 3 are there for web addresses. GitHub Flavored Markdown makes a link of a bare `https://…` or `www.…`, and that link takes the backslashes of step 2 into its text and its target: `https://a.com/?x\=1` shows the backslash and links to another address. With the `:` and the `.` escaped, the address is no link and shows as typed. A mail address, text of the shape `name@host` together with a `mailto:` or `xmpp:` right before it, is the one text that may still be a link: no backslash keeps GitHub Flavored Markdown from linking `me@example.com`. It is written by the same rule and shows as typed, as a link or as text.
- **Obsidian.** The characters `=`, `$`, `%` and `^` of step 2 are there for the syntax Obsidian adds (`==高亮==`, `$公式$`, `%%注释%%`, a trailing `^块标记`). That Obsidian shows the escaped text as written is confirmed by the owner's interop check before the change archives, not by an automated test. The same check covers how Obsidian shows a web address and a mail address.
- **Empty title.** A root with an empty title is the line `#` alone, and any other node with an empty title is `-` alone after its indentation. Neither line has a trailing space. A title of only spaces and tabs is an empty title.

#### Scenario: The reading-plan map

- **WHEN** the reading-plan map is exported as `Markdown`
- **THEN** the file is exactly these lines, the last one ended by the file's only trailing line feed:

  ```text
  # 读书计划

  每月读两本。

  - 文学
    - 《活着》

      余华著。
      读后写一篇短评。

  - 1\. 重读 \*经典\* \<草稿\> \& "笔记"

  # 灵感

  - \- 待整理
  ```

#### Scenario: A single root

- **WHEN** a map whose only node is the primary root `想法`, without a note, is exported as `Markdown`
- **THEN** the file is the line `# 想法` followed by one line feed

#### Scenario: A root note of two lines

- **WHEN** a map whose primary root `想法` has the note lines `第一行` and `第二行` and one child `甲` is exported as `Markdown`
- **THEN** the file is exactly:

  ```text
  # 想法

  第一行
  第二行

  - 甲
  ```

#### Scenario: A noted item with children

- **WHEN** a map whose primary root `项目` has the children `设计` and `开发`, where `设计` has the note `先画草图。` and one child `配色`, is exported as `Markdown`
- **THEN** the file is exactly:

  ```text
  # 项目

  - 设计

    先画草图。

    - 配色
  - 开发
  ```

#### Scenario: A note on the last item before a floating root

- **WHEN** a map whose primary root `项目` has one child `设计` with the note `先画草图。`, and which has one floating root `灵感`, is exported as `Markdown`
- **THEN** the file is exactly:

  ```text
  # 项目

  - 设计

    先画草图。

  # 灵感
  ```

#### Scenario: A note on the last item of the file

- **WHEN** a map whose only root `项目` has one child `设计` with the note `先画草图。` is exported as `Markdown`
- **THEN** the file is exactly these lines, and the note's line is followed by one line feed and nothing else:

  ```text
  # 项目

  - 设计

    先画草图。
  ```

#### Scenario: Characters escaped anywhere in a title

- **WHEN** nodes titled `a*b_c`, `[链接](x)`, `<b>粗体</b>`, `# 标题`, `` `代码` ``, `C:\目录` and `研发 & 测试` are exported as `Markdown`
- **THEN** their titles are written as `a\*b\_c`, `\[链接\](x)`, `\<b\>粗体\</b\>`, `\# 标题`, `` \`代码\` ``, `C\:\\目录` and `研发 \& 测试`

#### Scenario: An entity is not read as one

- **WHEN** a node titled `&lt;` is exported as `Markdown`
- **THEN** its title is written as `\&lt;`

#### Scenario: Leading list markers are escaped

- **WHEN** nodes titled `- 待办`, `+1`, `12) 步骤` and `2026. 计划` are exported as `Markdown`
- **THEN** their titles are written as `\- 待办`, `\+1`, `12\) 步骤` and `2026\. 计划`

#### Scenario: The same characters elsewhere are not escaped

- **WHEN** nodes titled `a - b` and `v1.0` are exported as `Markdown`
- **THEN** their titles are written as `a - b` and `v1.0`

#### Scenario: Note lines are escaped

- **WHEN** a list item's note has the lines `# 不是标题` and `- 不是列表`
- **THEN** the note is written as the lines `\# 不是标题` and `\- 不是列表`, each indented to the item's title column

#### Scenario: Extension syntax is escaped

- **WHEN** nodes titled `~~删除~~`, `==高亮==`, `$5 到 $10`, `%%隐藏%%`, `a | b` and `见 ^abc` are exported as `Markdown`
- **THEN** their titles are written as `\~\~删除\~\~`, `\=\=高亮\=\=`, `\$5 到 \$10`, `\%\%隐藏\%\%`, `a \| b` and `见 \^abc`

#### Scenario: A web address is escaped like any text

- **WHEN** nodes titled `https://www.example.com/a_b?x=1&y=%20`, `见 (www.example.com)` and `WWW.EXAMPLE.COM` are exported as `Markdown`
- **THEN** their titles are written as `https\://www\.example.com/a\_b?x\=1\&y\=\%20`, `见 (www\.example.com)` and `WWW\.EXAMPLE.COM`

#### Scenario: A web address in a note line

- **WHEN** a list item's note has the line `参考 https://a.com/?x=1`
- **THEN** the note is written as the line `参考 https\://a.com/?x\=1`, indented to the item's title column

#### Scenario: A mail address is escaped like any text

- **WHEN** nodes titled `me@example.com` and `a_b@example.com` are exported as `Markdown`
- **THEN** their titles are written as `me@example.com` and `a\_b@example.com`

#### Scenario: A tilde fence in a note opens no code block

- **WHEN** a map whose primary root `想法` has the note lines `~~~` and `不是代码` and one child `甲` is exported as `Markdown`
- **THEN** the file is exactly these lines, and a CommonMark parser reads `甲` as a list item, not as code:

  ```text
  # 想法

  \~\~\~
  不是代码

  - 甲
  ```

#### Scenario: A line of equals signs makes no heading

- **WHEN** a map whose only node is the primary root `想法`, whose note is the lines `不是标题` and `===`, is exported as `Markdown`
- **THEN** the file is exactly these lines, and a CommonMark parser reads the note as one paragraph, not as a heading:

  ```text
  # 想法

  不是标题
  \=\=\=
  ```

#### Scenario: A table row in a note makes no table

- **WHEN** a list item's note has the lines `a | b` and `--- | ---`
- **THEN** the note is written as the lines `a \| b` and `\--- \| ---`, each indented to the item's title column: the second run of dashes does not start the line and is written as it is, and the escaped `|` leaves no table

#### Scenario: Leading whitespace in a note line makes no code block

- **WHEN** a map whose primary root `项目` has one child `设计`, whose note is the lines `第一段`, an empty line and `缩进的一行` preceded by four spaces, is exported as `Markdown`
- **THEN** the file is exactly these lines, the last note line indented to the item's title column and no further:

  ```text
  # 项目

  - 设计

    第一段

    缩进的一行
  ```

#### Scenario: Leading whitespace in a title is not written

- **WHEN** nodes whose titles are `x` preceded by five spaces, `y` preceded by a tab, `- z` preceded by two spaces, and three spaces alone are exported as `Markdown`
- **THEN** their titles are written as `x`, `y` and `\- z`, and the fourth node is written as a node with an empty title

#### Scenario: A note of blank lines is an empty note

- **WHEN** a node's note is two lines that hold only spaces and tabs
- **THEN** the node is written as a node without a note

#### Scenario: Line break in a title

- **WHEN** a node whose title is `第一行`, a line feed and `第二行` is exported as `Markdown`
- **THEN** its title is written on one line as `第一行 第二行`

#### Scenario: Empty title

- **WHEN** a map whose primary root has an empty title and one child with an empty title, which has one child `甲`, is exported as `Markdown`
- **THEN** the file is exactly these lines, none of which ends with a space:

  ```text
  #

  -
    - 甲
  ```

#### Scenario: Empty note

- **WHEN** a map whose primary root `想法` has an empty note and one child `甲` with an empty note is exported as `Markdown`
- **THEN** the file is exactly these lines, the same bytes as for that map without notes:

  ```text
  # 想法

  - 甲
  ```

#### Scenario: Carriage returns in a note

- **WHEN** a list item's note is `第一行`, a CR LF pair, `第二行`, a lone CR and `第三行`
- **THEN** the note is written as the three lines `第一行`, `第二行` and `第三行`, each indented to the item's title column, and the file holds no carriage return

#### Scenario: A blank line in an item's note

- **WHEN** a map whose primary root `项目` has one child `设计`, whose note is the lines `第一段`, an empty line and `第二段` and which has one child `配色`, is exported as `Markdown`
- **THEN** the file is exactly these lines, and the line between `第一段` and `第二段` is empty:

  ```text
  # 项目

  - 设计

    第一段

    第二段

    - 配色
  ```

#### Scenario: A blank line in a root's note

- **WHEN** a map whose only node is the primary root `想法`, whose note is the lines `第一段`, an empty line and `第二段`, is exported as `Markdown`
- **THEN** the file is exactly:

  ```text
  # 想法

  第一段

  第二段
  ```

### Requirement: OPML output

The OPML file SHALL be a well-formed OPML 2.0 document:

- its first line is the XML declaration `<?xml version="1.0" encoding="UTF-8"?>`, followed by the root element `<opml version="2.0">`;
- a `<head>` that holds a `<title>` with the map title, not the primary root's title, and no date;
- a `<body>` with one top-level `<outline>` per root, the primary root first;
- each node is an `<outline>` whose `text` attribute is the node's title; a node whose note is not empty also has the attribute `_note` with the note, written after `text`; a node with an empty note has no `_note`;
- the outlines of a node's children nest inside it, and a node without children is a self-closing `<outline …/>`;
- each nesting level is indented two spaces.

In the map title inside `<title>`, in every `text` and in every `_note`:

- `&`, `<`, `>` and `"` SHALL be written as `&amp;`, `&lt;`, `&gt;` and `&quot;`;
- a CR LF pair and a lone CR SHALL each become one line break;
- a character that XML 1.0 forbids SHALL be dropped.

In an attribute, `text` or `_note`, a line break SHALL be written as `&#10;` and a tab as `&#9;`.

#### Scenario: The reading-plan map

- **WHEN** the reading-plan map is exported as `OPML`
- **THEN** the file is exactly these lines, the last one ended by the file's only trailing line feed:

  ```text
  <?xml version="1.0" encoding="UTF-8"?>
  <opml version="2.0">
    <head>
      <title>年度阅读</title>
    </head>
    <body>
      <outline text="读书计划" _note="每月读两本。">
        <outline text="文学">
          <outline text="《活着》" _note="余华著。&#10;读后写一篇短评。"/>
        </outline>
        <outline text="1. 重读 *经典* &lt;草稿&gt; &amp; &quot;笔记&quot;"/>
      </outline>
      <outline text="灵感">
        <outline text="- 待整理"/>
      </outline>
    </body>
  </opml>
  ```

#### Scenario: The file parses back to the map

- **WHEN** the OPML file of the reading-plan map is read by an XML parser
- **THEN** its first line is `<?xml version="1.0" encoding="UTF-8"?>`, it parses without error, the head's title is `年度阅读`, the `text` values in document order are `读书计划`, `文学`, `《活着》`, `1. 重读 *经典* <草稿> & "笔记"`, `灵感` and `- 待整理`, and the `_note` of `《活着》` is `余华著。`, a line feed and `读后写一篇短评。`

#### Scenario: Map title is escaped

- **WHEN** a map titled `研发 & <测试> "一期"` is exported as `OPML`
- **THEN** the head holds `<title>研发 &amp; &lt;测试&gt; &quot;一期&quot;</title>`

#### Scenario: Line break in a title

- **WHEN** a node whose title is `第一行`, a line feed and `第二行` is exported as `OPML`
- **THEN** its outline has `text="第一行&#10;第二行"`

#### Scenario: Tab in a title

- **WHEN** a node whose title is `甲`, a tab character and `乙` is exported as `OPML`
- **THEN** its outline has `text="甲&#9;乙"`

#### Scenario: Carriage returns in a note

- **WHEN** a node whose note is `第一行`, a CR LF pair, `第二行`, a lone CR and `第三行` is exported as `OPML`
- **THEN** its outline has `_note="第一行&#10;第二行&#10;第三行"`, and the file holds no carriage return

#### Scenario: Empty note

- **WHEN** a node `甲` without children whose note is empty is exported as `OPML`
- **THEN** its outline is `<outline text="甲"/>`, with no `_note`

#### Scenario: Leaf and parent outlines

- **WHEN** a map whose primary root `甲` has the note `备注` and one child `乙` is exported as `OPML`
- **THEN** the body holds `<outline text="甲" _note="备注">`, inside it `<outline text="乙"/>`, and then `</outline>`

#### Scenario: Forbidden characters are dropped

- **WHEN** a node whose title is `甲`, the character U+0001, `乙`, the character U+000B and `丙` is exported as `OPML`
- **THEN** its outline has `text="甲乙丙"`, and the file parses as XML

#### Scenario: No date in the head

- **WHEN** the head of an exported OPML file is inspected
- **THEN** it holds `<title>` and neither `<dateCreated>` nor `<dateModified>`

### Requirement: Images show the whole map expanded

The SVG image and the PNG image SHALL show the primary tree and every floating root, with every node expanded. The image SHALL NOT depend on:

- the collapse state of any node;
- the zoom and the pan of the canvas;
- the theme: the image is the same from the light and from the dark theme, in the palette of "Image colours come from the export palette".

The PNG is rasterised from the SVG ("The PNG is rasterised from the SVG at scale 2 within the canvas limits") and shows what the SVG shows.

#### Scenario: Collapsed descendants are drawn

- **WHEN** a map whose node `文学` is collapsed and has four descendants is exported as `SVG 图片`
- **THEN** the SVG holds a `<text>` for `文学` and for each of its four descendants, and has the same bytes as the SVG of the same map with `文学` expanded

#### Scenario: Floating roots are drawn

- **WHEN** a map with the primary root `主题` and the floating root `灵感`, which has the child `待整理`, is exported as `SVG 图片`
- **THEN** the SVG holds a `<text>` for each of `主题`, `灵感` and `待整理`

#### Scenario: Zoom and pan do not matter

- **WHEN** a map is exported as `SVG 图片` at 100% zoom, and again after the canvas was zoomed to 50% and panned so that no node is on screen
- **THEN** the two files have the same bytes

#### Scenario: Theme does not matter

- **WHEN** a map is exported as `SVG 图片` in the light theme and again in the dark theme
- **THEN** the two files have the same bytes

### Requirement: Image titles wrap at the canvas's node width limit

The export SHALL measure text itself, with a canvas 2D context set to the export font `14px system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif`. The title of a root, the primary root or a floating root, SHALL be measured and drawn at weight 600.

A title SHALL be laid out in lines of at most the wrap width. The wrap width SHALL be the maximum node width less the horizontal padding of a node box. Both are constants of the canvas's layout module, `src/contexts/map/application/layout`, the ones `canvas-layout` "Nodes have a maximum width and wrap their titles" lays the canvas out with. The export SHALL read them through its ACL ("The export context reaches the map context only through its ACL") and SHALL NOT state their values a second time. With today's values, 280 px and 24 px, the wrap width is 256 px, and the scenarios below use it.

Within the wrap width:

- a title that fits stays on one line;
- a longer title breaks between words where it has spaces, and between characters where it has none;
- a word wider than the line is broken;
- a line break inside a title counts as a space;
- the spaces at a wrap point are dropped: they belong to neither line and are not measured;
- an empty title has a box of the minimum size ("Image node sizes, positions and bounds") and no line: its `<text>` is written without a `<tspan>` ("The SVG is written from a fixed set of elements").

The export's line breaks are its own; they need not equal the line breaks of the same node on the canvas (`canvas-layout` "Nodes have a maximum width and wrap their titles").

#### Scenario: The wrap width follows the layout constants

- **WHEN** the title wrapping is called with the layout module's maximum node width and horizontal padding as the ACL hands them over, 280 px and 24 px today
- **THEN** the wrap width is 256 px, and the files under `src/contexts/export/` and the export adapter, tests aside, hold neither `280` nor `256` as a width of their own

#### Scenario: Short title

- **WHEN** the title `想法` measures 28 px
- **THEN** it is laid out on one line

#### Scenario: Break between words

- **WHEN** every character measures 10 px and a title is six words of ten letters each, separated by single spaces
- **THEN** it is laid out on three lines of two whole words each

#### Scenario: Spaces at a wrap point are dropped

- **WHEN** every character measures 10 px and a title is six words of ten letters each, separated by single spaces
- **THEN** each of the three lines is two words with one space between them and measures 210 px, and no line starts or ends with a space

#### Scenario: A line break counts as a space

- **WHEN** every character measures 10 px and a title is `第一行`, a line feed and `第二行`
- **THEN** it is laid out on one line, `第一行 第二行`, which measures 70 px

#### Scenario: A line break is a wrap point

- **WHEN** every character measures 10 px and a title is a word of 15 letters, a line feed and another word of 15 letters
- **THEN** it is laid out on two lines of one whole word each

#### Scenario: Break between characters

- **WHEN** every character measures 10 px and a title is 30 Chinese characters without a space
- **THEN** it is laid out on two lines, of 25 and of 5 characters

#### Scenario: Overlong word

- **WHEN** every character measures 10 px and a title is one unbroken word of 60 letters
- **THEN** it is laid out on three lines, of 25, 25 and 10 letters

#### Scenario: Roots are measured at weight 600

- **WHEN** a character measures 10 px at normal weight and 12 px at weight 600, and the same title of 24 Chinese characters is the title of a floating root and of one of its children
- **THEN** the floating root's title is laid out on two lines, of 21 and of 3 characters, and the child's title on one line

### Requirement: Image node sizes, positions and bounds

In an image, a node's box SHALL be as wide as its widest line plus the horizontal padding and as high as 20 px per line plus 12 px, and never smaller than the minimum width and the minimum height. The horizontal padding, the minimum width and the minimum height SHALL be the layout module's constants, read through the ACL as the maximum node width is; today they are 24 px, 48 px and 32 px, and the scenarios below use those values. The 20 px line height and the 12 px added to the height are the export's own.

Node positions SHALL come from the forest layout function the canvas uses (`canvas-layout` "Primary tree is laid out left-to-right automatically" and "Floating subtrees are laid out from their own position"). The ACL SHALL run it ("The export context reaches the map context only through its ACL"): given the map and these sizes keyed by node id, it lays the map out with those sizes and with every node treated as expanded, whatever its `collapsed` value, and returns the position of every node of the map keyed by the same node id. A floating root SHALL keep its stored position, which the layout function reads from the map. With every node expanded a floating tree can therefore overlap another tree, as it can on the canvas; the export SHALL NOT move a tree to avoid that.

The image SHALL be the bounding box of all node boxes plus 24 px on each side.

#### Scenario: One-line node

- **WHEN** a node's title is one line that measures 100 px
- **THEN** its box is 124 px wide and 32 px high

#### Scenario: Wrapped node

- **WHEN** a node's title is laid out on two lines, the wider of which measures 250 px
- **THEN** its box is 274 px wide and 52 px high

#### Scenario: Minimum size

- **WHEN** a node's title is empty, and another node's title is one line that measures 10 px
- **THEN** each box is 48 px wide and 32 px high

#### Scenario: A collapsed node's descendants are positioned

- **WHEN** the ACL lays out a map whose node `文学` is collapsed and has four descendants
- **THEN** the layout holds a position for `文学` and for each of the four, each under its node id, and the map handed in still has `文学` collapsed

#### Scenario: Image of a single node

- **WHEN** a map whose only node has a one-line title that measures 100 px is exported as `SVG 图片`
- **THEN** the SVG's declared size is 172 × 80 px, and the node's box is 24 px from its left edge and 24 px from its top edge

#### Scenario: Bounds of a larger map

- **WHEN** the node boxes of a map, laid out for the export, span 600 px horizontally and 240 px vertically
- **THEN** the image is 648 px wide and 288 px high

#### Scenario: Layout uses the export sizes

- **WHEN** node A's title is laid out on three lines in the export, and A has a next sibling B and a child C
- **THEN** in the image the boxes of A and B do not overlap, and C's box starts to the right of A's box

#### Scenario: A floating root keeps its position

- **WHEN** a map is exported as `SVG 图片` with a floating root stored at (300, 200) and again with it stored at (500, 200)
- **THEN** relative to the primary root's box, every box of the floating subtree is 200 px further right in the second image and at the same height

#### Scenario: A floating tree may overlap another tree

- **WHEN** a floating root is stored at a position that lies inside the box of a node of the primary tree once every node is expanded, and the map is exported as `SVG 图片`
- **THEN** the image draws both nodes where the layout puts them, their boxes overlapping, and the floating root is not moved

### Requirement: The SVG is written from a fixed set of elements

The SVG SHALL be written by the export's own serialiser as well-formed XML. It SHALL draw the map with these elements and no other drawing element:

- one `<rect>` as the background, covering the image, filled with the background colour;
- one `<path>` per edge, in the edge colour: one cubic Bézier curve from the middle of the parent box's right side, (sx, sy), to the middle of the child box's left side, (tx, ty). Its two control points SHALL be (mx, sy) and (mx, ty) with `mx = (sx + tx) / 2`. This is the curve of the canvas's default edge whenever the child lies to the right of its parent, which the left-to-right layout always gives;
- per node one `<rect rx="6">`, filled with the value of `--export-node-<colour>` for the node's colour or, for a node without a colour, with the value of `--export-background`, and outlined in the border colour;
- per node one `<text>` in the foreground colour, with one `<tspan>` per line of the title. Every node has exactly one `<text>`, a node with an empty title included: its `<text>` holds no `<tspan>`. The text names the font family of "Image titles wrap at the canvas's node width limit", and a root's text has weight 600.

The colours are those of "Image colours come from the export palette", each written as a hex value: the background is `--export-background`, the border `--export-border`, the edge `--export-edge` and the text `--export-foreground`. They are the same for every node; only the fill follows the node's colour.

The SVG SHALL NOT contain a `<foreignObject>`, a script, a reference to anything outside the file, or a CSS variable. Titles SHALL be escaped as XML.

The SVG SHALL NOT draw notes, the note indicator, the collapse control or the selection.

The package `html-to-image` SHALL NOT be a dependency.

#### Scenario: Element counts

- **WHEN** a map with the primary root, its two children and one floating root with one child, every title on one line, is exported as `SVG 图片`
- **THEN** the SVG holds six `<rect>` elements, of which five have `rx="6"`, three `<path>` elements, five `<text>` elements and five `<tspan>` elements

#### Scenario: One tspan per line

- **WHEN** a node's title is laid out on three lines
- **THEN** its `<text>` holds three `<tspan>` elements

#### Scenario: Empty title

- **WHEN** a map with one node whose title is empty and one node titled `甲` is exported as `SVG 图片`
- **THEN** the empty node's `<rect>` is 48 px wide and 32 px high, the SVG holds two `<text>` elements, one per node, and exactly one `<tspan>`, that of `甲`: the empty node's `<text>` holds none

#### Scenario: Edge end points

- **WHEN** a parent's box is at left 24, top 24 and is 124 × 32 px, and its child's box is at left 208, top 24 and is 124 × 32 px
- **THEN** the edge's path starts at (148, 40), ends at (208, 40), and is one cubic Bézier curve whose two control points are both (178, 40)

#### Scenario: Edge control points

- **WHEN** a parent's box is at left 24, top 24 and is 124 × 32 px, and its child's box is at left 208, top 100 and is 124 × 32 px
- **THEN** the edge's path starts at (148, 40), ends at (208, 116), and its control points are (178, 40) and then (178, 116)

#### Scenario: Node fills

- **WHEN** a map with one node coloured `red` and one node without a colour is exported as `SVG 图片`
- **THEN** the first node's `<rect>` is filled with the hex value of `--export-node-red`, and the second with the hex value of `--export-background`

#### Scenario: Roots are heavier

- **WHEN** a map with the primary root, one child and one floating root is exported as `SVG 图片`
- **THEN** the `<text>` of the primary root and of the floating root has weight 600, and the child's has not

#### Scenario: Nothing but plain SVG

- **WHEN** the markup of an exported SVG is inspected, the text of the titles aside
- **THEN** it parses as XML, has no `<foreignObject>` and no `<script>` element and no `href` attribute, and no attribute value or style holds `url(` or `var(`

#### Scenario: Title is escaped

- **WHEN** a node titled `A & B <C>` is exported as `SVG 图片`
- **THEN** the file holds `A &amp; B &lt;C&gt;`, and an XML parser reads the node's text as `A & B <C>`

#### Scenario: Notes, collapse and selection are not drawn

- **WHEN** a map is exported as `SVG 图片`, and again after one node was given a note, collapsed and selected
- **THEN** the two files have the same bytes

#### Scenario: No html-to-image

- **WHEN** `package.json` is inspected
- **THEN** it does not list `html-to-image`

### Requirement: Image colours come from the export palette

`src/app/globals.css` SHALL define the export palette as CSS variables with hex values, each defined once on `:root` and overridden by no theme:

- `--export-background`, which is white;
- `--export-foreground`, `--export-border` and `--export-edge`;
- `--export-node-red`, `--export-node-orange`, `--export-node-yellow`, `--export-node-green`, `--export-node-blue` and `--export-node-purple`.

The light theme's six node colour tokens (`ui-foundation` "Semantic colour tokens serve both themes") SHALL refer to the `--export-node-*` variables, so each node colour has one home.

The export SHALL read the palette from the document's variables when it runs, and the SVG serialiser SHALL write the values it is handed as hex. No colour literal SHALL enter a `.ts` or `.tsx` file other than a test, which keeps `ui-foundation` "Semantic colour tokens serve both themes" true. A test MAY hand the serialiser a palette of its own.

#### Scenario: The palette is defined once

- **WHEN** `src/app/globals.css` is inspected
- **THEN** each of the ten variables has exactly one definition, on `:root`, with a hex value, and no rule of the dark theme sets any of them

#### Scenario: Light node tokens refer to the palette

- **WHEN** the light theme's red node token is inspected in `src/app/globals.css`
- **THEN** its value refers to `--export-node-red` and is no colour value of its own

#### Scenario: The dark theme exports the same colours

- **WHEN** a map with a node coloured `blue` is exported as `SVG 图片` in the dark theme
- **THEN** the node's `<rect>` is filled with the hex value of `--export-node-blue`, and the background `<rect>` with the hex value of `--export-background`

#### Scenario: The stylesheet is the only home of a colour

- **WHEN** the value of `--export-node-red` is changed in `src/app/globals.css` and nothing else is changed
- **THEN** a node coloured `red` is exported with the new value

#### Scenario: No colour literal in code

- **WHEN** the `.ts` and `.tsx` files under `src/contexts/export/` and the export adapter under `src/components/`, their tests aside, are searched for colour literals
- **THEN** none is found

#### Scenario: A test palette is written as given

- **WHEN** the SVG serialiser is called in a unit test with a palette of the test's own hex values
- **THEN** the SVG holds those values and no other colour

### Requirement: The SVG font limitation is published

The README's `## Known Limitations` SHALL state that an exported SVG is drawn with the fonts of the machine that views it, that a title can overrun its box where those fonts differ from the exporter's, and that the PNG has no such limit.

#### Scenario: The limitation is published

- **WHEN** the README's `## Known Limitations` is read
- **THEN** it has an entry stating that an SVG export is drawn with the viewer's fonts, that a title can overrun its box when they differ, and that PNG is not affected

### Requirement: The PNG is rasterised from the SVG at scale 2 within the canvas limits

The PNG SHALL be made in the browser by loading the export's SVG as an image and drawing it on a canvas at a scale. With `width` and `height` the SVG's size in px, the scale SHALL be

`scale = min(2, 16384 / width, 16384 / height, sqrt(16777216 / (width × height)))`

so the scale is 2 unless the bitmap would then have a side above 16 384 px or more than 16 777 216 pixels. The first bound is the largest canvas side of desktop browsers; the second is the canvas area iOS Safari allows, 4 096 × 4 096, which applies on every browser so that one map gives one PNG size wherever it is exported. Each side of the bitmap SHALL be the SVG's side times the scale, rounded down, and at least 1 px. If the browser still yields no bitmap, the export SHALL fail as "A failed export raises a notice and a successful one shows nothing" defines.

#### Scenario: Ordinary map

- **WHEN** the SVG is 1 000 × 600 px
- **THEN** the scale is 2 and the PNG is 2 000 × 1 200 px

#### Scenario: Largest image at scale 2

- **WHEN** the SVG is 2 048 × 2 048 px
- **THEN** the scale is 2 and the PNG is 4 096 × 4 096 px, exactly 16 777 216 pixels

#### Scenario: The area bound lowers the scale

- **WHEN** the SVG is 3 000 × 1 500 px
- **THEN** the scale is the square root of 16777216 / 4500000, about 1.9309, and the PNG is 5 792 × 2 896 px, which is 16 773 632 pixels and not the 18 000 000 of scale 2

#### Scenario: Large square map

- **WHEN** the SVG is 8 192 × 8 192 px
- **THEN** the scale is 0.5 and the PNG is 4 096 × 4 096 px

#### Scenario: Wide map

- **WHEN** the SVG is 10 000 × 3 000 px
- **THEN** the scale is the square root of 16777216 / 30000000, about 0.7478, and the PNG is 7 478 × 2 243 px

#### Scenario: Very wide map

- **WHEN** the SVG is 20 000 × 1 000 px
- **THEN** the side bound is the smaller one: the scale is 0.8192 and the PNG is 16 384 × 819 px, the height 819.2 px rounded down

#### Scenario: Very tall map

- **WHEN** the SVG is 1 000 × 20 000 px
- **THEN** the scale is 0.8192 and the PNG is 819 × 16 384 px

#### Scenario: Huge map

- **WHEN** the SVG is 30 000 × 30 000 px
- **THEN** the scale is 4096 / 30000, about 0.1365, and the PNG is 4 096 × 4 096 px

#### Scenario: Sides are rounded down

- **WHEN** the SVG is 8 193 × 100 px
- **THEN** the scale is 16384 / 8193, about 1.9998, and the PNG is 16 384 × 199 px, not 200 px high

#### Scenario: A side is at least 1 px

- **WHEN** the scale and the bitmap sides are computed for a size of 100 000 × 4 px
- **THEN** the scale is 0.16384 and the bitmap is 16 384 × 1 px, the height 0.65536 px raised to 1

#### Scenario: No bitmap exceeds either bound

- **WHEN** the bitmap sides are computed for each size of the scenarios above
- **THEN** no side is above 16 384 px and no bitmap holds more than 16 777 216 pixels

#### Scenario: The file is a PNG

- **WHEN** a map is exported as `PNG 图片`
- **THEN** the downloaded file starts with the PNG signature bytes `89 50 4E 47 0D 0A 1A 0A`

#### Scenario: No bitmap

- **WHEN** the browser yields no bitmap for the canvas
- **THEN** the notice `导出失败，请重试` is shown and no file is downloaded

### Requirement: The export context reaches the map context only through its ACL

`src/contexts/export/acl/map.ts` SHALL be the only file of the export context that imports the map context; its paired test is not counted. `pnpm boundaries` SHALL fail with `no-cross-context-export` when a file of the export context outside `acl/` imports another context. The ACL SHALL offer these three things:

- **The read model.** It SHALL turn a `MindMap` into the export context's own read model: per root a tree of nodes with `id`, `title`, `note`, `color` and `children`. `id` is the node's id in the map, carried as a plain string; it is the key by which a size and a position refer to a node of the read model. The read model SHALL carry neither `collapsed` nor a position.
- **The expanded layout.** It SHALL lay a `MindMap` out for an image: given the map and a size per node id, it calls the map context's forest layout function with those sizes and with every node treated as expanded, and returns an export-owned layout, the position and the size of every node keyed by node id. It SHALL NOT change the map it is given. It SHALL NOT re-export the forest layout function itself: that function takes a `MindMap` and skips the children of a collapsed node, so no file outside the ACL calls it.
- **The node geometry.** It SHALL re-export the layout module's constants the image needs: the maximum node width, the horizontal padding, the minimum width and the minimum height. Their values SHALL have one home, the layout module.

The work is divided as follows:

- `src/contexts/export/domain/` holds the serialisers, the title wrapping, the node sizes, the image bounds, the file-name rule and the PNG scale rule as pure functions over the read model and the export-owned layout. They SHALL run without a DOM and SHALL import nothing from `acl/`: the text measure, the palette, the geometry values and the layout are handed to them.
- The export adapter under `src/components/` holds what needs the browser: measuring text, reading the palette, rasterising, and the download. It is also the one place that composes an image export, in this order: the read model from the ACL, the node sizes from the domain, the expanded layout from the ACL, the SVG from the domain.
- No server code takes part ("Export runs in the browser from the editor's map").

#### Scenario: A serialiser imports the map context

- **WHEN** a file under `src/contexts/export/domain/` imports from `src/contexts/map/`
- **THEN** `pnpm boundaries` fails with `no-cross-context-export`

#### Scenario: One door

- **WHEN** the files under `src/contexts/export/` other than tests are searched for imports from `src/contexts/map/`
- **THEN** `src/contexts/export/acl/map.ts` is the only file that has one, and `pnpm boundaries` passes

#### Scenario: Map to read model

- **WHEN** the ACL is given a map whose primary root has the id `r1`, the text `想法`, the note `备注`, the colour `red`, `collapsed: true` and one child with the id `c1` and the text `甲`, and one floating root with the id `f1` stored at (300, 200)
- **THEN** the read model's first root has the id `r1`, the title `想法`, the note `备注`, the colour `red` and one child with the id `c1` titled `甲`, and its second root has the id `f1`
- **AND** no node of the read model has a `collapsed` or a `position` member

#### Scenario: Expanded layout keyed by node id

- **WHEN** the ACL lays out that map with a size for each of `r1`, `c1` and `f1`
- **THEN** the layout holds a position and the given size for each of the three ids, `c1` included although `r1` is collapsed, the position of `f1` is (300, 200), and the map handed in is unchanged

#### Scenario: The layout function is not re-exported

- **WHEN** the exports of `src/contexts/export/acl/map.ts` are inspected
- **THEN** they include the read-model conversion, the expanded layout and the node geometry constants, and the map context's forest layout function is not among them

#### Scenario: The domain does not import the ACL

- **WHEN** the files under `src/contexts/export/domain/` other than tests are searched for imports from `src/contexts/export/acl/`
- **THEN** none is found, and `pnpm boundaries` passes

#### Scenario: Serialisers run without a DOM

- **WHEN** the Markdown, the OPML and the SVG serialiser are called in an environment without a DOM, the SVG serialiser with a text measure that reports 10 px per character and with a palette
- **THEN** each returns its output
