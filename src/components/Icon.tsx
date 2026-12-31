const PATHS = {
  refresh: "M20 11a8 8 0 0 0-14.3-4L4 9m0-5v5h5M4 13a8 8 0 0 0 14.3 4l1.7-2m0 5v-5h-5",
  bolt: "M13 3 5 13.5h6L10 21l9-11.5h-6.2L13 3Z",
  chart: "M5 20V11M12 20V4M19 20v-6",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  pencil: "m4 20 1-4L16 5l3 3L8 19l-4 1ZM13.5 7.5l3 3",
  check: "m5 12.5 4.5 4.5L19 7.5",
  close: "m6 6 12 12M18 6 6 18",
  plus: "M12 5v14M5 12h14",
  down: "m6 9.5 6 6 6-6",
  search: "m20 20-4-4M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Z",
  clock: "M12 7.5V12l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z",
  repeat: "M4 12V9a3 3 0 0 1 3-3h12m0 0-3-3m3 3-3 3M20 12v3a3 3 0 0 1-3 3H5m0 0 3 3m-3-3 3-3",
  gear: "M4 7h9M19 7h1M4 17h1M11 17h9M16 9.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM8 19.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z",
};

export type IconName = keyof typeof PATHS;

export function Icon({ name, className = "size-4.5" }: { name: IconName; className?: string }) {
  return (
    <svg className={`shrink-0 ${className}`} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={name === "more" ? 3 : 1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}
