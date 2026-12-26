"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { SalonAgreement } from "@/core/clients";
import type { ClientModel } from "@/core/clientsPage";
import { nameIn } from "@/core/salon";
import { type PadMark, type Point, SigningModel } from "@/core/signingModel";
import { t } from "@/core/words";
import { fileProgress, FileField, redrawInBrowser } from "./clientsFiles";
import { ClientsSheet, LanguagePick } from "./clientsParts";
import { LinkButton, PickGroup, useModel } from "./parts";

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

  const save = async () => {
    const name = await signing.save(model.clientId);
    if (name === undefined) return;
    setDone(t("Signed by %@", name));
    model.tookSignature();
  };
  return (
    <ClientsSheet
      title={nameIn(signing.agreement.name, language)}
      action={t("Save the signature")}
      canAct={signing.canSave}
      {...fileProgress(signing.file, "signing")}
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

/** Draws one stroke as a smooth line through its points. A single press is a dot. */
function drawStroke(context: CanvasRenderingContext2D, points: Point[]): void {
  const [first] = points;
  if (!first) return;
  context.beginPath();
  context.moveTo(first.x, first.y);
  if (points.length === 1) context.lineTo(first.x + 0.1, first.y);
  for (let index = 1; index < points.length; index += 1) {
    const from = points[index - 1]!;
    const to = points[index]!;
    context.quadraticCurveTo(from.x, from.y, (from.x + to.x) / 2, (from.y + to.y) / 2);
  }
  context.stroke();
}

/** A white sheet to sign on with a finger, a pen or the mouse. */
function SignaturePad({ signing, name }: { signing: SigningModel; name: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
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
    const { width, height } = element.getBoundingClientRect();
    element.width = Math.round(width * scale);
    element.height = Math.round(height * scale);
    context.scale(scale, scale);
    // The picture is white paper with black ink in the dark too.
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
    context.strokeStyle = "#000000";
    context.lineWidth = 2.5;
    context.lineCap = "round";
    context.lineJoin = "round";
    for (const stroke of signing.strokes) drawStroke(context, stroke);
  }, [signing]);

  useEffect(() => {
    redraw();
    const element = canvas.current;
    if (!element) return;
    // Turning a tablet changes the width. The strokes are drawn again instead of being stretched.
    const watch = new ResizeObserver(redraw);
    watch.observe(element);
    return () => watch.disconnect();
  }, [redraw]);

  const at = (event: React.PointerEvent<HTMLCanvasElement>): Point => {
    const box = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };
  const end = () => {
    if (!drawing.current) return;
    drawing.current = false;
    const element = canvas.current;
    if (element) void signing.endStroke(() => new Promise((resolve) => element.toBlob(resolve, "image/png")));
  };
  const clear = () => {
    signing.clearPad();
    redraw();
  };
  return (
    <div className="group">
      <div className="part-head">
        <h3 className="field-label group-note">{t("Signature of %@", name)}</h3>
        <LinkButton disabled={mark === "empty" || locked} onClick={clear}>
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
            if (locked || (event.pointerType === "mouse" && event.button !== 0)) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            drawing.current = true;
            signing.startStroke(at(event));
            setTouched(true);
            redraw();
          }}
          onPointerMove={(event) => {
            if (!drawing.current) return;
            signing.addToStroke(at(event));
            redraw();
          }}
          onPointerUp={end}
          onPointerCancel={end}
        />
        {/* On the pad, so nothing moves under the finger. It is not part of the picture, and it leaves while the person writes. */}
        {needsLine && !signing.isWriting ? (
          <p className="signature-hint" aria-hidden="true">
            {t("Draw a line to sign. A dot is not enough.")}
          </p>
        ) : null}
      </div>
    </div>
  );
}
