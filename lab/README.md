# Labbench

A programming lab for the JNTUH second-year CSE pilot. Students solve assignments and read feedback. Faculty publish coursework and review submitted or in-progress work. Coordinators can switch sections when posting and monitoring assignments.

## Run the demonstration

Use Node 22.12 or newer and run the following in this directory.

```sh
npm ci
npm run dev
```

Open [Labbench](http://localhost:5182/). The default demo uses synthetic records and stores changes in the current browser when no MongoDB URI is configured. For a Mongo-backed demonstration, set `LAB_MODE=demo`, `MONGODB_URI` and a dedicated `LAB_DB` in an ignored `.env.local` before starting Vite. Keep live student records and assessment material off the public demo.

1. **Student** opens Balanced brackets. Run the starter code to see the first failing case. Edit the solution in CodeMirror and run again with Ctrl or Cmd + Enter. Press Escape, then Tab to move focus out of the editor. Submit locks the solution after judging.
2. **Faculty** opens the same browser's Demo menu and switches roles. In Monitor, open Ananya Reddy to inspect the latest draft, run history and events. Send feedback and return to the student view to reply.
3. **Coordinator** opens Problems, selects Import and loads the JavaScript pack. Review the [six CS306PC practice problems](examples/README.md), import once, then open a problem and assign it. Daily practice rotates through the selected problems at midnight IST.
4. **Exam** entry displays the logging policy before the attempt. Campus exams also require the university's Safe Exam Browser configuration. In the demo, submit the attempt before switching roles. Exam comments open after the deadline.

Regular labs record code, runs, paste actions and large edits. Exams additionally record focus and tab changes, changes to fullscreen mode, selections, shortcuts and clipboard attempts. This app does not inspect other applications or collect clipboard text as telemetry. These signals need human review and cannot prove AI use. An exam requires supervised devices and a tested university policy.

## Verify

```sh
npm test
npm run build
npm run preview -- --port 5192
```

In another terminal, run the browser checks against that **demo** server. The tests use installed Chrome or a Playwright Chromium installation. If needed, install the latter with `npx playwright install chromium`.

```sh
LAB_URL=http://localhost:5192 npm run e2e
```

The checks cover desktop and phone layouts, execution, locked submissions, grading, comments, exam entry, role changes, import and daily rotation. Set `SHOTS` to a temporary directory to capture screenshots. Browser tests use fresh profiles and only synthetic data.

## Hosting

Vercel uses this directory as the project root and the Node API at `/api`. The cloud demo runs JavaScript in a disposable QuickJS worker and treats scores as unverified. Set no university credentials on Vercel.

The university deployment uses the sibling [Node adapter](../serve.mjs), private MongoDB and an isolated Judge0 runner. After building, `npm start` uses the explicit mode and credentials in the process environment. Keep the parent directory layout when copying the project to server X. See [operations and enrollment](server/README.md) for configuration, JavaScript, C and Python runtimes, hidden tests, retention and deployment checks.
