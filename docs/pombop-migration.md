# What still carries the old name

The rebrand to PomBop changed what people see in the iPhone app and the web app.
José asked on 2026-12-25 that identifiers, the repository, domains, email, the
database and the API stay as they are. This is the list of what stayed, for a
separate decision.

## People see it

| What | Where | What a change needs |
| --- | --- | --- |
| Sign-in and invitation emails say VELANI, in English and Spanish. The invitation says "Open VELANI" | `backend/src/server/auth/mailer.ts` | A text change, the tests that read those emails, and a staging deployment |
| The sender's name and address | `SIGN_IN_EMAIL_FROM` in Vercel | The name alone is one setting. A new address needs a new domain verified in Resend first |
| The web address on `velanigroom.com` | Vercel | Buy a domain, connect it, redirect the old one, and update the settings that name it |

An invited groomer who gets the email looks for an app called VELANI and finds
PomBop. The email texts should change before the first salon.

## Decide before the App Store

| What | Where | Why then |
| --- | --- | --- |
| Bundle identifier `com.velanigroom.app` | `ios/project.yml` | It cannot change once a build is uploaded to App Store Connect. Customers never see it |
| The name PomBop on the App Store | App Store Connect | It has to be free there. This has not been checked |
| PomBop as a trademark | A lawyer | This has not been checked |

## Nobody outside sees it

These can keep the old name for good.

- The repository, the Xcode project, target and folder names, and the package names.
- The session cookie `velani_session`. A new name signs everyone out once.
- The headers `x-velani-client-address` and `x-velani-proxy-secret`. The web app and the API must change in the same moment.
- The API's title in `contract/openapi.yaml`.
- Database names and roles, and the project names in Neon, Vercel and Resend.
- The first prototype in `design/`.
