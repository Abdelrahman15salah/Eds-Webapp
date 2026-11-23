# Live sessions, announcements and notifications

## What exists

- **Sessions:** a live class for one module, with a Google Meet (or any https) link typed in by hand. SuperAdmin or an instructor assigned to the module schedules it. Students who own the module see it, with the link. `GET /sessions` is each person's own calendar.
- **Announcements:** a message for a whole course, or for one module. SuperAdmin or an instructor of the course posts it. Students read the course-wide ones plus those of modules they own.
- **Notifications:** an in-app inbox for every user (`/notifications`). Each one can also be sent by email.

## When people are notified

| Event | Who | When |
|---|---|---|
| Session created | students of the module, assigned instructors | immediately |
| Session time, duration or link changed | same | immediately |
| Session cancelled | same | immediately |
| Reminder | same | 24 hours and 1 hour before the start |
| Announcement posted | students of the course (or module) | immediately |

Editing an announcement does not notify again. Changing only a session's title or description does not notify.
A reminder that would already be in the past is skipped (a session starting in 3 hours gets only the 1-hour reminder). No reminder is sent after a session has started.

## How it works

- Times are stored in UTC. Notices and emails show them in **Africa/Cairo** time.
- Reminders are **jobs stored in MongoDB**, so they survive a restart. A background loop inside the web server (every 30 seconds) runs due jobs and sends pending emails.
- Every notification has a dedupe key, so a retried job never sends the same notice to the same person twice.
- When a session is moved, its old reminders are cancelled and new ones are scheduled (the session has a `version`, so even a late old job does nothing).
- Emails are never sent inside a request. Each notification is queued as `pending`, then sent by the loop. A failed email is retried after about a minute, up to 5 attempts, then marked `failed`.
- A job or email that was being processed when the server died is picked up again (after 5 and 10 minutes).
- Each user can turn email copies off with `PATCH /auth/me { "emailNotifications": false }`. In-app notifications always arrive.

## Running more than one server

Jobs are claimed one at a time with an atomic update, so two servers will not run the same job. Set `SCHEDULER_ENABLED=false` on servers that should not run background work.

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `MAIL_DRIVER` | `fake` | `fake` collects emails in memory (nothing is sent); `smtp` sends them. Production requires `smtp` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | | your email provider (for example Brevo) |
| `SCHEDULER_ENABLED` | `true` | turn the background loop on or off |
| `SCHEDULER_INTERVAL_SECONDS` | `30` | how often the loop runs |

## Not verified against a real email provider

The SMTP driver uses `nodemailer` and was tested only through the fake mailer. Before launch, send a few real emails to your own address and check spam placement. For good deliverability, send from your own domain with SPF and DKIM set up at the provider.

## Not built yet

Push notifications to phones, a notification for new materials or grades, unsubscribe links in emails, and automatic Google Meet link creation (planned as a later phase).
