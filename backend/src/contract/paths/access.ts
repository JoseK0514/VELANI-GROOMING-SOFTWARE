import {
  accountDeletionPreviewSchema,
  accountSecuritySchema,
  authorizeSharedDeviceBodySchema,
  changeEmailBodySchema,
  closeSalonBodySchema,
  confirmIdentityBodySchema,
  meSchema,
  pinStateSchema,
  recoveryCodeCreatedSchema,
  requestEmailChangeBodySchema,
  requestPasswordCodeBodySchema,
  resetPasswordBodySchema,
  salonClosedSchema,
  salonClosurePreviewSchema,
  setPasswordBodySchema,
  setPinBodySchema,
  setTrustBodySchema,
  sharedDeviceAuthorizedSchema,
  sharedDeviceListSchema,
  sharedDeviceStaffSchema,
  signInWithPasswordBodySchema,
  signInWithPinBodySchema,
  signInWithRecoveryCodeBodySchema,
  signedInDeviceListSchema,
  signedInDeviceSchema,
  signedInSchema,
  signedOutDevicesSchema,
} from "../schemas";
import { type Api, everyone, ids, ownerOnly } from "./api";

export function registerAccessPaths({ op }: Api): void {
  // ── Ways in besides the emailed code ────────────────────────────────────

  op({
    method: "post",
    path: "/auth/password-sessions",
    scope: "user",
    access: "open",
    operationId: "signInWithPassword",
    tag: "account",
    summary: "Exchanges the email and the password for a token.",
    description:
      "The same person, salons and invitations as signing in with a code. A wrong password, an email nobody uses and a person who never made a password get the same answer in the same time.",
    roles: [],
    unauthorized: ["invalid_credentials"],
    body: signInWithPasswordBodySchema,
    ok: { status: 201, description: "The token and the signed-in person.", schema: signedInSchema },
  });

  op({
    method: "post",
    path: "/auth/password-codes",
    scope: "user",
    access: "open",
    operationId: "requestPasswordCode",
    tag: "account",
    summary: "Emails an eight-digit code for choosing a new password.",
    description:
      "The answer is the same whether or not the email belongs to anyone, and nothing is sent when it does not. It also works for a person who never made a password. The code lasts 5 minutes, works once, stops after three wrong tries and cannot be used to sign in with `signIn`.",
    roles: [],
    body: requestPasswordCodeBodySchema,
    ok: { status: 202, description: "If the email belongs to someone, a code is on its way." },
  });

  op({
    method: "post",
    path: "/auth/password-resets",
    scope: "user",
    access: "open",
    operationId: "resetPassword",
    tag: "account",
    summary: "Sets a new password with the emailed code and signs in.",
    description:
      "Ends every other session of the person and their trust, on every device, their emergency code and their PINs in every salon. A password that is not accepted does not use up the code.",
    roles: [],
    unauthorized: ["invalid_code", "code_attempts_exceeded"],
    body: resetPasswordBodySchema,
    ok: { status: 201, description: "The token and the signed-in person.", schema: signedInSchema },
  });

  op({
    method: "post",
    path: "/auth/recovery-sessions",
    scope: "user",
    access: "open",
    operationId: "signInWithRecoveryCode",
    tag: "account",
    summary: "Signs in with the emergency code when the email cannot be reached.",
    description:
      "The code works once. Using it ends the person's other sessions and their PINs in every salon, and the app offers to change the email, set a password and make a new emergency code. It opens this person's access only. A wrong code and an email nobody uses get the same answer.",
    roles: [],
    unauthorized: ["invalid_recovery_code"],
    body: signInWithRecoveryCodeBodySchema,
    ok: { status: 201, description: "The token and the signed-in person.", schema: signedInSchema },
  });

  // ── The person's own security ───────────────────────────────────────────

  op({
    method: "get",
    path: "/me/security",
    scope: "user",
    personal: true,
    operationId: "getAccountSecurity",
    tag: "account",
    summary: "Shows how the signed-in person can sign in.",
    roles: everyone,
    ok: { description: "Which ways in the person has set up.", schema: accountSecuritySchema },
  });

  op({
    method: "post",
    path: "/me/identity-codes",
    scope: "user",
    keyless: true,
    personal: true,
    operationId: "requestIdentityCode",
    tag: "account",
    summary: "Emails the signed-in person a code that confirms it is them.",
    roles: everyone,
    limited: "The limits of `requestSignInCode` apply.",
    ok: { status: 202, description: "A code is on its way to the person's email." },
  });

  op({
    method: "post",
    path: "/me/identity",
    scope: "user",
    keyless: true,
    personal: true,
    operationId: "confirmIdentity",
    tag: "account",
    summary: "Confirms it is still the same person, with their password or a code.",
    description:
      "For the next 10 minutes this session may make the changes that answer `identity_required`. Signing in counts as confirming.",
    roles: everyone,
    forbidden: ["invalid_credentials", "invalid_code", "code_attempts_exceeded"],
    limited: "Ten wrong tries an hour for each person.",
    body: confirmIdentityBodySchema,
    ok: { description: "The person's security, with `identityConfirmedUntil`.", schema: accountSecuritySchema },
  });

  op({
    method: "put",
    path: "/me/password",
    scope: "user",
    keyless: true,
    personal: true,
    identity: true,
    operationId: "setPassword",
    tag: "account",
    summary: "Makes the person's first password, or changes it.",
    description:
      "Changing a password ends the person's sessions on every other device. Making the first one leaves them. Either way the emergency code stops working and `recoveryCodeCreatedAt` is null, so an app that offers both asks for the password first. The emailed code keeps working. Sending the password the person already has changes nothing.",
    roles: everyone,
    limited: "Ten times an hour for each person.",
    body: setPasswordBodySchema,
    ok: { description: "The person's security after the change.", schema: accountSecuritySchema },
  });

  op({
    method: "post",
    path: "/me/recovery-code",
    scope: "user",
    keyless: true,
    personal: true,
    identity: true,
    operationId: "createRecoveryCode",
    tag: "account",
    summary: "Makes an emergency code and shows it once.",
    description:
      "An earlier code stops working, and an email tells the person that a new one was made. If the answer is lost, the app makes another: nobody has seen the lost one.",
    roles: everyone,
    ok: { status: 201, description: "The code. It is not shown again.", schema: recoveryCodeCreatedSchema },
  });

  op({
    method: "post",
    path: "/me/email-codes",
    scope: "user",
    keyless: true,
    personal: true,
    identity: true,
    operationId: "requestEmailChange",
    tag: "account",
    summary: "Emails a code to the address the person wants to use from now on.",
    roles: everyone,
    limited: "The limits of `requestSignInCode` apply.",
    body: requestEmailChangeBodySchema,
    ok: { status: 202, description: "A code is on its way to the new address." },
  });

  op({
    method: "put",
    path: "/me/email",
    scope: "user",
    keyless: true,
    personal: true,
    identity: true,
    operationId: "changeEmail",
    tag: "account",
    summary: "Moves the account to a new email that the person proved is theirs.",
    description:
      "Every salon, role and record stays. The old address is told, and stops signing in. An address that already has an account is refused with `validation_failed` and the field code `taken`, which only someone who can read that address's email ever learns.",
    roles: everyone,
    forbidden: ["invalid_code", "code_attempts_exceeded"],
    body: changeEmailBodySchema,
    ok: { description: "The person with the new email.", schema: meSchema },
  });

  // ── The person's devices ────────────────────────────────────────────────

  op({
    method: "get",
    path: "/me/devices",
    scope: "user",
    personal: true,
    operationId: "listSignedInDevices",
    tag: "account",
    summary: "Lists where the person is signed in now.",
    description: "This device comes first, then the one used last.",
    roles: everyone,
    ok: { description: "Every live session of the person.", schema: signedInDeviceListSchema },
  });

  op({
    method: "put",
    path: "/me/devices/current/trust",
    scope: "user",
    keyless: true,
    personal: true,
    identity: true,
    operationId: "setDeviceTrust",
    tag: "account",
    summary: "Chooses whether this device stays signed in.",
    description: "Trust lasts 90 days at most and ends sooner after 30 days without use. A salon's shared device cannot be trusted.",
    roles: everyone,
    body: setTrustBodySchema,
    ok: { description: "This device after the change.", schema: signedInDeviceSchema },
  });

  op({
    method: "post",
    path: "/me/devices/sign-out-others",
    scope: "user",
    keyless: true,
    personal: true,
    operationId: "signOutOtherDevices",
    tag: "account",
    summary: "Ends the person's sessions everywhere but here.",
    description:
      "Includes staff sessions opened with this person's PIN. The other devices are refused on their next request, even one that was offline. This session carries on.",
    roles: everyone,
    ok: { description: "How many sessions ended.", schema: signedOutDevicesSchema },
  });

  op({
    method: "delete",
    path: "/me/devices/{deviceId}",
    scope: "user",
    keyless: true,
    personal: true,
    operationId: "signOutDevice",
    tag: "account",
    summary: "Ends one of the person's sessions.",
    description: "Ending one that has already ended changes nothing.",
    roles: everyone,
    params: ids("deviceId"),
    ok: { status: 204, description: "That device is signed out." },
  });

  // ── Leaving ─────────────────────────────────────────────────────────────

  op({
    method: "get",
    path: "/me/deletion",
    scope: "user",
    personal: true,
    operationId: "previewAccountDeletion",
    tag: "account",
    summary: "Shows what deleting the account means for each salon.",
    roles: everyone,
    ok: { description: "The person's salons and what has to be settled first.", schema: accountDeletionPreviewSchema },
  });

  op({
    method: "post",
    path: "/me/deletion",
    scope: "user",
    personal: true,
    identity: true,
    operationId: "deleteAccount",
    tag: "account",
    summary: "Deletes the person's account.",
    description:
      "The person's sign-in, email, password, codes, PINs and sessions are erased at once and they leave every salon. What they recorded there belongs to the salon and stays, under the name the salon wrote. Refused with `only_owner` while a salon has no other owner. Sending the same key again after the account is gone answers 204, though the token no longer works.",
    roles: everyone,
    conflicts: ["only_owner"],
    ok: { status: 204, description: "The account is gone." },
  });

  op({
    method: "post",
    path: "/me/memberships/{businessId}/leave",
    scope: "user",
    keyless: true,
    personal: true,
    identity: true,
    operationId: "leaveSalon",
    tag: "account",
    summary: "Leaves one salon and keeps the account.",
    description:
      "Refused with `only_owner` while the salon has no other owner. Appointments that name the person stay on the calendar and the salon is asked to reassign them. Leaving a salon already left changes nothing.",
    roles: everyone,
    params: ids("businessId"),
    conflicts: ["only_owner"],
    ok: { description: "The person, without that salon.", schema: meSchema },
  });

  op({
    method: "post",
    path: "/me/closed-salons/{businessId}/reopen",
    scope: "user",
    keyless: true,
    personal: true,
    identity: true,
    operationId: "reopenSalon",
    tag: "account",
    summary: "Opens a salon again that the person had closed.",
    description: "Possible until the salon's records are erased. Appointments cancelled by the closing stay cancelled.",
    roles: everyone,
    params: ids("businessId"),
    ok: { description: "The person, with the salon back among their memberships.", schema: meSchema },
  });

  op({
    method: "get",
    path: "/closure",
    personal: true,
    operationId: "previewSalonClosure",
    tag: "business",
    summary: "Shows what closing the salon would end.",
    roles: ownerOnly,
    ok: { description: "What is still open.", schema: salonClosurePreviewSchema },
  });

  op({
    method: "post",
    path: "/closure",
    operationId: "closeSalon",
    tag: "business",
    summary: "Closes the salon for everyone who works there.",
    description:
      "Everyone loses access at once and scheduled appointments are cancelled. Refused with `invalid_transition` while a pet is in the salon. The owner can open the salon again for 30 days. After that its clients, pets, photos, signatures and records are erased.",
    roles: ownerOnly,
    personal: true,
    identity: true,
    conflicts: ["invalid_transition"],
    body: closeSalonBodySchema,
    ok: { description: "When it closed and when its records are erased.", schema: salonClosedSchema },
  });

  // ── Shared devices and PINs ─────────────────────────────────────────────

  op({
    method: "get",
    path: "/shared-devices",
    personal: true,
    operationId: "listSharedDevices",
    tag: "team",
    summary: "Lists the devices staff share with a PIN.",
    roles: ownerOnly,
    ok: { description: "The salon's shared devices.", schema: sharedDeviceListSchema },
  });

  op({
    method: "post",
    path: "/shared-devices",
    keyless: true,
    personal: true,
    identity: true,
    operationId: "authorizeSharedDevice",
    tag: "team",
    summary: "Makes this device one that staff share with a PIN.",
    description:
      "Sending the same `id` again gives the device a new token and stops the earlier one, so a lost answer is safe to repeat. The device keeps working until an owner removes it or it goes 90 days without use.",
    roles: ownerOnly,
    body: authorizeSharedDeviceBodySchema,
    ok: { status: 201, description: "The device and its token.", schema: sharedDeviceAuthorizedSchema },
  });

  op({
    method: "delete",
    path: "/shared-devices/{sharedDeviceId}",
    keyless: true,
    personal: true,
    operationId: "removeSharedDevice",
    tag: "team",
    summary: "Stops a device from being shared.",
    description: "Ends every staff session on it at once.",
    roles: ownerOnly,
    params: ids("sharedDeviceId"),
    ok: { status: 204, description: "The device is no longer shared." },
  });

  op({
    method: "get",
    path: "/shared-device",
    scope: "user",
    access: "device",
    operationId: "getSharedDevice",
    tag: "account",
    summary: "Shows whose PIN can open this shared device.",
    description: "Names only. Nothing about clients, pets or the day is readable until someone enters their PIN.",
    roles: [],
    unauthorized: ["device_not_authorized"],
    ok: { description: "The salon and its active staff.", schema: sharedDeviceStaffSchema },
  });

  op({
    method: "post",
    path: "/shared-device/sessions",
    scope: "user",
    access: "device",
    operationId: "signInWithPin",
    tag: "account",
    summary: "Opens the salon as one person, with their PIN.",
    description:
      "The session works in this salon only, with this person's roles, and ends 12 hours after it began. Five wrong PINs in a row lock that person's PIN on this device for 15 minutes, answered with `rate_limited`. Opening one person's session ends the one before it on the same device.",
    roles: [],
    unauthorized: ["device_not_authorized", "invalid_pin"],
    body: signInWithPinBodySchema,
    ok: { status: 201, description: "The token and the person.", schema: signedInSchema },
  });

  op({
    method: "get",
    path: "/my-pin",
    operationId: "getMyPin",
    tag: "team",
    summary: "Shows whether the signed-in person has a PIN at this salon.",
    roles: everyone,
    ok: { description: "Whether there is one. Never the PIN.", schema: pinStateSchema },
  });

  op({
    method: "put",
    path: "/my-pin",
    keyless: true,
    personal: true,
    identity: true,
    operationId: "setMyPin",
    tag: "team",
    summary: "Sets the signed-in person's PIN at this salon.",
    description: "Ends staff sessions opened with an earlier PIN.",
    roles: everyone,
    body: setPinBodySchema,
    ok: { description: "The person has a PIN.", schema: pinStateSchema },
  });

  op({
    method: "delete",
    path: "/members/{memberId}/pin",
    keyless: true,
    personal: true,
    operationId: "removePin",
    tag: "team",
    summary: "Removes someone's PIN, so they have to make a new one.",
    description: "An owner removes anyone's, and each person their own. Ends the staff sessions opened with it.",
    roles: everyone,
    params: ids("memberId"),
    ok: { status: 204, description: "The PIN no longer opens anything." },
  });
}
