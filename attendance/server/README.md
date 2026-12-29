# Rollcall service

The public demo uses fictional records. Real enrolments, guardian contacts and passwords belong only on the university's private host **X**. Treat this as a one-department pilot requiring university approval, a named operator and a deployment review before importing records.

## Operating modes

| Environment | Storage | Access | Messages |
| --- | --- | --- | --- |
| `APP_MODE=demo` or omitted, no MongoDB URI | Browser storage, per origin | Sample role switcher | Simulated |
| `APP_MODE=demo` with `MONGODB_URI` | Isolated sample document per browser session, 24-hour expiry | Sample role switcher | Simulated |
| `APP_MODE=campus` | Private MongoDB only | Provisioned faculty, student or guardian account | Internal inbox, optionally generic reminders |

For a Vercel presentation, deploy from `campus/attendance`. Leave delivery and campus credentials unset. A dedicated synthetic-data MongoDB database is optional. The app uses browser storage only when the server explicitly signals a local demo. Losing a campus connection does not switch the client to the demo.

### Campus configuration

Run the app and worker under a restricted OS account. Put secrets in protected service configuration outside source control. Example values below are placeholders.

```dotenv
APP_MODE=campus
CAMPUS_ORIGIN=https://rollcall.campus.example.invalid
MONGODB_URI=mongodb://rollcall:REPLACE@127.0.0.1:27017/campus_attendance?authSource=campus_attendance
MONGODB_DB=campus_attendance
DELIVERY_ENABLED=false
```

Set the exact public HTTPS origin of the campus application without a trailing slash. Route `/api/index` to the same origin. Require TLS, trusted DNS and a reverse proxy with request and login rate limits. Use a separate database and service account per term. The database user needs records and index privileges on that database only. Encrypt disks, database traffic outside loopback and backups. Keep DB listeners and backups on the campus network. Test recovery with fictional data first.

Campus mode rejects Vercel, missing settings, public IPs, SRV URLs, proxy options and multi-host discovery. This pilot uses a standalone MongoDB connection to loopback, the private Docker service `mongo` or an RFC 1918 address. An address check cannot establish that a host belongs to the university. Enforce the network boundary on X. Keep the HTTP process isolated from outbound providers and keep delivery credentials solely on the worker.

### Provisioning

1. A campus operator verifies each guardian's identity, relationship, independent contact ownership and permission to receive reminders using the university's approved process. Record the dates. Do not accept addresses entered by students. A staff attestation is required, and the CLI itself does not verify a phone or mailbox.
2. Prepare a private JSON file outside the repository. Set file permissions to `0600`. Use unique random passphrases of 14–256 characters. Issue student and guardian credentials separately through verified channels. Do not send the guardian secret through the student's account.
3. Stop worker jobs and perform provisioning during a maintenance window. Start with a faculty coordinator on a clean database. Add sections in the app if needed and supply the relevant IDs when importing additional students. A missing contact should be represented by an empty channel list.
4. Run the command from `campus/attendance` with the campus environment loaded. Remove the plaintext working file after confirming the import, according to campus policy.

```sh
node server/provision.js /private/path/roster.json
```

This example uses deliberately unusable password placeholders and reserved contact values.

```json
{
  "students": [
    {"name":"Sample Student","roll":"SAMPLE-01","sectionId":"regular"}
  ],
  "accounts": [
    {"role":"faculty","name":"Department Coordinator","username":"coordinator","password":"REPLACE"},
    {"role":"student","name":"Sample Student","username":"sample.student","roll":"SAMPLE-01","password":"REPLACE"},
    {
      "role":"guardian","name":"Sample Guardian","username":"sample.guardian","roll":"SAMPLE-01","password":"REPLACE",
      "contact":{
        "channels":["email","whatsapp"],"email":"guardian@example.invalid","phone":"+12025550100",
        "verifiedAt":"2026-01-01T10:00:00+05:30","consentAt":"2026-01-01T10:00:00+05:30"
      }
    }
  ]
}
```

Initial section IDs are `regular`, `aiml`, `cyber`, `idmp`, `idp`, `ibp` and `iddmp`, all CSE year two. Campus starts with empty rosters and no periods. For a new import, operators can supply an optional `enrolledAt` date in YYYY-MM-DD format to allow earlier registers. Enrolment defaults to today. Lecturers with faculty accounts are trusted department-wide coordinators. Provision only staff authorised to view and change **all** sections in the database. The pilot supports one student account and one independent guardian account per enrolment. One parent with two children would need separate accounts.

The import patches named records. Preserve role, linked student and username on updates. Use the same username and omit `password` to retain the secret, or supply a new one for an operator-assisted reset. Set `disabled: true` to revoke an account. To withdraw contact permission while keeping portal access, resubmit the guardian with `"contact":{"channels":[]}`. Updates invalidate existing sessions for the affected account. A failed import can be rerun with the same input. Account and enrolment updates are separate database operations, hence the maintenance window.

### Guardian delivery

A confirmed absence below the configured overall threshold creates an inbox notice. Faculty can initiate reports per student or section. Weekly and monthly summaries cover the previous completed Monday–Sunday week and previous calendar month in Asia/Kolkata. Manual summaries cover the current week or month through today. The scheduler checks the most recent completed period each run, so short outages do not miss a weekly or monthly boundary. It does not backfill older missed periods. A learner needs at least one counted class for a report.

Run the worker every five minutes from the private host using systemd or cron. Run it first with outbound delivery disabled. For example, when the system supplies the environment and Node is on PATH:

```text
*/5 * * * * cd /srv/rollcall && node server/worker.js
```

With `DELIVERY_ENABLED=false` this only generates inbox notices. Only the private worker can send real reminders. Enable outbound delivery exclusively after campus approval of each provider, recipient routing, sender and message template. Phone and email addresses necessarily reach the selected messaging provider. If no external processing is allowed, keep third-party channels disabled and use an approved internal SMTP relay or the portal alone.

| Worker variable | Use |
| --- | --- |
| `DELIVERY_ENABLED=true` | Explicitly opt into real deliveries |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM` | TLS mail relay. Default port 587 with STARTTLS, implicit TLS on 465 |
| `SMTP_USER`, `SMTP_PASSWORD` | Relay credentials when required |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` | Twilio API settings for authorised phone delivery |
| `TWILIO_SMS_FROM` | Approved SMS sender |
| `TWILIO_WHATSAPP_FROM`, `TWILIO_WHATSAPP_CONTENT_SID` | E.164 sender without a prefix and an approved static reminder template |

Mail and SMS carry a generic portal reminder. Configure an equivalent static WhatsApp template containing only a request to review the portal and its campus URL. No grades, attendance rates, names or automatic acknowledgement links leave the portal. Confirm guardian access to the campus endpoint, including VPN requirements, before enabling delivery. Provision only channels with operational providers.

The worker reserves up to 40 channel attempts per run. Known rejections retry after 30 and then 60 minutes. Ambiguous failures or interrupted reservations require manual review to prevent blind resends. Provider acceptance is recorded separately from guardian confirmation. It is neither a delivery receipt nor evidence that a parent saw the report. Missing contacts and failed channels require staff review. Reports that remain unacknowledged after 48 hours surface for follow-up. Staff can record a verified call without impersonating a guardian.

Only a signed-in guardian linked to the learner can acknowledge a notice. Students cannot edit contacts, read the parent inbox or delete a notice. Deleting an email does not remove the campus record. Shared passwords or devices still weaken this assurance. Use campus identity controls, private credential recovery and a second verified contact channel where approved.

### Record semantics and limits

- Monday is day 1. Times use the campus clock. Attendance is accepted only after class starts in campus mode. Late counts as present. Excused, cancelled and unmarked periods are excluded. Threshold calculations use the unrounded ratio.
- A session is a dated snapshot. Recurring timetable changes preserve completed registers. Editing one meeting leaves the series intact. A correction keeps the enrolled roster and requires a reason. Historical reports are snapshots at issue time. Staff should review earlier notices after a correction. The worker suppresses pending low alerts if attendance has already recovered.
- Every mutation uses optimistic concurrency. If another coordinator changes a register, refresh and review the current version before resubmitting. The UI exposes the 250 most recent audit events to faculty. Students and guardians see only their linked record.
- The semester register is a single MongoDB document so each register and its outbox change atomically. The service stops writes before 15 MiB. Monitor document size and archive privately well before that limit. Plan partitioned storage and section-level staff roles before expanding beyond this pilot.
- Credentials are stored as salted scrypt digests. Sessions use opaque HTTP-only cookies, expire after eight hours, and require the configured origin on writes. A username is throttled after eight failed attempts per 15 minutes. Add perimeter rate limits and review access, backup, retention, transport and incident procedures with campus IT.

### API and tests

`GET /api/index?action=open` returns a role-scoped view. `POST /api/index?action=<action>` takes JSON `{"version":12,"payload":{}}` and returns the updated view. The browser wrapper in `server/client.js` tracks the version. Login and logout do not require one.

| Action | Payload |
| --- | --- |
| `login`, `logout` | username and password, or an empty object |
| `section`, `enroll` | department, name, year or sectionId, name, roll |
| `slot` | optional existing id, sectionId, day, start, end, teacher, subject, room |
| `exception` | slotId, date, cancelled and optional changed time or class fields |
| `mark` | slotId, date, marks keyed by enrolled student ID, reason for a correction |
| `policy` | threshold integer, weekly and monthly booleans |
| `notify` | sectionId, kind of threshold, weekly or monthly, optional studentIds |
| `ack`, `followup` | notice id, plus a note for staff follow-up |
| `switch`, `reset` | Demo only. role and optional studentId, or an empty object |

```sh
npm test
TEST_MONGODB_URI=mongodb://127.0.0.1:27017 npm test
```

The second command runs additional HTTP, persistence, race and mocked delivery tests. Point it at a local test mongod with permission to create and remove randomly named test databases. Tests never contact a real guardian.

Provider references are [Nodemailer SMTP](https://nodemailer.com/smtp), [Twilio messages](https://www.twilio.com/docs/messaging/api/message-resource) and [Twilio content templates](https://www.twilio.com/docs/content/send-templates-created-with-the-content-template-builder). The version check uses [MongoDB single-document atomicity](https://www.mongodb.com/docs/manual/core/write-operations-atomicity/).
