"use client";

import { type CSSProperties, type Ref, useEffect, useRef, useState } from "react";
import logo from "@/brand/PomBop-Espresso.svg";
import logoOnDark from "@/brand/PomBop-Ivory.svg";
import velo from "@/brand/Velo-Espresso.svg";
import veloOnDark from "@/brand/Velo-Ivory.svg";
import { type Artwork, brandName, logoArt, nameTop, startingWidth, veloArt } from "@/core/brand";
import * as motion from "@/core/motion";
import type { Step } from "@/core/motion";
import { type Playing, run, useLessMotion } from "./motion";

/**
 * The official artwork: espresso on a light page, ivory on a dark one. Every
 * place that shows PomBop or Velo takes it from here.
 */

const files = {
  logo: { art: logoArt, light: logo, dark: logoOnDark },
  velo: { art: veloArt, light: velo, dark: veloOnDark },
} as const;

const percent = (part: number, whole: number) => `${(part / whole) * 100}%`;

/** Lays the file so that what is drawn fills the box, and the file's empty border takes no room. */
function inPlace({ file, drawn: [left, top, width, height] }: Artwork): CSSProperties {
  return { left: percent(-left, width), top: percent(-top, height), width: percent(file[0], width), height: percent(file[1], height) };
}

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
function Moving({ of, seconds, step, play = true, at, clip }: Playing & { of: keyof typeof files; seconds: number; step: (time: number) => Step; clip?: string }) {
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
  return <Picture ref={picture} of={of} className={fades ? "motion-fades" : undefined} style={{ ...inPlace(art), ...moved(art, step(at ?? (plays ? 0 : seconds))), clipPath: clip }} />;
}

const shape = ({ drawn }: Artwork): CSSProperties => ({ aspectRatio: `${drawn[2]} / ${drawn[3]}` });

/** The logo, Velo over the lettering. When it `arrives`, Velo trots onto the name, which is there from the start. */
export function Wordmark({ arrives = false, at }: { arrives?: boolean; at?: number }) {
  const art = logoArt;
  const feet = percent(art.file[1] - nameTop, art.file[1]);
  return (
    <span className="brand-art wordmark" style={shape(art)}>
      {arrives || at !== undefined ? (
        <>
          <Picture of="logo" alt={brandName} style={{ ...inPlace(art), clipPath: `inset(${percent(nameTop, art.file[1])} 0 0 0)` }} />
          <Moving of="logo" seconds={motion.lengths.veloArrives} step={motion.veloArrives} at={at} clip={`inset(0 0 ${feet} 0)`} />
        </>
      ) : (
        <Picture of="logo" alt={brandName} style={inPlace(art)} />
      )}
    </span>
  );
}

/** Velo alone, for a place too narrow for the logo. */
export function BrandSymbol() {
  return (
    <span className="brand-art brand-symbol" style={shape(veloArt)}>
      <Picture of="velo" alt={brandName} style={inPlace(veloArt)} />
    </span>
  );
}

/** The logo in the middle of the starting screen, as large as on the iPhone's launch screen. */
export function StartingLogo() {
  return <Picture of="logo" className="starting-logo" style={{ width: startingWidth }} />;
}

/** The day is empty: Velo trots in and stands. */
export function VeloArrives({ play, at }: Playing) {
  return (
    <span className="brand-art velo-arrives" style={shape(veloArt)} aria-hidden="true">
      <Moving of="velo" seconds={motion.lengths.veloArrives} step={motion.veloArrives} play={play} at={at} />
    </span>
  );
}

/** The last pet of the day has gone: Velo trots out to the right. The space it crossed stays, empty. */
export function VeloLeaves({ play, at }: Playing) {
  return (
    <span className="velo-leaves" aria-hidden="true">
      <span className="brand-art" style={shape(veloArt)}>
        <Moving of="velo" seconds={motion.lengths.veloLeaves} step={motion.veloLeaves} play={play} at={at} />
      </span>
    </span>
  );
}
