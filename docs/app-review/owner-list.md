# What only the owner can do

Nothing here was done or started. In the order that unblocks the most.

| | What | Why it waits for you | Blocks |
| --- | --- | --- | --- |
| 1 | **Apple Developer account** and who can use it | Needs your identity and a yearly payment | Every upload |
| 2 | **Permanent bundle ID.** Today `com.velanigroom.app` | It cannot change on that app record after the first upload. Customers never see it | The first upload |
| 3 | **The name PomBop**: free on the App Store, and as a trademark | A search and a lawyer | The first upload |
| 4 | **The production addresses** of the server and the web app | Release stops on purpose until they are in `ios/project.yml`. Beta, for TestFlight, uses staging | The App Store |
| 5 | **Legal text.** Privacy and Terms say they are a draft | A lawyer, who also needs the name of the company behind PomBop | The App Store |
| 6 | **How long records are kept**, by a salon and after it closes | The law and you. The app starts at 30 days | The lawyer's text |
| 7 | **The daily job in hosting**: `CRON_SECRET`, a schedule once a day, and a check that the storage key may list and delete files. Steps in `docs/environments.md` | It erases for good, so you switch it on. Until then nothing erases a closed salon, and the app and the privacy page say that something does | The first real salon |
| 8 | **The mailbox help@velanigroom.com** | It does not exist. Help and Privacy tell people to write there | External testers |
| 9 | **The sender's name** in Vercel, `SIGN_IN_EMAIL_FROM`: from VELANI to PomBop | A setting in your account | The first invited groomer |
| 10 | **How PomBop is charged** | `business-model.md` has the ways and Apple's rule for each | Charging |
| 11 | **Answers about privacy, age and encryption** | You sign them. Drafts are in this folder | The App Store |
| 12 | **Who answers Apple**, with a phone | A real person | Every review |
| 13 | **A groomer from Puerto Rico who reads the Spanish** | Nobody who works in a salon has read it | The first real salon |
| 14 | **Real iPhones**: sign-in, camera, Face ID, a call, large text, VoiceOver, a bad connection | A simulator does none of these well | External testers |
