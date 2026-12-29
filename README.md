# JNTUH campus pilot

Two responsive web applications for second-year CSE. Start with the [two-page lecturer brief](output/pdf/JNTUH-CSE-pilot.pdf).

| Application | Try with sample data | Project |
| --- | --- | --- |
| Rollcall | [Open attendance](https://jntuh-rollcall.vercel.app) | [Register, timetable, notices and guardian acknowledgement](attendance/README.md) |
| Labbench | [Open labs](https://jntuh-labbench.vercel.app) | [Programming exercises, submissions and feedback](lab/README.md) |

The public demos run on Vercel. They load synthetic data in the browser, allow role switching and send no real notifications. Use fictional names and code only. Switch roles on the same device and browser profile to inspect the same work. No public MongoDB deployment is connected.

## Local demonstration with MongoDB

Use Node 24, npm and a local MongoDB instance. For a standalone test database you can run the following from this repository, in its own terminal. The local example has no authentication. It is for synthetic data on a trusted machine only.

```sh
mkdir -p tmp/db
mongod --bind_ip 127.0.0.1 --port 27129 --dbpath "$PWD/tmp/db"
```

In a fresh checkout create the following ignored files. If you have another local instance, substitute its port.

**attendance/.env.local**

```dotenv
APP_MODE=demo
MONGODB_URI=mongodb://127.0.0.1:27129
MONGODB_DB=rollcall_demo
```

**lab/.env.local**

```dotenv
LAB_MODE=demo
MONGODB_URI=mongodb://127.0.0.1:27129
LAB_DB=jntuh_lab_demo
```

Run the apps in separate terminals.

```sh
cd attendance
npm ci
npm run dev
```

```sh
cd lab
npm ci
npm run dev
```

Open [Rollcall](http://localhost:5181) and [Labbench](http://localhost:5182). Browser demo sessions are separate from Mongo-backed demo sessions. Remove both local files to test the Vercel storage mode. Each application has independent builds, enrollment and sign-in.

## Delivery

For a sample-only redeploy, run `vercel deploy --prod` from the appropriate application directory with the matching Vercel project linked. Keep private credentials, roster files, submissions and real contact information off Vercel and GitHub. For institutional use, deploy both applications and MongoDB privately on [server X](deploy/README.md). The university must select the actual target, approve its network and configure an isolated execution service before graded exams.

## Verification

Use synthetic data. Each test suite creates disposable databases when the test URI is supplied. Browser checks require Chrome and both demo sites running.

```sh
(cd attendance && TEST_MONGODB_URI=mongodb://127.0.0.1:27129 npm test && npm run build && npm run e2e)
(cd lab && LAB_TEST_MONGO=mongodb://127.0.0.1:27129 npm test && npm run build && npm run e2e)
```

See the [illustrated desktop and phone walkthrough](docs/walkthrough.md) for each role.
