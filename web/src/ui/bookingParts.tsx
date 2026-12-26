"use client";

import { type MouseEvent, type RefObject, useLayoutEffect, useRef } from "react";
import { type Gap, type OpenTimes, startOf, sameTime } from "@/core/booking";
import { addDays, dayNumber, weekdayOf } from "@/core/bookingDates";
import type { TimeChoice } from "@/core/bookingModel";
import { dayLabel, gapText, monthTitle, timeOf, unread, weekdayShort } from "@/core/bookingWords";
import type { Failure } from "@/core/failure";
import { t } from "@/core/words";
import type { Notice } from "@/core/stepWords";
import { Arrow, NoAnswerIcon, NoConnectionIcon, NoLocationIcon } from "./icons";
import { LinkButton, PrimaryButton, StatusNote } from "./parts";

/** One of two or three ways to look at the same thing. */
export function Segments<T extends string>({ label, options, chosen, onChoose }: { label: string; options: { id: T; title: string }[]; chosen: T; onChoose: (id: T) => void }) {
  return (
    <div className="segments" role="group" aria-label={label}>
      {options.map((option) => (
        <button key={option.id} type="button" data-title={option.title} aria-pressed={option.id === chosen} onClick={() => onChoose(option.id)}>
          {option.title}
        </button>
      ))}
    </div>
  );
}

/**
 * A week or a month of days, one of them chosen. The arrow keys move between
 * days, and Tab leaves the grid.
 */
export function Days({
  days,
  day,
  today,
  isClosed,
  countOn,
  notBefore,
  onChoose,
  onMove,
  previous,
  next,
}: {
  days: string[];
  day: string;
  today: string;
  isClosed: (day: string) => boolean;
  /** How many pets are booked on a day. Left out, the days show no numbers. */
  countOn?: (day: string) => number | undefined;
  /** Days before this one cannot be chosen. */
  notBefore?: string;
  onChoose: (day: string) => void;
  onMove: (by: 1 | -1) => void;
  previous: string;
  next: string;
}) {
  const grid = useRef<HTMLDivElement>(null);
  const first = days[0] ?? day;
  const last = days.at(-1) ?? day;
  const blocked = (one: string) => notBefore !== undefined && one < notBefore;
  const move = (event: React.KeyboardEvent) => {
    const steps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    const step = steps[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const other = addDays(day, step);
    if (blocked(other)) return;
    onChoose(other);
    // The day may be in the next week, which is drawn after this.
    requestAnimationFrame(() => grid.current?.querySelector<HTMLButtonElement>(`[data-day="${other}"]`)?.focus());
  };
  return (
    <div className={`days${countOn ? "" : " no-counts"}`}>
      <div className="days-head">
        <h2 aria-live="polite">{monthTitle(days.length > 7 ? first : day)}</h2>
        <span className="days-turn">
          <button type="button" className="turn back-turn" aria-label={previous} disabled={blocked(addDays(first, -1))} onClick={() => onMove(-1)}>
            <Arrow />
          </button>
          <button type="button" className="turn" aria-label={next} onClick={() => onMove(1)}>
            <Arrow />
          </button>
        </span>
      </div>
      <div className="days-grid names" aria-hidden="true">
        {[0, 1, 2, 3, 4, 5, 6].map((weekday) => (
          <span key={weekday}>{weekdayShort(addDays(first, weekday - weekdayOf(first)))}</span>
        ))}
      </div>
      <div className="days-grid" role="group" aria-label={monthTitle(day)} ref={grid} onKeyDown={move} key={`${first}/${last}`}>
        {days.map((one, index) => {
          const closed = isClosed(one);
          const count = countOn?.(one);
          return (
            <button
              key={one}
              type="button"
              className={`day${closed ? " closed" : ""}${one === today ? " today-day" : ""}`}
              style={index === 0 ? { gridColumnStart: weekdayOf(one) + 1 } : undefined}
              data-day={one}
              aria-pressed={one === day}
              aria-current={one === today ? "date" : undefined}
              aria-label={dayLabel(one, count, closed)}
              tabIndex={one === day ? 0 : -1}
              disabled={blocked(one)}
              onClick={() => onChoose(one)}
            >
              <span className="day-number numbers">{dayNumber(one)}</span>
              {countOn ? <span className="day-count numbers">{count || ""}</span> : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Every open time of the day, under the groomer it is with. While they are
 * read again the ones on screen stay in place, and cannot be pressed.
 */
export function Times({
  open,
  zone,
  usualId,
  usualNote,
  choice,
  isReading,
  onChoose,
  empty,
}: {
  open: OpenTimes | undefined;
  zone: string;
  /** The groomer who stands first, and why. */
  usualId?: string;
  usualNote: string;
  choice: TimeChoice | undefined;
  isReading: boolean;
  onChoose: (choice: TimeChoice) => void;
  /** What to say when the day has no time at all. */
  empty: string;
}) {
  if (!open) {
    return (
      <div className="times-wait" role="status">
        <span className="hidden-words">{t("Getting the open times")}</span>
        {[0, 1, 2, 3, 4, 5, 6, 7].map((index) => (
          <span className="time-blank" key={index} />
        ))}
      </div>
    );
  }
  const anyOpen = open.groomers.some((entry) => entry.times.length > 0);
  return (
    <div className={`times${isReading ? " reading" : ""}`} aria-busy={isReading}>
      {isReading ? (
        <span className="hidden-words" role="status">
          {t("Getting the open times")}
        </span>
      ) : null}
      {!anyOpen ? <p className="group-note">{empty}</p> : null}
      {open.groomers.map((entry) => (
        <section key={entry.groomer.id} className="groomer-times" aria-label={entry.groomer.name}>
          <h3>
            {entry.groomer.name}
            {entry.groomer.id === usualId ? <small>{usualNote}</small> : null}
          </h3>
          {entry.times.length === 0 ? (
            <p className="group-note">{t("No open times this day.")}</p>
          ) : (
            (["window", "exact"] as const).map((kind) => {
              const times = entry.times.filter((time) => time.dropOff.kind === kind);
              if (times.length === 0) return null;
              return (
                <div key={kind} className={`time-grid ${kind}`}>
                  {times.map((time) => {
                    const chosen = choice?.groomer.id === entry.groomer.id && sameTime(choice.dropOff, time.dropOff);
                    return (
                      <button
                        key={startOf(time.dropOff).getTime()}
                        type="button"
                        className="time-choice"
                        aria-pressed={chosen}
                        disabled={isReading}
                        onClick={() => onChoose({ groomer: entry.groomer, dropOff: time.dropOff })}
                      >
                        <span className="numbers">{timeOf(time.dropOff, zone)}</span>
                        <small className="numbers">{t("%lld places", time.placesLeft)}</small>
                      </button>
                    );
                  })}
                </div>
              );
            })
          )}
        </section>
      ))}
    </div>
  );
}

/**
 * Keeps a long form still while a part of it gets shorter, such as the times
 * of another day. A page that ends above the bottom of the screen is pulled
 * down by the browser, and what the finger is on moves with it. So the form
 * stays at least as tall as what is on the screen of it.
 */
export function useSteadyEnd(form: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const element = form.current;
    const page = element?.closest<HTMLElement>(".sheet-body");
    if (!element || !page) return;
    const hold = () => {
      const seen = page.getBoundingClientRect().bottom - element.getBoundingClientRect().top;
      element.style.setProperty("min-height", `${Math.max(0, Math.min(Math.floor(seen), element.offsetHeight))}px`);
    };
    hold();
    const watch = new ResizeObserver(hold);
    watch.observe(element);
    page.addEventListener("scroll", hold, { passive: true });
    return () => {
      watch.disconnect();
      page.removeEventListener("scroll", hold);
    };
  }, [form]);
}

/**
 * Keeps what was pressed under the finger while the part above it changes
 * size, as the dates do when a service changes. The part above stays at least
 * as tall as it has to, and the page moves along with the rest. It is let go
 * of when something above is pressed.
 */
export function useSteadyStart(form: RefObject<HTMLElement | null>, above: RefObject<HTMLElement | null>) {
  const pressed = useRef<{ element: Element; place: number }>(undefined);
  const placeOf = (element: Element) => element.getBoundingClientRect().top - (form.current?.getBoundingClientRect().top ?? 0);
  const pageOf = () => form.current?.closest<HTMLElement>(".sheet-body");
  const hold = (event: MouseEvent) => {
    const element = (event.target as Element).closest("button");
    const part = above.current;
    if (!element || !part) return;
    pressed.current = { element, place: placeOf(element) };
    part.style.setProperty("min-height", `${part.offsetHeight}px`);
    // The browser may keep the page still by itself, and both together would move it twice.
    pageOf()?.style.setProperty("overflow-anchor", "none");
  };
  const letGo = () => {
    pressed.current = undefined;
    above.current?.style.removeProperty("min-height");
    pageOf()?.style.removeProperty("overflow-anchor");
  };
  useLayoutEffect(() => {
    const { current: last } = pressed;
    const page = pageOf();
    if (!last?.element.isConnected || !page) return;
    const place = placeOf(last.element);
    if (place !== last.place) page.scrollTop += place - last.place;
    last.place = place;
    // What was left empty over it goes as far as the page can follow.
    const part = above.current;
    if (!part) return;
    const kept = part.offsetHeight;
    part.style.setProperty("min-height", "0");
    const empty = Math.min(kept - part.offsetHeight, page.scrollTop);
    part.style.setProperty("min-height", `${kept - empty}px`);
    page.scrollTop -= empty;
    last.place = placeOf(last.element);
  });
  return { hold, letGo };
}

/** Gray rows in the size of the choices on their way, so nothing under them moves when they arrive. */
export function HeldChoices({ count, label }: { count: number; label: string }) {
  return (
    <div className="card held" role="status" aria-label={label}>
      {Array.from({ length: count }, (_, index) => (
        <div className="pick" key={index} aria-hidden="true">
          <i className="bar" />
        </div>
      ))}
    </div>
  );
}

/** What the server just saved, in words that name it. */
export function SavedNote({ notice }: { notice: Notice }) {
  return (
    <div className="saved-note">
      <StatusNote kind="done" notice={notice} />
    </div>
  );
}

/** A part of a page that could not be read, with a way to try again. */
export function Unread({ notice, onRetry }: { notice: Notice; onRetry: () => void }) {
  return (
    <div className="stale enter" role="alert">
      <p>
        <strong>{notice.head}</strong> <span className="quiet">{notice.detail}</span>
      </p>
      <LinkButton onClick={onRetry}>{t("Try again")}</LinkButton>
    </div>
  );
}

/** Why a page has nothing to show: its first read failed. */
export function NothingRead({ failure, offline, onRetry }: { failure: Failure; /** What the page needs a connection for. */ offline: string; onRetry: () => void }) {
  if (failure.kind === "refused") return <Unread notice={unread(failure)} onRetry={onRetry} />;
  const kind = failure.kind;
  return (
    <div className="center enter">
      {kind === "offline" ? <NoConnectionIcon /> : kind === "notFound" ? <NoLocationIcon /> : <NoAnswerIcon />}
      <h2>{kind === "offline" ? t("No connection") : kind === "notFound" ? t("No location in use") : t("The server did not answer")}</h2>
      <p>{kind === "offline" ? offline : kind === "notFound" ? t("This salon has no location in use. Ask its owner to add one.") : t("Try again in a moment.")}</p>
      {kind === "notFound" ? null : <PrimaryButton onClick={onRetry}>{t("Try again")}</PrimaryButton>}
    </div>
  );
}

/** What an owner still has to set up, in place of a calendar nobody could book on. */
export function MissingSetup({ gaps, isOwner, onOpen }: { gaps: Gap[]; isOwner: boolean; /** Opens the page where an owner adds it. */ onOpen?: (page: string) => void }) {
  return (
    <section className="group enter">
      <h2 className="group-title">{t("This salon cannot take bookings yet")}</h2>
      <ul className="card">
        {gaps.map((gap) =>
          isOwner && onOpen ? (
            <li key={gap}>
              <button type="button" className="row missing-row" onClick={() => onOpen(pageFor[gap])}>
                <span className="row-main">{gapText(gap)}</span>
                <Arrow />
              </button>
            </li>
          ) : (
            <li className="plain" key={gap}>
              {gapText(gap)}
            </li>
          ),
        )}
      </ul>
      {!isOwner ? <p className="group-note">{t("Ask an owner to add what is missing.")}</p> : onOpen ? null : <p className="group-note">{t("Add what is missing in More.")}</p>}
    </section>
  );
}

const pageFor: Record<Gap, string> = {
  hours: "hours",
  dropOffTimes: "hours",
  services: "services",
  prices: "services",
  groomers: "team",
  groomerServices: "team",
  shifts: "team",
};
