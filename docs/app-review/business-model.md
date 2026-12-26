# How PomBop is sold

**Decided:** a salon pays $14.99 a month, flat, for everyone who works there.
The buyer is the business, not its clients.

**Today:** nothing is charged. The app has no price, no purchase, no trial and
no button that leads to one. Payments recorded in the app are what a salon's
clients paid the salon for grooming, a service in the real world, outside the
app. PomBop never touches that money.

While that is so, there is nothing to buy that Apple's payment rules could
ask about, and the review notes say it plainly.

## The owner's decision: how to charge

Apple's words are from the [App Review
Guidelines](https://developer.apple.com/app-store/review/guidelines/), read on
2026-12-26. The rule changes often and by country, so read it again before
building. Apple decides; none of these is a promise.

| Way | Apple's rule | What it means here |
| --- | --- | --- |
| **A. Subscription bought in the app** | 3.1.1: "If you want to unlock features or functionality within your app, (by way of example: subscriptions…), you must use in-app purchase." | The most certain in review. Apple takes its part of each $14.99. One owner's Apple account pays for the whole salon, so the server has to tie that purchase to the salon |
| **B. Sold to salons outside, and the app only signs in** | 3.1.3(c), Enterprise Services: "If your app is only sold directly by you to organizations or groups for their employees or students… you may allow enterprise users to access previously-purchased content or subscriptions. Consumer, single user, or family sales must use in-app purchase." | Fits a salon with a team. A groomer who works alone may count as "single user", and a salon that signs itself up in the app weakens "sold directly by you to organizations" |
| **C. Both** | 3.1.3(b), Multiplatform Services: people may use what they bought on the web "provided those items are also available as in-app purchases within the app" | Salons choose. Two billing systems to keep level |
| **D. A link in the app to pay on the web** | 3.1.3 lets apps on the United States storefront point to other ways to pay. Elsewhere it does not | Puerto Rico's storefront has to be confirmed with Apple before counting on it |

**Recommendation, for the owner to accept or not:** start with B only if every
salon is signed up by PomBop's own people. If salons are to sign themselves up
in the app, plan for A or C. Until one is chosen, keep every mention of the
price out of the app.
