"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { SalonAgreement } from "@/core/clients";
import type { ClientModel } from "@/core/clientsPage";
import { nameIn } from "@/core/salon";
import { type PadMark, type Point, smooth, thickness } from "@/core/signatureInk";
import { SigningModel } from "@/core/signingModel";
import { t } from "@/core/words";
import { fileProgress, FileField, redrawInBrowser } from "./clientsFiles";
import { ClientsSheet, LanguagePick } from "./clientsParts";
import { LinkButton, PickGroup, showNote, StatusNote, useModel } from "./parts";

/** The client reads the salon's own words in their language, then signs here or on paper. */
export function SignSheet({
  model,
  agreement,
  done: givenDone,
  onClose,
}: {
  model: ClientModel;
  agreement: SalonAgreement;
  done?: string;
  onClose: () => void;
}) {
  const [made] = useState(() => new SigningModel(model.session, model.salon, redrawInBrowser, agreement, model.primary));
  const signing = useModel(made);
  const { contact, language, method } = signing;
  const [done, setDone] = useState(givenDone);

  const progress = fileProgress(signing.file, "signing");
  const save = async () => {
    const name = await signing.save(model.clientId);
    if (name === undefined) return;
    setDone(t("Signed by %@", name));
    model.tookSignature();
  };
  // What Save waits for. The pad is under the words of the agreement, so this also says to go on.
  const waits = done === undefined && !signing.canSave && !progress.working && !progress.notice && contact !== undefined;
  const missing =
    method === "paper" ? (signing.paper.file ? undefined : t("Add a photo of the signed paper to save.")) : signing.mark === "signed" ? undefined : t("Sign on the pad to save.");
  return (
    <ClientsSheet
      title={nameIn(signing.agreement.name, language)}
      action={t("Save the signature")}
      canAct={signing.canSave}
      {...progress}
      warning={waits ? missing : undefined}
      info={{ title: t("About signing"), items: [{ text: t("Sign with a finger or the mouse. If that is hard, sign on paper and add a photo of it.") }] }}
      done={done}
      onAct={() => void save()}
      onClose={onClose}
    >
      <LanguagePick label={t("The client reads it in")} chosen={language} onChoose={(other) => signing.chooseLanguage(other)} />
      <div className="agreement" lang={language}>
        {nameIn(signing.agreement.text, language)
          .split(/\n+/)
          .map((paragraph, index) => (
            <p key={index}>{paragraph}</p>
          ))}
      </div>
      <PickGroup
        label={t("Who signs")}
        options={model.contacts.map((one) => ({ id: one.id, title: one.name }))}
        chosen={contact?.id}
        onChoose={(id) => {
          const other = model.contacts.find((one) => one.id === id);
          if (other) signing.chooseContact(other);
        }}
      />
      <PickGroup
        label={t("How they sign")}
        options={[
          { id: "on_device" as const, title: t("On this screen") },
          { id: "paper" as const, title: t("On paper, with a photo of it") },
        ]}
        chosen={method}
        onChoose={(other) => signing.chooseMethod(other)}
      />
      {method === "on_device" ? (
        <SignaturePad key={signing.turn} signing={signing} name={contact?.name ?? ""} />
      ) : (
        <FileField key={signing.turn} model={signing.paper} label={t("The signed paper")} />
      )}
    </ClientsSheet>
  );
}

const padName = (mark: PadMark) => (mark === "signed" ? t("Signature pad, signed") : mark === "empty" ? t("Signature pad, empty") : t("Signature pad, not signed yet"));

/** Draws the ink that was measured, and nothing else. A single press is a dot. */
function drawLine(context: CanvasRenderingContext2D, line: Point[]): void {
  const [first, ...rest] = smooth(line);
  if (!first) return;
  context.beginPath();
  context.moveTo(first.x, first.y);
  if (rest.length === 0) context.lineTo(first.x + 0.1, first.y);
  for (const point of rest) context.lineTo(point.x, point.y);
  context.stroke();
}

/** A white sheet to sign on with a finger, a pen or the mouse. */
function SignaturePad({ signing, name }: { signing: SigningModel; name: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  /** The one finger, pen or mouse that is drawing. Any other that touches the pad meanwhile leaves no ink. */
  const writer = useRef<number | undefined>(undefined);
  const [touched, setTouched] = useState(false);
  const { mark } = signing;
  const needsLine = mark === "tooSmall";
  const model = signing.drawn;
  const locked = model.step === "sending" || model.step === "saving" || model.step === "saved";

  const redraw = useCallback(() => {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!element || !context) return;
    const scale = window.devicePixelRatio || 1;
    const [width, height] = [element.clientWidth, element.clientHeight];
    element.width = Math.round(width * scale);
    element.height = Math.round(height * scale);
    context.scale(scale, scale);
    // The picture is white paper with black ink in the dark too.
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
    context.strokeStyle = "#000000";
    context.lineCap = "round";
    context.lineJoin = "round";
    const view = signing.ink.view({ width, height });
    context.translate(-view.x * view.scale, -view.y * view.scale);
    context.scale(view.scale, view.scale);
    context.lineWidth = thickness / view.scale;
    for (const line of signing.ink.lines) drawLine(context, line);
  }, [signing]);

  useEffect(() => {
    redraw();
    const element = canvas.current;
    if (!element) return;
    // Turning a tablet changes the width. The lines are drawn again, all of them, instead of being stretched or cut.
    const watch = new ResizeObserver(redraw);
    watch.observe(element);
    return () => watch.disconnect();
  }, [redraw]);

  const at = (event: React.PointerEvent<HTMLCanvasElement>): Point => {
    const pad = event.currentTarget;
    const box = pad.getBoundingClientRect();
    return { x: event.clientX - box.left - pad.clientLeft, y: event.clientY - box.top - pad.clientTop };
  };
  /** The picture is of what the pad shows at that moment. */
  const picture = () => {
    redraw();
    return new Promise<Blob | null>((resolve) => (canvas.current ? canvas.current.toBlob(resolve, "image/png") : resolve(null)));
  };
  // The note comes under the pad, where the button at the foot may cover it.
  const failure = useRef<HTMLDivElement>(null);
  const hasFailed = model.problem !== undefined;
  useEffect(() => {
    if (hasFailed) showNote(failure.current, { glides: true });
  }, [hasFailed]);
  const end = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (writer.current !== event.pointerId) return;
    writer.current = undefined;
    // The last place counts too, so the ink ends where the finger did.
    signing.addToLine(at(event));
    void signing.endLine(picture);
  };
  const cancel = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (writer.current !== event.pointerId) return;
    writer.current = undefined;
    void signing.cancelLine(picture);
    redraw();
  };
  const clear = () => {
    signing.clearPad();
    redraw();
  };
  return (
    <div className="group">
      <div className="part-head">
        <h3 className="field-label group-note">{t("Signature of %@", name)}</h3>
        <LinkButton disabled={mark === "empty" || locked || signing.isWriting} onClick={clear}>
          {t("Clear")}
        </LinkButton>
      </div>
      {/* Said when the pad is signed, when a mark is too small, and when the pad is cleared. */}
      <span className="hidden-words" role="status">
        {touched ? (needsLine ? t("Draw a line to sign. A dot is not enough.") : padName(mark)) : ""}
      </span>
      <div className="signature-pad">
        <canvas
          ref={canvas}
          className="signature"
          role="img"
          aria-label={padName(mark)}
          onPointerDown={(event) => {
            if (locked || writer.current !== undefined || (event.pointerType === "mouse" && event.button !== 0)) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            writer.current = event.pointerId;
            signing.startLine(at(event), { width: event.currentTarget.clientWidth, height: event.currentTarget.clientHeight });
            setTouched(true);
            redraw();
          }}
          onPointerMove={(event) => {
            if (writer.current !== event.pointerId) return;
            signing.addToLine(at(event));
            redraw();
          }}
          onPointerUp={end}
          onPointerCancel={cancel}
          onLostPointerCapture={cancel}
        />
        {/* On the pad, so nothing moves under the finger. It is not part of the picture, and it leaves while the person writes. */}
        {needsLine && !signing.isWriting ? (
          <p className="signature-hint" aria-hidden="true">
            {t("Draw a line to sign. A dot is not enough.")}
          </p>
        ) : null}
      </div>
      {hasFailed ? (
        <div className="arriving" ref={failure}>
          <StatusNote kind="failed" notice={{ head: t("The signature was not kept."), detail: t("Clear the pad and sign again.") }} />
        </div>
      ) : null}
    </div>
  );
}
