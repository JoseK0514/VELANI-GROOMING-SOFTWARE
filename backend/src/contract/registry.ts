import { OpenAPIRegistry, OpenApiGeneratorV31 } from "@asteasolutions/zod-to-openapi";
import { healthSchema, problemSchema } from "./schemas";

const problemContent = { "application/problem+json": { schema: problemSchema } };

function buildRegistry(): OpenAPIRegistry {
  const registry = new OpenAPIRegistry();

  registry.registerPath({
    method: "get",
    path: "/api/v1/health",
    operationId: "getHealth",
    summary: "Reports whether the API and its database are reachable.",
    tags: ["system"],
    responses: {
      200: {
        description: "The API and the database answer.",
        content: { "application/json": { schema: healthSchema } },
      },
      503: { description: "The database does not answer.", content: problemContent },
    },
  });

  return registry;
}

export function buildOpenApiDocument() {
  return new OpenApiGeneratorV31(buildRegistry().definitions).generateDocument({
    openapi: "3.1.0",
    info: {
      title: "VELANI Grooming API",
      version: "1.0.0",
      description:
        "The only definition of the API. Generated from the backend's validation schemas; do not edit by hand.",
    },
    servers: [{ url: "/" }],
  });
}
