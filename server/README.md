# Rollcall service

The public demo uses fictional records. Real enrolments, guardian contacts and passwords belong only on the university's private host **X**. Treat this as a one-department pilot requiring university approval, a named operator and a deployment review before importing records.

## Operating modes

| Environment | Storage | Access | Messages |
| --- | --- | --- | --- |
| `APP_MODE=demo` or omitted, no MongoDB URI | Browser storage, per origin | Sample role switcher | Simulated |
| `APP_MODE=demo` with `MONGODB_URI` | Isolated sample document per browser session, 24-hour expiry | Sample role switcher | Simulated |
| `APP_MODE=campus` | Private MongoDB only | Provisioned faculty, student or guardian account | Internal inbox, optionally generic reminders |

For a Vercel presentation, deploy from the repository root. Leave delivery and campus credentials unset. A dedicated synthetic-data MongoDB database is optional. The app uses browser storage only when the server explicitly signals a local demo. Losing a campus connection does not switch the client to the demo.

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
4. Run the command from the repository root with the campus environment loaded. Remove the plaintext working file after confirming the import, according to campus policy.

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

The import patches named records. Preserve role, linked student and username on updates. Use the same username and omit `password` to retain the secret, or supply a new one for an operator-assisted reset. Set `disabled: true` to revoke an account. To withdraw contact permission while keeping portal access, resubmit the guardian with `"contact":{"channels":[]}`. Omitting `contact` keeps the saved one. Updates invalidate existing sessions for the affected account. A failed import can be rerun with the same input. Account and enrolment updates are separate database operations, hence the maintenance window.

### Managing students and logins in the app

The command-line import is required for the first faculty account and for every later staff login, because a faculty account can change the whole department. Signed-in faculty can do the rest in the app.

- **Students → Import list** saves up to 300 rows from pasted cells or CSV. Nothing is saved if any row is invalid. Existing students are skipped unless **Update existing students** is on. Columns are roll number, name, and optionally section, guardian name, guardian phone, guardian email, contact verified on and permission given on. A guardian phone is used for WhatsApp. Ten-digit numbers are read as Indian mobiles. The rows use one shape, `{roll, name, sectionId, guardian}`, so a later feed from the university system can call the same `import` action.
- **Students → Logins** creates missing logins for a section, ten at a time. Imported guardians receive no reminder until their login exists. The readable passwords exist only in the downloaded file.
- **Manage student → Logins and guardian contacts** creates or resets the one student and one guardian login. The verification and permission dates are still required. Follow the same approved process before entering them. Saved addresses and phone numbers are never shown again, and leaving **Replace contact details** off keeps them. Closing access deletes them.
- **Manage student → Remove student** ends enrolment, closes open notices and both logins, and deletes the guardian contact. Marks are kept. Enrolling the same roll number restores the record, and its logins must then be reopened.
- **Remove from weekly timetable** ends a class from today and keeps its saved registers.

These actions appear in the activity log with the faculty username. Because any faculty account can now redirect guardian reminders or reset a guardian password, review that log and limit who holds faculty accounts.

### Guardian delivery

A saved absence creates one low attendance alert per student per day, only when the student's overall rate is below the threshold. Alerts wait until the time in **Notification settings** (17:00 by default), so corrections made during the day count. Before sending, the worker checks again and cancels the alert if the absence was corrected or the rate recovered. After an outage it sends only the newest alert.

Weekly and monthly summaries cover the previous completed Monday–Sunday week and calendar month in Asia/Kolkata. They never use WhatsApp. They go to verified email or SMS, or stay in the portal inbox. Faculty can also create reports by hand. Once a day after the alert time, the worker reviews every section and creates anything still missing, for example for a guardian whose contact was verified later. It does not backfill older periods.

Run the worker every five minutes from the private host using systemd or cron. Run it first with outbound delivery disabled. For example, when the system supplies the environment and Node is on PATH:

```text
*/5 * * * * cd /srv/jntuh-campus/attendance && node server/worker.js
```

With `DELIVERY_ENABLED=false` this only generates inbox notices. Only the private worker can send real reminders. Enable outbound delivery exclusively after campus approval of each provider, recipient routing, sender and message template. Phone and email addresses necessarily reach the selected messaging provider. If no external processing is allowed, keep third-party channels disabled and use an approved internal SMTP relay or the portal alone.

| Worker variable | Use |
| --- | --- |
| `DELIVERY_ENABLED=true` | Explicitly opt into real deliveries |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM` | TLS mail relay. Default port 587 with STARTTLS, implicit TLS on 465 |
| `SMTP_USER`, `SMTP_PASSWORD` | Relay credentials when required |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` | Twilio API settings for authorised phone delivery |
| `TWILIO_SMS_FROM` | Approved SMS sender |
| `TWILIO_WHATSAPP_FROM`, `TWILIO_WHATSAPP_ALERT_CONTENT_SID` | E.164 sender without a prefix and the approved low attendance template |

A low attendance alert names the student and asks the guardian to sign in. It contains no rate, date or roll number. The student's name therefore reaches the messaging provider, so the university must approve this before delivery is enabled. Submit this WhatsApp template for approval, with the student's name as `{{1}}` and the campus address written into the text:

> Dear Parent/Guardian, the attendance of {{1}} is currently below the level required by the university. Kindly sign in to the JNTUH guardian portal to review the attendance record and acknowledge this notice: https://rollcall.campus.example.invalid . This is an automated message from the department.

Email and SMS use the same text. Summaries by email or SMS name nobody.

The worker asks Twilio for the state of each WhatsApp message for up to seven days and records when it was sent, delivered and seen. The server needs no public address for this. **Seen** appears only if the guardian has read receipts turned on, so a missing value does not mean the message was ignored. The portal acknowledgement is the stronger record. **Notices → Record** downloads both for the section.

Confirm guardian access to the campus endpoint, including VPN requirements, before enabling delivery. Provision only channels with operational providers.

The worker reserves up to 100 channel attempts per run. Known rejections retry after 30 and then 60 minutes. Ambiguous failures or interrupted reservations require manual review to prevent blind resends. Provider acceptance is recorded separately from guardian confirmation. It is neither a delivery receipt nor evidence that a parent saw the report. Missing contacts and failed channels require staff review. Reports that remain unacknowledged after 48 hours surface for follow-up. Staff can record a verified call without impersonating a guardian.

Only a signed-in guardian linked to the learner can acknowledge a notice. Students cannot edit contacts, read the parent inbox or delete a notice. Deleting an email does not remove the campus record. Shared passwords or devices still weaken this assurance. Use campus identity controls, private credential recovery and a second verified contact channel where approved.

### Record semantics and limits

- Monday is day 1. Times use the campus clock. Attendance is accepted only after class starts in campus mode. Late counts as present. Excused, cancelled and unmarked periods are excluded. Threshold calculations use the unrounded ratio.
- A session is a dated snapshot. Recurring timetable changes preserve completed registers. Editing one meeting leaves the series intact. A correction keeps the enrolled roster and requires a reason. Historical reports are snapshots at issue time. Staff should review earlier notices after a correction. The worker suppresses pending low alerts if attendance has already recovered.
- A register names the saved version it replaces, so two people cannot overwrite each other and lecturers in different rooms can save at the same moment. Setup changes such as the timetable are refused if the setup changed since the page was loaded. The UI shows faculty the 250 most recent audit events. Students and guardians see only their linked record.
- **On duty** is allowed only on days covered by a recorded event. It is left out of the rate, like an excused absence, and counted in a separate tally. Recording an event changes absences on those days to on duty. Removing it changes them back.
- **To check** runs in the lecturer's browser, not on the server. Fixed rules find students who attend one class and miss a later one, sharp drops, and registers with an unusual turnout. A small logistic regression trained on the section's own registers estimates how likely each absence was and puts the least expected first. It needs 300 marks before it learns. Flags are prompts, not evidence, and change no records.
- Storage is split. One `registers` document holds sections, students, timetable, events and policy. Each register is a document in `classes`, each notice in `notices` and each log entry in `activity`. A change is committed in the setup document first and then applied, and an interrupted change is finished by the next request. This needs only a standalone MongoDB. Back up the whole database at once, never single collections. It is designed for one department of about 2,000 students. Add section-level staff roles before going beyond that.
- Credentials are stored as salted scrypt digests. Sessions use opaque HTTP-only cookies, expire after eight hours, and require the configured origin on writes. A username is throttled after eight failed attempts per 15 minutes. Add perimeter rate limits and review access, backup, retention, transport and incident procedures with campus IT.

### API and tests

`GET /api/index?action=open` returns a role-scoped view. `POST /api/index?action=<action>` takes JSON `{"version":12,"payload":{}}` and returns the updated view. The browser wrapper in `server/client.js` tracks the version. Login and logout do not require one.

| Action | Payload |
| --- | --- |
| `login`, `logout` | username and password, or an empty object |
| `section`, `enroll` | department, name, year or sectionId, name, roll |
| `import` | sectionId, update, students as a list of roll, name and optional sectionId and guardian |
| `logins` | role, up to 10 entries of studentId and password |
| `event` | sectionId, title, type, from, to, studentIds |
| `unevent`, `review` | event id, or pattern id |
| `student` | student id, name, roll, optional sectionId |
| `unenroll`, `unslot` | student id, or timetable slot id |
| `account` | studentId, role of student or guardian, username, disabled, optional password, guardian name and contact |
| `slot` | optional existing id, sectionId, day, start, end, teacher, subject, room |
| `exception` | slotId, date, cancelled and optional changed time or class fields |
| `mark` | slotId, date, marks keyed by enrolled student ID, `seen` with the register's recordedAt or null, reason for a correction |
| `policy` | threshold integer, daily, weekly and monthly booleans, alertTime |
| `notify` | sectionId, kind of threshold, weekly or monthly, optional studentIds |
| `ack`, `followup` | notice id, plus a note for staff follow-up |
| `switch`, `reset` | Demo only. role and optional studentId, or an empty object |

```sh
npm test
TEST_MONGODB_URI=mongodb://127.0.0.1:27017 npm test
```

The second command runs additional HTTP, persistence, race and mocked delivery tests. Point it at a local test mongod with permission to create and remove randomly named test databases. Tests never contact a real guardian.

Provider references are [Nodemailer SMTP](https://nodemailer.com/smtp), [Twilio messages](https://www.twilio.com/docs/messaging/api/message-resource) and [Twilio content templates](https://www.twilio.com/docs/content/send-templates-created-with-the-content-template-builder). The version check uses [MongoDB single-document atomicity](https://www.mongodb.com/docs/manual/core/write-operations-atomicity/).
