# Demonstration walkthrough

These screenshots show the browser demos with synthetic records at 1440 and 390 CSS pixels. Each link opens a full-resolution image. The account switcher works within one browser profile. A second device gets a separate set of sample records.

## Rollcall

| Step | Laptop | Phone |
| --- | --- | --- |
| Choose a class and date | [Desktop](screens/agenda-1440.png) | [Mobile](screens/agenda-390.png) |
| Mark an absence and save the register | [Desktop](screens/register-1440.png) | [Mobile](screens/register-390.png) |
| Find students below the threshold | [Desktop](screens/students-1440.png) | [Mobile](screens/students-390.png) |
| Review a subject breakdown | [Desktop](screens/record-1440.png) | [Mobile](screens/record-390.png) |
| Review alerts and outstanding contact checks | [Desktop](screens/notices-1440.png) | [Mobile](screens/notices-390.png) |
| Acknowledge a guardian notice | [Desktop](screens/guardian-1440.png) | [Mobile](screens/guardian-390.png) |
| Inspect attendance as a student | [Desktop](screens/student-1440.png) | [Mobile](screens/student-390.png) |
| Check the change history | [Desktop](screens/log-1440.png) | [Mobile](screens/log-390.png) |

## Labbench

| Step | Laptop | Phone |
| --- | --- | --- |
| Open the problem | [Desktop](screens/workspace-1440.png) | [Mobile](screens/workspace-390.png) |
| Edit a solution | [Desktop](screens/code-1440.png) | [Mobile](screens/code-390.png) |
| Inspect the first failing case | [Desktop](screens/run-1440.png) | [Mobile](screens/run-390.png) |
| Confirm a submission | [Desktop](screens/confirm-1440.png) | [Mobile](screens/confirm-390.png) |
| Check the locked answer | [Desktop](screens/submitted-1440.png) | [Mobile](screens/submitted-390.png) |
| Review progress as faculty | [Desktop](screens/monitor-1440.png) | [Mobile](screens/monitor-390.png) |
| Read an attempt | [Desktop](screens/review-1440.png) | [Mobile](screens/review-390.png) |
| Review recorded events | [Desktop](screens/events-1440.png) | [Mobile](screens/events-390.png) |
| Read a faculty comment | [Desktop](screens/feedback-1440.png) | [Mobile](screens/feedback-390.png) |
| Choose a task | [Desktop](screens/assignments-1440.png) | [Mobile](screens/assignments-390.png) |
| Review the exam policy | [Desktop](screens/exam-1440.png) | [Mobile](screens/exam-390.png) |
| Browse the problem bank | [Desktop](screens/bank-1440.png) | [Mobile](screens/bank-390.png) |
| Import sample exercises | [Desktop](screens/import-1440.png) | [Mobile](screens/import-390.png) |
| Schedule practice as a coordinator | [Desktop](screens/post-1440.png) | [Mobile](screens/post-390.png) |

## Problems found and fixed

| Workflow | What went wrong | What to check |
| --- | --- | --- |
| Rollcall register | Escape could discard unsaved attendance. | Change one mark, press Escape and choose **Keep editing**. The mark remains selected. The same protection applies to follow-up notes. |
| Guardian inbox | Recent notices could appear below older ones. Faculty saw a technical ID in the activity log. | Open the newest pending notice, acknowledge it, then switch to faculty and open **Activity**. The student, section and report are visible. |
| Student attendance | A percentage alone left students to work out how to reach the attendance target. | Open **Attendance** after marking Aarav absent. With 47 of 71 classes attended, attending the next 25 would bring him to 72 of 96, or 75%. This assumes enough classes remain. Choose a subject to filter the history. |
| Labbench workspace | Editing a solution could leave the last passing result on display. | Edit after running. Students see **Rerun needed**. Faculty see **Code changed** after the edit saves. Run again to update the result. |
| Lab monitor | Overdue drafts still looked active. | A closed task distinguishes submitted work, unsubmitted drafts and missing attempts. The assignment name wraps on small screens. |
| Coordinator posting | An empty section was easy to select by mistake. A posting confirmation could appear above the visible part of the list. | An unpopulated section requires confirmation. Post to CSE Regular from the bottom of the problem bank. **View assignment** is immediately visible and opens that assignment in the monitor. |

## Verification scope

All 17 attendance and 15 lab tests passed, including integration checks against a local MongoDB instance. Both production builds and local browser journeys passed. The two browser journeys also passed against the public Vercel demos at both widths. No real communications were sent. The campus grading transport, provider responses and exam client headers were simulated. University hardware, live provider delivery, supervision and full-cohort load still require a campus trial.

Run the [verification commands](../README.md#verification) to reproduce the checks.
