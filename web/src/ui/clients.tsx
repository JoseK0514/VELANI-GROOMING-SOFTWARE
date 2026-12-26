"use client";

import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ClientRow } from "@/core/clients";
import type { FileModel } from "@/core/clientsFile";
import { ClientListModel, isOffice, SalonFacts } from "@/core/clientsList";
import type { NewClientModel } from "@/core/clientsNew";
import { ClientModel } from "@/core/clientsPage";
import { PetModel } from "@/core/clientsPet";
import type { ClientsWork } from "@/core/clientsSend";
import { petNames } from "@/core/clientsWords";
import { phone } from "@/core/dayWords";
import { type Failure, failureOf } from "@/core/failure";
import type { DayVisit } from "@/core/salon";
import { VisitModel } from "@/core/visitModel";
import { t } from "@/core/words";
import { NewClientForm } from "./clientsForms";
import { type ClientSheet, ClientPage } from "./clientsPage";
import { BackTo, HeldRows, Unread } from "./clientsParts";
import { PetPage, type PetSheet } from "./clientsPet";
import { Arrow, PlusIcon } from "./icons";
import { LinkButton, Paw, PrimaryButton, useModel, WorkingLine } from "./parts";
import type { PlaceProps } from "./place";
import { Visit } from "./visit";

export interface ClientsProps extends PlaceProps {
  /** For scenes: the clock, and what is already open or filled in. */
  scene?: {
    now: () => Date;
    list?: ClientListModel;
    clientSheet?: ClientSheet;
    petSheet?: PetSheet;
    form?: NewClientModel;
    file?: FileModel;
    /** A change that is on its way. */
    working?: ClientsWork;
    done?: string;
  };
}

/**
 * Clients: everyone from A to Z, with the open client, pet or visit beside
 * the list on a wide screen and in its place on a narrow one.
 *
 * /clients, /clients/new, /clients/<id>, /clients/<id>/pets/<id> and
 * /clients/<id>/visits/<id>. A visit opened from a pet's page goes back to
 * the pet: /clients/<id>/pets/<id>/visits/<id>.
 */
export function Clients({ session, salon, router: givenRouter, scene }: ClientsProps) {
  const router = useModel(givenRouter);
  const rest = router.route.place === "clients" ? (router.route.rest ?? []) : [];
  const isNew = rest[0] === "new";
  const [clientId, kind, id, inside, insideId] = isNew ? [] : rest;
  const now = scene?.now;

  const [facts] = useState(() => new SalonFacts(session, salon));
  const [madeList] = useState(() => scene?.list ?? new ClientListModel(session, salon));
  const list = useModel(madeList);
  const working = scene?.working;
  const client = useMemo(
    () => (clientId ? new ClientModel(session, salon, clientId, facts, { now, working, onChange: () => void list.load() }) : undefined),
    [clientId, session, salon, facts, now, working, list],
  );
  const petId = kind === "pets" ? id : undefined;
  const pet = useMemo(
    () =>
      petId
        ? new PetModel(session, salon, petId, facts, {
            now,
            working,
            known: client?.client?.pets.find((one) => one.id === petId) ?? list.rows?.flatMap((row) => row.pets).find((one) => one.id === petId),
            onChange: () => void Promise.all([client?.load(), list.load()]),
          })
        : undefined,
    // What the list knows only starts the page. It must not make a new page when the list reads itself again.
    [petId, session, salon, facts, now, working, client, list],
  );

  const go = (...to: string[]) => router.go(to.length > 0 ? { place: "clients", rest: to } : { place: "clients" });
  const openClient = (to: string) => go(to);
  const known = list.rows?.find((row) => row.id === clientId);
  const visitId = kind === "visits" ? id : petId && inside === "visits" ? insideId : undefined;

  let page: ReactNode;
  if (client && visitId) {
    page = (
      <VisitInside
        client={client}
        from={pet}
        visitId={visitId}
        now={now}
        onBack={() => (petId ? go(client.clientId, "pets", petId) : openClient(client.clientId))}
        onPet={(shown) => go(client.clientId, "pets", shown.petId)}
        onClient={() => openClient(client.clientId)}
      />
    );
  } else if (client && pet) {
    page = (
      <PetPage
        model={pet}
        opening={scene?.petSheet}
        done={scene?.done}
        onBack={() => openClient(client.clientId)}
        onVisit={(visit) => go(client.clientId, "pets", pet.petId, "visits", visit)}
      />
    );
  } else if (client) {
    page = (
      <ClientPage
        model={client}
        known={known}
        opening={scene?.clientSheet}
        done={scene?.done}
        onBack={() => go()}
        onPet={(one) => go(client.clientId, "pets", one.id)}
        onVisit={(visit) => go(client.clientId, "visits", visit)}
        onClient={openClient}
      />
    );
  }
  // The form for a new client lies over the list, which stays where it is.
  const path = isNew ? [] : rest;
  return (
    <Pages path={path.join("/")} depth={path.length} isOpen={page !== undefined} page={page} isEmpty={!list.rows?.length}>
      <ClientList model={list} openId={clientId} onOpen={openClient} onNew={() => go("new")} />
      {isNew && isOffice(salon) ? (
        <NewClientForm
          session={session}
          salon={salon}
          search={list.search}
          model={scene?.form}
          done={scene?.done}
          onCreated={(made) => {
            // The new name takes its place in the list, so an old search does not hide it.
            list.setSearch("");
            void list.load();
            router.go({ place: "clients", rest: [made.id] }, true);
          }}
          onUseExisting={(row) => router.go({ place: "clients", rest: [row.id] }, true)}
          onClose={() => router.go({ place: "clients" }, true)}
        />
      ) : null}
    </Pages>
  );
}

/**
 * The list and the open page. A page comes in from the side it lies on. A
 * page that is opened starts at its top, and going back returns to the place
 * the person left, as the pages of a book do.
 */
function Pages({ path, depth, isOpen, page, isEmpty, children }: { path: string; depth: number; isOpen: boolean; page: ReactNode; isEmpty: boolean; children: ReactNode }) {
  const [turn, setTurn] = useState({ path, depth, way: "" });
  if (turn.path !== path) setTurn({ path, depth, way: depth < turn.depth ? "turn-back" : "turn-on" });
  const pane = useRef<HTMLDivElement>(null);
  const seen = useRef(new Map<string, { page: number; pane: number }>());

  useLayoutEffect(() => {
    const places = seen.current;
    const beside = pane.current;
    const last = turn.way === "turn-back" ? places.get(path) : undefined;
    window.scrollTo(0, last?.page ?? 0);
    beside?.scrollTo(0, last?.pane ?? 0);
    const note = () => places.set(path, { page: window.scrollY, pane: beside?.scrollTop ?? 0 });
    window.addEventListener("scroll", note, { passive: true });
    beside?.addEventListener("scroll", note, { passive: true });
    return () => {
      window.removeEventListener("scroll", note);
      beside?.removeEventListener("scroll", note);
    };
  }, [path, turn.way]);

  return (
    <div className={`today clients${isOpen ? " open" : ""}`}>
      <div className={`list-scroll${turn.way === "turn-back" ? " turn-back" : ""}`}>{children}</div>
      <div className="pane" ref={pane}>
        {isOpen ? (
          <div key={path} className={turn.way || undefined}>
            {page}
          </div>
        ) : (
          <div className="center">{isEmpty ? null : <p>{t("Choose a client to open them here.")}</p>}</div>
        )}
      </div>
    </div>
  );
}

function ClientList({ model: given, openId, onOpen, onNew }: { model: ClientListModel; openId?: string; onOpen: (clientId: string) => void; onNew: () => void }) {
  const model = useModel(given);
  const office = isOffice(model.salon);
  const { search, rows } = model;

  useEffect(() => {
    // The first list is read at once, and a search once the typing rests.
    const timer = window.setTimeout(() => void model.load(), model.rows && model.search.trim() !== model.shownSearch ? 250 : 0);
    return () => window.clearTimeout(timer);
  }, [model, search]);

  const isSearching = model.isLoading && search.trim() !== model.shownSearch;
  return (
    <div className="list">
      <header className="page-head">
        <div className="clients-head">
          <h1>{t("Clients")}</h1>
          {office ? (
            <LinkButton className="with-icon" onClick={onNew}>
              <PlusIcon />
              {t("Add a client")}
            </LinkButton>
          ) : null}
        </div>
      </header>
      <div className="search">
        <input
          type="search"
          value={search}
          aria-label={t("Search clients")}
          placeholder={t("Owner, pet or phone")}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
          maxLength={120}
          onChange={(event) => model.setSearch(event.target.value)}
        />
        <span className={`search-mark${isSearching ? " on" : ""}`} role="status" aria-label={isSearching ? t("Looking for clients") : undefined}>
          <Paw moving={isSearching} />
        </span>
      </div>

      {model.failure ? <Unread failure={model.failure} onAgain={() => void model.load()} /> : null}
      {!rows ? (
        model.failure ? null : (
          <HeldRows count={6} lines={3} label={t("Getting your clients")} />
        )
      ) : rows.length === 0 ? (
        <NobodyFound search={model.shownSearch} office={office} onNew={onNew} />
      ) : (
        <>
          {model.sections.map((section) => (
            <section className="group" key={section.letter}>
              <h2 className="letter">{section.letter}</h2>
              <ul className="card">
                {section.rows.map((row) => (
                  <li key={row.id}>
                    <ClientButton row={row} isOpen={row.id === openId} onOpen={() => onOpen(row.id)} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {/* Asked again after a new reading, which may have been under way when the end came into view. */}
          {model.hasMore ? <MoreRows key={model.isLoading ? "reading" : rows.length} onSeen={() => void model.loadMore()} /> : null}
        </>
      )}
    </div>
  );
}

function ClientButton({ row, isOpen, onOpen }: { row: ClientRow; isOpen: boolean; onOpen: () => void }) {
  return (
    <button type="button" className="row" aria-current={isOpen ? "true" : undefined} onClick={onOpen}>
      <span className="row-main">
        <strong>{row.name}</strong>
        <span className="quiet">{petNames(row.pets)}</span>
        {row.phone ? <span className="quiet numbers">{phone(row.phone)}</span> : null}
        {row.isArchived ? <span className="quiet">{t("Archived")}</span> : null}
      </span>
      <Arrow />
    </button>
  );
}

function NobodyFound({ search, office, onNew }: { search: string; office: boolean; onNew: () => void }) {
  if (search) {
    return (
      <div className="center arriving">
        <h2>{t("No client matches “%@”", search)}</h2>
        {office ? <LinkButton onClick={onNew}>{t("Add a client")}</LinkButton> : null}
      </div>
    );
  }
  return (
    <div className="center">
      <h2>{office ? t("No clients yet") : t("No clients for you yet")}</h2>
      {office ? null : <p>{t("A client shows here once you have a visit with their pet.")}</p>}
      {office ? <PrimaryButton onClick={onNew}>{t("Add a client")}</PrimaryButton> : null}
    </div>
  );
}

/** Asks for the next names when the end of the list comes near. */
function MoreRows({ onSeen }: { onSeen: () => void }) {
  const end = useRef<HTMLDivElement>(null);
  const seen = useRef(onSeen);
  useEffect(() => {
    seen.current = onSeen;
  });
  useEffect(() => {
    const element = end.current;
    if (!element) return;
    const watch = new IntersectionObserver((entries) => entries.some((entry) => entry.isIntersecting) && seen.current(), { rootMargin: "400px" });
    watch.observe(element);
    return () => watch.disconnect();
  }, []);
  return (
    <div ref={end}>
      <WorkingLine>{t("Getting more clients")}</WorkingLine>
    </div>
  );
}

/** A visit opened from a client's page. */
function VisitInside({ client: given, from, visitId, now, onBack, onPet, onClient }: { client: ClientModel; /** The pet whose page it was opened from. */ from?: PetModel; visitId: string; now?: () => Date; onBack: () => void; onPet: (visit: DayVisit) => void; onClient: () => void }) {
  const client = useModel(given);
  const back = from ? ((from.detail?.pet ?? from.known)?.name ?? t("Pets")) : (client.client?.name ?? t("Client"));
  const [visit] = useState(
    () =>
      new VisitModel(client.session, client.salon, visitId, {
        known: client.visits?.find((one) => one.id === visitId),
        now,
        onChange: () => {
          client.tookVisit();
          void from?.load();
        },
      }),
  );
  const [failure, setFailure] = useState<Failure>();
  const [zone, setZone] = useState(client.facts.zone);
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    // The page can be opened by its address, with nothing read yet.
    let current = true;
    if (!client.client) void client.load();
    client.facts.read().then(
      () => current && setZone(client.facts.zone),
      (error) => current && setFailure(failureOf(error)),
    );
    return () => {
      current = false;
    };
  }, [client, asked]);
  return (
    <div className="visit-inside">
      <div className="inside-head">
        <BackTo deeper title={back} onBack={onBack} />
      </div>
      {zone ? (
        <Visit model={visit} zone={zone} staff={client.facts.staff} onBack={onBack} onPet={onPet} onClient={onClient} />
      ) : (
        <div className="visit-body">
          {failure ? (
            <Unread
              failure={failure}
              onAgain={() => {
                setFailure(undefined);
                setAsked(asked + 1);
              }}
            />
          ) : (
            <WorkingLine>{t("Getting the visit")}</WorkingLine>
          )}
        </div>
      )}
    </div>
  );
}
