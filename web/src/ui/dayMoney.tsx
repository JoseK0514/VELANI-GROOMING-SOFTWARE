"use client";

import { useEffect, useState } from "react";
import { dayTitle, unread } from "@/core/bookingWords";
import { DayMoneyModel, type DayMoneyStart } from "@/core/dayMoneyModel";
import { type DayMethod, inCountingOrder } from "@/core/paymentsMoney";
import { payMethodName, signedMoney } from "@/core/paymentsWords";
import { t } from "@/core/words";
import { NothingRead } from "./bookingParts";
import { Arrow } from "./icons";
import { InfoButton, type ScreenInfo } from "./info";
import { Fact, LinkButton, StatusNote, useModel, WorkingLine } from "./parts";
import type { PlaceProps } from "./place";

const aboutTheDay = (): ScreenInfo => ({
  title: t("About the day's money"),
  items: [
    { head: t("The day it was received"), text: t("Money counts on the day it was received, even when the visit was on another day.") },
    { head: t("Undone entries"), text: t("A payment, tip or refund that was undone does not count.") },
    { head: t("The total"), text: t("Payments and tips, less refunds. Deposits are payments.") },
  ],
});

/** What the salon received on one day, by the way it was paid. Owners and front desk count the drawer with it. */
export function DayMoney({ session, salon, router, memory, start }: PlaceProps & { /** For scenes. */ start?: DayMoneyStart }) {
  const [made] = useState(() => new DayMoneyModel(session, salon, memory, start));
  const model = useModel(made);
  useEffect(() => {
    const again = () => {
      if (document.visibilityState === "visible") void model.load();
    };
    again();
    document.addEventListener("visibilitychange", again);
    window.addEventListener("online", again);
    return () => {
      document.removeEventListener("visibilitychange", again);
      window.removeEventListener("online", again);
    };
  }, [model]);
  const { place } = router.route;
  return (
    <div className="list">
      <header className="page-head">
        <LinkButton className="back" onClick={() => router.go({ place: place === "more" ? "more" : "today" })}>
          <Arrow />
          {place === "more" ? t("More") : t("Today")}
        </LinkButton>
        <div className="title-line">
          <h1>{t("Day's money")}</h1>
          <InfoButton info={aboutTheDay()} />
        </div>
        {model.locations.length > 1 && model.location ? (
          <select className="location" aria-label={t("Location")} value={model.location.id} onChange={(event) => void model.choose(event.target.value)}>
            {model.locations.map((location) => (
              <option key={location.id} value={location.id}>
                {location.name}
              </option>
            ))}
          </select>
        ) : null}
      </header>
      <Day model={model} />
    </div>
  );
}

function Day({ model }: { model: DayMoneyModel }) {
  const { day, money, failure } = model;
  const retry = () => void model.load();
  if (!day || !model.location) {
    if (failure) return <NothingRead failure={failure} offline={t("The day's money needs a connection to be read.")} onRetry={retry} />;
    return (
      <div className="center" role="status">
        <WorkingLine>{t("Getting the day's money")}</WorkingLine>
      </div>
    );
  }
  return (
    <>
      <section className="card day-total">
        <div className="days-head">
          <h2 aria-live="polite">{dayTitle(day)}</h2>
          <span className="days-turn">
            <button type="button" className="turn back-turn" aria-label={t("Previous day")} onClick={() => void model.move(-1)}>
              <Arrow />
            </button>
            <button type="button" className="turn" aria-label={t("Next day")} disabled={!model.canGoForward} onClick={() => void model.move(1)}>
              <Arrow />
            </button>
          </span>
        </div>
        {money && money.methods.length > 0 ? (
          <dl className="day-net enter" key={day}>
            <dt>{t("Total for the day")}</dt>
            <dd className="numbers">{signedMoney(money.netCents)}</dd>
          </dl>
        ) : money ? (
          <p className="day-net enter" key={day}>
            {model.isToday ? t("No money recorded yet today.") : t("No money was recorded this day.")}
          </p>
        ) : failure ? null : (
          <div className="day-net">
            <WorkingLine>{t("Getting the day's money")}</WorkingLine>
          </div>
        )}
        {model.isToday ? null : (
          <div className="day-back">
            <LinkButton onClick={() => void model.show(model.today)}>{t("Go to today")}</LinkButton>
          </div>
        )}
      </section>
      {failure ? (
        <div className="stale enter">
          <StatusNote kind="review" notice={unread(failure)} actionTitle={t("Try again")} onAction={retry} />
        </div>
      ) : null}
      {money ? inCountingOrder(money.methods).map((one) => <Method key={`${day}/${one.method}`} one={one} />) : null}
    </>
  );
}

function Method({ one }: { one: DayMethod }) {
  return (
    <section className="card enter">
      <h2 className="total">
        <span>{payMethodName(one.method)}</span>
        <span>{signedMoney(one.netCents)}</span>
      </h2>
      <dl className="day-lines">
        {one.paymentCents > 0 ? <Fact label={t("Payments")} value={signedMoney(one.paymentCents)} tone="numbers" /> : null}
        {one.tipCents > 0 ? <Fact label={t("Tips")} value={signedMoney(one.tipCents)} tone="numbers" /> : null}
        {one.refundCents > 0 ? <Fact label={t("Refunds")} value={signedMoney(-one.refundCents)} tone="numbers" /> : null}
      </dl>
    </section>
  );
}
