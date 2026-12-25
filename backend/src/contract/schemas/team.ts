import {
  calendarDaySchema,
  emailSchema,
  idSchema,
  instantSchema,
  listOf,
  membershipStatusSchema,
  nameSchema,
  shortTextSchema,
  timeOfDaySchema,
  versionSchema,
  z,
} from "./common";

const maxPetsPerDaySchema = z.int().min(1).max(1000).openapi({
  description: "How many pets this groomer takes in one day. Null means no limit.",
});
const maxPetsAtOnceSchema = z.int().min(1).max(1000).openapi({
  description: "How many pets this groomer has in care at once. Null means no limit.",
});
const commissionBpsSchema = z.int().min(0).max(10000).openapi({
  description: "Commission in hundredths of a percent: 4000 is 40%.",
});

/** A weekly working shift. */
export const shiftSchema = z
  .object({
    id: idSchema,
    locationId: idSchema,
    weekday: z.int().min(0).max(6).openapi({ description: "0 is Sunday, 6 is Saturday." }),
    startsAt: timeOfDaySchema,
    endsAt: timeOfDaySchema,
  })
  .openapi("Shift");

/** What every member of the salon may know about a coworker. */
export const memberSummarySchema = z
  .object({
    id: idSchema,
    name: z.string(),
    status: membershipStatusSchema,
    isOwner: z.boolean(),
    isFrontDesk: z.boolean(),
    isGroomer: z.boolean(),
  })
  .openapi("MemberSummary");

export const memberSchema = memberSummarySchema
  .extend({
    email: emailSchema,
    maxPetsPerDay: maxPetsPerDaySchema.nullable(),
    maxPetsAtOnce: maxPetsAtOnceSchema.nullable(),
    commissionBps: commissionBpsSchema.nullable(),
    invitationSentAt: instantSchema.nullable().openapi({
      description: "When the invitation was last emailed with `sendInvitation`. Null when no email has gone out.",
    }),
    acceptedAt: instantSchema.nullable(),
    removedAt: instantSchema.nullable(),
    version: versionSchema,
    shifts: z.array(shiftSchema),
    serviceIds: z.array(idSchema).openapi({ description: "The services this person performs." }),
  })
  .openapi("Member");

export const memberListSchema = listOf(
  "MemberList",
  z.union([memberSchema, memberSummarySchema]),
);

const roleFlags = {
  isOwner: z.boolean(),
  isFrontDesk: z.boolean(),
  isGroomer: z.boolean(),
};

export const inviteMemberBodySchema = z
  .object({
    id: idSchema,
    email: emailSchema,
    name: nameSchema,
    ...roleFlags,
    maxPetsPerDay: maxPetsPerDaySchema.optional(),
    maxPetsAtOnce: maxPetsAtOnceSchema.optional(),
    commissionBps: commissionBpsSchema.optional(),
  })
  .openapi("InviteMemberBody", {
    description:
      "At least one role must be true. With none, `validation_failed` names `roles` with the code `required`.",
  });

export const updateMemberBodySchema = z
  .object({
    version: versionSchema,
    name: nameSchema.optional(),
    isOwner: z.boolean().optional(),
    isFrontDesk: z.boolean().optional(),
    isGroomer: z.boolean().optional(),
    maxPetsPerDay: maxPetsPerDaySchema.nullable().optional(),
    maxPetsAtOnce: maxPetsAtOnceSchema.nullable().optional(),
    commissionBps: commissionBpsSchema.nullable().optional(),
  })
  .openapi("UpdateMemberBody", {
    description:
      "The member must keep at least one role. With none, `validation_failed` names `roles` with the code `required`.",
  });

export const replaceMemberShiftsBodySchema = z
  .object({
    version: versionSchema,
    shifts: z.array(shiftSchema).openapi({
      description: "The full week. A shift that is not sent is removed.",
    }),
  })
  .openapi("ReplaceMemberShiftsBody");

export const replaceMemberServicesBodySchema = z
  .object({
    version: versionSchema,
    serviceIds: z.array(idSchema).openapi({
      description: "The full list of services this person performs.",
    }),
  })
  .openapi("ReplaceMemberServicesBody");

/** Whole days a staff member is away. */
export const timeOffSchema = z
  .object({
    id: idSchema,
    memberId: idSchema,
    firstDay: calendarDaySchema,
    lastDay: calendarDaySchema,
    note: z.string().nullable(),
    createdAt: instantSchema,
  })
  .openapi("TimeOff");

export const timeOffListSchema = listOf("TimeOffList", timeOffSchema);

export const listTimeOffQuerySchema = z.object({
  from: calendarDaySchema,
  to: calendarDaySchema,
  memberId: idSchema.optional(),
});

export const createTimeOffBodySchema = z
  .object({
    id: idSchema,
    memberId: idSchema,
    firstDay: calendarDaySchema,
    lastDay: calendarDaySchema,
    note: shortTextSchema.optional(),
  })
  .openapi("CreateTimeOffBody");
