## Purpose

Define what a user sees when a page has nothing to show or its content is pending (the not-found page, the status pages and the loading presentation), what each browser tab is titled, and what the public forms tell a visitor who is already signed in.

## ADDED Requirements

### Requirement: Unknown routes show a localized not-found page

A signed-in visit to a route the app does not have SHALL show the app's own not-found page in the status layout ("Status pages share one layout"): the heading `找不到页面`, the sentence `链接可能有误，或页面已被移除。` and a link named 返回导图列表 targeting `/`. The framework's default English not-found page SHALL NOT be shown. A signed-out visit to such a route is redirected to sign-in as `account-auth` "Sign-in is required except on public surfaces" defines.

#### Scenario: Signed-in visit to an unknown route

- **WHEN** a signed-in user opens `/no-such-page`
- **THEN** the page shows `找不到页面`, `链接可能有误，或页面已被移除。` and a link named 返回导图列表 to `/`, and no English not-found text

#### Scenario: The link opens the library

- **WHEN** a signed-in user follows 返回导图列表 on the not-found page
- **THEN** they reach `/` and the library lists their maps

#### Scenario: Signed-out visit to an unknown route

- **WHEN** a signed-out visitor opens `/no-such-page`
- **THEN** they are redirected to `/login?next=%2Fno-such-page`

### Requirement: Status pages share one layout

The following states SHALL be shown in one status layout, made of a heading, one sentence and one action:

| heading                | where                         | sentence                         | action                       |
| ---------------------- | ----------------------------- | -------------------------------- | ---------------------------- |
| `找不到页面`           | a route the app does not have | `链接可能有误，或页面已被移除。` | the link 返回导图列表 to `/` |
| `找不到这张导图`       | `/maps/<id>`                  | `它可能已被删除，或链接有误。`   | the link 返回导图列表 to `/` |
| `无法打开这张导图`     | `/maps/<id>`                  | `导图数据无法读取。`             | the link 返回导图列表 to `/` |
| `此导图由更新版本创建` | `/maps/<id>`                  | `请刷新页面后重试。`             | the link 返回导图列表 to `/` |
| `无权访问`             | `/admin`                      | `当前账号不是管理员。`           | the link 返回导图列表 to `/` |
| `无法读取导图列表`     | `/`                           | `请检查网络后重试。`             | the control 重试             |

When each state occurs is defined by `map-library` ("Unknown map id", "Unreadable map shows an error state"), `map-persistence` ("Persisted shape is versioned") and `account-admin` ("Admin user list"). On `/admin` the layout's action SHALL be the page's one 返回导图列表 link (`account-admin` "Admin page links back to the library"), not a second link.

Activating 重试 SHALL read the map list again:

- when the read succeeds, the user's maps SHALL be listed;
- when it fails again, the same status page SHALL be shown;
- when it is refused because the session has ended, the page SHALL follow the redirect of `account-auth` "Session expiry while editing keeps pending edits".

`无法读取用户列表` on `/admin` is not part of this layout: it stays as `account-admin` "Admin page links back to the library" states.

#### Scenario: Unknown map

- **WHEN** a signed-in user opens `/maps/does-not-exist`
- **THEN** the status layout shows `找不到这张导图`, `它可能已被删除，或链接有误。` and a link named 返回导图列表 to `/`

#### Scenario: Unreadable map

- **WHEN** the store returns, for `/maps/<id>`, a map that cannot be read
- **THEN** the status layout shows `无法打开这张导图`, `导图数据无法读取。` and a link named 返回导图列表 to `/`

#### Scenario: Map from a newer version

- **WHEN** the store holds the requested map with `schemaVersion: 2`
- **THEN** the status layout shows `此导图由更新版本创建`, `请刷新页面后重试。` and a link named 返回导图列表 to `/`

#### Scenario: Non-administrator on the admin page

- **WHEN** a signed-in user who is not the administrator opens `/admin`
- **THEN** the status layout shows `无权访问` and `当前账号不是管理员。`, and the page has exactly one link named 返回导图列表 to `/`

#### Scenario: List failure offers a retry

- **WHEN** a signed-in user opens `/` and the map list cannot be read
- **THEN** the status layout shows `无法读取导图列表`, `请检查网络后重试。` and a control named 重试

#### Scenario: Retry reads the list again

- **WHEN** `无法读取导图列表` is shown, the list has become readable and the user activates 重试
- **THEN** the user's maps are listed

#### Scenario: Retry fails again

- **WHEN** `无法读取导图列表` is shown, the list still cannot be read and the user activates 重试
- **THEN** one more list read is sent, and the page shows `无法读取导图列表` with the 重试 control again

#### Scenario: Retry after the session ended

- **WHEN** `无法读取导图列表` is shown, the user's session has ended and the user activates 重试
- **THEN** the user is taken to `/login?next=%2F`

#### Scenario: The admin list failure keeps its own presentation

- **WHEN** the administrator opens `/admin` and the account list cannot be read
- **THEN** the page shows `无法读取用户列表` and its one 返回导图列表 link, with no sentence from the table above and no 重试 control

### Requirement: Pending content uses one loading presentation

Wherever content is pending, in a route that is loading and in an in-page pending state alike, the app SHALL show one shared loading presentation: a spinner with a text. Each place SHALL keep its own text: `正在打开…` while a map opens, `正在加载导图…` while the library list loads, and `正在读取用户列表` while the admin list loads.

#### Scenario: Map opening

- **WHEN** a signed-in user opens `/maps/<id>` and the map has not arrived yet
- **THEN** the loading presentation is shown with the text `正在打开…`

#### Scenario: Lists loading

- **WHEN** the library list and the admin account list have not arrived yet
- **THEN** each page shows the same loading presentation, with `正在加载导图…` on `/` and `正在读取用户列表` on `/admin`

### Requirement: Each page sets its browser tab title

Each page SHALL set its browser tab title:

| page                         | tab title                  |
| ---------------------------- | -------------------------- |
| `/login`                     | `登录 · MindSprout`        |
| `/register`                  | `注册 · MindSprout`        |
| `/`                          | `导图列表 · MindSprout`    |
| `/settings`                  | `模型设置 · MindSprout`    |
| `/admin`                     | `管理后台 · MindSprout`    |
| `/maps/<id>` with a map open | `<map title> · MindSprout` |

The editor's tab title SHALL follow the map title: when the map is renamed, the tab title SHALL change with it.

The not-found page, a status page ("Status pages share one layout") and a loading state SHALL keep the title `MindSprout`.

#### Scenario: Fixed titles

- **WHEN** the sign-in page, the registration page, the library, the settings page and the admin page are each opened
- **THEN** the tab titles are `登录 · MindSprout`, `注册 · MindSprout`, `导图列表 · MindSprout`, `模型设置 · MindSprout` and `管理后台 · MindSprout`

#### Scenario: Editor title

- **WHEN** a user opens a map titled `读书笔记`
- **THEN** the tab title is `读书笔记 · MindSprout`

#### Scenario: Title changes while the editor is open

- **WHEN** a map titled `新导图` is open and a generation of `学习 TypeScript` changes its title to `学习 TypeScript`
- **THEN** the tab title becomes `学习 TypeScript · MindSprout`

#### Scenario: Renamed in the library

- **WHEN** a user renames a map to `我的计划` in the library and opens it
- **THEN** the tab title is `我的计划 · MindSprout`

#### Scenario: Status, not-found and loading states

- **WHEN** a signed-in user opens `/no-such-page`, opens `/maps/does-not-exist`, and opens a map that has not arrived yet
- **THEN** the tab title is `MindSprout` each time

### Requirement: Signed-in visitor on a public form

The sign-in page `/login` and the registration page `/register` SHALL show their form to every visitor and SHALL NOT redirect a visitor who is already signed in.

- When the browser holds a valid session, the page SHALL also show, above the form, the line `已登录为 <username>` and a link named 进入导图库 targeting `/`.
- When the browser holds no valid session, because there is none or because it has ended or expired, the page SHALL show neither the line nor the link.

The form SHALL keep working for a signed-in visitor as `account-auth` defines, so signing in as another account and signing in again as the same account both stay possible.

#### Scenario: Signed-in visit to the sign-in page

- **WHEN** `alice` is signed in and opens `/login`
- **THEN** the page stays on `/login` and shows, above the sign-in form, `已登录为 alice` and a link named 进入导图库 to `/`

#### Scenario: Signed-in visit to the registration page

- **WHEN** `alice` is signed in and opens `/register?next=%2Fsettings`
- **THEN** the page stays on `/register?next=%2Fsettings` and shows, above the registration form, `已登录为 alice` and a link named 进入导图库 to `/`

#### Scenario: The link opens the library

- **WHEN** `alice` is signed in, opens `/login` and follows 进入导图库
- **THEN** she reaches `/` and her maps are listed

#### Scenario: Signing in as another account

- **WHEN** `alice` is signed in, opens `/login` and signs in there as `bob`
- **THEN** the browser lands on `/` signed in as `bob`

#### Scenario: Signed-out visit

- **WHEN** a signed-out visitor opens `/login` or `/register`
- **THEN** the form is shown, and neither `已登录为` nor the link 进入导图库 is shown

#### Scenario: Ended session

- **WHEN** a visitor whose session cookie names an ended or expired session opens `/login?next=%2F`
- **THEN** the sign-in form is shown, and neither `已登录为` nor the link 进入导图库 is shown
