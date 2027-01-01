# Session reading without a cookie must not expose account data.
GET {{base_url}}/api/auth/session

HTTP 401
[Asserts]
body == "{\"error\":\"unauthenticated\"}"
header "Set-Cookie" not exists

GET {{base_url}}/api/ai/status

HTTP 401
[Asserts]
body == "{\"error\":\"unauthenticated\"}"
header "Set-Cookie" not exists

# Provider settings require a session; PUT, DELETE and connection tests check JSON media type first.
GET {{base_url}}/api/settings/provider
Content-Type: application/json

HTTP 401
[Asserts]
body == "{\"error\":\"unauthenticated\"}"
header "Set-Cookie" not exists

PUT {{base_url}}/api/settings/provider
Content-Type: application/json
{"protocol":"openai-compatible","baseUrl":"http://localhost:11434/v1","model":"smoke-model","apiKey":""}

HTTP 401
[Asserts]
body == "{\"error\":\"unauthenticated\"}"
header "Set-Cookie" not exists

PUT {{base_url}}/api/settings/provider
[FormParams]
protocol: openai-compatible

HTTP 415
[Asserts]
body == "{\"error\":\"unsupported-media-type\"}"
header "Set-Cookie" not exists

DELETE {{base_url}}/api/settings/provider
Content-Type: application/json
{}

HTTP 401
[Asserts]
body == "{\"error\":\"unauthenticated\"}"
header "Set-Cookie" not exists

DELETE {{base_url}}/api/settings/provider
[FormParams]
clear: true

HTTP 415
[Asserts]
body == "{\"error\":\"unsupported-media-type\"}"
header "Set-Cookie" not exists

POST {{base_url}}/api/settings/provider/test
Content-Type: application/json
{"protocol":"openai-compatible","baseUrl":"http://localhost:11434/v1","model":"smoke-model","apiKey":""}

HTTP 401
[Asserts]
body == "{\"error\":\"unauthenticated\"}"
header "Set-Cookie" not exists

POST {{base_url}}/api/settings/provider/test
[FormParams]
protocol: openai-compatible

HTTP 415
[Asserts]
body == "{\"error\":\"unsupported-media-type\"}"
header "Set-Cookie" not exists

# Chat history requires a session before the map is looked up.
GET {{base_url}}/api/maps/x/chat

HTTP 401
[Asserts]
body == "{\"error\":\"unauthenticated\"}"
header "Set-Cookie" not exists

# Map versions require a session before the map is looked up.
GET {{base_url}}/api/maps/x/versions

HTTP 401
[Asserts]
body == "{\"error\":\"unauthenticated\"}"
header "Set-Cookie" not exists

POST {{base_url}}/api/maps/x/versions/1/restore
Content-Type: application/json
{}

HTTP 401
[Asserts]
body == "{\"error\":\"unauthenticated\"}"
header "Set-Cookie" not exists

# Native form submission must stay signed out and return a relative Location.
POST {{base_url}}/native-auth/login
[Form]
username: smoke-native
password: smoke-password

HTTP 303
[Asserts]
header "Location" == "/login?native=1"
header "Set-Cookie" not exists

POST {{base_url}}/native-auth/register?next=%2Fmaps%2Fabc%3Fx%3D1
[Form]
username: smoke-native
password: smoke-password

HTTP 303
[Asserts]
header "Location" == "/register?native=1&next=%2Fmaps%2Fabc%3Fx%3D1"
header "Set-Cookie" not exists

POST {{base_url}}/native-auth/other

HTTP 404
[Asserts]
header "Set-Cookie" not exists

POST {{base_url}}/api/auth/password
Content-Type: application/json
{}

HTTP 401
[Asserts]
body == "{\"error\":\"unauthenticated\"}"
header "Set-Cookie" not exists

# While signed out, declared JSON overflow is rejected before the first account is created.
POST {{base_url}}/api/auth/register
Content-Type: application/json
Content-Length: 16385
{"username":"smoke-overflow-{{newUuid}}","password":"smoke-password"}

HTTP 413
[Asserts]
body == "{\"error\":\"too-large\"}"
header "Set-Cookie" not exists

# A five-unit password cannot create an account or start a session.
POST {{base_url}}/api/auth/register
Content-Type: application/json
{"username": "smoke-short-{{newUuid}}", "password": "xxxxx"}

HTTP 400
[Asserts]
body == "{\"error\":\"invalid-input\"}"
header "Set-Cookie" not exists

# Hurl's cookie jar carries the issued session into subsequent requests.
POST {{base_url}}/api/auth/register
Content-Type: application/json
{
  "username": "smoke-{{newUuid}}",
  "password": "smoke-password"
}

HTTP 201
[Captures]
username: jsonpath "$.username"
is_admin: jsonpath "$.isAdmin"
[Asserts]
jsonpath "$.username" startsWith "smoke-"
jsonpath "$.isAdmin" == false
jsonpath "$.password" not exists
jsonpath "$.token" not exists
header "Set-Cookie" nth 0 contains "mindsprout_session="
header "Set-Cookie" nth 0 contains "HttpOnly"
header "Set-Cookie" nth 0 contains "SameSite=lax"
header "Set-Cookie" nth 0 contains "Path=/"
header "Set-Cookie" nth 0 contains "Max-Age=2592000"
header "Set-Cookie" nth 1 contains "mindsprout_session_binding="
header "Set-Cookie" nth 1 contains "SameSite=lax"
header "Set-Cookie" nth 1 contains "Path=/"
header "Set-Cookie" nth 1 contains "Max-Age=2592000"
header "Set-Cookie" nth 1 not contains "HttpOnly"

GET {{base_url}}/api/auth/session

HTTP 200
[Asserts]
jsonpath "$.username" == "{{username}}"
jsonpath "$.isAdmin" == {{is_admin}}
header "Set-Cookie" not exists

# Signed in, PUT and the connection test share the context length rule; the mock probe reads no settings.
POST {{base_url}}/api/settings/provider/test
Content-Type: application/json
{"protocol":"openai-compatible","baseUrl":"http://localhost:11434/v1","model":"smoke-model","apiKey":"","contextTokens":128000}

HTTP 200
[Asserts]
body == "{\"result\":\"ok\"}"
header "Set-Cookie" not exists

POST {{base_url}}/api/settings/provider/test
Content-Type: application/json
{"protocol":"openai-compatible","baseUrl":"http://localhost:11434/v1","model":"smoke-model","apiKey":"","contextTokens":999}

HTTP 400
[Asserts]
body == "{\"error\":\"invalid-input\"}"
header "Set-Cookie" not exists

POST {{base_url}}/api/settings/provider/test
Content-Type: application/json
{"protocol":"openai-compatible","baseUrl":"http://localhost:11434/v1","model":"smoke-model","apiKey":"","contextTokens":"128000"}

HTTP 400
[Asserts]
body == "{\"error\":\"invalid-input\"}"
header "Set-Cookie" not exists

PUT {{base_url}}/api/settings/provider
Content-Type: application/json
{"protocol":"openai-compatible","baseUrl":"http://localhost:11434/v1","model":"smoke-model","apiKey":"","contextTokens":999}

HTTP 400
[Asserts]
body == "{\"error\":\"invalid-input\"}"
header "Set-Cookie" not exists

GET {{base_url}}/api/settings/provider

HTTP 200
[Asserts]
jsonpath "$.settings" == null
header "Set-Cookie" not exists

# The registered user's untouched library is empty.
GET {{base_url}}/api/maps

HTTP 200
[Asserts]
body == "[]"
header "Set-Cookie" not exists

GET {{base_url}}/api/maps/absent-{{newUuid}}

HTTP 404
[Asserts]
body == "{\"error\":\"not-found\"}"
header "Set-Cookie" not exists

GET {{base_url}}/api/maps/absent-{{newUuid}}/chat?before=abc

HTTP 400
[Asserts]
body == "{\"error\":\"invalid-cursor\"}"
header "Set-Cookie" not exists

GET {{base_url}}/api/maps/absent-{{newUuid}}/chat

HTTP 404
[Asserts]
body == "{\"error\":\"not-found\"}"
header "Set-Cookie" not exists

GET {{base_url}}/api/maps/absent-{{newUuid}}/versions

HTTP 404
[Asserts]
body == "{\"error\":\"not-found\"}"
header "Set-Cookie" not exists

POST {{base_url}}/api/maps/absent-{{newUuid}}/versions/1/restore
Content-Type: application/json
{}

HTTP 404
[Asserts]
body == "{\"error\":\"not-found\"}"
header "Set-Cookie" not exists

DELETE {{base_url}}/api/maps/absent-{{newUuid}}/chat
Content-Type: application/json
{}

HTTP 404
[Asserts]
body == "{\"error\":\"not-found\"}"
header "Set-Cookie" not exists

# A unique id shares the fresh account's UUID; the full envelope must survive storage.
PUT {{base_url}}/api/maps/{{username}}
Content-Type: application/json
{"schemaVersion":1,"map":{"id":"{{username}}","title":"Smoke forest","createdAt":"2026-11-14T00:00:00.000Z","updatedAt":"2026-11-14T01:00:00.000Z","roots":[{"id":"primary","text":"Root","children":[{"id":"child","text":"Child","note":"Note","color":"purple","collapsed":false,"children":[]}]},{"id":"floating","text":"Floating","position":{"x":-10,"y":20},"children":[]}]}}

HTTP 204
[Asserts]
body == ""
header "Set-Cookie" not exists

GET {{base_url}}/api/maps/{{username}}

HTTP 200
[Asserts]
jsonpath "$.*" count == 2
jsonpath "$.schemaVersion" == 1
jsonpath "$.map.*" count == 5
jsonpath "$.map.id" == "{{username}}"
jsonpath "$.map.title" == "Smoke forest"
jsonpath "$.map.createdAt" == "2026-11-14T00:00:00.000Z"
jsonpath "$.map.updatedAt" == "2026-11-14T01:00:00.000Z"
jsonpath "$.map.roots" count == 2
jsonpath "$.map.roots[0].*" count == 3
jsonpath "$.map.roots[0].id" == "primary"
jsonpath "$.map.roots[0].text" == "Root"
jsonpath "$.map.roots[0].children" count == 1
jsonpath "$.map.roots[0].children[0].*" count == 6
jsonpath "$.map.roots[0].children[0].id" == "child"
jsonpath "$.map.roots[0].children[0].text" == "Child"
jsonpath "$.map.roots[0].children[0].note" == "Note"
jsonpath "$.map.roots[0].children[0].color" == "purple"
jsonpath "$.map.roots[0].children[0].collapsed" == false
jsonpath "$.map.roots[0].children[0].children" count == 0
jsonpath "$.map.roots[1].*" count == 4
jsonpath "$.map.roots[1].id" == "floating"
jsonpath "$.map.roots[1].text" == "Floating"
jsonpath "$.map.roots[1].position.*" count == 2
jsonpath "$.map.roots[1].position.x" == -10
jsonpath "$.map.roots[1].position.y" == 20
jsonpath "$.map.roots[1].children" count == 0
header "Set-Cookie" not exists

GET {{base_url}}/api/maps

HTTP 200
[Asserts]
jsonpath "$[0].*" count == 3
jsonpath "$[0].id" == "{{username}}"
jsonpath "$[0].title" == "Smoke forest"
jsonpath "$[0].updatedAt" == "2026-11-14T01:00:00.000Z"
jsonpath "$" count == 1

# The saved map's chat history starts empty; clearing it is JSON-only and leaves the map in place.
GET {{base_url}}/api/maps/{{username}}/chat

HTTP 200
[Asserts]
body == "{\"entries\":[],\"hasMore\":false}"
header "Set-Cookie" not exists

DELETE {{base_url}}/api/maps/{{username}}/chat
[FormParams]
clear: true

HTTP 415
[Asserts]
body == "{\"error\":\"unsupported-media-type\"}"
header "Set-Cookie" not exists

DELETE {{base_url}}/api/maps/{{username}}/chat
Content-Type: application/json
{}

HTTP 204
[Asserts]
body == ""
header "Set-Cookie" not exists

# The first save stores no version; a save that changes the roots stores the overwritten 3 nodes.
GET {{base_url}}/api/maps/{{username}}/versions

HTTP 200
[Asserts]
body == "{\"versions\":[]}"
header "Set-Cookie" not exists

PUT {{base_url}}/api/maps/{{username}}
Content-Type: application/json
{"schemaVersion":1,"map":{"id":"{{username}}","title":"Smoke forest","createdAt":"2026-11-14T00:00:00.000Z","updatedAt":"2026-11-14T02:00:00.000Z","roots":[{"id":"primary","text":"Root","children":[]}]}}

HTTP 204

GET {{base_url}}/api/maps/{{username}}/versions

HTTP 200
[Captures]
version_id: jsonpath "$.versions[0].id"
[Asserts]
jsonpath "$.*" count == 1
jsonpath "$.versions" count == 1
jsonpath "$.versions[0].*" count == 3
jsonpath "$.versions[0].id" matches "^[0-9]+$"
jsonpath "$.versions[0].createdAt" isIsoDate
jsonpath "$.versions[0].nodeCount" == 3
header "Set-Cookie" not exists

# Restoring the 3-node version answers the map as a following GET does.
POST {{base_url}}/api/maps/{{username}}/versions/{{version_id}}/restore
Content-Type: application/json
{}

HTTP 200
[Captures]
restored: body
[Asserts]
jsonpath "$.schemaVersion" == 1
jsonpath "$.map.title" == "Smoke forest"
jsonpath "$.map.roots" count == 2
jsonpath "$.map.roots[0].children[0].id" == "child"
jsonpath "$.map.updatedAt" != "2026-11-14T02:00:00.000Z"
header "Set-Cookie" not exists

GET {{base_url}}/api/maps/{{username}}

HTTP 200
[Asserts]
body == "{{restored}}"

DELETE {{base_url}}/api/maps/{{username}}
Content-Type: application/json
{}

HTTP 204
[Asserts]
body == ""
header "Set-Cookie" not exists

GET {{base_url}}/api/maps/{{username}}

HTTP 404
[Asserts]
body == "{\"error\":\"not-found\"}"
header "Set-Cookie" not exists

POST {{base_url}}/api/auth/login
Content-Type: application/json
{
  "username": "{{username}}",
  "password": "smoke-password"
}

HTTP 200
[Captures]
session_token: header "Set-Cookie" nth 0 regex "mindsprout_session=([^;]+);" redact
[Asserts]
jsonpath "$.username" == "{{username}}"
jsonpath "$.isAdmin" == {{is_admin}}
jsonpath "$.password" not exists
jsonpath "$.token" not exists
header "Set-Cookie" nth 0 contains "mindsprout_session="
header "Set-Cookie" nth 0 contains "HttpOnly"
header "Set-Cookie" nth 0 contains "SameSite=lax"
header "Set-Cookie" nth 0 contains "Path=/"
header "Set-Cookie" nth 0 contains "Max-Age=2592000"
header "Set-Cookie" nth 1 contains "mindsprout_session_binding="
header "Set-Cookie" nth 1 contains "SameSite=lax"
header "Set-Cookie" nth 1 contains "Path=/"
header "Set-Cookie" nth 1 contains "Max-Age=2592000"
header "Set-Cookie" nth 1 not contains "HttpOnly"

GET {{base_url}}/api/auth/session

HTTP 200
[Asserts]
jsonpath "$.username" == "{{username}}"
jsonpath "$.isAdmin" == {{is_admin}}
header "Set-Cookie" not exists

POST {{base_url}}/api/auth/register
Content-Type: application/json
```
{
```

HTTP 400
[Asserts]
body == "{\"error\":\"invalid-input\"}"
header "Set-Cookie" not exists

POST {{base_url}}/api/auth/login
Content-Type: application/json
```
{
```

HTTP 400
[Asserts]
body == "{\"error\":\"invalid-input\"}"
header "Set-Cookie" not exists

POST {{base_url}}/api/auth/register
Content-Type: application/json
[]

HTTP 400
[Asserts]
body == "{\"error\":\"invalid-input\"}"
header "Set-Cookie" not exists

POST {{base_url}}/api/auth/login
Content-Type: application/json
```
null
```

HTTP 400
[Asserts]
body == "{\"error\":\"invalid-input\"}"
header "Set-Cookie" not exists

POST {{base_url}}/api/auth/register
Content-Type: application/json
{"username": null, "password": "smoke-password"}

HTTP 400
[Asserts]
body == "{\"error\":\"invalid-input\"}"
header "Set-Cookie" not exists

POST {{base_url}}/api/auth/login
Content-Type: application/json
{"username": "{{username}}", "password": 42}

HTTP 400
[Asserts]
body == "{\"error\":\"invalid-input\"}"
header "Set-Cookie" not exists

POST {{base_url}}/api/auth/register
[FormParams]
username: smoke-form-{{newUuid}}
password: smoke-password

HTTP 415
[Asserts]
body == "{\"error\":\"unsupported-media-type\"}"
header "Set-Cookie" not exists

POST {{base_url}}/api/auth/login
[FormParams]
username: {{username}}
password: smoke-password

HTTP 415
[Asserts]
body == "{\"error\":\"unsupported-media-type\"}"
header "Set-Cookie" not exists

# Change only the signed-in user's password and keep the session for logout below.
POST {{base_url}}/api/auth/password
Content-Type: text/plain
{}

HTTP 415
[Asserts]
body == "{\"error\":\"unsupported-media-type\"}"

POST {{base_url}}/api/auth/password
Content-Type: application/json
{"currentPassword":"","newPassword":"short"}

HTTP 400
[Asserts]
body == "{\"error\":\"invalid-input\"}"

POST {{base_url}}/api/auth/password
Content-Type: application/json
{"currentPassword":"","newPassword":"{{newUuid}}"}

HTTP 403
[Asserts]
body == "{\"error\":\"invalid-credentials\"}"

POST {{base_url}}/api/auth/password
Content-Type: application/json
{"currentPassword":"smoke-password","newPassword":"{{newUuid}}"}

HTTP 204
[Asserts]
body == ""
header "Set-Cookie" not exists

# A cross-site form must not end the current session.
POST {{base_url}}/api/auth/logout
[FormParams]
logout: true

HTTP 415
[Asserts]
body == "{\"error\":\"unsupported-media-type\"}"
header "Set-Cookie" not exists

GET {{base_url}}/api/auth/session

HTTP 200
[Asserts]
jsonpath "$.username" == "{{username}}"
jsonpath "$.isAdmin" == {{is_admin}}
header "Set-Cookie" not exists

POST {{base_url}}/api/auth/logout
Content-Type: application/json
{}

HTTP 204
[Asserts]
body == ""
header "Set-Cookie" nth 0 startsWith "mindsprout_session=;"
header "Set-Cookie" nth 0 contains "Max-Age=0"
header "Set-Cookie" nth 0 contains "HttpOnly"
header "Set-Cookie" nth 0 contains "SameSite=lax"
header "Set-Cookie" nth 0 contains "Path=/"
header "Set-Cookie" nth 1 startsWith "mindsprout_session_binding=;"
header "Set-Cookie" nth 1 contains "Max-Age=0"
header "Set-Cookie" nth 1 contains "SameSite=lax"
header "Set-Cookie" nth 1 contains "Path=/"
header "Set-Cookie" nth 1 not contains "HttpOnly"

GET {{base_url}}/api/auth/session

HTTP 401
[Asserts]
body == "{\"error\":\"unauthenticated\"}"
header "Set-Cookie" not exists

# Replaying the issued token proves server deletion, not only cookie-jar clearing.
GET {{base_url}}/api/auth/session
Cookie: mindsprout_session={{session_token}}

HTTP 401
[Asserts]
body == "{\"error\":\"unauthenticated\"}"
header "Set-Cookie" not exists

POST {{base_url}}/api/auth/logout
Content-Type: application/json
{}

HTTP 204
[Asserts]
body == ""
header "Set-Cookie" nth 0 startsWith "mindsprout_session=;"
header "Set-Cookie" nth 0 contains "Max-Age=0"
header "Set-Cookie" nth 0 contains "HttpOnly"
header "Set-Cookie" nth 0 contains "SameSite=lax"
header "Set-Cookie" nth 0 contains "Path=/"
header "Set-Cookie" nth 1 startsWith "mindsprout_session_binding=;"
header "Set-Cookie" nth 1 contains "Max-Age=0"
header "Set-Cookie" nth 1 contains "SameSite=lax"
header "Set-Cookie" nth 1 contains "Path=/"
header "Set-Cookie" nth 1 not contains "HttpOnly"

# The second fresh account cannot be the first registrant, regardless of database contents.
POST {{base_url}}/api/auth/register
Content-Type: application/json
{
  "username": "smoke-second-{{newUuid}}",
  "password": "smoke-password"
}

HTTP 201
[Captures]
second_username: jsonpath "$.username"
[Asserts]
jsonpath "$.username" startsWith "smoke-second-"
jsonpath "$.isAdmin" == false
header "Set-Cookie" nth 0 contains "mindsprout_session="

GET {{base_url}}/api/auth/session

HTTP 200
[Asserts]
jsonpath "$.username" == "{{second_username}}"
jsonpath "$.isAdmin" == false

GET {{base_url}}/api/admin/users

HTTP 403
[Asserts]
body == "{\"error\":\"forbidden\"}"
header "Set-Cookie" not exists

POST {{base_url}}/api/admin/users/{{newUuid}}/password-reset
Content-Type: application/json
{}

HTTP 403
[Asserts]
body == "{\"error\":\"forbidden\"}"
header "Set-Cookie" not exists

GET {{base_url}}/api/ai/status
x-mindsprout-session-binding: not-this-user

HTTP 401
[Asserts]
body == "{\"error\":\"unauthenticated\"}"

# The verification server uses the mock provider.
GET {{base_url}}/api/ai/status

HTTP 200
[Asserts]
body == "{\"available\":true}"
header "Cache-Control" == "no-store"
header "Set-Cookie" not exists

# Generation: the cookie jar holds the second user's session, so the 401 case is a binding
# mismatch; the signed-out case is unit-covered. dev:bg forces the mock provider.
POST {{base_url}}/api/ai/generate
x-mindsprout-session-binding: not-this-user
Content-Type: application/json
{
  "topic": "smoke generate",
  "rootId": "root"
}

HTTP 401
[Asserts]
body == "{\"error\":\"unauthenticated\"}"

POST {{base_url}}/api/ai/generate
Content-Type: application/json
{
  "topic": "   ",
  "rootId": "root"
}

HTTP 400
[Asserts]
body == "{\"error\":\"invalid-input\"}"

POST {{base_url}}/api/ai/generate
Content-Type: application/json
{
  "topic": "smoke generate",
  "rootId": "root"
}

HTTP 200
[Asserts]
header "Content-Type" == "text/event-stream"
header "Cache-Control" == "no-store"
body matches /^(event: op\ndata: \{[^\n]*\}\n\n){5}event: done\ndata: \{"truncated":false\}\n\n$/
body contains "要点 4.3"

# No daily quota: the same user's second valid request streams the same mock SSE, never 429.
POST {{base_url}}/api/ai/generate
Content-Type: application/json
{
  "topic": "smoke generate",
  "rootId": "root"
}

HTTP 200
[Asserts]
header "Content-Type" == "text/event-stream"
header "Cache-Control" == "no-store"
body matches /^(event: op\ndata: \{[^\n]*\}\n\n){5}event: done\ndata: \{"truncated":false\}\n\n$/
body contains "要点 4.3"

# Only the completing attempt's actual cap drops mark done as truncated.
POST {{base_url}}/api/ai/generate
Content-Type: application/json
{
  "topic": "mock:over-cap",
  "rootId": "root"
}

HTTP 200
[Asserts]
header "Content-Type" == "text/event-stream"
body matches /^(event: op\ndata: \{[^\n]*\}\n\n)+event: done\ndata: \{"truncated":true\}\n\n$/

# Grow registers its own fresh user.
POST {{base_url}}/api/auth/register
Content-Type: application/json
{
  "username": "smoke-grow-{{newUuid}}",
  "password": "smoke-password"
}

HTTP 201
[Captures]
grow_username: jsonpath "$.username"
grow_binding: header "Set-Cookie" nth 1 regex /mindsprout_session_binding=([^;]+)/
[Asserts]
jsonpath "$.username" startsWith "smoke-grow-"
jsonpath "$.isAdmin" == false
header "Set-Cookie" nth 0 contains "mindsprout_session="

GET {{base_url}}/api/auth/session

HTTP 200
[Asserts]
jsonpath "$.username" == "{{grow_username}}"
jsonpath "$.isAdmin" == false

# Grow's binding-mismatch 401 and invalid-target 400 run before its valid request; dev:bg forces
# the mock provider, so no real provider is used.
POST {{base_url}}/api/ai/grow
x-mindsprout-session-binding: not-this-user
Content-Type: application/json
{
  "action": "expand",
  "targetId": "root",
  "title": "Smoke grow",
  "roots": [{"id":"root","text":"Root","children":[]}]
}

HTTP 401
[Asserts]
body == "{\"error\":\"unauthenticated\"}"

POST {{base_url}}/api/ai/grow
Content-Type: application/json
{
  "action": "expand",
  "targetId": "absent",
  "title": "Smoke grow",
  "roots": [{"id":"root","text":"Root","children":[]}]
}

HTTP 400
[Asserts]
body == "{\"error\":\"invalid-input\"}"

POST {{base_url}}/api/ai/grow
Content-Type: application/json
{
  "action": "expand",
  "targetId": "root",
  "title": "Smoke grow",
  "roots": [{"id":"root","text":"Root","children":[]}]
}

HTTP 200
[Asserts]
header "Content-Type" == "text/event-stream"
header "Cache-Control" == "no-store"
body matches /^event: op\ndata: \{"op":"add_children","parentId":"root","children":\[\{"id":"[^"]+","text":"展开 1"\},\{"id":"[^"]+","text":"展开 2"\},\{"id":"[^"]+","text":"展开 3"\}\]\}\n\nevent: done\ndata: \{"truncated":false\}\n\n$/

# Import reuses the grow user's session; the 401 case is a binding mismatch. The 200 case is the
# mock's default map-scope script: the title, then six add_children, then done.
POST {{base_url}}/api/ai/import
x-mindsprout-session-binding: not-this-user
Content-Type: application/json
{
  "text": "Smoke import\nFirst chapter",
  "scope": "map",
  "targetId": "root",
  "title": "",
  "roots": [{"id":"root","text":"","children":[]}]
}

HTTP 401
[Asserts]
body == "{\"error\":\"unauthenticated\"}"

POST {{base_url}}/api/ai/import
Content-Type: application/json
{
  "text": "   ",
  "scope": "map",
  "targetId": "root",
  "title": "",
  "roots": [{"id":"root","text":"","children":[]}]
}

HTTP 400
[Asserts]
body == "{\"error\":\"invalid-input\"}"

POST {{base_url}}/api/ai/import
Content-Type: application/json
{
  "text": "Smoke import\nFirst chapter",
  "scope": "map",
  "targetId": "root",
  "title": "",
  "roots": [{"id":"root","text":"","children":[]}]
}

HTTP 200
[Asserts]
header "Content-Type" == "text/event-stream"
header "Cache-Control" == "no-store"
body matches /^event: op\ndata: \{"op":"update_node","id":"root","text":"导入示例"\}\n\n(event: op\ndata: \{"op":"add_children","parentId":"[^"]+","children":\[[^\n]*\]\}\n\n){6}event: done\ndata: \{"truncated":false\}\n\n$/
body contains "要点 1.1.2"

# Material planning requires the binding even for a signed-in caller.
POST {{base_url}}/api/ai/material
Content-Type: application/json
{}

HTTP 415
[Asserts]
header "Cache-Control" == "no-store"
jsonpath "$.error" == "unsupported-media-type"

POST {{base_url}}/api/ai/material
[MultipartFormData]
text: smoke

HTTP 401
[Asserts]
header "Cache-Control" == "no-store"
jsonpath "$.error" == "unauthenticated"

POST {{base_url}}/api/ai/material
x-mindsprout-session-binding: not-this-user
[MultipartFormData]
text: smoke

HTTP 401
[Asserts]
header "Cache-Control" == "no-store"
jsonpath "$.error" == "unauthenticated"

POST {{base_url}}/api/ai/material
x-mindsprout-session-binding: {{grow_binding}}
Origin: https://other.invalid
Sec-Fetch-Site: cross-site
[MultipartFormData]
text: smoke

HTTP 403
[Asserts]
header "Cache-Control" == "no-store"
jsonpath "$.error" == "forbidden"

OPTIONS {{base_url}}/api/ai/material

HTTP 204
[Asserts]
header "Cache-Control" == "no-store"
header "Allow" == "OPTIONS, POST"
header "Access-Control-Allow-Origin" not exists
header "Access-Control-Allow-Methods" not exists
body == ""

OPTIONS {{base_url}}/api/ai/material
Origin: https://other.invalid
Access-Control-Request-Method: POST
Access-Control-Request-Headers: x-mindsprout-session-binding

HTTP 403
[Asserts]
header "Cache-Control" == "no-store"
header "Access-Control-Allow-Origin" not exists
jsonpath "$.error" == "forbidden"

POST {{base_url}}/api/ai/material
x-mindsprout-session-binding: {{grow_binding}}
[MultipartFormData]
control: {"phase":"plan","roots":[],"scope":"map","targetId":"root","title":""}
text: smoke

HTTP 400
[Asserts]
header "Cache-Control" == "no-store"
jsonpath "$.error" == "invalid-material"

# Identical NUL bytes in paste and file reach different validators.
POST {{base_url}}/api/ai/material
x-mindsprout-session-binding: {{grow_binding}}
Content-Type: multipart/form-data; boundary=probe
`--probe\r\nContent-Disposition: form-data; name="control"\r\n\r\n{"phase":"plan","roots":[{"children":[],"id":"root","text":""}],"scope":"map","targetId":"root","title":""}\r\n--probe\r\nContent-Disposition: form-data; name="text"\r\n\r\na\u{0}b\r\n--probe--\r\n`

HTTP 400
[Asserts]
header "Cache-Control" == "no-store"
jsonpath "$.error" == "invalid-material"

POST {{base_url}}/api/ai/material
x-mindsprout-session-binding: {{grow_binding}}
Content-Type: multipart/form-data; boundary=probe
`--probe\r\nContent-Disposition: form-data; name="control"\r\n\r\n{"phase":"plan","roots":[{"children":[],"id":"root","text":""}],"scope":"map","targetId":"root","title":""}\r\n--probe\r\nContent-Disposition: form-data; name="file"; filename="material.txt"\r\n\r\na\u{0}b\r\n--probe--\r\n`

HTTP 422
[Asserts]
header "Cache-Control" == "no-store"
jsonpath "$.error" == "unsupported-material"

# Refuse a declared oversized control before requiring its body.
POST {{base_url}}/api/ai/material
x-mindsprout-session-binding: {{grow_binding}}
Content-Type: multipart/form-data; boundary=probe
`--probe\r\nContent-Disposition: form-data; name="control"\r\nContent-Length: 1048577\r\n\r\n{}\r\n--probe--\r\n`

HTTP 413
[Asserts]
header "Cache-Control" == "no-store"
jsonpath "$.error" == "material-too-large"
jsonpath "$.limit" == "control"

POST {{base_url}}/api/ai/material
x-mindsprout-session-binding: {{grow_binding}}
[MultipartFormData]
control: {"phase":"plan","roots":[{"children":[],"id":"root","text":""}],"scope":"map","targetId":"root","title":""}
text: smoke

HTTP 200
[Captures]
material_plan: body
[Asserts]
header "Cache-Control" == "no-store"
jsonpath "$.destination.kind" == "mock"
jsonpath "$.source.format" == "paste"
jsonpath "$.source.bytes" == 5
jsonpath "$.source.textBytes" == 5
jsonpath "$.source.pages" == 0
jsonpath "$.source.visuals" == 0
jsonpath "$.scope" == "map"
jsonpath "$.targetId" == "root"
jsonpath "$.strategy" == "whole"
jsonpath "$.segments" == 1
jsonpath "$.maxCalls" == 16
jsonpath "$.binding" exists
body not contains "smoke"

# An equal-length substitution must not start a stream.
POST {{base_url}}/api/ai/material
x-mindsprout-session-binding: {{grow_binding}}
[MultipartFormData]
control: {"phase":"run","plan":{{material_plan}},"roots":[{"children":[],"id":"root","text":""}],"scope":"map","targetId":"root","title":""}
text: other

HTTP 409
[Asserts]
header "Cache-Control" == "no-store"
jsonpath "$.error" == "material-plan-stale"

POST {{base_url}}/api/ai/material
x-mindsprout-session-binding: {{grow_binding}}
[MultipartFormData]
control: {"phase":"run","plan":{{material_plan}},"roots":[{"children":[],"id":"root","text":""}],"scope":"map","targetId":"root","title":""}
text: smoke

HTTP 200
[Asserts]
header "Content-Type" == "text/event-stream"
header "Cache-Control" == "no-store"
body matches /^(event: op\ndata: \{[^\n]*\}\n\n){7}event: done\ndata: \{"truncated":false\}\n\n$/

POST {{base_url}}/api/ai/material
x-mindsprout-session-binding: {{grow_binding}}
[MultipartFormData]
control: {"phase":"plan","roots":[{"children":[],"id":"root","text":""}],"scope":"map","targetId":"root","title":""}
text: mock:refused

HTTP 200
[Captures]
refusal_plan: body
[Asserts]
header "Cache-Control" == "no-store"
jsonpath "$.strategy" == "whole"

POST {{base_url}}/api/ai/material
x-mindsprout-session-binding: {{grow_binding}}
[MultipartFormData]
control: {"phase":"run","plan":{{refusal_plan}},"roots":[{"children":[],"id":"root","text":""}],"scope":"map","targetId":"root","title":""}
text: mock:refused

HTTP 200
[Asserts]
header "Content-Type" == "text/event-stream"
header "Cache-Control" == "no-store"
body == "event: error\ndata: {\"code\":\"refused\",\"message\":\"The AI provider refused the topic\",\"source\":\"platform\"}\n\n"

# Chat reuses the grow user's session; the 401 case is a binding mismatch. The 404 case names no
# stored map. The 200 case runs on the grow user's own map: the mock's default script replies, adds
# one child under the selected node, then sends done with the change counts.
POST {{base_url}}/api/ai/chat
x-mindsprout-session-binding: not-this-user
Content-Type: application/json
{
  "mapId": "{{grow_username}}",
  "message": "你好",
  "title": "Smoke chat",
  "roots": [{"id":"root","text":"Root","children":[]}],
  "selectedIds": []
}

HTTP 401
[Asserts]
body == "{\"error\":\"unauthenticated\"}"

POST {{base_url}}/api/ai/chat
Content-Type: application/json
{
  "mapId": "{{grow_username}}",
  "message": "   ",
  "title": "Smoke chat",
  "roots": [{"id":"root","text":"Root","children":[]}],
  "selectedIds": []
}

HTTP 400
[Asserts]
body == "{\"error\":\"invalid-input\"}"

POST {{base_url}}/api/ai/chat
Content-Type: application/json
{
  "mapId": "absent-{{newUuid}}",
  "message": "你好",
  "title": "Smoke chat",
  "roots": [{"id":"root","text":"Root","children":[]}],
  "selectedIds": []
}

HTTP 404
[Asserts]
body == "{\"error\":\"not-found\"}"

PUT {{base_url}}/api/maps/{{grow_username}}
Content-Type: application/json
{"schemaVersion":1,"map":{"id":"{{grow_username}}","title":"Smoke chat","createdAt":"2026-12-10T00:00:00.000Z","updatedAt":"2026-12-10T00:00:00.000Z","roots":[{"id":"root","text":"Root","children":[{"id":"child","text":"Child","children":[]}]}]}}

HTTP 204

POST {{base_url}}/api/ai/chat
Content-Type: application/json
{
  "mapId": "{{grow_username}}",
  "message": "你好",
  "title": "Smoke chat",
  "roots": [{"id":"root","text":"Root","children":[{"id":"child","text":"Child","children":[]}]}],
  "selectedIds": ["child"]
}

HTTP 200
[Asserts]
header "Content-Type" == "text/event-stream"
header "Cache-Control" == "no-store"
body matches /^event: text\ndata: \{"delta":"好的，已按你的要求调整导图。"\}\n\nevent: op\ndata: \{"op":"add_children","parentId":"child","children":\[\{"id":"[^"]+","text":"新想法"\}\]\}\n\nevent: done\ndata: \{"changes":\{"added":1,"updated":0,"deleted":0,"moved":0\}\}\n\n$/

# The chat turn is stored before done: the history then holds exactly that one completed turn, and
# never the calibration token counts.
GET {{base_url}}/api/maps/{{grow_username}}/chat

HTTP 200
[Captures]
first_entry: jsonpath "$.entries[0].id"
[Asserts]
jsonpath "$.hasMore" == false
jsonpath "$.entries" count == 1
jsonpath "$.entries[0].kind" == "turn"
jsonpath "$.entries[0].status" == "completed"
jsonpath "$.entries[0].userText" == "你好"
jsonpath "$.entries[0].assistantText" == "好的，已按你的要求调整导图。"
jsonpath "$.entries[0].changes.added" == 1
jsonpath "$.entries[0].inputTokens" not exists
jsonpath "$.entries[0].estimatedTokens" not exists

GET {{base_url}}/api/maps/{{grow_username}}/chat?before={{first_entry}}

HTTP 200
[Asserts]
jsonpath "$.entries" count == 0
jsonpath "$.hasMore" == false
