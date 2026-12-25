# Project rules

## UI review with Rams

After editing UI files, run a Rams quick_review on them with via set to rules where supported, inspect every finding, fix confirmed issues, and verify the corrections before considering the work complete.

Limits on this rule:

- Send only UI code to Rams (SwiftUI, React, HTML, CSS). Never send backend code, database files, credentials, customer information or configuration.
- Do not buy Rams credits, start a subscription or run a whole-repository paid review without the owner's approval.
- If a Rams check does not run, say so. Never report that Rams passed when it did not run.
- A Rams result is one input. Also look at the rendered screen before calling UI work complete.

## iPhone and web together

The owner decided on 2026-12-25 that the iPhone app and the web app stay level.

- A feature is done only when it works on the iPhone and on the web, with the same rules, the same English and Spanish wording and the same test cases.
- Each delivery shows the owner pictures of both.
- Merge a feature to `main` only when both pass.
- The exception is the web catch-up: the foundation, sign-in, Today and the visit steps from arrival to ready, which the iPhone already has. From pickup and payment onward the rule applies to every feature.

