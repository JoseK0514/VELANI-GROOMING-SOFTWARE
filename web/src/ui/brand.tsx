"use client";

import { type CSSProperties, type Ref, useEffect, useRef, useState } from "react";
import logo from "@/brand/PomBop-Espresso.svg";
import logoOnDark from "@/brand/PomBop-Ivory.svg";
import velo from "@/brand/Velo-Espresso.svg";
import veloOnDark from "@/brand/Velo-Ivory.svg";
import { type Artwork, brandName, logoArt, veloArt } from "@/core/brand";
import * as motion from "@/core/motion";
import type { Step } from "@/core/motion";
import { type Playing, run, useLessMotion } from "./motion";

/**
 * The official artwork: espresso on a light page, ivory on a dark one. Every
 * place that shows PomBop or Velo takes it from here. Where a file lies in its
 * box is in globals.css: the page from the server may carry no style of its own.
 */

const files = {
  logo: { art: logoArt, light: logo, dark: logoOnDark },
  velo: { art: veloArt, light: velo, dark: veloOnDark },
} as const;

const percent = (part: number, whole: number) => `${(part / whole) * 100}%`;

/** Moves the picture so that Velo is where the step says. */
function moved({ file, velo: [left, top, width, height] }: Artwork, step: Step): CSSProperties {
  return {
    transform: `translate(${percent(step.x * width, file[0])}, ${percent(step.y * width, file[1])}) rotate(${step.degrees}deg)`,
    transformOrigin: `${percent(left + width / 2, file[0])} ${percent(top + height, file[1])}`,
    opacity: step.opacity,
  };
}

function Picture({ of, alt = "", style, className, ref }: { of: keyof typeof files; alt?: string; style?: CSSProperties; className?: string; ref?: Ref<HTMLElement> }) {
  const { light, dark } = files[of];
  return (
    <picture ref={ref} className={className} style={style}>
      <source srcSet={dark.src} media="(prefers-color-scheme: dark)" />
      <img src={light.src} alt={alt} width={light.width} height={light.height} />
    </picture>
  );
}

/** A picture whose Velo moves for a moment, then stands still. With less motion it fades in at rest. */
function Moving({ of, seconds, step, play = true, at, part }: Playing & { of: keyof typeof files; seconds: number; step: (time: number) => Step; part?: string }) {
  const less = useLessMotion();
  const [isOver, setIsOver] = useState(false);
  const picture = useRef<HTMLElement>(null);
  const plays = at === undefined && play && !less && !isOver;
  const { art } = files[of];
  useEffect(() => {
    const element = picture.current;
    if (!plays || !element?.parentElement) return;
    // Its place is watched and not the picture, which starts outside the page.
    return run(element.parentElement, seconds, (time) => Object.assign(element.style, moved(art, step(time))), () => setIsOver(true));
  }, [plays, seconds, step, art]);
  const fades = at === undefined && play && less;
  return <Picture ref={picture} of={of} className={[part, fades ? "motion-fades" : ""].filter(Boolean).join(" ") || undefined} style={moved(art, step(at ?? (plays ? 0 : seconds)))} />;
}

/** The logo, Velo over the lettering. When it `arrives`, Velo trots onto the name, which is there from the start. */
export function Wordmark({ arrives = false, at }: { arrives?: boolean; at?: number }) {
  return (
    <span className="brand-art logo-art wordmark">
      {arrives || at !== undefined ? (
        <>
          <Picture of="logo" alt={brandName} className="logo-name" />
          <Moving of="logo" seconds={motion.lengths.veloArrives} step={motion.veloArrives} at={at} part="logo-velo" />
        </>
      ) : (
        <Picture of="logo" alt={brandName} />
      )}
    </span>
  );
}

/** Velo alone, for a place too narrow for the logo. */
export function BrandSymbol() {
  return (
    <span className="brand-art velo-art brand-symbol">
      <Picture of="velo" alt={brandName} />
    </span>
  );
}

/** The logo in the middle of the starting screen, as large as on the iPhone's launch screen. */
export function StartingLogo() {
  return <Picture of="logo" className="starting-logo" />;
}

/** The day is empty: Velo trots in and stands. */
export function VeloArrives({ play, at }: Playing) {
  return (
    <span className="brand-art velo-art velo-arrives" aria-hidden="true">
      <Moving of="velo" seconds={motion.lengths.veloArrives} step={motion.veloArrives} play={play} at={at} />
    </span>
  );
}

/** The last pet of the day has gone: Velo trots out to the right. The space it crossed stays, empty. */
export function VeloLeaves({ play, at }: Playing) {
  return (
    <span className="velo-leaves" aria-hidden="true">
      <span className="brand-art velo-art">
        <Moving of="velo" seconds={motion.lengths.veloLeaves} step={motion.veloLeaves} play={play} at={at} />
      </span>
    </span>
  );
}
