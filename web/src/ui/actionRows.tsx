"use client";

import { MovingRows } from "./clientsParts";
import { Paw } from "./parts";

export interface ActionRow {
  id: string;
  title: string;
  /** What the person should know before they choose it. */
  note?: string;
  /** Cannot be taken back with one press. */
  destructive?: boolean;
  /** What is being saved, in place of the title. */
  working?: string;
  onAct: () => void;
}

/**
 * What else can be done with what a page shows. Each step is a row of a card,
 * in line with the rest of the page. The ones that cannot be taken back stand
 * in a card of their own, so a finger does not find them by mistake.
 */
export function ActionRows({ rows, disabled = false }: { rows: ActionRow[]; disabled?: boolean }) {
  return (
    <div className="action-rows">
      {[rows.filter((row) => !row.destructive), rows.filter((row) => row.destructive)].map((group, index) => (
        <MovingRows key={index} items={group} keyOf={(row) => row.id}>
          {(row) => (
            <button
              type="button"
              className={`row action-row${row.destructive ? " destructive" : ""}`}
              disabled={disabled && !row.working}
              // The row keeps the keyboard's place while it works. Pressing it again does nothing.
              aria-disabled={row.working ? true : undefined}
              aria-busy={row.working ? true : undefined}
              onClick={row.working ? undefined : row.onAct}
            >
              {row.working ? (
                <span className="row-working" role="status">
                  <Paw />
                  {row.working}
                </span>
              ) : row.note ? (
                <span className="row-main">
                  {row.title}
                  <span className="quiet">{row.note}</span>
                </span>
              ) : (
                row.title
              )}
            </button>
          )}
        </MovingRows>
      ))}
    </div>
  );
}
