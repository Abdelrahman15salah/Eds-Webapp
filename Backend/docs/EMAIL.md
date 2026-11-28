# Email

The site sends email for: confirming a new account, resetting a password, "your password was changed", and notifications (live-session reminders, grades, payments, certificates, Lab case updates). Notifications are queued and sent in the background; the account emails are sent when the request happens. A failed email never breaks the request that caused it.

## Settings (`.env`)

| Variable | Meaning |
|---|---|
| `MAIL_DRIVER` | `fake` (development: nothing is sent, links are printed in the terminal) or `smtp`. Production refuses `fake` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` | Your provider's SMTP login (for Brevo: `smtp-relay.brevo.com`, `587`, `false`, the SMTP login and an SMTP key) |
| `MAIL_FROM` | The sender, for example `"Exotic Dental Solutions <no-reply@yourdomain.com>"`. Must be an address the provider has verified |
| `FRONTEND_URL` | The address of the website. **Required with `smtp`**: every link in an email is built from it. The server refuses to start without it, because links with no address are broken |

`FRONTEND_VERIFY_PATH` (default `/verify-email`) and `FRONTEND_RESET_PATH` (default `/reset-password`) set where the two links lead.

While testing on your own computer `FRONTEND_URL=http://localhost:3000` is fine, but a link to `localhost` only works on that computer. A real address is needed for real users.

## Setting up Brevo (free plan, no domain needed to start)

1. Create a free account at brevo.com.
2. Verify a sender address (Senders, Domains & Dedicated IPs, then Senders). Use that exact address in `MAIL_FROM`.
3. SMTP & API, then the SMTP tab: note the **login** and generate an **SMTP key** (shown once). These, not your account email and password, go in `SMTP_USER` and `SMTP_PASS`.
4. **Turn off click tracking** for transactional email in Brevo's settings. With tracking on, Brevo rewrites every link in the email into one of its own tracking addresses. The confirmation and reset links then pass through a third party, which adds a point of failure and makes the email look more like marketing.
5. `npm run check:mail -- you@example.com` sends a real test email and explains any failure.

Sending from a free-mail address (`hotmail.com`, `gmail.com`) works for testing but often lands in spam or is rejected. For launch, add your own domain in Brevo, add the DNS records it shows (SPF and DKIM) at your domain provider, and use an address on that domain in `MAIL_FROM`.

## How the emails look

`src/services/mail/template.js` is the one place that draws every email: dark purple and gold like the website, the logo, a heading, text, a gold button and a plain-text fallback link. It is written with tables and inline styles because email programs ignore most modern CSS. The logo (`src/assets/email-logo.png`) travels inside the message as an inline attachment, so it shows without any image hosting.

To change wording, edit the calls in `src/services/authToken.service.js` (account emails) and `renderEmail` in `src/services/notification.service.js` (notifications). To see the result without sending anything:

```powershell
npm run preview:mail
```

It writes `email-previews/*.html` (ignored by git); open them in a browser.

Every email also has a plain-text version with the same content and link.
