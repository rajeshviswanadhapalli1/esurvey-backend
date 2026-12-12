# E-Poll API integration

Base URL: `http://localhost:5050/api/v1`

The API is already running if you started it in this session. To start it again:

```bash
npm run dev
```

Use port **5050**. On macOS, port 5000 is taken by AirPlay, so the API does not use it.

Send JSON as `Content-Type: application/json`. Send the access token on every protected call:

```http
Authorization: Bearer <accessToken>
```

## Response format

Success:

```json
{
  "success": true,
  "message": "Login successful",
  "data": {},
  "meta": { "page": 1, "limit": 10, "total": 2, "pages": 1 }
}
```

`meta` is present only on list endpoints.

Failure:

```json
{
  "success": false,
  "message": "Validation failed",
  "code": "VALIDATION_ERROR",
  "errors": [{ "field": "password", "message": "Password must include uppercase, lowercase, a number, and a symbol" }]
}
```

## Stay logged in until logout

The mobile app and the admin panel must not show login or register after a successful login until the person logs out.

Store the **refresh token** in secure storage:

- iOS Keychain
- Android Keystore
- Web: keep it in memory for a same-site admin app. The API also sets an httpOnly cookie named `esurvey_refresh` on `/api/v1/auth`. Do not put the refresh token in `localStorage`.

Keep the **access token** in memory. It expires in 15 minutes (`expiresIn` is `900` seconds). The refresh token lasts 90 days and is replaced with a new one on every refresh. Opening the app regularly keeps the session alive. Logout is the action that ends it.

### App launch

1. Read `refreshToken` from secure storage.
2. If it is missing, show Login and Register.
3. If it exists, call `POST /auth/refresh` with `{ "refreshToken": "<saved token>" }`.
4. On `200`, save the new `refreshToken`, keep the new `accessToken` in memory, and open Home for `user` or Dashboard for `admin`. Do not show auth screens.
5. On `401`, delete both tokens and show Login and Register.

### While the app is open

- Send `Authorization: Bearer <accessToken>`.
- If a call returns `401` with code `TOKEN_EXPIRED`, call `/auth/refresh` once and retry the original call.
- If a call returns `401` with code `SESSION_REVOKED`, delete both tokens and show Login.
- If a call returns `403` with code `ACCOUNT_DISABLED`, delete both tokens and show the disabled message.
- If a call returns `503` with code `MAINTENANCE`, keep the tokens and show a maintenance screen. The session is still valid.

### Logout

1. Call `POST /auth/logout` with the saved refresh token.
2. Delete the access token and the refresh token.
3. Show Login and Register.

`POST /auth/logout-all` ends every device. The current access token stops working immediately.

Register also returns tokens. After sign up, open Home directly. Do not send the person back through Login.

## Accounts

| Role | How it is created | What it can open |
| --- | --- | --- |
| `user` | `POST /auth/register` | Home, polls, vote, results, profile |
| `admin` | Created on first server start from `.env` | Everything above, plus `/admin/...` |

The admin email and password live only in `.env` as `ADMIN_EMAIL` and `ADMIN_PASSWORD`. Change the password after the first login with `POST /auth/change-password`. A normal register call cannot create an admin.

Password rules for register and change-password: 8 to 72 characters, with an uppercase letter, a lowercase letter, a number, and a symbol.

Five wrong passwords lock the account for 15 minutes (`ACCOUNT_LOCKED`).

## Poll time limit

Every poll has `startsAt` and `endsAt`, set by the admin. The server decides whether voting is open. The app should read these fields and not calculate the window on its own:

| Field | Meaning |
| --- | --- |
| `phase` | `draft`, `scheduled`, `active`, or `ended` |
| `canVote` | `true` only while the poll is active, the user has not voted, and the admin has not closed it |
| `remainingSeconds` | Seconds left while `phase` is `active` |
| `startsInSeconds` | Seconds until opening while `phase` is `scheduled` |
| `hasVoted` | This account already voted |
| `myOptionId` | The option this account chose |

`POST /polls/:id/vote` returns `403 POLL_NOT_ACTIVE` before `startsAt`, after `endsAt`, or after an admin closes the poll. A second vote returns `409 ALREADY_VOTED`.

The allowed window is 5 minutes to 366 days. Options cannot be added or removed after the first vote. The admin can still change the title, description, images, and the end time.

Percentages are integers and add up to 100. Before a vote, counts are hidden when `showLiveResults` is `false`. They are always visible after the user votes, after the poll ends, and to admins.

## Public endpoints

No token.

### `GET /health`

```json
{ "success": true, "message": "API is healthy", "data": { "status": "ok", "service": "esurvey-api" } }
```

### `GET /app`

Use this on the splash screen.

```json
{
  "success": true,
  "data": {
    "appName": "E-Poll",
    "tagline": "Vote • Decide • Be Heard",
    "supportEmail": "",
    "allowRegistration": true,
    "maintenanceMode": false
  }
}
```

Hide Sign Up when `allowRegistration` is `false`. Show maintenance when `maintenanceMode` is `true`.

### `POST /auth/register`

```json
{ "name": "Asha Rao", "email": "asha@example.com", "password": "VoteSafe#2026", "phone": "9876543210" }
```

`phone` is optional. `201` returns the same data as login.

### `POST /auth/login`

```json
{ "email": "asha@example.com", "password": "VoteSafe#2026" }
```

```json
{
  "success": true,
  "message": "Login successful",
  "data": {
    "user": {
      "id": "USER_ID",
      "name": "Asha Rao",
      "email": "asha@example.com",
      "phone": "",
      "avatar": null,
      "role": "user",
      "status": "active"
    },
    "accessToken": "ACCESS_TOKEN",
    "refreshToken": "REFRESH_TOKEN",
    "expiresIn": 900,
    "tokenType": "Bearer"
  }
}
```

Route with `data.user.role`: `admin` opens the dashboard, `user` opens Home.

### `POST /auth/refresh`

```json
{ "refreshToken": "REFRESH_TOKEN" }
```

Returns a new access token and a new refresh token. Save the new refresh token. The previous one is only valid for a short retry from the same device.

### `POST /auth/logout`

```json
{ "refreshToken": "REFRESH_TOKEN" }
```

Always returns `200` when the body is valid, including when the token was already revoked. Delete local tokens either way.

## Signed-in user

All of these require `Authorization` and a `user` or `admin` token. During maintenance, user calls return `503 MAINTENANCE`. Logout and refresh still work.

### Profile

| Method | Path | Body |
| --- | --- | --- |
| GET | `/auth/me` | — |
| PATCH | `/auth/profile` | `{ "name": "Asha Rao", "phone": "9876543210" }` |
| POST | `/auth/change-password` | `{ "currentPassword": "VoteSafe#2026", "newPassword": "NewSafe#2026" }` |
| POST | `/auth/avatar` | multipart field `image` |
| GET | `/auth/sessions` | — |
| DELETE | `/auth/sessions/:id` | — |
| POST | `/auth/logout-all` | — |

`/auth/me` adds `votesCast`. Change-password returns a new token pair for this device and logs out the others. Avatar accepts JPEG, PNG, or WebP up to 2MB.

`DELETE /auth/sessions/:id` returns `{ "loggedOut": true }` when that session is the current device. Clear local tokens in that case.

### Home, categories, movies

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/home` | Greeting, categories, active polls, trending |
| GET | `/categories` | Category tiles |
| GET | `/movies?page=1&limit=10&q=` | Active movie catalog |
| GET | `/movies/:id` | One movie |

`/home` data:

```json
{
  "greeting": "Hello, Asha",
  "appName": "E-Poll",
  "tagline": "Vote • Decide • Be Heard",
  "categories": [
    { "id": "CATEGORY_ID", "name": "Politics", "slug": "politics", "icon": "landmark", "color": "#3B82F6", "activePolls": 1 }
  ],
  "activePolls": [],
  "trending": []
}
```

Seeded categories: `politics`, `movies`, `general`, `trending`. `trending` in `/home` is also the most-voted active polls, separate from the Trending category tile.

### Polls

| Method | Path | Query or body |
| --- | --- | --- |
| GET | `/polls` | `phase=active\|scheduled\|ended\|all`, `category` slug or id, `q`, `sort=newest\|ending\|popular`, `page`, `limit` |
| GET | `/polls/:id` | — |
| POST | `/polls/:id/vote` | `{ "optionId": "OPTION_ID" }` |
| GET | `/polls/:id/results` | — |
| GET | `/polls/results` | Polls this user voted in, plus polls that have ended |

Default phase for `/polls` is `active`. The Results tab should call `/polls/results`.

Poll object:

```json
{
  "id": "POLL_ID",
  "title": "Who will be the next Prime Minister?",
  "description": "Demo politics poll. Voting stays open only inside the time limit.",
  "category": { "id": "CATEGORY_ID", "name": "Politics", "slug": "politics", "icon": "landmark", "color": "#3B82F6" },
  "coverImage": null,
  "phase": "active",
  "startsAt": "2026-12-12T11:00:00.000Z",
  "endsAt": "2026-12-19T12:00:00.000Z",
  "remainingSeconds": 604800,
  "startsInSeconds": 0,
  "totalVotes": 1,
  "hasVoted": true,
  "myOptionId": "OPTION_ID",
  "canVote": false,
  "showLiveResults": true,
  "allowVoteChange": false,
  "leadingOptionId": "OPTION_ID",
  "options": [
    { "id": "OPTION_ID", "label": "Narendra Modi", "image": null, "movieId": null, "votes": 1, "percentage": 100 }
  ]
}
```

Show the vote button only when `canVote` is `true`. After a successful vote, replace the screen with `data` from the vote response. That payload is the updated poll, including percentages.

`GET /polls/:id/results` returns `403 RESULTS_LOCKED` when results are still hidden.

Two demo polls are created on the first boot:

- "Who will be the next Prime Minister?" is active for 7 days.
- "Which movie do you prefer this year?" is active for 3 days.

## Admin

Every path below is under `/api/v1/admin` and requires an admin access token. A user token receives `403 FORBIDDEN`.

### Dashboard, analytics, search, settings

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/admin/dashboard?days=30` | `days` is `7`, `30`, or `90` |
| GET | `/admin/analytics?months=6` | `months` is `3`, `6`, or `12` |
| GET | `/admin/reports/polls` | Same filters as the admin poll list |
| GET | `/admin/reports/users?days=30` | New users in the period, plus a user page |
| GET | `/admin/search?q=asha` | Polls, users, and movies. `q` is required, max 80 characters |
| GET | `/admin/notifications` | Latest 30, plus `unreadCount` |
| POST | `/admin/notifications/:id/read` | — |
| POST | `/admin/notifications/read-all` | — |
| GET | `/admin/audit-logs?page=1&limit=10` | Admin changes |
| GET | `/admin/settings` | — |
| PATCH | `/admin/settings` | See below |

Dashboard cards use `value` for the total and `changePercent` for this period compared with the previous period. `recentPolls` feeds the Recent Polls list. `unreadNotifications` is the bell count.

```json
{
  "periodDays": 30,
  "totalPolls": { "value": 2, "changePercent": 100 },
  "totalUsers": { "value": 1, "changePercent": 100 },
  "totalVotes": { "value": 1, "changePercent": 100 },
  "activePolls": { "value": 2, "changePercent": 0 },
  "recentPolls": [],
  "unreadNotifications": 1
}
```

Analytics `chart.labels` is the last 6 months. `chart.series` has one line per category, including Politics and Movies.

Quick actions in the dashboard map to:

| Button | API |
| --- | --- |
| Create New Poll | `POST /admin/polls` |
| Manage Movies | `/admin/movies` |
| View Reports | `/admin/reports/polls` and `/admin/reports/users` |
| Manage Users | `/admin/users` |

Settings body, send only the fields that change:

```json
{
  "appName": "E-Poll",
  "tagline": "Vote • Decide • Be Heard",
  "supportEmail": "support@esurvey.app",
  "allowRegistration": true,
  "maintenanceMode": false
}
```

### Users

| Method | Path | Body |
| --- | --- | --- |
| GET | `/admin/users?page=1&limit=10&q=&role=user&status=active` | — |
| GET | `/admin/users/:id` | Includes masked last IP and recent votes |
| PATCH | `/admin/users/:id` | `{ "status": "blocked" }` or `{ "role": "admin" }` |
| DELETE | `/admin/users/:id` | Removes the account, its sessions, and its votes |

An admin cannot block, demote, or delete their own account here. The last active admin cannot be removed. Blocking a user revokes that user's sessions immediately.

### Polls

| Method | Path | Body |
| --- | --- | --- |
| GET | `/admin/polls` | `phase=all\|draft\|scheduled\|active\|ended`, `category`, `q`, `sort`, `page`, `limit` |
| POST | `/admin/polls` | Create |
| GET | `/admin/polls/:id` | Includes drafts |
| PATCH | `/admin/polls/:id` | Partial update |
| POST | `/admin/polls/:id/close` | Ends voting immediately |
| DELETE | `/admin/polls/:id` | Deletes the poll and its votes |

Create:

```json
{
  "title": "Which city should host the meetup?",
  "description": "One vote per person.",
  "categoryId": "CATEGORY_ID",
  "coverImage": "/uploads/FILE.jpg",
  "startsAt": "2026-12-12T18:00:00.000Z",
  "endsAt": "2026-12-13T18:00:00.000Z",
  "published": true,
  "showLiveResults": true,
  "allowVoteChange": false,
  "options": [
    { "label": "Hyderabad" },
    { "label": "Bengaluru", "image": "/uploads/FILE.jpg" },
    { "label": "Dune: Part Two", "movieId": "MOVIE_ID" }
  ]
}
```

`endsAt` must be after `startsAt`. Two to ten options are required. `published: false` keeps the poll as a draft, hidden from voters. `movieId` copies that movie's poster when the option has no image.

To extend a live poll, `PATCH` a later `endsAt`. To end it now, `POST /admin/polls/:id/close`.

### Movies and categories

| Method | Path | Body |
| --- | --- | --- |
| GET | `/admin/movies?status=all\|active\|inactive&q=&page=&limit=` | — |
| POST | `/admin/movies` | `{ "title": "Dune: Part Two", "description": "", "releaseYear": 2024, "genre": "Science Fiction", "poster": "/uploads/FILE.jpg", "isActive": true }` |
| GET | `/admin/movies/:id` | — |
| PATCH | `/admin/movies/:id` | Any of the create fields |
| DELETE | `/admin/movies/:id` | Fails with `409 MOVIE_IN_USE` if a poll uses it |
| GET | `/admin/categories` | Includes hidden categories |
| POST | `/admin/categories` | `{ "name": "Sports", "icon": "trophy", "color": "#0EA5E9", "isActive": true, "sortOrder": 5 }` |
| PATCH | `/admin/categories/:id` | Any of the create fields |
| DELETE | `/admin/categories/:id` | Fails with `409 CATEGORY_IN_USE` if polls exist |

`icon` is `2` to `40` characters: lowercase letters, numbers, and hyphens. `color` is `#` plus 6 hex digits. The app maps `icon` to its own icon set. Seeded icons are `landmark`, `clapperboard`, `messages`, and `flame`.

### Images

`POST /admin/uploads/image` with multipart field `image`.

```json
{
  "success": true,
  "data": {
    "path": "/uploads/ab12....jpg",
    "url": "http://localhost:5050/uploads/ab12....jpg"
  }
}
```

Save `path` into `coverImage`, `poster`, or an option `image`. An external image must be an `https` URL. JPEG, PNG, and WebP only, maximum 2MB. The file URL is unguessable. Do not upload private documents.

## Error codes

| Code | HTTP | What the app should do |
| --- | --- | --- |
| `VALIDATION_ERROR` | 422 | Show `errors` next to the fields |
| `INVALID_CREDENTIALS` | 401 | Show the message on the login form |
| `ACCOUNT_LOCKED` | 429 | Show the wait time. Do not clear a stored session from another device |
| `ACCOUNT_DISABLED` | 403 | Clear tokens and show the disabled message |
| `EMAIL_IN_USE` | 409 | Show the message on register |
| `REGISTRATION_CLOSED` | 403 | Hide sign up |
| `TOKEN_EXPIRED` | 401 | Refresh once, then retry |
| `INVALID_TOKEN` | 401 | Clear tokens and show login |
| `SESSION_REVOKED` | 401 | Clear tokens and show login |
| `FORBIDDEN` | 403 | Stay on the current role's screens |
| `POLL_NOT_ACTIVE` | 403 | Refresh the poll. Voting is outside the admin time limit |
| `ALREADY_VOTED` | 409 | Show the current choice and results |
| `RESULTS_LOCKED` | 403 | Keep the voter on the poll until they vote or the poll ends |
| `MAINTENANCE` | 503 | Show maintenance and keep the refresh token |
| `RATE_LIMITED` | 429 | Wait and retry |
| `NOT_FOUND` | 404 | Show a missing-content state |
| `LAST_ADMIN` | 409 | Keep the last admin in place |
| `MOVIE_IN_USE` / `CATEGORY_IN_USE` | 409 | Ask the admin to remove the linked polls first |
| `OPTIONS_LOCKED` | 400 | Do not edit options after voting has started |

## Security notes for the client

- Call the API over HTTPS in production. Set `COOKIE_SECURE=true` and `NODE_ENV=production`.
- Put production web and API on the same site so the httpOnly refresh cookie is used.
- Never log tokens, passwords, or the MongoDB URI.
- The database password belongs only in `.env`. That file is gitignored.
- Rotate the MongoDB user password in Atlas if it has been shared, then update `MONGODB_URI` in `.env` and restart the API.
- In Atlas, restrict network access to the server IP instead of allowing the whole internet.
- Login, register, voting, and uploads are rate limited.
- Google, Apple, and Facebook buttons are not connected. Trusting a client-supplied social email would let someone take over an account. Email and password is the login method until real provider credentials are added on the server.
