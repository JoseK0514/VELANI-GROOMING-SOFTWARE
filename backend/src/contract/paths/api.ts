import type { OpenAPIRegistry } from "@asteasolutions/zod-to-openapi";
import {
  capacityFullDataSchema,
  memberHasAppointmentsDataSchema,
  idSchema,
  type ProblemCode,
  problemSchema,
  statusConflictDataSchema,
  z,
} from "../schemas";

export type Role = "owner" | "front_desk" | "groomer";
export const everyone: Role[] = ["owner", "front_desk", "groomer"];
export const office: Role[] = ["owner", "front_desk"];
export const ownerOnly: Role[] = ["owner"];

export type Tag =
  | "system"
  | "account"
  | "business"
  | "team"
  | "catalog"
  | "clients"
  | "pets"
  | "documents"
  | "scheduling"
  | "day"
  | "payments"
  | "messages"
  | "sync"
  | "reports";

export const tags: { name: Tag; description: string }[] = [
  { name: "system", description: "Whether the API is up." },
  { name: "account", description: "The person who is signed in." },
  { name: "business", description: "The salon, its settings and its locations." },
  { name: "team", description: "Staff, their roles, limits, shifts and days off." },
  { name: "catalog", description: "Services, prices, surcharges and agreements." },
  { name: "clients", description: "Households, their contacts, consents and signatures." },
  { name: "pets", description: "Pets, alerts, notes, photos and the groom card." },
  { name: "documents", description: "File uploads and pet documents such as vaccination records." },
  { name: "scheduling", description: "Availability, the calendar and booking." },
  { name: "day", description: "The steps of a visit, from drop-off to pickup." },
  { name: "payments", description: "Money recorded against an appointment." },
  { name: "messages", description: "Messages sent to customers and what happened to them." },
  { name: "sync", description: "Working without a connection." },
  { name: "reports", description: "Commission and the record of who changed what." },
];

const base = "/api/v1";
const problemContent = { "application/problem+json": { schema: problemSchema } };
const jsonContent = (schema: z.ZodType) => ({ "application/json": { schema } });
const codes = (list: ProblemCode[]) =>
  `${list.length === 1 ? "Code" : "Codes"}: ${list.map((code) => `\`${code}\``).join(", ")}`;

/** The conflicts a booking can run into, shared by creating and moving one. */
export const bookingConflicts: ProblemCode[] = [
  "capacity_full",
  "pet_overlap",
  "pet_not_bookable",
  "service_retired",
  "staff_cannot_perform_service",
  "outside_shift",
  "booking_mode_not_offered",
  "deposit_required",
];

/** A record of path ids, each a UUID. */
export const ids = <K extends string>(...names: K[]) =>
  Object.fromEntries(names.map((name) => [name, idSchema])) as Record<K, typeof idSchema>;

export interface Operation {
  method: "get" | "post" | "put" | "patch" | "delete";
  /** Below `/api/v1/businesses/{businessId}`, or below `/api/v1` with `scope: "user"`. */
  path: string;
  scope?: "business" | "user";
  operationId: string;
  tag: Tag;
  summary: string;
  description?: string;
  roles: Role[];
  /**
   * `open`: called before anyone is signed in, so it takes no token, no roles
   * and no idempotency key. Only the operations that sign a person in.
   * `device`: called from a salon's shared device, which shows its own token.
   */
  access?: "open" | "device";
  /** Refused in a staff session, which a PIN opened on a shared device. */
  personal?: boolean;
  /** Refused until the person has confirmed it is them in the last 10 minutes. */
  identity?: boolean;
  /** A change that needs no idempotency key because repeating it is harmless. */
  keyless?: boolean;
  /** The limit on how often it may be called, for an operation that answers 429. */
  limited?: string;
  /** Reasons for a 401 on an open operation. */
  unauthorized?: ProblemCode[];
  /** Path fields besides the business. */
  params?: Record<string, z.ZodType>;
  query?: z.ZodObject;
  body?: z.ZodType;
  ok: { status?: 200 | 201 | 202 | 204; description: string; schema?: z.ZodType };
  /** Reasons for a 403 beyond the ones every operation has. */
  forbidden?: ProblemCode[];
  /** Reasons for a 409 beyond the ones every change has. */
  conflicts?: ProblemCode[];
}

export interface Api {
  registry: OpenAPIRegistry;
  op(operation: Operation): void;
}

/**
 * Registers what every operation shares, and returns `op`, which fills in the
 * session token, the roles, the idempotency key and the error answers so that
 * no path has to repeat them.
 */
export function createApi(registry: OpenAPIRegistry): Api {
  registry.registerComponent("securitySchemes", "sessionToken", {
    type: "http",
    scheme: "bearer",
    description:
"The token of the signed-in person, sent as `Authorization: Bearer`. It comes from any of the operations that sign a person in.",
  });

  const businessIdParam = registry.registerComponent("parameters", "BusinessId", {
    name: "businessId",
    in: "path",
    required: true,
    description: "The salon. The caller must be an active member of it.",
    schema: { type: "string", format: "uuid" },
  });

  registry.registerComponent("securitySchemes", "sharedDevice", {
    type: "apiKey",
    in: "header",
    name: "X-PomBop-Device",
    description: "The token of a salon's shared device, from `authorizeSharedDevice`.",
  });

  const idempotencyKeyParam = registry.registerComponent("parameters", "IdempotencyKey", {
    name: "Idempotency-Key",
    in: "header",
    required: true,
    description:
      "A new UUID for each change the app makes. Sending the same key again returns the stored answer instead of repeating the change, so a retry is always safe. The same key with a different request is refused with `idempotency_key_reused`.",
    schema: { type: "string", format: "uuid" },
  });

  registry.register("CapacityFullData", capacityFullDataSchema);
  registry.register("MemberHasAppointmentsData", memberHasAppointmentsDataSchema);
  registry.register("StatusConflictData", statusConflictDataSchema);

  function op(operation: Operation): void {
    const inBusiness = operation.scope !== "user";
    const device = operation.access === "device";
    const open = operation.access === "open" || device;
    const changes = operation.method !== "get" && !open && !operation.keyless;
    const versioned =
      operation.body instanceof z.ZodObject && "version" in operation.body.shape;
    const hasInput = Boolean(operation.params ?? operation.query ?? operation.body);

    const forbidden: ProblemCode[] = [
      ...(inBusiness ? (["forbidden", "salon_closed"] satisfies ProblemCode[]) : []),
      ...(inBusiness && changes ? (["subscription_suspended"] satisfies ProblemCode[]) : []),
      ...(operation.personal ? (["personal_sign_in_required"] satisfies ProblemCode[]) : []),
      ...(operation.identity ? (["identity_required"] satisfies ProblemCode[]) : []),
      ...(operation.forbidden ?? []),
    ];
    const conflicts: ProblemCode[] = [
      ...(operation.conflicts ?? []),
      ...(versioned ? (["version_conflict"] satisfies ProblemCode[]) : []),
      "idempotency_key_reused",
    ];

    const errors: Record<number, { description: string; content: typeof problemContent }> = {
      401: {
        description: open
          ? `Nobody is signed in. ${codes(operation.unauthorized ?? ["unauthorized"])}.`
          : "There is no valid token. Code: `unauthorized`.",
        content: problemContent,
      },
    };
    if (open && !operation.unauthorized) delete errors[401];
    if (open) {
      errors[429] = {
        description:
          "Too many requests for this email or from this device. Code: `rate_limited`. `Retry-After` says how long to wait.",
        content: problemContent,
      };
    }
    if (operation.limited) {
      errors[429] = {
        description: `Too many requests. Code: \`rate_limited\`. \`Retry-After\` says how long to wait. ${operation.limited}`,
        content: problemContent,
      };
    }
    if (forbidden.length > 0) {
      errors[403] = {
        description: `The caller may not do this. ${codes(forbidden)}.`,
        content: problemContent,
      };
    }
    if (operation.params) {
      errors[404] = {
        description: "A record named in the path does not exist in this salon. Code: `not_found`.",
        content: problemContent,
      };
    }
    if (changes) {
      errors[409] = {
        description:
          `The change cannot be applied as sent. ${codes(conflicts)}.` +
          (conflicts.includes("capacity_full")
            ? " With `capacity_full`, `data` has the shape of `#/components/schemas/CapacityFullData`: the limit that is full and nearby times that still have room."
            : "") +
          (conflicts.includes("invalid_transition")
            ? " With `invalid_transition` or `correction_not_allowed`, `data` has the shape of `#/components/schemas/StatusConflictData`: the status the appointment has now, who changed it last and when."
            : "") +
          (conflicts.includes("member_has_appointments")
            ? " With `member_has_appointments`, `data` has the shape of `#/components/schemas/MemberHasAppointmentsData`: how many open appointments still name the person and the day of the earliest."
            : ""),
        content: problemContent,
      };
    } else if (operation.conflicts) {
      errors[409] = {
        description: `The question cannot be answered as asked. ${codes(operation.conflicts)}.`,
        content: problemContent,
      };
    }
    if (hasInput) {
      errors[422] = {
        description:
          "The request is not valid. Code: `validation_failed`, with one entry in `fields` for each field at fault.",
        content: problemContent,
      };
    }

    const shared = [
      ...(inBusiness ? [businessIdParam.ref] : []),
      ...(changes ? [idempotencyKeyParam.ref] : []),
    ];
    const status = operation.ok.status ?? 200;
    registry.registerPath({
      method: operation.method,
      path: `${base}${inBusiness ? "/businesses/{businessId}" : ""}${operation.path}`,
      operationId: operation.operationId,
      summary: operation.summary,
      ...(operation.description ? { description: operation.description } : {}),
      tags: [operation.tag],
      ...(open ? { security: device ? [{ sharedDevice: [] }] : [] } : { security: [{ sessionToken: [] }], "x-roles": operation.roles }),
      ...(shared.length > 0 ? { parameters: shared } : {}),
      request: {
        ...(operation.params ? { params: z.object(operation.params) } : {}),
        ...(operation.query ? { query: operation.query } : {}),
        ...(operation.body
          ? { body: { required: true, content: jsonContent(operation.body) } }
          : {}),
      },
      responses: {
        [status]: {
          description: operation.ok.description,
          ...(operation.ok.schema ? { content: jsonContent(operation.ok.schema) } : {}),
        },
        ...errors,
      },
    });
  }

  return { registry, op };
}
