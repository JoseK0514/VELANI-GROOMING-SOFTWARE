import { idSchema, instantSchema, z } from "./common";

/** The device a session lives on, as its own app describes it. */
export const deviceSchema = z
  .object({
    kind: z.enum(["iphone", "ipad", "browser"]).openapi("DeviceKind"),
    name: z.string().trim().min(1).max(80).openapi({
      description: "What the person would recognize, such as `iPhone 17` or `Chrome on Windows`. Never a serial number.",
    }),
  })
  .openapi("Device");
export type Device = z.infer<typeof deviceSchema>;

/** The session a request was made with. */
export const currentSessionSchema = z
  .object({
    id: idSchema,
    kind: z.enum(["personal", "staff"]).openapi("SessionKind", {
      description:
        "`personal`: the person signed in themselves. `staff`: opened with a PIN on a salon's shared device. A staff session works inside that one salon and cannot reach the person's account.",
    }),
    businessId: idSchema.nullable().openapi({ description: "The only salon a staff session works in. Null on a personal one." }),
    trustedUntil: instantSchema.nullable(),
  })
  .openapi("CurrentSession");
export type CurrentSession = z.infer<typeof currentSessionSchema>;
