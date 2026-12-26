"use client";

import { useEffect, useRef, useState } from "react";
import type { ClientsAPI } from "@/core/clients";
import { PetFaces } from "@/core/petFaces";
import type { DayVisit } from "@/core/salon";

const kept = new WeakMap<ClientsAPI, Map<string, PetFaces>>();

/** One set of addresses for each salon, for as long as the person is signed in. */
export function facesOf(clients: ClientsAPI, businessId: string): PetFaces {
  const salons = kept.get(clients) ?? new Map<string, PetFaces>();
  kept.set(clients, salons);
  const faces = salons.get(businessId) ?? new PetFaces(clients, businessId);
  salons.set(businessId, faces);
  return faces;
}

/**
 * A small photo to know the pet by. Its place always has the same size and
 * starts with the pet's initial, which stays when there is no photo or it does
 * not open. The photo is asked for only once its row is seen.
 */
export function PetFace({ visit, faces, large = false }: { visit: Pick<DayVisit, "petName" | "photoId">; faces: PetFaces; large?: boolean }) {
  const { photoId } = visit;
  const place = useRef<HTMLSpanElement>(null);
  const [address, setAddress] = useState<string>();
  const [isShown, setShown] = useState(false);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!photoId || !place.current) return;
    let current = true;
    const look = new IntersectionObserver(
      (seen) => {
        if (!seen.some((one) => one.isIntersecting)) return;
        look.disconnect();
        faces.address(photoId).then(
          (found) => current && setAddress(found),
          // The initial says enough. Nothing here is worth stopping for.
          () => {},
        );
      },
      { rootMargin: "120px" },
    );
    look.observe(place.current);
    return () => {
      current = false;
      look.disconnect();
    };
  }, [photoId, faces, tries]);
  return (
    <span ref={place} className={`face${large ? " large" : ""}`} aria-hidden="true">
      <span>{visit.petName.trim().charAt(0).toUpperCase()}</span>
      {address ? (
        // The address is private and short-lived, so the picture comes straight from storage.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={address}
          alt=""
          decoding="async"
          className={isShown ? "on" : undefined}
          onLoad={() => setShown(true)}
          onError={() => {
            if (photoId) faces.forget(photoId);
            setAddress(undefined);
            setShown(false);
            // The address may have stopped working. One new one is asked for.
            if (tries === 0) setTries(1);
          }}
        />
      ) : null}
    </span>
  );
}
