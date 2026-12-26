import {
  businessStatusSchema,
  idSchema,
  instantSchema,
  languageSchema,
  listOf,
  nameSchema,
  phoneSchema,
  shortTextSchema,
  timeOfDaySchema,
  versionSchema,
  z,
} from "./common";

const noShowLimitSchema = z.int().min(1).max(1000).openapi({
  description: "Past this many no-shows a household needs a deposit or manual approval.",
});

export const businessSchema = z
  .object({
    id: idSchema,
    name: z.string(),
    status: businessStatusSchema,
    /** Used for a customer whose own language is not known yet. */
    language: languageSchema,
    offersDropOffWindows: z.boolean(),
    offersExactTimes: z.boolean(),
    largeDogsCountDouble: z.boolean().openapi({
      description: "Large and extra-large dogs take two places against the limits.",
    }),
    commissionAfterDiscounts: z.boolean(),
    tipsGoToGroomer: z.boolean().openapi({
      description: "Stored and not used: every tip goes to the groomer of the pet. The apps do not show it.",
    }),
    requiresVaccinationRecord: z.boolean(),
    noShowLimit: noShowLimitSchema.nullable(),
    version: versionSchema,
  })
  .openapi("Business");
export type Business = z.infer<typeof businessSchema>;

export const updateBusinessBodySchema = z
  .object({
    version: versionSchema,
    name: nameSchema.optional(),
    language: languageSchema.optional(),
    offersDropOffWindows: z.boolean().optional(),
    offersExactTimes: z.boolean().optional(),
    largeDogsCountDouble: z.boolean().optional(),
    commissionAfterDiscounts: z.boolean().optional(),
    tipsGoToGroomer: z.boolean().optional(),
    requiresVaccinationRecord: z.boolean().optional(),
    noShowLimit: noShowLimitSchema.nullable().optional(),
  })
  .openapi("UpdateBusinessBody", {
    description: "The salon must keep at least one of drop-off windows and exact times.",
  });

/** A drop-off window the salon offers, such as 08:00 to 09:30. */
export const dropOffWindowSchema = z
  .object({
    id: idSchema,
    opensAt: timeOfDaySchema,
    closesAt: timeOfDaySchema,
  })
  .openapi("DropOffWindow");

/** The hours a location is open on one day of the week. */
export const locationHoursSchema = z
  .object({
    weekday: z.int().min(0).max(6).openapi({ description: "0 is Sunday, 6 is Saturday." }),
    opensAt: timeOfDaySchema,
    closesAt: timeOfDaySchema,
  })
  .openapi("LocationHours");

/**
 * A region and a place in it, under any name it ever had. Indianapolis is
 * America/Indianapolis to one version of the system and
 * America/Indiana/Indianapolis to the next, and devices send both. An offset
 * such as +05:00 or Etc/GMT+5 means different things to different systems.
 */
function isRegion(name: string): boolean {
  if (!/^[A-Z][A-Za-z]+(\/[A-Z][A-Za-z_-]*){1,2}$/.test(name) || name.startsWith("Etc/")) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: name });
    return true;
  } catch {
    return false;
  }
}
const timeZoneSchema = z
  .string()
  .min(1)
  .max(64)
  .refine(isRegion)
  .openapi({
    description:
      "IANA name of a region, such as America/Puerto_Rico. Offsets, abbreviations and names that are not a time zone are refused.",
  });
const holdingPlacesSchema = z.int().min(1).max(1000).openapi({
  description: "How many pets the location can hold at once.",
});

export const locationSchema = z
  .object({
    id: idSchema,
    name: z.string(),
    timeZone: timeZoneSchema,
    holdingPlaces: holdingPlacesSchema,
    address: z.string().nullable(),
    phone: z.string().nullable(),
    archivedAt: instantSchema.nullable(),
    version: versionSchema,
    dropOffWindows: z.array(dropOffWindowSchema),
    hours: z.array(locationHoursSchema).openapi({
      description:
        "Opening hours in the location's time zone, at most one entry for each weekday. A weekday that is missing is a day the location is closed. Empty until the salon sets its hours.",
    }),
  })
  .openapi("Location");

export const locationListSchema = listOf("LocationList", locationSchema);

export const createLocationBodySchema = z
  .object({
    id: idSchema,
    name: nameSchema,
    timeZone: timeZoneSchema,
    holdingPlaces: holdingPlacesSchema,
    address: shortTextSchema.optional(),
    phone: phoneSchema.optional(),
  })
  .openapi("CreateLocationBody");

export const updateLocationBodySchema = z
  .object({
    version: versionSchema,
    name: nameSchema.optional(),
    timeZone: timeZoneSchema.optional(),
    holdingPlaces: holdingPlacesSchema.optional(),
    address: shortTextSchema.nullable().optional(),
    phone: phoneSchema.nullable().optional(),
    archived: z.boolean().optional(),
  })
  .openapi("UpdateLocationBody");

export const replaceDropOffWindowsBodySchema = z
  .object({
    version: versionSchema,
    windows: z.array(dropOffWindowSchema).openapi({
      description: "The full list. A window that is not sent is removed.",
    }),
  })
  .openapi("ReplaceDropOffWindowsBody");

export const replaceLocationHoursBodySchema = z
  .object({
    version: versionSchema,
    hours: z.array(locationHoursSchema).max(7).openapi({
      description:
        "The full week. A weekday that is not sent becomes a closed day. Two entries for the same weekday are refused.",
    }),
  })
  .openapi("ReplaceLocationHoursBody");
