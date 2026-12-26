# Encryption in PomBop

`ios/project.yml` sets `ITSAppUsesNonExemptEncryption` to `NO`. This is why.

**What the app uses**

- HTTPS, through `URLSession`.
- The Keychain, which keeps the sign-in on the phone.
- Face ID through `LocalAuthentication`, once the app lock is merged.

All three belong to iOS. A search of the app and of the four packages in it
found no `CryptoKit`, `CommonCrypto`, `Security` cipher call or cryptography
library, and no encryption written by us. Passwords and codes are hashed on
the server, which is not part of the app that is exported.

**What Apple says** ([Complying with encryption export
regulations](https://developer.apple.com/documentation/security/complying-with-encryption-export-regulations),
read on 2026-12-26)

> Set the value to NO if your app, including any third-party libraries it
> links against, doesn't use encryption, or if it only uses forms of encryption
> that are exempt from export compliance documentation requirements.

> Typically, the use of encryption that's built into the operating system (for
> example, when your app makes HTTPS connections using URLSession) is exempt
> from export documentation upload requirements, whereas the use of proprietary
> encryption is not.

**What stays with the owner.** The account holder answers for this to Apple
and to the United States. Apple adds that an app with exempt encryption "might
alternatively be required to submit a year-end self-classification report to
the U.S. government", and France has its own rules. Confirm both before the
first upload.

**When to look again.** If the app ever encrypts something by itself, or adds
a package that does, this answer changes first.
