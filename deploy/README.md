# Installing the pilot on server X

X is the future university host. The files here assume Linux with systemd, nginx, Node 24 and a private MongoDB instance. These are examples for campus IT. The host, university DNS, TLS certificates, backup target, messenger policy and test lab image have yet to be selected. No campus deployment has been performed.

## Boundary and access

- Use a clean checkout or reviewed release on X. Never copy data back to Vercel or use Vercel for the campus frontend. Both the UI and API run on X. Keep two different HTTPS origins and preserve the URL and query string end to end. Only the built files in each project's dist directory and the two API paths are served.
- Keep MongoDB on loopback or a protected internal network. Require authentication and separate database-scoped accounts. Protect database traffic, disks, backups, monitoring and logs. Restrict egress by service. Only the notification worker should contact approved relays. Block student access to the judge API and database.
- Use individual accounts and distribute guardian credentials independently. Faculty access in Rollcall covers the whole pilot department. In Labbench a lecturer has one section and a coordinator can manage all seven. Provision only the staff authorised for each scope.
- Plan how approved guardians will reach the portal through the university gateway or VPN. A private URL that parents cannot reach will produce unresolved alerts. Use verified calls for the fallback. Provider acceptance alone cannot confirm receipt.
- Agree on a retention period and a correction process with the institution. Back up to a second protected campus location, test restoration on a separate instance, and archive each term. Rollcall currently stores one semester register in one document and refuses writes before 15 MiB. Monitor size and split or archive before reaching this limit. Test the expected concurrent cohort before expanding.

## Install

1. Prepare three unprivileged service accounts named `jntuh-attendance`, `jntuh-lab` and `jntuh-notices`. Keep the code in `/srv/jntuh-campus` read-only to them. Use an approved build machine with the same OS and Node version. The adapter binds to 127.0.0.1.
2. Run the builds at repository root. Keep the directory layout intact. Run the integration tests on an isolated test MongoDB instance with disposable permissions before switching to the term database.

```sh
(cd attendance && npm ci && npm run build && npm prune --omit=dev)
(cd lab && npm ci && npm run build && npm prune --omit=dev)
```

3. Copy the three env examples into `/etc/jntuh-campus/` as `attendance.env`, `lab.env` and `worker.env`. Set permissions to 0600 and owner root. Replace all example values, use complete HTTPS origins without trailing slashes and keep delivery disabled for rehearsal. Start the apps only with the explicit campus modes. For the manual commands below, use a restricted operator session with access to the correct settings and private inputs. No passwords belong in shell arguments or git.
4. Create a clean register and user accounts from the [attendance provisioning schema](../attendance/server/README.md) and [lab enrollment schema](../lab/server/README.md). Import fictional accounts for rehearsal. Keep temporary files protected and remove them according to policy.

```sh
(cd attendance && node --env-file=/etc/jntuh-campus/attendance.env server/provision.js /run/secrets/rollcall.json)
(cd lab && node --env-file=/etc/jntuh-campus/lab.env server/enroll.js < /run/secrets/lab.json)
```

5. Install the supplied systemd units after checking the Node path. Adapt [nginx.conf.example](nginx.conf.example) to the campus ingress, certificate paths and expected rate behind shared NAT. Preserve both SEB request headers. Test nginx configuration before reload. Only allow university-approved network access.
6. Start `jntuh@attendance` and `jntuh@lab`. Confirm sign-in is required, sample switching is absent and each account sees only its assigned scope. Rehearse a correction, timetable conflict, guardian acknowledgement, assignment, submission, feedback and exam interruption. Run `jntuh-notices.service` once with outbound delivery off and review the private queue. Enable the timer after validating recipients and routes. Enabling delivery later may release pending reminders, so review the backlog before changing the flag.
7. Monitor service failures, overdue contacts, runner health and disk growth. Roll back a failed release to the previous application build and preserve the campus databases. Rehearse the restoration plan with IT before the first real register.

## Guardian messaging

The guardian account owns the receipt. A student cannot acknowledge or delete a guardian notice in campus mode. The stored inbox survives mailbox deletion. Unverified contacts, failed deliveries and reminders still unacknowledged after 48 hours surface for staff follow-up. An acknowledgement proves only that someone with access to the guardian account confirmed receipt. If credentials are shared, independently confirm ownership again.

Configure SMTP and approved Twilio templates only in the worker environment. Outbound reminders contain a portal link. Names, scores and student IDs stay inside the portal, but external providers necessarily receive the destination address or phone number. If the university disallows that transfer, use the portal and approved internal routes only. Keep delivery off until permissions and recipient routing are confirmed. See [worker details](../attendance/server/README.md).

## Exam workstations

1. Install [Safe Exam Browser](https://safeexambrowser.org/download_en.html) on the managed lab image, with an accessible alternative for students who need one. Use a patched, isolated private Judge0 deployment on a separate execution host. Confirm network isolation even if the judge setting is misconfigured. Never run submissions directly on X.
2. Generate a draft with `python3 deploy/prepare-seb.py https://lab.campus.internal /private/draft.seb` using the actual LAB_ORIGIN. This unsigned, unencrypted property list is input for campus IT. Review and re-save it in the SEB Config Tool. Do not distribute the draft.
3. Review kiosk mode, the campus URL allowlist, background service, accessibility tools, clipboard, prohibited applications and supervisor exit procedure. Prompt students to close conflicting apps and save their work before starting. Avoid silent forced termination. Use installed OS controls for restricted processes. Labbench does not collect an inventory of personal applications. [Windows configuration guide](https://safeexambrowser.org/windows/win_usermanual_en.html)
4. Set separate administrator and supervisor exit passwords. Enable the browser and configuration request headers. Encrypt and save the final exam profile and copy its [Config Key](https://www.safeexambrowser.org/developer/seb-config-key.html) into the lab service environment. Optionally supply each approved build's Browser Exam Key. Restart the lab service after changes. Distribute only the approved profile through a campus channel.
5. Test that a normal browser cannot start or submit a live exam and the managed browser can, including after an interruption. Test expiry, server-side hidden cases, approved accommodations, supervised exit and a manual fallback for network failure. Preserve the exact HTTPS host and API path through proxies. Rehearse with the actual devices before grading.

Browser activity is visible to students and subject to human review. Tab and focus signals can be missing or caused by accessibility tools. Review the code, test history and student explanation. The software does not classify AI authorship or issue misconduct verdicts.
