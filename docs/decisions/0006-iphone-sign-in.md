# 0006. How the iPhone app signs a person in and finds their salon

## Decision

The app follows decision 0003: an email, an eight-digit code, one token.
These are the choices the app itself makes.

- **The token lives in the Keychain**, readable after the phone's first
  unlock and never copied to a backup or another device. The app reads it
  once at launch and keeps it in memory for requests.
- **Signing out always removes the token from the phone**, with or without a
  connection. The server is told when it can be reached. A token the server
  was not told about is held by no one and stops after 30 idle days.
- **A stored token and no connection is not a sign-out.** The app says it
  cannot reach the server and offers to try again. Only the server's
  `unauthorized` removes a token.
- **An invitation comes first.** A person with a waiting invitation answers
  it before they see anything else, including a salon they already work in.
- **One salon opens by itself.** A person in several salons picks one, and
  the phone remembers the choice until they switch or sign out.
- **Creating a salon asks three things:** the person's name when the server
  has none, the salon's name, and how many pets it holds at once. The first
  location takes the salon's name and the phone's time zone.
- **A lost answer never makes a second salon.** After an attempt whose
  answer did not arrive, the app asks the server who the person is before it
  sends again.
- **An error stays until the person changes something.** A text field that
  only gained focus does not clear it.

## How it is checked

- The logic (session, sign-in steps, invitations, creating a salon, reading
  the server's answers) has tests that need no screen and no server.
- Every state of every screen is a debug scene. Each build takes its picture
  in English and light, Spanish and dark, and the largest text size.
- The build fails when the code shows a string that has no Spanish.
- The Keychain has its own test, which runs only in a signed build.

## Not decided here

- Locking the app behind Face ID.
- What a person sees after sign-in. Until Today exists, the app shows the
  account and a way to sign out.
- Sign-in with a real code on a real iPhone has not been run.
