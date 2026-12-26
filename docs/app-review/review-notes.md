# Notes for App Review

For the field "Notes" in App Store Connect. Fill in what is between angle
brackets there, never here. The demo account is made by `npm run
reviewer-salon` (`docs/reviewer-access.md`), on the day of submission.

---

PomBop is a work tool for pet grooming salons in Puerto Rico. The people who
use it are the owner, the front desk and the groomers of a salon. Their
clients do not use it.

SIGN IN
Email: <reviewer email>
Password: <reviewer password>
On the first screen write the email and the password and choose Sign in. No
emailed code is needed. The account owns a made-up salon, Patitas Demo. All
people, pets, phones and payments in it are invented, and nothing you do
sends a message to anyone or charges anything.

A WALK OF FIVE MINUTES
1. Today shows the visits of the day. Two pets are called Luna. Open the small
   one, the Shih Tzu. The other is a Golden Retriever that belongs to someone
   else.
2. Read what the client asked for, and choose Confirm price.
3. Choose Start grooming, and then Mark ready.
4. Hand over the pet: choose how the client paid, for example cash, and who
   picks it up. This writes a record. PomBop does not process payments.
5. On the completed visit choose Book next visit and pick a date.
6. In Clients, open the client of that Luna to see the pet's photos,
   documents and history.

DELETING THE ACCOUNT
More, then the person's name, then Delete account. It asks to confirm who you
are and is done in the app at once. The salon has a second owner, so nothing
stops you. We restore the account for the next review.

BUSINESS MODEL
The app is free to download and nothing is sold in it. There is no purchase,
price or link to pay. The payments you see are records of what a salon's
clients paid the salon for grooming a pet.

PERMISSIONS
Camera: only to take a photo of a pet, a vaccination record or a signed
paper. Photos are chosen in Apple's own picker. Face ID: optional, off until
the person turns it on, and it only locks the app on that iPhone.

LANGUAGES
English and Spanish. The app follows the language of the phone.

CONTACT
<name, phone and email of the person who answers Apple>

---

Before pasting: walk every step above on the uploaded build with the account
as it was just made, and correct any word that differs. These notes describe
this cycle's work once merged. They were written from the code and have not
been walked on a signed build.
