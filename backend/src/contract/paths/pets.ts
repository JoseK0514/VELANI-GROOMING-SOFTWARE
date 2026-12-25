import {
  addNoteBodySchema,
  addPetAlertBodySchema,
  addPhotoBodySchema,
  createPetBodySchema,
  fileUrlSchema,
  groomCardSchema,
  listPetNotesQuerySchema,
  listPetPhotosQuerySchema,
  notePageSchema,
  noteSchema,
  petAlertSchema,
  petProfileSchema,
  petSchema,
  petServicePriceListSchema,
  photoPageSchema,
  photoSchema,
  replacePetServicePricesBodySchema,
  updatePetBodySchema,
} from "../schemas";
import { type Api, everyone, ids, office, ownerOnly } from "./api";
import { uploadRule } from "./documents";

const groomerLimit = "A groomer is limited to pets on their own assignments.";

export function registerPetPaths({ op }: Api): void {
  op({
    method: "post",
    path: "/customers/{customerId}/pets",
    operationId: "createPet",
    tag: "pets",
    summary: "Adds a pet to a household.",
    roles: office,
    params: ids("customerId"),
    body: createPetBodySchema,
    ok: { status: 201, description: "The new pet.", schema: petSchema },
  });

  op({
    method: "get",
    path: "/pets/{petId}",
    operationId: "getPet",
    tag: "pets",
    summary: "Shows a pet with its alerts, agreed prices and documents.",
    description: groomerLimit,
    roles: everyone,
    params: ids("petId"),
    ok: { description: "The pet's profile.", schema: petProfileSchema },
  });

  op({
    method: "patch",
    path: "/pets/{petId}",
    operationId: "updatePet",
    tag: "pets",
    summary: "Changes a pet's details, standing preferences or status.",
    description:
      "An archived or deceased pet cannot be booked, and its history stays readable. Appointments already booked are not cancelled.",
    roles: office,
    params: ids("petId"),
    body: updatePetBodySchema,
    ok: { description: "The pet after the change.", schema: petSchema },
  });

  op({
    method: "post",
    path: "/pets/{petId}/alerts",
    operationId: "addPetAlert",
    tag: "pets",
    summary: "Adds a behavior or medical alert that shows wherever the pet does.",
    description: `A pet carries each alert of the list once: a second one with the same code is refused with the field code \`taken\`. Only \`other\` can be added several times. ${groomerLimit}`,
    roles: everyone,
    params: ids("petId"),
    body: addPetAlertBodySchema,
    ok: { status: 201, description: "The new alert.", schema: petAlertSchema },
  });

  op({
    method: "post",
    path: "/pets/{petId}/alerts/{alertId}/remove",
    operationId: "removePetAlert",
    tag: "pets",
    summary: "Takes an alert off a pet while keeping the record of it.",
    roles: office,
    params: ids("petId", "alertId"),
    ok: { description: "The alert, now removed.", schema: petAlertSchema },
  });

  op({
    method: "put",
    path: "/pets/{petId}/service-prices",
    operationId: "replacePetServicePrices",
    tag: "pets",
    summary: "Sets the prices and durations agreed for one pet.",
    description:
      "Takes the full list. These override the catalog for new bookings. Appointments already booked keep what they were quoted.",
    roles: ownerOnly,
    params: ids("petId"),
    body: replacePetServicePricesBodySchema,
    ok: { description: "The pet's agreed prices.", schema: petServicePriceListSchema },
  });

  op({
    method: "get",
    path: "/pets/{petId}/groom-card",
    operationId: "getGroomCard",
    tag: "pets",
    summary: "Shows what the groomer needs: preferences, alerts and the last visit.",
    description: `A visit counts once the pet has gone home, whatever was done, and each says how it ended in \`outcome\`. The latest comes with its notes and photos, and up to 20 before it are listed. ${groomerLimit}`,
    roles: everyone,
    params: ids("petId"),
    ok: { description: "The pet's groom card.", schema: groomCardSchema },
  });

  op({
    method: "get",
    path: "/pets/{petId}/notes",
    operationId: "listPetNotes",
    tag: "pets",
    summary: "Lists the notes written about a pet.",
    description: `Newest first. ${groomerLimit}`,
    roles: everyone,
    params: ids("petId"),
    query: listPetNotesQuerySchema,
    ok: { description: "One page of notes.", schema: notePageSchema },
  });

  op({
    method: "post",
    path: "/pets/{petId}/notes",
    operationId: "addNote",
    tag: "pets",
    summary: "Adds a note about a pet or one of its visits.",
    description: `Notes are added and never changed. The note is kept as written and its translation is filled in afterwards. \`appointmentId\` must be one of this pet's appointments. A \`writtenAt\` later than the server's clock is recorded as the server's time. ${groomerLimit}`,
    roles: everyone,
    params: ids("petId"),
    body: addNoteBodySchema,
    ok: { status: 201, description: "The new note.", schema: noteSchema },
  });

  op({
    method: "get",
    path: "/pets/{petId}/photos",
    operationId: "listPetPhotos",
    tag: "pets",
    summary: "Lists the photos of a pet, from any visit or none.",
    description: `Newest first. ${groomerLimit}`,
    roles: everyone,
    params: ids("petId"),
    query: listPetPhotosQuerySchema,
    ok: { description: "One page of photos.", schema: photoPageSchema },
  });

  op({
    method: "post",
    path: "/pets/{petId}/photos",
    operationId: "addPhoto",
    tag: "pets",
    summary: "Adds a photo of a pet from a finished upload.",
    description: `Photos are added and never changed. A \`report_card\` photo is shown to the customer only with their consent. \`appointmentId\` must be one of this pet's appointments. A \`takenAt\` later than the server's clock is recorded as the server's time. ${uploadRule} ${groomerLimit}`,
    roles: everyone,
    params: ids("petId"),
    body: addPhotoBodySchema,
    ok: { status: 201, description: "The new photo.", schema: photoSchema },
  });

  op({
    method: "get",
    path: "/photos/{photoId}/url",
    operationId: "getPhotoUrl",
    tag: "pets",
    summary: "Gives a short-lived address to view one photo.",
    description: `The address works for five minutes. ${groomerLimit}`,
    roles: everyone,
    params: ids("photoId"),
    ok: { description: "Where to fetch the photo, and until when.", schema: fileUrlSchema },
  });
}
