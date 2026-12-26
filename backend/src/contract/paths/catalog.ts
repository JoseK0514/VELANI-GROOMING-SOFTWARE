import {
  agreementListSchema,
  agreementSchema,
  agreementVersionInputSchema,
  createAgreementBodySchema,
  createServiceBodySchema,
  createSurchargeBodySchema,
  includeRetiredQuerySchema,
  serviceListSchema,
  serviceSchema,
  surchargeListSchema,
  surchargeSchema,
  updateAgreementBodySchema,
  updateServiceBodySchema,
  updateSurchargeBodySchema,
} from "../schemas";
import { type Api, everyone, ids, ownerOnly } from "./api";

export function registerCatalogPaths({ op }: Api): void {
  op({
    method: "get",
    path: "/services",
    operationId: "listServices",
    tag: "catalog",
    summary: "Lists the services the salon offers, with the price for each pet size.",
    roles: everyone,
    query: includeRetiredQuerySchema,
    ok: { description: "The services, in the salon's order.", schema: serviceListSchema },
  });

  op({
    method: "post",
    path: "/services",
    personal: true,
    operationId: "createService",
    tag: "catalog",
    summary: "Adds a service to the salon's catalog.",
    roles: ownerOnly,
    body: createServiceBodySchema,
    ok: { status: 201, description: "The new service.", schema: serviceSchema },
  });

  op({
    method: "patch",
    path: "/services/{serviceId}",
    personal: true,
    operationId: "updateService",
    tag: "catalog",
    summary: "Changes a service or its prices, or retires it and brings it back.",
    description:
      "Appointments already booked keep the name, time and price they were quoted. A retired service cannot be booked and stays in history.",
    roles: ownerOnly,
    params: ids("serviceId"),
    body: updateServiceBodySchema,
    ok: { description: "The service after the change.", schema: serviceSchema },
  });

  op({
    method: "get",
    path: "/surcharges",
    operationId: "listSurcharges",
    tag: "catalog",
    summary: "Lists the extra charges the salon defines, such as matting.",
    roles: everyone,
    query: includeRetiredQuerySchema,
    ok: { description: "The surcharges.", schema: surchargeListSchema },
  });

  op({
    method: "post",
    path: "/surcharges",
    personal: true,
    operationId: "createSurcharge",
    tag: "catalog",
    summary: "Adds an extra charge to the salon's catalog.",
    roles: ownerOnly,
    body: createSurchargeBodySchema,
    ok: { status: 201, description: "The new surcharge.", schema: surchargeSchema },
  });

  op({
    method: "patch",
    path: "/surcharges/{surchargeId}",
    personal: true,
    operationId: "updateSurcharge",
    tag: "catalog",
    summary: "Changes an extra charge, or retires it and brings it back.",
    description: "Prices already accepted by a customer are not changed.",
    roles: ownerOnly,
    params: ids("surchargeId"),
    body: updateSurchargeBodySchema,
    ok: { description: "The surcharge after the change.", schema: surchargeSchema },
  });

  op({
    method: "get",
    path: "/agreements",
    operationId: "listAgreements",
    tag: "catalog",
    summary: "Lists the agreements customers sign, each with its current text.",
    description:
      "Retired agreements are included, each with its `retiredAt`. The texts are read when needed and are never kept on a device.",
    roles: everyone,
    ok: { description: "Every agreement.", schema: agreementListSchema },
  });

  op({
    method: "post",
    path: "/agreements",
    personal: true,
    operationId: "createAgreement",
    tag: "catalog",
    summary: "Adds an agreement with its first text in both languages.",
    roles: ownerOnly,
    body: createAgreementBodySchema,
    ok: { status: 201, description: "The new agreement.", schema: agreementSchema },
  });

  op({
    method: "patch",
    path: "/agreements/{agreementId}",
    personal: true,
    operationId: "updateAgreement",
    tag: "catalog",
    summary: "Renames an agreement, sets whether it is required, or retires it.",
    description: "The text is not changed here. A new text is published as a new version.",
    roles: ownerOnly,
    params: ids("agreementId"),
    body: updateAgreementBodySchema,
    ok: { description: "The agreement after the change.", schema: agreementSchema },
  });

  op({
    method: "post",
    path: "/agreements/{agreementId}/versions",
    personal: true,
    operationId: "publishAgreementVersion",
    tag: "catalog",
    summary: "Publishes a new text for an agreement.",
    description:
      "The new text gets the next version number and is the one shown from now on. Copies already signed keep the version they were signed with.",
    roles: ownerOnly,
    params: ids("agreementId"),
    body: agreementVersionInputSchema,
    ok: {
      status: 201,
      description: "The agreement with its new current version.",
      schema: agreementSchema,
    },
  });
}
