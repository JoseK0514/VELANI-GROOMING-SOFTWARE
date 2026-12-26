"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { SalonAgreement, SignatureMethod } from "@/core/clients";
import { FileModel } from "@/core/clientsFile";
import type { ClientModel } from "@/core/clientsPage";
import { nameIn } from "@/core/salon";
import { type Language, t } from "@/core/words";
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
  const [contactId, setContactId] = useState(model.primary?.id);
  const contact = model.contacts.find((one) => one.id === contactId);
  const [language, setLanguage] = useState<Language>(contact?.language ?? "es");
  const [method, setMethod] = useState<SignatureMethod>("on_device");
  const [drawn] = useState(() => new FileModel(model.session, model.salon, "signature", redrawInBrowser));
  const [paper] = useState(() => new FileModel(model.session, model.salon, "signature", redrawInBrowser));
  useModel(drawn);
  useModel(paper);
  const [done, setDone] = useState(givenDone);
  const file = method === "on_device" ? drawn : paper;
  const progress = fileProgress(file, "signing");

  const save = async () => {
    if (!contact) return;
    const saved = await file.send((uploadId) => ({
      kind: "sign",
      clientId: model.clientId,
      versionId: agreement.versionId,
      contactId: contact.id,
      name: contact.name,
      language,
      method,
      uploadId,
    }));
    if (!saved) return;
    setDone(t("Signed by %@", contact.name));
    model.tookSignature();
  };
  return (
    <ClientsSheet
      title={nameIn(agreement.name, language)}
      action={t("Save the signature")}
      canAct={contact !== undefined && file.file !== undefined && !file.isBusy}
      {...progress}
      info={{ title: t("About signing"), items: [{ text: t("Sign with a finger or the mouse. If that is hard, sign on paper and add a photo of it.") }] }}
      done={done}
      onAct={() => void save()}
      onClose={onClose}
    >
      <LanguagePick label={t("The client reads it in")} chosen={language} onChoose={setLanguage} />
      <div className="agreement" lang={language}>
        {nameIn(agreement.text, language)
          .split(/\n+/)
          .map((paragraph, index) => (
            <p key={index}>{paragraph}</p>
          ))}
      </div>
      <PickGroup
        label={t("Who signs")}
        options={model.contacts.map((one) => ({ id: one.id, title: one.name }))}
        chosen={contactId}
        onChoose={(id) => {
          setContactId(id);
          // Another person can read another language, and has not signed yet.
          setLanguage(model.contacts.find((one) => one.id === id)?.language ?? language);
          drawn.clear();
        }}
      />
      <PickGroup
        label={t("How they sign")}
        options={[
          { id: "on_device" as const, title: t("On this screen") },
          { id: "paper" as const, title: t("On paper, with a photo of it") },
        ]}
        chosen={method}
        onChoose={setMethod}
      />
      {method === "on_device" ? (
        <SignaturePad key={contactId} model={drawn} name={contact?.name ?? ""} />
      ) : (
        <FileField model={paper} label={t("The signed paper")} />
      )}
    </ClientsSheet>
  );
}

type Point = { x: number; y: number };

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
function SignaturePad({ model, name }: { model: FileModel; name: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<Point[][]>([]);
  const drawing = useRef(false);
  const [isEmpty, setIsEmpty] = useState(true);
  const [touched, setTouched] = useState(false);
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
    for (const stroke of strokes.current) drawStroke(context, stroke);
  }, []);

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
    canvas.current?.toBlob((picture) => picture && void model.choose(picture, "image/png"), "image/png");
  };
  const clear = () => {
    strokes.current = [];
    setIsEmpty(true);
    redraw();
    model.clear();
  };
  return (
    <div className="group">
      <div className="part-head">
        <h3 className="field-label group-note">{t("Signature of %@", name)}</h3>
        <LinkButton disabled={isEmpty || locked} onClick={clear}>
          {t("Clear")}
        </LinkButton>
      </div>
      {/* Said when the first line is written and when the pad is cleared. */}
      <span className="hidden-words" role="status">
        {touched ? (isEmpty ? t("Signature pad, empty") : t("Signature pad, signed")) : ""}
      </span>
      <canvas
        ref={canvas}
        className="signature"
        role="img"
        aria-label={isEmpty ? t("Signature pad, empty") : t("Signature pad, signed")}
        onPointerDown={(event) => {
          if (locked || (event.pointerType === "mouse" && event.button !== 0)) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          drawing.current = true;
          strokes.current.push([at(event)]);
          setIsEmpty(false);
          setTouched(true);
          redraw();
        }}
        onPointerMove={(event) => {
          if (!drawing.current) return;
          strokes.current.at(-1)?.push(at(event));
          redraw();
        }}
        onPointerUp={end}
        onPointerCancel={end}
      />
    </div>
  );
}
