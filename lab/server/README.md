# Labbench operations

Run these commands from the lab project with Node 22.12+ or 24 LTS. The Vite development server and preview server include the Node API. Serve the built assets with the Node handler on the campus host. Static hosting alone cannot serve the API.

## Lecturer demonstration

```sh
npm ci
LAB_MODE=demo MONGODB_URI=mongodb://127.0.0.1:27017 LAB_DB=jntuh_lab_demo npm run dev
```

Open [the local lab](http://localhost:5182). Run the starter solution, edit it and submit. In the same browser, open **Demo** and choose **faculty**. Inspect the student in **Monitor**, leave feedback, then switch back to **student**. The coordinator can post across all seven sections.

Use fictional names, exercises and code only. The Mongo demo keeps a separate cohort per random browser cookie for seven days. A fresh browser profile creates a new cohort. Without `MONGODB_URI`, the API explicitly requests browser-local demo storage. Site data persists until cleared. The two stores are independent. The app never falls back to a demo on an API or campus database failure.

Use the browser-local option on Vercel. Check that cloud environment variables contain no real records, Mongo URI, judge token or exam keys. A successful demo API request to `POST /api?action=state` with JSON `{}` returns `{"local":true}`. When a database URI is supplied in demo mode, the live Node API manages the synthetic workspace.

JavaScript in the demo runs in a disposable browser worker, inside a QuickJS WebAssembly interpreter with no application or network bindings. Each test gets a fresh runtime, 8 MiB of guest memory and a 200 ms execution budget. The outer worker has a 10 second timeout including startup. Treat every demo score as self-reported. The starter task intentionally fails some tests.

## Import and publish

Faculty and coordinators can import the [six original exercises](../examples/README.md) or author their own. A practice rotation creates a new attempt at each midnight in Hyderabad. A sequence of two problems cycles on alternate days. A custom assignment title applies to every day. Leave the title empty to use that day's problem name.

Campus staff can add hidden test cases after the public examples. A problem requires at least one public case and at most eight cases total. Example JSON for one test follows.

```json
{ "input": "2 4 0", "expected": "2", "hidden": true }
```

Students receive only placeholders and pass/fail status for hidden cases. Input, expected output, program output and error details for hidden cases remain visible to staff. The judge compares trimmed strings exactly. Faculty should still check the algorithm and discuss suspicious activity with the student.

## Private university deployment

Use a dedicated lab database and credentials on the university network. Keep secrets out of Vite's public environment and source control. Mount a protected environment file or inject these variables into the Node process.

| Variable | Campus value |
| --- | --- |
| `LAB_MODE` | `campus`. Set it explicitly. The default mode is demo. |
| `LAB_ORIGIN` | Exact HTTPS origin such as `https://lab.campus.internal`, with no trailing slash |
| `MONGODB_URI` | Single-host private MongoDB URI with authenticated application credentials, such as `mongodb://USER:PASSWORD@mongo:27017/?authSource=admin`. URL-encode credentials. |
| `LAB_DB` | `jntuh_lab` by default. Use a dedicated database per academic term. |
| `JUDGE0_URL` | Private Judge0 origin on an isolated machine, for example `http://10.20.30.40:2358` on a restricted internal network |
| `JUDGE0_TOKEN` | Authentication token for the private runner |
| `JUDGE0_JAVASCRIPT_ID`, `JUDGE0_C_ID`, `JUDGE0_PYTHON_ID` | Match the runner's installed languages. Defaults are 63, 50 and 71. |
| `SEB_CONFIG_KEY` | 64 hexadecimal characters copied from the final approved Safe Exam Browser configuration |
| `SEB_BROWSER_KEYS` | Optional comma-separated allowlist of 64-character browser exam keys, one per approved client build and profile |

The API refuses campus mode on Vercel. For database and runner hosts, the application accepts private IPv4, loopback, the service names `mongo` and `judge0`, and internal names ending in `.internal`. University firewall rules must enforce private routing, including private DNS. Require TLS outside isolated local service networks. Restrict database, judge, backups and application logs to approved machines. Block public ingress to the database and runner. Apply request size and rate limits on the TLS proxy.

### Enrollment

Use the campus process environment on the university server. Pipe JSON from a protected source, outside the repository. The insert-only command validates IDs, sections, roles and passphrases before writing. Use a unique passphrase of 14 to 256 characters per account. Distribute credentials privately through approved channels. Do not retain plaintext passwords.

```sh
node server/enroll.js < /run/secrets/lab-roster.json
```

Each array item has `id`, `name`, `section`, `role` and `password`. IDs allow letters, digits, hyphens and underscores, up to 60 characters. The roles are `student`, `faculty` and `coordinator`. Section values are `CSE Regular`, `CSE AIML`, `CSE Cyber Security`, `CSE IDMP`, `CSE IDP`, `IBP` and `IDDMP`. A student or lecturer belongs to one section. A coordinator has department-wide access. No default accounts are created on campus.

The server stores salted scrypt password hashes and hashed session tokens. Campus cookies require HTTPS and expire in eight hours. All API requests require the configured origin and JSON POST. Failed or successful login requests count toward a limit of eight per ID per five-minute window. The runner accepts at most 15 actions per user per minute. A university administrator can disable a user by setting `disabled` on their `users` record to true and deleting their `sessions` entries. Invalidate existing sessions when rotating credentials.

### Execution and examinations

Install a patched, private [Judge0 CE instance](https://ce.judge0.com/) on an isolated host. Match the language IDs to its language list and verify its execution limits. The API uses asynchronous submissions with network access disabled, 2 CPU seconds, 5 wall-clock seconds, 128 MiB memory and 64 KiB file limits. Block outbound networking independently at the runner boundary. Give the worker no application credentials, database access or shared filesystem. JavaScript implements `solve(input)`. C and Python use standard input and standard output. Each case runs independently. The application host never executes student code.

In campus mode run and submit both use the private judge. Submitted work becomes immutable after successful judging, including failing test results. If judging is unavailable, the API reports failure without locking the draft. A request admitted before the deadline can complete later. At the deadline, saved work remains available to faculty, while late edits and submissions are refused. Rehearse a documented contingency for network and runner outages before a graded assessment.

Use a fresh private problem for each exam. The campus API reserves exam questions separately from teaching material. Newly imported copies with identical content are still the lecturer's responsibility. Use the installed Safe Exam Browser profile and enable [Config Key headers](https://www.safeexambrowser.org/developer/seb-config-key.html). When configured, the server also checks the [Browser Exam Key](https://www.safeexambrowser.org/developer/seb-integration.html). Preserve the exact request path, query and SEB headers through the TLS proxy. Requests use `/api?action=...`. Unsupported clients that omit these headers cannot enter the exam. Rehearse on the exact managed device image.

A student sees exam details only after starting in the approved browser during the exam window. The server checks access on each edit, event, run and submission. Exam feedback opens after the deadline. Staff can review recorded browser interactions and the last saved source. These events are incomplete observations and need human review. The web app cannot inspect other processes or prove AI use. The installed exam browser and campus device policies govern operating system restrictions.

### Operational limits and verification

This pilot keeps the latest 25 runs, 500 recent browser events plus the opening event, and up to 100 comments per attempt. Assignment and attempt records persist in the campus database until a university administrator archives or removes them. Set an approved retention schedule, access policy and restore procedure before enrollment. Staff monitoring loads the current term's scoped activity. Measure response size and database load with a realistic cohort before expanding campus-wide.

```sh
npm test
LAB_TEST_MONGO=mongodb://127.0.0.1:27017 npm test
npm run build
```

The optional integration suite creates a randomly named test database and drops that database after the test. Use a dedicated local MongoDB process. The test covers session isolation, hidden cases, deadline enforcement, concurrent writes and the Judge0 request protocol using a loopback test double. It does not exercise a real exam browser or a production judge. Verify both on campus before an external examination.
