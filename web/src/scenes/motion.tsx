"use client";

import { type ReactNode, useEffect, useState } from "react";
import type { Person } from "@/core/account";
import { browserMemory, type Memory, PlainMemory } from "@/core/memory";
import type { Species } from "@/core/motion";
import { ScriptedAccount } from "@/core/scripted";
import { Session } from "@/core/session";
import { Screens } from "@/ui/app";
import { CombedLine, FirstBrush, HomewardPet, moveRows, PawCheck, PetHead, PlayedOnce, SavingLine, SettledPet } from "@/ui/motion";
import { Router } from "@/ui/router";
import * as sample from "./sample";
import { world } from "./stage";

/** Every moment at its start, on its way and at its end. List each name in scripts/scenes/motion.txt too. */

function Stage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="list motion-stage">
      <h1 className="group-title">{title}</h1>
      {children}
    </main>
  );
}

function Instant({ at, children }: { at?: number; children: ReactNode }) {
  return (
    <div className="group">
      <p className="group-note numbers">{at === undefined ? "Playing" : `${at.toFixed(2)} s`}</p>
      {children}
    </div>
  );
}

const readyCard = (line: ReactNode) => (
  <div className="card">
    <div className="row motion-row">
      <span className="row-main">
        <strong>Toby</strong>
        <span className="good">Ready since 10:42 AM</span>
      </span>
      {line}
    </div>
    <div className="row">
      <span className="row-main">
        <strong>Bella</strong>
        <span className="good">Ready since 10:15 AM</span>
      </span>
    </div>
  </div>
);

const goneHome = (pet: ReactNode) => (
  <div className="motion-gone">
    <span className="quiet">Everyone has gone home.</span>
    {pet}
  </div>
);

const settled = (species: Species) => (
  <Stage title="The day is empty">
    {[0, 0.7, 1.7].map((at) => (
      <Instant key={at} at={at}>
        <SettledPet species={species} at={at} />
      </Instant>
    ))}
  </Stage>
);

const homeward = (species: Species) => (
  <Stage title="The last one goes home">
    {[0, 0.9, 1.7, 2.4].map((at) => (
      <Instant key={at} at={at}>
        {goneHome(<HomewardPet species={species} at={at} />)}
      </Instant>
    ))}
  </Stage>
);

/** The paw works for a moment, then the server answers. */
function Saving() {
  const [isDone, setIsDone] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setIsDone(true), 600);
    return () => window.clearTimeout(timer);
  }, []);
  return <SavingLine working="Checking in Coco" done="Coco is checked in" isDone={isDone} />;
}

/** A row travels to its new group, then its line is combed. */
function Moving() {
  const [isReady, setIsReady] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => moveRows(() => setIsReady(true)), 600);
    return () => window.clearTimeout(timer);
  }, []);
  const pet = (name: string, ready: boolean) => (
    <div className="row motion-row" data-moves={name} key={name}>
      <span className="row-main">
        <strong>{name}</strong>
        <span className={ready ? "good" : "quiet"}>{ready ? "Ready since 10:42 AM" : "Grooming since 8:35 AM"}</span>
      </span>
      {ready && name === "Toby" ? <CombedLine /> : null}
    </div>
  );
  const group = (title: string, rows: ReactNode) => (
    <section className="group">
      <h2 className="group-title" data-makes-room={title}>
        {title}
      </h2>
      <div className="card" data-makes-room={title}>
        {rows}
      </div>
    </section>
  );
  return (
    <>
      {group("In the salon", [isReady ? null : pet("Toby", false), pet("Luna", false)])}
      {group("Ready for pickup", [isReady ? pet("Toby", true) : null, pet("Bella", true)])}
    </>
  );
}

/** The app as somebody meets it whose first sign-in this device has not seen, unless `memory` has. */
function newPerson(some: Partial<Person>, memory: Memory = new PlainMemory()): ReactNode {
  const person = sample.person(some);
  const { salon, session: madeUp } = world(person);
  const session = new Session(new ScriptedAccount(person), salon, memory, { kind: "signedIn", person }, madeUp.desk);
  return <Screens session={session} router={new Router("/today")} memory={memory} />;
}

export const motionScenes: Record<string, () => ReactNode> = {
  motionFirstPage: () => newPerson({ invitations: [sample.invitation] }),
  motionFirstPageNoSalon: () => newPerson({}),
  motionFirstPagePicker: () => newPerson({ salons: sample.twoSalons }),
  /** Remembers between visits, so the walk can come back to it. Not photographed. */
  motionOnce: () => (
    <>
      {newPerson({ invitations: [sample.invitation] }, browserMemory)}
      <PlayedOnce memory={browserMemory} moment="settledPet" whose="scene-person.scene-salon" when="2026-12-25">
        {(plays) => <SettledPet play={plays} />}
      </PlayedOnce>
    </>
  ),
  motionPawCheck: () => (
    <Stage title="The server confirmed it">
      <div className="motion-big">
        {[0, 0.1, 0.16, 0.22, 0.36].map((at) => (
          <PawCheck key={at} done at={at} />
        ))}
      </div>
      <Instant>
        <SavingLine working="Checking in Coco" done="Coco is checked in" isDone={false} />
      </Instant>
      <Instant at={0.36}>
        <SavingLine working="Registrando la llegada de Maximiliano Fernando de la Vega" done="La llegada de Maximiliano Fernando de la Vega quedó registrada" isDone at={0.36} />
      </Instant>
      {[0, 0.16, 0.36].map((at) => (
        <Instant key={at} at={at}>
          <SavingLine working="Checking in Coco" done="Coco is checked in" isDone at={at} />
        </Instant>
      ))}
      <Instant at={0.36}>
        <SavingLine working="Handing over Coco" done="Coco handed over." detail="Payment of $1,234.56 saved." isDone at={0.36} />
      </Instant>
    </Stage>
  ),
  motionCombedLine: () => (
    <Stage title="A pet is ready">
      {[0.08, 0.24, 0.36, 0.66].map((at) => (
        <Instant key={at} at={at}>
          {readyCard(<CombedLine at={at} />)}
        </Instant>
      ))}
    </Stage>
  ),
  motionSettledDog: () => settled("dog"),
  motionSettledCat: () => settled("cat"),
  motionHomewardDog: () => homeward("dog"),
  motionHomewardCat: () => homeward("cat"),
  motionFirstBrush: () => (
    <Stage title="The first sign-in">
      {[0, 0.8, 1.6, 2.3].map((at) => (
        <Instant key={at} at={at}>
          <FirstBrush at={at} />
        </Instant>
      ))}
    </Stage>
  ),
  motionPetHeads: () => (
    <Stage title="A pet with no photo">
      {(["dog", "cat"] as const).map((species) => (
        <div className="motion-big" key={species}>
          {[24, 40, 120].map((width) => (
            <PetHead key={width} species={species} width={width} />
          ))}
        </div>
      ))}
      <div className="card">
        {(["dog", "cat"] as const).map((species) => (
          <div className="row" key={species}>
            <PetHead species={species} />
            <span className="row-main">
              <strong>{species === "dog" ? "Coco" : "Mishi"}</strong>
              <span className="quiet">{species === "dog" ? "Schnauzer" : "Persian"}</span>
            </span>
          </div>
        ))}
      </div>
    </Stage>
  ),
  motionPlaying: () => (
    <Stage title="Every moment, playing">
      <Instant>
        <Saving />
      </Instant>
      <Moving />
      <Instant>{goneHome(<HomewardPet />)}</Instant>
      <Instant>
        <SettledPet />
      </Instant>
      <Instant>
        <FirstBrush />
      </Instant>
    </Stage>
  ),
};
