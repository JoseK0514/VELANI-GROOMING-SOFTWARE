import { useId, type ReactNode } from "react";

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

/** A dog for the clients' place: its body in one color, and its ear set apart by a thin gap. It is an icon and not Velo. */
const dog = [
  { apart: false, data: "M88 62C88 74 92 85 93 101C93 103 93 104 94.5 104C97 104 102 104 104 104C107 104 105 98 101.5 95C103 85 104 74 104 62C100 60 92 60 88 62Z" },
  { apart: false, data: "M26 62C26 74 25.5 85 30 101C30 103 30 104 31.5 104C34 104 39 104 41 104C44 104 42 98 38.5 95C36.5 85 46 74 46 62C41 60 31 60 26 62Z" },
  { apart: false, data: "M30 54C27 51.9 23.1 50.8 20 47C16.4 42.5 15 39.6 14 34C13.3 30 13.3 27.1 16 24C17.6 22.2 20.6 23 22 25C24.8 29.1 22.3 32.8 25 37C28.2 42 32.7 44 36 47C34.2 49.1 31.8 51.9 30 54Z" },
  { apart: false, data: "M19 60C19 72 18.5 84 23 101C23 103 23 104 24.5 104C27 104 32 104 34 104C37 104 35 98 31.5 95C29.5 84 39 72 39 60C34 58 24 58 19 60Z" },
  { apart: false, data: "M92 60C92 72 96 84 97 101C97 103 97 104 98.5 104C101 104 106 104 108 104C111 104 109 98 105.5 95C107 84 108 72 108 60C104 58 96 58 92 60Z" },
  { apart: false, data: "M20 52C24 47.2 27.9 46.2 34 45C42.6 43.3 47.2 45.4 56 45C63.2 44.6 67.3 45.7 74 43C78.7 41.1 79.1 37.3 83 34C86.3 31.2 87.7 28.7 92 28C97.6 27 101.6 26.4 106 30C109.8 33.2 108.4 37.1 109 42C109.6 46.8 109.6 49.2 109 54C108.4 58.9 109.2 62.2 106 66C101.8 70.9 98.3 72.7 92 74C85.7 75.3 82.4 73 76 72C69.6 71 66.5 69.4 60 69C52.8 68.6 49.2 69.3 42 70C36.4 70.5 33.5 73.4 28 72C23 70.8 19.9 68.8 18 64C16.2 59.5 16.9 55.7 20 52Z" },
  { apart: false, data: "M86.27 36.22C84.42 33.02 83.34 31.34 82.72 27.71C82.19 24.76 82.47 23 83.57 20.22C84.71 17.24 85.76 15.82 88.19 13.76C90.69 11.71 92.41 11.25 95.46 10.28C98.33 9.38 99.88 9.3 102.86 9.27C105.4 9.26 106.83 9.19 109.12 10.18C111.02 11.02 111.85 12.65 113.03 13.7C112.51 14.48 111.82 15.51 111.3 16.28C113.16 16.18 115.01 15.96 117.49 15.95C119.72 15.96 120.95 15.71 123.09 16.28C124.8 16.75 125.93 17.06 126.94 18.56C127.75 19.82 127.43 20.83 127.13 22.28C126.84 23.72 125.95 24.51 125.44 25.47C125.93 27.68 127.28 29.84 127.07 32.84C126.81 36.26 126.42 38.27 124.39 41.05C122.94 42.99 121.38 44 118.95 43.82C116.46 43.64 116.14 41.17 113.8 40.36C111.46 39.55 110.04 39.63 107.58 40.07C104.01 40.69 102.61 42.38 99.04 43C96.09 43.52 94.2 44.18 91.58 42.77C88.58 41.19 87.97 39.11 86.27 36.22Z" },
  { apart: true, data: "M85.82 15.75C87.2 13.82 88.07 11.41 90.44 9.3C92.46 7.52 93.86 6.89 96.49 6.19C98.2 5.73 99.32 5.73 100.86 6.58C102.2 7.38 102.63 8.35 102.89 9.89C103.16 11.37 103.15 12.48 103.09 13.6C103.02 14.73 102.83 15.85 102.66 17.35C102.49 18.85 102.43 20.03 102.24 21.22C102.05 22.35 101.8 23.48 101.19 24.88C100.76 26.02 99.96 27.3 98.81 26.87C97.36 26.26 96.51 25.5 95.71 24.55C94.86 23.66 94.19 22.64 92.95 21.59C90.16 19.19 87.96 17.5 85.82 15.75Z" },
];

export function DogIcon() {
  const gap = useId();
  return (
    <svg viewBox="11 -4 118 118" aria-hidden="true" focusable="false" fill="currentColor">
      <mask id={gap} maskUnits="userSpaceOnUse" x="11" y="-4" width="118" height="118">
        <rect x="11" y="-4" width="118" height="118" fill="#fff" />
        {dog.map(({ data, apart }) => (apart ? <path key={data} d={data} stroke="#000" strokeWidth="10" /> : null))}
      </mask>
      <g mask={`url(#${gap})`}>{dog.map(({ data, apart }) => (apart ? null : <path key={data} d={data} />))}</g>
      {dog.map(({ data, apart }) => (apart ? <path key={data} d={data} /> : null))}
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

/** The same two marks where several can be chosen. */
export const CheckedIcon = () => (
  <Icon fill>
    <path
      fillRule="evenodd"
      d="M6.5 3A3.5 3.5 0 0 0 3 6.500v11A3.5 3.5 0 0 0 6.500 21h11a3.500 3.500 0 0 0 3.500-3.500v-11A3.500 3.500 0 0 0 17.500 3h-11Zm10.060 6.800a.9.9 0 0 0-1.320-1.220l-4.300 4.640-1.900-1.900a.9.9 0 0 0-1.280 1.280l2.560 2.560a.9.9 0 0 0 1.300-.02l4.940-5.340Z"
    />
  </Icon>
);

export const NotCheckedIcon = () => (
  <Icon>
    <rect x="3.75" y="3.75" width="16.5" height="16.5" rx="3" />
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
