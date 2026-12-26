import {
  businessSchema,
  createLocationBodySchema,
  locationListSchema,
  locationSchema,
  replaceDropOffWindowsBodySchema,
  replaceLocationHoursBodySchema,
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
    personal: true,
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
    personal: true,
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
    personal: true,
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
    personal: true,
    operationId: "replaceDropOffWindows",
    tag: "business",
    summary: "Sets the drop-off windows a location offers.",
    description:
      "Takes the full list. Each window has to fit inside the hours of at least one weekday: otherwise `validation_failed` names the window, such as `windows.1`, with the code `outside_hours`. A window that fits some days and not others is offered on the days it fits. Appointments already booked keep the times they were booked with.",
    roles: ownerOnly,
    params: ids("locationId"),
    body: replaceDropOffWindowsBodySchema,
    ok: { description: "The location with its new windows.", schema: locationSchema },
  });

  op({
    method: "put",
    path: "/locations/{locationId}/hours",
    personal: true,
    operationId: "replaceLocationHours",
    tag: "business",
    summary: "Sets the hours a location is open on each day of the week.",
    description:
      "Takes the full week. Messages to customers quote the closing time of the day, and a pet still in the salon after closing is flagged on Today. Appointments already booked are not changed, even outside the new hours. Drop-off windows are kept too: one that no longer fits a day is not offered on it, and comes back when the hours do.",
    roles: ownerOnly,
    params: ids("locationId"),
    body: replaceLocationHoursBodySchema,
    ok: { description: "The location with its new hours.", schema: locationSchema },
  });
}
