import { useId, type ReactNode } from "react";
import { homewardPet, pathData } from "@/core/motion";

/**
 * The app's own line icons, drawn on a 24-unit square. They are decoration:
 * the words beside each one say what it means, so screen readers skip them.
 */
function Icon({ children, fill = false }: { children: ReactNode; fill?: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      fill={fill ? "currentColor" : "none"}
      stroke={fill ? "none" : "currentColor"}
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

export const ListIcon = () => (
  <Icon>
    <path d="M9 6h11M9 12h11M9 18h11" />
    <path d="M4.5 6h.01M4.5 12h.01M4.5 18h.01" strokeWidth="2.6" />
  </Icon>
);

export const CalendarIcon = () => (
  <Icon>
    <rect x="3.5" y="5" width="17" height="15.5" rx="3" />
    <path d="M3.5 10h17M8 3v4M16 3v4" />
  </Icon>
);

/** The Schnauzer of the drawn moments, standing: its body in one color, and its ear set apart by a thin gap. */
const schnauzer = homewardPet(0)
  .filter((piece) => piece.ink === "ink")
  .map((piece) => ({ data: pathData(piece.outline), apart: piece.apart }));

export function DogIcon() {
  const gap = useId();
  return (
    <svg viewBox="11 -4 118 118" aria-hidden="true" focusable="false" fill="currentColor">
      <mask id={gap} maskUnits="userSpaceOnUse" x="11" y="-4" width="118" height="118">
        <rect x="11" y="-4" width="118" height="118" fill="#fff" />
        {schnauzer.map(({ data, apart }) => (apart ? <path key={data} d={data} stroke="#000" strokeWidth="10" /> : null))}
      </mask>
      <g mask={`url(#${gap})`}>{schnauzer.map(({ data, apart }) => (apart ? null : <path key={data} d={data} />))}</g>
      {schnauzer.map(({ data, apart }) => (apart ? <path key={data} d={data} /> : null))}
    </svg>
  );
}

export const MoreIcon = () => (
  <Icon>
    <path d="M5.5 12h.01M12 12h.01M18.5 12h.01" strokeWidth="2.8" />
  </Icon>
);

export const Arrow = () => (
  <svg className="arrow" viewBox="0 0 8 14" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M1.5 1.5 6.5 7l-5 5.5" />
  </svg>
);

export const NoConnectionIcon = () => (
  <Icon>
    <path d="M4 4l16 16M8.5 15.5a5 5 0 0 1 5.3-1.1M5.2 12a9.6 9.6 0 0 1 3.3-2.2M2.5 8.5a14 14 0 0 1 3.2-2.3M10.5 5.2A14 14 0 0 1 21.5 8.5M14.2 9.2a9.6 9.6 0 0 1 4.6 2.8" />
    <path d="M12 19h.01" strokeWidth="2.6" />
  </Icon>
);

export const NoAnswerIcon = () => (
  <Icon>
    <path d="M7 18.5a4.5 4.5 0 0 1-.6-8.96 6 6 0 0 1 11.7 1.3A3.9 3.9 0 0 1 17.5 18.5" />
    <path d="M12 11.5v4M12 18.5h.01" />
  </Icon>
);

export const NoLocationIcon = () => (
  <Icon>
    <path d="M4 4l16 16M8.2 6.2A6 6 0 0 1 18 10.5c0 1.4-.6 2.9-1.5 4.4M14.3 17.9 12 20.5s-6-5.5-6-10c0-.7.1-1.3.3-1.9" />
  </Icon>
);

export const AttentionIcon = () => (
  <Icon>
    <circle cx="12" cy="12" r="8.500" />
    <path d="M12 7.8v5M12 16.2h.01" />
  </Icon>
);

/** Marks something staff must know before they handle the pet. */
export const CareIcon = () => (
  <Icon>
    <path d="M12 4.2 3.4 19h17.2L12 4.2Z" />
    <path d="M12 10v4.2M12 16.6h.01" />
  </Icon>
);

export const ChosenIcon = () => (
  <Icon fill>
    <path
      fillRule="evenodd"
      d="M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 0 0 0-19Zm4.56 7.3a.9.9 0 0 0-1.32-1.22l-4.3 4.64-1.9-1.9a.9.9 0 0 0-1.28 1.28l2.56 2.56a.9.9 0 0 0 1.3-.02l4.94-5.34Z"
    />
  </Icon>
);

export const NotChosenIcon = () => (
  <Icon>
    <circle cx="12" cy="12" r="8.500" />
  </Icon>
);

export const MinusIcon = () => (
  <Icon>
    <path d="M5.5 12h13" strokeWidth="2.2" />
  </Icon>
);

export const PlusIcon = () => (
  <Icon>
    <path d="M5.5 12h13M12 5.5v13" strokeWidth="2.2" />
  </Icon>
);
