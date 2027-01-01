# Installing Rollcall on server X

X is the future university host. These examples assume Linux with systemd, nginx, Node 24 and a private MongoDB instance. Campus IT still needs to select the host, DNS name, TLS certificates and backup target. No campus deployment has been performed.

Serve the frontend and API on the same university HTTPS origin. Keep campus data and code entered by students off Vercel. The Node adapter listens on loopback and serves the built frontend and API. Keep MongoDB on loopback or an approved internal network, require authentication and use a database account scoped to the term. Protect network traffic, disks, logs and backups. Agree on retention and corrections with the institution. Rehearse restoration to a separate instance before accepting real records.

## Install

Use a reviewed checkout of this repository. Run these commands from the repository root on a build machine matching X. Use a disposable MongoDB instance for the integration tests.

```sh
npm ci
TEST_MONGODB_URI=mongodb://127.0.0.1:27017 npm test
npm run build
npm prune --omit=dev
```

Deploy the resulting tree, including `dist/`, production dependencies and `serve.mjs`, directly to `/srv/jntuh-campus/attendance`. Keep private inputs and credentials outside the tree. Create unprivileged users `jntuh-attendance` and `jntuh-notices` with read-only access to the release. Only the notice worker should have access to approved messaging relays.

1. Copy [attendance.env.example](attendance.env.example) and [worker.env.example](worker.env.example) to `/etc/jntuh-campus/attendance.env` and `/etc/jntuh-campus/worker.env`. Give the files root ownership and mode `0600`. Replace the placeholders. Use `APP_MODE=campus` and set `CAMPUS_ORIGIN` to the exact HTTPS origin without a trailing slash. Keep `DELIVERY_ENABLED=false` during rehearsal.
2. Prepare a [private roster](../server/README.md) with fictional accounts first. Faculty can view the entire pilot department. Issue guardian credentials independently and verify that guardians can reach the portal through the university gateway or VPN. In a restricted operator session, run the following from the release root with the worker stopped.

```sh
node --env-file=/etc/jntuh-campus/attendance.env server/provision.js /run/secrets/rollcall.json
```

3. Check the Node executable path and install `jntuh-attendance.service`, `jntuh-notices.service` and `jntuh-notices.timer` under `/etc/systemd/system`. Reload systemd. Adapt [nginx.conf.example](nginx.conf.example) to the campus host, certificates, allowed network and expected traffic behind shared NAT. Preserve the API path and query string. Test nginx before reloading it.
4. Start `jntuh-attendance.service`. Confirm that sign-in is required, role switching is absent and accounts see only authorised records. Rehearse a correction, timetable conflict and guardian acknowledgement. Run `jntuh-notices.service` once with delivery off and inspect the queue. Verify recipients and routes before enabling the timer. Review any pending reminders before enabling delivery.
5. Monitor failures, pending receipts and database growth. Back up the whole database together, because a change can span several collections. Test the expected concurrent cohort. Keep the previous build for rollback and preserve the campus database.

## Guardian messaging

The guardian account owns the receipt. A student cannot acknowledge or delete a guardian notice in campus mode. The stored inbox survives mailbox deletion. Unverified contacts, failed deliveries and reminders still unacknowledged after 48 hours surface for staff follow-up. An acknowledgement proves only that someone with access to the guardian account confirmed receipt. If credentials are shared, independently confirm ownership again.

Configure SMTP and approved Twilio templates only in the worker environment. Low attendance alerts contain the student's name and a portal link. Scores and roll numbers stay inside the portal, but external providers receive the name and the destination address or phone number. If the university disallows that transfer, use the portal and approved internal routes only. Keep delivery off until permissions and recipient routing are confirmed. See [worker details](../server/README.md).
