"use client";

import { useEffect, useRef, useState } from "react";
import type { Membership } from "@/core/account";
import { type ClientDetail, type ClientRow, type PetRow, petSizes, speciesList } from "@/core/clients";
import { answers, draftFrom, type PetDraft } from "@/core/clientsForms";
import { NewClientModel, NewPetModel } from "@/core/clientsNew";
import { answerName, channelName, petNames, sizeName, speciesName } from "@/core/clientsWords";
import { phone } from "@/core/dayWords";
import type { Session } from "@/core/session";
import { t } from "@/core/words";
import { ClientField, ClientsSheet, LanguagePick, progressOf } from "./clientsParts";
import { Arrow } from "./icons";
import { PickGroup, showNote, useModel } from "./parts";

/**
 * The new-client form in a dialog: who they are, how to reach them and one
 * pet. It stands on its own, so any screen can open it.
 */
export function NewClientForm({
  session,
  salon,
  search = "",
  model: given,
  done: givenDone,
  onCreated,
  onUseExisting,
  onClose,
}: {
  session: Session;
  salon: Membership;
  /** What was typed in a search before this opened. It starts the name or the phone number. */
  search?: string;
  /** For scenes: a form that is already filled in. */
  model?: NewClientModel;
  done?: string;
  /** After the server saved the client and the pet, and the form said so. */
  onCreated: (client: ClientDetail, pet: PetRow) => void;
  /** The phone number belongs to a client the salon already has, and the person chose that one. */
  onUseExisting: (client: ClientRow) => void;
  onClose: () => void;
}) {
  const [made] = useState(() => given ?? new NewClientModel(session, salon, { draft: draftFrom(search) }));
  const model = useModel(made);
  const [done, setDone] = useState(givenDone);
  const [left, setLeft] = useState(false);
  const [inPhone, setInPhone] = useState(false);
  const { draft, created } = model;

  // The keyboard and the bar would cover it while the person is still in the field.
  const samePhone = useRef<HTMLParagraphElement>(null);
  const isTaken = inPhone && model.matches.length > 0;
  useEffect(() => {
    if (isTaken) showNote(samePhone.current, { glides: true });
  }, [isTaken]);

  useEffect(() => {
    // The number is looked up once the typing rests.
    const timer = window.setTimeout(() => void model.checkPhone(), 300);
    return () => window.clearTimeout(timer);
  }, [model, draft.phone]);

  const save = async () => {
    if (await model.save()) setDone(t("%@ is a client now", model.created?.client.name ?? draft.name.trim()));
  };
  const progress = progressOf(model.sender, "addingClient", "savingAnswers");
  const finish = () => (model.created ? onCreated(model.created.client, model.created.pet) : onClose());
  return (
    <ClientsSheet
      title={t("New client")}
      text={created ? t("%@ is saved. Only the answers about messages and photos are left.", created.client.name) : undefined}
      action={created ? t("Save the answers") : t("Add client")}
      canAct={model.canSave}
      {...progress}
      info={{
        title: t("About a new client"),
        items: [{ head: t("Messages and photos"), text: t("The answer about photos covers the report card and the salon's posts. Each answer can change later on the client's page.") }],
      }}
      done={done}
      onAct={() => void save()}
      onDone={finish}
      // Once the client is saved, leaving without the answers still opens it.
      onClose={finish}
    >
      {created ? null : (
        <>
          <ClientField label={t("Name")} value={draft.name} onChange={(name) => model.change({ name })} maxLength={120} focus={!given} />
          <ClientField
            label={t("Phone")}
            kind="phone"
            value={draft.phone}
            onChange={(text) => model.change({ phone: text })}
            onEnter={() => {
              setInPhone(true);
              // What was wrong is not said over a number that is being put right.
              setLeft(false);
            }}
            onLeave={() => {
              setInPhone(false);
              setLeft(true);
            }}
            maxLength={24}
            problem={left && model.isPhoneWrong ? t("Write ten digits, or a plus sign and the country code.") : undefined}
          />
          {model.matches.length > 0 ? (
            <div className="group arriving">
              <p className="group-note" role="status" ref={samePhone}>
                {t("This phone number already belongs to a client. Open them, or keep going to add a new one.")}
              </p>
              <ul className="card">
                {model.matches.map((row) => (
                  <li key={row.id}>
                    <button type="button" className="row" disabled={model.sender.working !== undefined} onClick={() => onUseExisting(row)}>
                      <span className="row-main">
                        <strong>{row.name}</strong>
                        <span className="quiet">{petNames(row.pets)}</span>
                        {row.phone ? <span className="quiet numbers">{phone(row.phone)}</span> : null}
                      </span>
                      <Arrow />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <LanguagePick label={t("Language")} chosen={draft.language} onChoose={(language) => model.change({ language })} />
          <PetFieldsNew draft={draft.pet} nameLabel={t("Pet's name")} onChange={(some) => model.change({ pet: { ...draft.pet, ...some } })} />
        </>
      )}
      <PickGroup
        label={t("May we send messages about appointments?")}
        options={answers.map((id) => ({ id, title: answerName(id) }))}
        chosen={draft.messages}
        onChoose={(messages) => model.change({ messages })}
      />
      {draft.messages === "yes" && !created ? (
        <div className="arriving">
          <PickGroup
            label={t("How messages are sent")}
            options={(["sms", "whatsapp"] as const).map((id) => ({ id, title: channelName(id) }))}
            chosen={draft.channel === "whatsapp" ? "whatsapp" : "sms"}
            onChoose={(channel) => model.change({ channel })}
          />
        </div>
      ) : null}
      <PickGroup
        label={t("May we take photos of the pet and use them?")}
        options={answers.map((id) => ({ id, title: answerName(id) }))}
        chosen={draft.photos}
        onChoose={(photos) => model.change({ photos })}
      />
    </ClientsSheet>
  );
}

/** The form that adds a pet to a client, in a dialog. It stands on its own, so any screen can open it. */
export function NewPetForm({
  session,
  salon,
  client,
  model: given,
  done: givenDone,
  onCreated,
  onClose,
}: {
  session: Session;
  salon: Membership;
  client: { id: string; name: string };
  /** For scenes: a form that is already filled in. */
  model?: NewPetModel;
  done?: string;
  /** After the server saved the pet, and the form said so. */
  onCreated: (pet: PetRow) => void;
  onClose: () => void;
}) {
  const [made] = useState(() => given ?? new NewPetModel(session, salon, client.id));
  const model = useModel(made);
  const [done, setDone] = useState(givenDone);
  const save = async () => {
    if (await model.save()) setDone(t("%@ was added", model.created?.name ?? model.draft.name.trim()));
  };
  return (
    <ClientsSheet
      title={t("New pet")}
      text={client.name}
      action={t("Add pet")}
      canAct={model.canSave}
      {...progressOf(model.sender, "addingPet")}
      done={done}
      onAct={() => void save()}
      onDone={() => (model.created ? onCreated(model.created) : onClose())}
      onClose={onClose}
    >
      <PetFieldsNew draft={model.draft} nameLabel={t("Name")} focus={!given} onChange={(some) => model.change(some)} />
    </ClientsSheet>
  );
}

function PetFieldsNew({ draft, nameLabel, focus = false, onChange }: { draft: PetDraft; nameLabel: string; focus?: boolean; onChange: (some: Partial<PetDraft>) => void }) {
  return (
    <>
      <ClientField label={nameLabel} value={draft.name} onChange={(name) => onChange({ name })} maxLength={120} focus={focus} />
      <PickGroup label={t("Kind of animal")} options={speciesList.map((id) => ({ id, title: speciesName(id) }))} chosen={draft.species} onChoose={(species) => onChange({ species })} />
      <PickGroup label={t("Size")} options={petSizes.map((id) => ({ id, title: sizeName(id) }))} chosen={draft.size} onChoose={(size) => onChange({ size })} />
    </>
  );
}

