import { OpenAPIRegistry, OpenApiGeneratorV31 } from "@asteasolutions/zod-to-openapi";
import { registerAccountPaths } from "./paths/account";
import { createApi, tags } from "./paths/api";
import { registerBusinessPaths } from "./paths/business";
import { registerCatalogPaths } from "./paths/catalog";
import { registerClientPaths } from "./paths/clients";
import { registerDayPaths } from "./paths/day";
import { registerDocumentPaths } from "./paths/documents";
import {
  registerMessagePaths,
  registerPaymentPaths,
  registerReportPaths,
  registerSyncPaths,
} from "./paths/operations";
import { registerPetPaths } from "./paths/pets";
import { registerSchedulingPaths } from "./paths/scheduling";
import { registerTeamPaths } from "./paths/team";
import { healthSchema, problemSchema } from "./schemas";

const problemContent = { "application/problem+json": { schema: problemSchema } };

const description = `The only definition of the API. Generated from the backend's validation schemas; do not edit by hand.

Rules that hold for every operation:

- **Salon.** Everything except \`/health\` and \`/me\` sits under \`/api/v1/businesses/{businessId}\`. A caller who is not an active member of that salon gets 403 \`forbidden\`.
- **Sign-in.** Staff sign in with their email and a six-digit code sent to it; there are no passwords. Signing in returns two tokens. The session token keeps the person signed in on that device for 7 days, renewed with each use, and is sent only to the sign-in operations. The access token lasts 15 minutes and is sent as \`Authorization: Bearer\` on every operation except \`/health\` and the four sign-in operations. An access token says who the person is and nothing about what they may do: roles and membership are read from the database on every request, so removing someone from a salon takes effect at once.
- **Roles.** \`x-roles\` lists who may call an operation: \`owner\`, \`front_desk\`, \`groomer\`. Where a groomer is limited to their own assignments, the description says so; those are the appointments where they are the groomer or the bather.
- **Ids.** Ids are UUIDs created by the app, so every create carries its own \`id\`.
- **Safe retries.** Every change carries an \`Idempotency-Key\`, except the four sign-in operations. Sending the same key again returns the stored answer.
- **Pending requests.** A change is pending from the moment the app sends it until an answer arrives. The app shows it as processing and never as saved. No answer (a timeout or a lost connection) means the outcome is unknown, not failed: the app sends the same request again with the same key until an answer arrives, and the server applies it once.
- **Failed operations.** A 4xx answer is final for that request: the app shows the reason from \`code\` and does not send the same request again unchanged. 429, 500 and 503 are temporary: the app sends again with the same key, waiting longer each time and honoring \`Retry-After\` when it is present. A change is all or nothing; no operation leaves half of its work behind.
- **Concurrent edits.** An edited record returns its \`version\`, and an edit sends the version it read. An older version is refused with 409 \`version_conflict\`; the app reads the record again and shows both.
- **Concurrent steps.** The steps of a visit are guarded by the status rules. When two people take the same step at once, one succeeds and the other gets 409 \`invalid_transition\`, with the current status and who changed it in \`data\`. Bookings that arrive together are checked against capacity one at a time, so a place is never given twice.
- **Offline.** A device keeps the offline bundle for today and tomorrow. Without a connection staff can take the steps of a visit, add notes and photos and record payments; creating or moving a booking needs a connection. Each offline change keeps its key and the device time (\`occurredAt\`), and the app sends them oldest first when the connection returns. A change that is no longer a valid step is answered with \`invalid_transition\` and kept as a flagged change: never dropped, never forced. The app shows it as needing review, and an owner or front desk settles it through \`listFlaggedChanges\` and \`resolveChange\`.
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

  const api = createApi(registry);
  registerAccountPaths(api);
  registerBusinessPaths(api);
  registerTeamPaths(api);
  registerCatalogPaths(api);
  registerClientPaths(api);
  registerPetPaths(api);
  registerDocumentPaths(api);
  registerSchedulingPaths(api);
  registerDayPaths(api);
  registerPaymentPaths(api);
  registerMessagePaths(api);
  registerSyncPaths(api);
  registerReportPaths(api);

  return registry;
}

export function buildOpenApiDocument() {
  return new OpenApiGeneratorV31(buildRegistry().definitions).generateDocument({
    openapi: "3.1.0",
    info: {
      title: "VELANI Grooming API",
      version: "1.0.0",
      description,
    },
    servers: [{ url: "/" }],
    tags,
  });
}
