import {
  businessSchema,
  createLocationBodySchema,
  locationListSchema,
  locationSchema,
  replaceDropOffWindowsBodySchema,
  updateBusinessBodySchema,
  updateLocationBodySchema,
} from "../schemas";
import { type Api, everyone, ids, ownerOnly } from "./api";

export function registerBusinessPaths({ op }: Api): void {
  op({
    method: "get",
    path: "",
    operationId: "getBusiness",
    tag: "business",
    summary: "Shows the salon and its settings.",
    roles: everyone,
    ok: { description: "The salon.", schema: businessSchema },
  });

  op({
    method: "patch",
    path: "",
    operationId: "updateBusiness",
    tag: "business",
    summary: "Changes the salon's name or settings.",
    roles: ownerOnly,
    body: updateBusinessBodySchema,
    ok: { description: "The salon after the change.", schema: businessSchema },
  });

  op({
    method: "get",
    path: "/locations",
    operationId: "listLocations",
    tag: "business",
    summary: "Lists the salon's locations with their drop-off windows.",
    description: "Archived locations are included, each with its `archivedAt`.",
    roles: everyone,
    ok: { description: "Every location.", schema: locationListSchema },
  });

  op({
    method: "post",
    path: "/locations",
    operationId: "createLocation",
    tag: "business",
    summary: "Adds a location to the salon.",
    roles: ownerOnly,
    body: createLocationBodySchema,
    ok: { status: 201, description: "The new location.", schema: locationSchema },
  });

  op({
    method: "patch",
    path: "/locations/{locationId}",
    operationId: "updateLocation",
    tag: "business",
    summary: "Changes a location, or archives it and brings it back.",
    roles: ownerOnly,
    params: ids("locationId"),
    body: updateLocationBodySchema,
    ok: { description: "The location after the change.", schema: locationSchema },
  });

  op({
    method: "put",
    path: "/locations/{locationId}/drop-off-windows",
    operationId: "replaceDropOffWindows",
    tag: "business",
    summary: "Sets the drop-off windows a location offers.",
    description:
      "Takes the full list. Appointments already booked keep the times they were booked with.",
    roles: ownerOnly,
    params: ids("locationId"),
    body: replaceDropOffWindowsBodySchema,
    ok: { description: "The location with its new windows.", schema: locationSchema },
  });
}
