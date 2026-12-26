import { OpenAPIRegistry, OpenApiGeneratorV31 } from "@asteasolutions/zod-to-openapi";
import { registerAllPaths } from "./paths/all";
import { createApi, tags } from "./paths/api";
import { healthSchema, problemSchema } from "./schemas";

const problemContent = { "application/problem+json": { schema: problemSchema } };

const description = `The only definition of the API. Generated from the backend's validation schemas; do not edit by hand.

Rules that hold for every operation:

- **Salon.** Everything about a salon sits under \`/api/v1/businesses/{businessId}\`. A caller who is not an active member of that salon gets 403 \`forbidden\`.
- **Sign-in.** A person signs in with their email and a password, with their email and an eight-digit code sent to it, or with the emergency code they saved. All three open the same account. Signing in returns one token, which the app keeps in the Keychain and sends as \`Authorization: Bearer\`. It lasts 12 hours after its last use, or up to 90 days on a device the person chose to stay signed in on. It says who the person is and nothing about what they may do: roles and membership are read from the database on every request, so removing someone from a salon takes effect at once.
- **Confirming it is you.** Changes to the account itself answer 403 \`identity_required\` unless the person signed in or called \`confirmIdentity\` in the last 10 minutes. The app asks for the password or an emailed code and sends the change again.
- **Shared devices.** An owner can make a device one that staff share. It holds a device token that shows the names of the staff, and each person opens the salon with their own PIN. That staff session works in that salon only, with that person's roles, and answers \`personal_sign_in_required\` to anything about the account.
- **Roles.** \`x-roles\` lists who may call an operation: \`owner\`, \`front_desk\`, \`groomer\`. Where a groomer is limited to their own assignments, the description says so; those are the appointments where they are the groomer or the bather.
- **Ids.** Ids are UUIDs created by the app, so every create carries its own \`id\`. Capital and small letters name the same id, and answers always use small letters.
- **Safe retries.** Every change carries an \`Idempotency-Key\`, except the ones that say so by not listing it, which are harmless to repeat. Sending the same key again returns the stored answer.
- **Pending requests.** A change is pending from the moment the app sends it until an answer arrives. The app shows it as processing and never as saved. No answer (a timeout or a lost connection) means the outcome is unknown, not failed: the app sends the same request again with the same key until an answer arrives, and the server applies it once.
- **Failed operations.** A 4xx answer is final for that request: the app shows the reason from \`code\` and does not send the same request again unchanged. 429, 500 and 503 are temporary: the app sends again with the same key, waiting longer each time and honoring \`Retry-After\` when it is present. A change is all or nothing; no operation leaves half of its work behind.
- **Concurrent edits.** An edited record returns its \`version\`, and an edit sends the version it read. An older version is refused with 409 \`version_conflict\`; the app reads the record again and shows both.
- **Concurrent steps.** The steps of a visit are guarded by the status rules. When two people take the same step at once, one succeeds and the other gets 409 \`invalid_transition\`, with the current status and who changed it in \`data\`. Bookings that arrive together are checked against capacity one at a time, so a place is never given twice.
- **Offline.** A device keeps the offline bundle for today and tomorrow. Without a connection staff can take the steps of a visit, add notes and photos and record payments; creating or moving a booking needs a connection. Each offline change keeps its key and the device time (\`occurredAt\`), and the app sends them oldest first when the connection returns. A step the visit has already passed is answered with \`invalid_transition\` and nothing more, because the work was done. Any other step that is no longer valid is answered the same way and kept as a flagged change: never dropped, never forced. \`data.flagged\` on the refusal says which happened. The app shows a flagged change as needing review, and an owner or front desk settles it through \`listFlaggedChanges\` and \`resolveChange\`. Sending a flagged change again with its key returns the same refusal.
- **Money and time.** Money is whole cents. Moments are ISO 8601 in UTC, days are YYYY-MM-DD and times of day are HH:MM at the location.
- **Lists.** A list that can grow returns \`items\` and \`nextCursor\`, and takes \`cursor\` and \`limit\` (1 to 100, 50 when left out).
- **Two languages.** Names the salon enters come as \`nameEn\` and \`nameEs\`. Free text carries the \`language\` it was written in and, when read, its automatic \`translation\`.
- **Files.** Files are never addressed by where they are stored. They are sent through an upload and read through short-lived addresses. One file is at most 20 MB: a JPEG, PNG or HEIC image, or a PDF for documents.
- **Text.** Text is trimmed and never empty. A name holds up to 120 characters, a short note 500, a long note 4,000 and an agreement 20,000. Longer text is refused with 422 \`validation_failed\`.
- **Errors.** Every error is a \`Problem\` sent as \`application/problem+json\`. Besides the answers listed on each operation, any operation can answer 429 \`rate_limited\`, 500 \`internal_error\` or 503 \`service_unavailable\`. A salon whose subscription is suspended can still read everything, and its changes are refused with 403 \`subscription_suspended\`.`;

function buildRegistry(): OpenAPIRegistry {
  const registry = new OpenAPIRegistry();

  registry.registerPath({
    method: "get",
    path: "/api/v1/health",
    operationId: "getHealth",
    summary: "Reports whether the API and its database are reachable.",
    tags: ["system"],
    security: [],
    responses: {
      200: {
        description: "The API and the database answer.",
        content: { "application/json": { schema: healthSchema } },
      },
      503: { description: "The database does not answer.", content: problemContent },
    },
  });

  registerAllPaths(createApi(registry));

  return registry;
}

export function buildOpenApiDocument() {
  return new OpenApiGeneratorV31(buildRegistry().definitions).generateDocument({
    openapi: "3.1.0",
    info: {
      title: "PomBop API",
      version: "1.0.0",
      description,
    },
    servers: [{ url: "/" }],
    tags,
  });
}
