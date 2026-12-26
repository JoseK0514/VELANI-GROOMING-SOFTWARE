# What only the owner can do

Nothing here was done or started. In the order that unblocks the most.

| | What | Why it waits for you | Blocks |
| --- | --- | --- | --- |
| 1 | **Apple Developer account** and who can use it | Needs your identity and a yearly payment | Every upload |
| 2 | **Permanent bundle ID.** Today `com.velanigroom.app` | It cannot change on that app record after the first upload. Customers never see it | The first upload |
| 3 | **The name PomBop**: free on the App Store, and as a trademark | A search and a lawyer | The first upload |
| 4 | **The production addresses** of the server and the web app | Release stops on purpose until they are in `ios/project.yml`. Beta, for TestFlight, uses staging | The App Store |
| 5 | **Passwords in iCloud Keychain.** An associated domain, `webcredentials`, ties the app to the web address | It needs your Team ID and the production address. Until then an iPhone may not offer to save or fill the PomBop password | Comfort, not a review |
| 6 | **Legal text.** Privacy and Terms say they are a draft | A lawyer, who also needs the name of the company behind PomBop | The App Store |
| 7 | **How long records are kept**, by a salon and after it closes | The law and you. The app starts at 30 days | The lawyer's text |
| 8 | **The daily job in hosting**: `CRON_SECRET`, a schedule once a day, and a check that the storage key may list and delete files. Steps in `docs/environments.md` | It erases for good, so you switch it on. Until then nothing erases a closed salon, and the app and the privacy page say that something does | The first real salon |
| 9 | **The mailbox help@velanigroom.com** | It does not exist. Help and Privacy tell people to write there | External testers |
| 10 | **The sender's name** in Vercel, `SIGN_IN_EMAIL_FROM`: from VELANI to PomBop | A setting in your account | The first invited groomer |
| 11 | **How PomBop is charged** | `business-model.md` has the ways and Apple's rule for each | Charging |
| 12 | **Answers about privacy, age and encryption** | You sign them. Drafts are in this folder | The App Store |
| 13 | **Who answers Apple**, with a phone | A real person | Every review |
| 14 | **A groomer from Puerto Rico who reads the Spanish** | Nobody who works in a salon has read it | The first real salon |
| 15 | **Real iPhones**: sign-in, camera, Face ID, a call, large text, VoiceOver, a bad connection. With VoiceOver, listen to: the signature pad and the way to paper in Safari (R099), a sheet that closes by itself after it saved (R133), and the lock page, which must hide the salon behind it (R129). On an older iPhone, watch a part of a page open on the web (R158) | A simulator does none of these well | External testers |
