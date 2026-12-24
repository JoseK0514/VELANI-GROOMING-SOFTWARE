import { extendZodWithOpenApi } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";

extendZodWithOpenApi(z);

export const problemCodeSchema = z
  .enum(["service_unavailable", "internal_error"])
  .openapi("ProblemCode", {
    description: "Stable error code. Apps map it to their own localized message.",
  });
export type ProblemCode = z.infer<typeof problemCodeSchema>;

export const problemSchema = z
  .object({
    code: problemCodeSchema,
    status: z.int().openapi({ description: "The HTTP status of this response." }),
    detail: z
      .string()
      .optional()
      .openapi({ description: "Developer detail. Never shown to users." }),
  })
  .openapi("Problem");
export type Problem = z.infer<typeof problemSchema>;

export const healthSchema = z
  .object({
    status: z.literal("ok"),
  })
  .openapi("Health");
export type Health = z.infer<typeof healthSchema>;
