# Email confirmation, password reset and the public catalog

## Confirming an email address

1. `POST /auth/register` creates the account (not confirmed) and emails a link.
2. The link opens a frontend page (`FRONTEND_VERIFY_PATH`, default `/verify-email?token=...`). The page sends the token to `POST /auth/verify-email`.
3. Until then **signing in is refused** with `403 EMAIL_NOT_VERIFIED`. This is only said after the password was correct, so nobody can probe which emails are registered.
4. `POST /auth/resend-verification` with `{ "email" }` sends a new link (the old one stops working).

Google sign-in accounts are confirmed from the start. `npm run make-admin` also confirms the address it promotes.

## Resetting a password

1. `POST /auth/forgot-password` with `{ "email" }` emails a link (frontend page `FRONTEND_RESET_PATH`, default `/reset-password?token=...`).
2. `POST /auth/reset-password` with `{ "token", "newPassword" }` sets the password, **signs the account out on every device**, marks the email as confirmed (they received the link, so it is theirs), and sends a "your password was changed" email.
3. Google-only accounts have no password, so no link is sent to them.

## Rules for both kinds of link

- Valid **24 hours** (confirmation) and **1 hour** (reset). Each works **once**. A new link replaces the old one.
- Only a hash of the token is stored. Expired rows delete themselves.
- The answers of `resend-verification` and `forgot-password` are identical whether or not the address exists.
- One email per account per minute, and 10 requests per IP per 15 minutes (`MAIL_RATE_LIMIT_MAX`).
- A failed email never breaks the request that caused it. The user simply asks again after a minute.

## Developing without a mail provider

While `MAIL_DRIVER=fake` (the default outside production) nothing is sent. The server **prints the link in its console** instead:

```
[mail:fake] Confirm your email address -> sara@example.com
  /verify-email?token=...
```

Copy the token into the Postman variable `emailToken` and call "Verify email". Before launch, set `MAIL_DRIVER=smtp` (see STORAGE.md and NOTIFICATIONS.md for the provider setup) and `FRONTEND_URL`.

## Existing accounts

Accounts created before this feature are unconfirmed and would be locked out. Run once:

```
npm run migrate-verify
```

It marks every existing account as confirmed. New registrations after that must click the link.

## Public catalog (no sign-in)

| Request | Returns |
|---|---|
| `GET /public/courses?search=&category=&page=&limit=&sort=` | Published courses: title, description, category, price, currency, thumbnail link, instructor names, module count |
| `GET /public/courses/:idOrSlug` | The same plus the published modules (title, description, price, order, optional or not, instructor names) |
| `GET /public/discount-tiers` | The discount table the cart applies |

Visitors never see drafts, archived courses, materials, sessions, assignments, certificates, or any email or phone number. Requests are limited to 300 per 10 minutes per IP (`PUBLIC_RATE_LIMIT_MAX`). Thumbnail links are short-lived signed links.
