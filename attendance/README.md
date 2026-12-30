# Rollcall

Use Node 24 and a current Chrome installation. From this directory run `npm ci` and `npm run dev`. Open [the local register](http://localhost:5181). The optional `.env.local` for a synthetic MongoDB session is described in the [root guide](../README.md). The hosted [lecturer demo](https://jntuh-rollcall.vercel.app) keeps changes in the current browser.

## Demonstrate the register

1. Use the class name to switch between sections or add another year. From the calendar, choose a teaching date. The three-dot menu edits a weekly slot or reschedules a single class. Changes to the recurring timetable leave completed registers intact.
2. Open **Take attendance**, mark absences, late arrivals or exemptions, then **Mark remaining present**. Review the totals and save. Closing a register with unsaved marks asks for confirmation. Select **Marked** to correct a saved register. A reason is required.
3. **Students** shows each student's rate, subject breakdown and recent meetings. A late arrival counts as present. Excused absences and cancelled classes do not count. The demo threshold is 75%. The gear opens department-wide settings.
4. **Notices** shows guardian reports, missing contact information and overdue acknowledgements. Create a sample report. Choose **Faculty**, select a student and **Switch to guardian**. Choose **Pending**, open a notice and acknowledge receipt. The notice moves to **Acknowledged** and the faculty activity log shows who confirmed it.
5. Switch to a student and open **Attendance**. The estimate shows how many consecutive classes the student would need to attend to reach the target. It uses exact counts and assumes enough classes remain. Select a subject to filter **Recent classes**, then choose **All subjects** to clear the filter.
6. **Activity** records changes. **Reset demo** restores the sample dataset. Demo identities can switch roles in the same browser. Real campus accounts have a single provisioned role.

## Verification

Run `npm test` for the domain rules or `TEST_MONGODB_URI=mongodb://127.0.0.1:27017 npm test` for isolated MongoDB integration tests too. With a demo server running, `npm run e2e` checks both screen sizes. Set `BASE_URL` for another demo URL and `CAPTURES` for screenshots.

Read the [private service guide](server/README.md) and [host X instructions](../deploy/README.md) before using university infrastructure. Real contacts must be verified by an authorised operator. Delivery is off by default.
