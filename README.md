# Rollcall

https://github.com/user-attachments/assets/6e367930-e9a8-4239-907d-8a9e4fb01e2a

**Campus demo · 1:14** — Follow an absence from the register to a guardian’s acknowledgement at 0:17 and the student’s attendance target at 0:29. Labbench starts at 0:35.

[Open Rollcall](https://jntuh-rollcall.vercel.app) · [Phone and desktop walkthrough](docs/walkthrough.md) · [Lecturer brief](output/pdf/JNTUH-CSE-pilot.pdf) · [Download MP4](output/video/JNTUH-CSE-demo.mp4?raw=true)

Use Node 24 and a current Chrome installation. From this directory run `npm ci` and `npm run dev`. Open [the local register](http://localhost:5181). The optional `.env.local` for a synthetic MongoDB session is described in the [MongoDB setup](#local-mongodb). The hosted [lecturer demo](https://jntuh-rollcall.vercel.app) keeps changes in the current browser.

## Demonstrate the register

1. Use the class name to switch between sections or add another year. From the calendar, choose a teaching date. The three-dot menu edits a weekly slot or reschedules a single class. Changes to the recurring timetable leave completed registers intact.
2. Open **Take attendance** and choose **All present**, then change the absentees. Sort by roll number or name, or search. A student marked absent who attended an earlier class that day gets a note. Review the totals and save. Closing a register with unsaved marks asks for confirmation. Select **Marked** to correct a saved register. A reason is required.
3. **Students** shows each student's rate, subject breakdown and recent meetings. A late arrival counts as present. Excused absences and cancelled classes do not count. The demo threshold is 75%. The gear opens department-wide settings.
   **Import list** adds a class from pasted spreadsheet cells or a CSV file, with guardian contacts if the columns are present. **Update existing students** changes names, sections and contacts, and shows each change first. **Logins** creates every missing login and downloads the passwords once. **To check** lists unusual patterns, such as attending one class and missing the next. Open a student and choose **Manage student** to correct their details, set up logins and guardian contacts, or remove them. To end a weekly class, open its three-dot menu and choose **Remove from weekly timetable**.
   **Events** records hackathons, sports and placements. Absences on those days become **On duty**, leave the percentage and appear in a separate tally that can be downloaded for the Head of Department.
4. **Notices** shows guardian reports, missing contact information and overdue acknowledgements. Create a sample report. Choose **Faculty**, select a student and **Switch to guardian**. Choose **Pending**, open a notice and acknowledge receipt. The notice moves to **Acknowledged** and the faculty activity log shows who confirmed it.
5. Switch to a student and open **Attendance**. The estimate shows how many consecutive classes the student would need to attend to reach the target. It uses exact counts and assumes enough classes remain. Select a subject to filter **Recent classes**, then choose **All subjects** to clear the filter.
6. **Activity** records changes. **Reset demo** restores the sample dataset. Demo identities can switch roles in the same browser. Real campus accounts have a single provisioned role.

## Verification

Run `npm test` for the domain rules or `TEST_MONGODB_URI=mongodb://127.0.0.1:27017 npm test` for isolated MongoDB integration tests too. With a demo server running, `npm run e2e` checks both screen sizes. Set `BASE_URL` for another demo URL and `CAPTURES` for screenshots.

Read the [private service guide](server/README.md) and [host X instructions](deploy/README.md) before using university infrastructure. Real contacts must be verified by an authorised operator. Delivery is off by default.

## Local MongoDB

For a local demonstration with sample data, run a dedicated MongoDB instance on loopback. From a fresh checkout run the following in one terminal.

```sh
mkdir -p tmp/db
mongod --bind_ip 127.0.0.1 --port 27129 --dbpath "$PWD/tmp/db"
```

In a second terminal, copy `.env.example` to `.env.local` if you have no existing configuration, then run `npm run dev`. Omit the MongoDB settings to use browser storage. Keep credentials and university data off Vercel and GitHub.

## Production build and local checks

The following commands use disposable MongoDB test collections and run the built app in demo mode.

```sh
npm ci
TEST_MONGODB_URI=mongodb://127.0.0.1:27129 npm test
npm run build
APP_MODE=demo npm start
```

From a second terminal with Chrome installed, run `BASE_URL=http://127.0.0.1:8181 npm run e2e`. For a sample-only Vercel deployment, use this repository root. The [private deployment guide](deploy/README.md) covers server X.
