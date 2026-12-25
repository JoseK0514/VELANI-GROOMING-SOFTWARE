"use client";

import { useEffect, useMemo, useRef } from "react";
import { type FileModel, type Redraw, typeOf } from "@/core/clientsFile";
import type { ClientsWork } from "@/core/clientsSend";
import { clientsWorkLine, fileNotice, problemNotice } from "@/core/clientsWords";
import type { Notice } from "@/core/stepWords";
import { currentLocale, t } from "@/core/words";
import { LinkButton, Paw, StatusNote, useModel } from "./parts";

/** Draws a photo again with the browser's own canvas. */
export const redrawInBrowser: Redraw = async (photo, longestSide) => {
  try {
    const picture = await createImageBitmap(photo);
    const scale = Math.min(1, longestSide / Math.max(picture.width, picture.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(picture.width * scale));
    canvas.height = Math.max(1, Math.round(picture.height * scale));
    canvas.getContext("2d")?.drawImage(picture, 0, 0, canvas.width, canvas.height);
    picture.close();
    return await new Promise((resolve) => canvas.toBlob((blob) => resolve(blob ?? undefined), "image/jpeg", 0.85));
  } catch {
    return undefined;
  }
};

const sizeText = (bytes: number): string =>
  t("%@ MB", new Intl.NumberFormat(currentLocale(), { maximumFractionDigits: 1, minimumFractionDigits: 1 }).format(Math.max(0.1, bytes / 1024 / 1024)));

/** Takes a photo with the camera or a file that is already there, and shows it until its record is saved. */
export function FileField({ model: given, label, takesPDF = false }: { model: FileModel; label: string; takesPDF?: boolean }) {
  const model = useModel(given);
  const camera = useRef<HTMLInputElement>(null);
  const files = useRef<HTMLInputElement>(null);
  const bytes = model.file?.bytes;
  const isPhoto = model.file !== undefined && model.file.type !== "application/pdf";
  const preview = useMemo(() => (bytes && isPhoto ? URL.createObjectURL(bytes) : undefined), [bytes, isPhoto]);
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);

  const took = (input: HTMLInputElement) => {
    const file = input.files?.[0];
    if (file) void model.choose(file, typeOf(file.type, file.name));
    // The same file can be chosen again after it was turned down.
    input.value = "";
  };
  const onItsWay = model.step === "sending" || model.step === "saving" || model.step === "saved";
  return (
    <div className="group">
      <h3 className="field-label group-note">{label}</h3>
      <div className="file-box">
        {model.step === "preparing" ? (
          <p className="file-line" role="status">
            <Paw />
            <span>{t("Getting the file ready")}</span>
          </p>
        ) : model.file ? (
          <>
            {preview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img className="file-preview arriving" src={preview} alt={t("The photo to send")} />
            ) : null}
            <p className="file-line">
              <span>{model.file.type === "application/pdf" ? "PDF" : t("Photo")}</span>
              <span className="quiet numbers">{sizeText(model.file.bytes.size)}</span>
            </p>
            {/* The bar has its place before anything is sent, so the dialog does not grow under a finger. */}
            <progress className={onItsWay ? "on" : ""} max={1} value={model.progress} aria-label={t("Sent")} aria-hidden={onItsWay ? undefined : true} />
          </>
        ) : (
          <p className="file-line quiet">{takesPDF ? t("A photo or a PDF, up to 20 MB.") : t("A photo, up to 20 MB.")}</p>
        )}
        <div className="file-ways">
          <LinkButton className="camera-way" disabled={model.isBusy || onItsWay} onClick={() => camera.current?.click()}>
            {t("Take a photo")}
          </LinkButton>
          <LinkButton disabled={model.isBusy || onItsWay} onClick={() => files.current?.click()}>
            {model.file ? t("Choose another file") : t("Choose a file")}
          </LinkButton>
        </div>
      </div>
      {model.problem ? (
        <div className="arriving">
          <StatusNote kind="failed" notice={problemNotice(model.problem)} />
        </div>
      ) : null}
      <input ref={camera} hidden type="file" accept="image/*" capture="environment" aria-label={t("Take a photo")} onChange={(event) => took(event.target)} />
      <input
        ref={files}
        hidden
        type="file"
        accept={takesPDF ? "image/*,.heic,.heif,application/pdf" : "image/*,.heic,.heif"}
        aria-label={t("Choose a file")}
        onChange={(event) => took(event.target)}
      />
    </div>
  );
}

/** What a dialog with a file shows on its button and above it. */
export function fileProgress(model: FileModel, work: ClientsWork): { working?: string; notice?: Notice } {
  return {
    working: model.step === "sending" ? t("Sending the file") : model.step === "saving" ? clientsWorkLine(work) : undefined,
    notice: model.step === "failed" && model.failure ? fileNotice(model.failure, work) : undefined,
  };
}
