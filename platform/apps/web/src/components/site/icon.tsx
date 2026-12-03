import type { ReactNode } from "react";

/** Line icons for the public site (16px grid, currentColor). Decorative: always aria-hidden. */
const PATHS: Record<string, ReactNode> = {
  check: <><path d="M3 8.5l3 3 7-7" /></>,
  x: <><path d="M4 4l8 8M12 4l-8 8" /></>,
  info: <><circle cx="8" cy="8" r="6.2" /><path d="M8 7.2v4M8 4.9v.1" /></>,
  warn: <><path d="M8 2.2L14.6 13.5H1.4z" /><path d="M8 6.5v3.2M8 11.6v.1" /></>,
  shield: <><path d="M8 1.8l5.2 2v4.1c0 3-2.2 5.3-5.2 6.3-3-1-5.2-3.3-5.2-6.3V3.8z" /></>,
  db: <><ellipse cx="8" cy="3.8" rx="5" ry="1.9" /><path d="M3 3.8v8.4c0 1 2.2 1.9 5 1.9s5-.9 5-1.9V3.8M3 8c0 1 2.2 1.9 5 1.9s5-.9 5-1.9" /></>,
  cpu: <><rect x="4" y="4" width="8" height="8" rx="1.5" /><path d="M6.5 1.5v2M9.5 1.5v2M6.5 12.5v2M9.5 12.5v2M1.5 6.5h2M1.5 9.5h2M12.5 6.5h2M12.5 9.5h2" /></>,
  flag: <><path d="M3.5 14V2.5M3.5 3h8l-1.6 2.7L11.5 8.5h-8" /></>,
  search: <><circle cx="7" cy="7" r="4.5" /><path d="M10.5 10.5L14 14" /></>,
  bell: <><path d="M8 2a4 4 0 0 0-4 4v2.5L2.8 11h10.4L12 8.5V6a4 4 0 0 0-4-4ZM6.5 13a1.6 1.6 0 0 0 3 0" /></>,
  chev: <><path d="M5 6.5l3 3 3-3" /></>,
  right: <><path d="M6 4l4 4-4 4" /></>,
  plus: <><path d="M8 3v10M3 8h10" /></>,
  home: <><path d="M2.5 7.5L8 3l5.5 4.5V13a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1z" /></>,
  folder: <><path d="M2 4.5a1 1 0 0 1 1-1h3.2l1.4 1.6H13a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z" /></>,
  plug: <><path d="M6 2v3M10 2v3M4.5 5h7v2.5a3.5 3.5 0 0 1-7 0zM8 11v3" /></>,
  cube: <><path d="M8 1.8l5.5 3v6.4L8 14.2l-5.5-3V4.8zM2.5 4.8L8 8l5.5-3.2M8 8v6.2" /></>,
  build: <><path d="M2.5 13.5h11M4 13.5V8l4-3 4 3v5.5M7 13.5v-3h2v3" /></>,
  wave: <><path d="M1.5 9c1.5-4 3-4 4.5 0s3 4 4.5 0 3-4 4 0" /></>,
  flask: <><path d="M6 2h4M6.5 2v4L2.8 12.4A1.2 1.2 0 0 0 3.8 14h8.4a1.2 1.2 0 0 0 1-1.6L9.5 6V2" /></>,
  net: <><circle cx="8" cy="3.5" r="1.8" /><circle cx="3" cy="12" r="1.8" /><circle cx="13" cy="12" r="1.8" /><path d="M7 5L4 10.4M9 5l3 5.4M4.8 12h6.4" /></>,
  rocket: <><path d="M9.5 2.5c2.5 0 4 1.5 4 4L8 12l-4-4zM4 8L2 9l1 3M8 12l-1 2-3-1M10.5 5.5v.1" /></>,
  pulse: <><path d="M1.5 8h3l1.5-4 3 8 1.5-4h4" /></>,
  store: <><path d="M2.5 6l1-3.5h9l1 3.5M2.5 6v7.5h11V6M2.5 6c0 1.2 1 2 2.2 2s2.1-.8 2.1-2c0 1.2 1 2 2.2 2s2.1-.8 2.1-2c0 1.2 1 2 2.2 2s2.2-.8 2.2-2" /></>,
  gavel: <><path d="M9 2l5 5M7.5 3.5l5 5M8.5 6.5L3 12l1 1 5.5-5.5M2 14.5h6" /></>,
  doc: <><path d="M4 1.8h5.5L12.5 5v9.2H4zM9.5 1.8V5h3M6 8.5h4.5M6 11h4.5" /></>,
  pie: <><path d="M8 1.8v6.2h6.2A6.2 6.2 0 1 1 8 1.8z" /><path d="M10 1.8a4.4 4.4 0 0 1 4.2 4.2H10z" /></>,
  users: <><circle cx="6" cy="5.5" r="2.3" /><path d="M1.8 13.5c.4-2.4 2.1-3.6 4.2-3.6s3.8 1.2 4.2 3.6M10.5 3.5a2.2 2.2 0 0 1 0 4.2M12 9.9c1.3.4 2 1.6 2.2 3.6" /></>,
  coin: <><circle cx="8" cy="8" r="6" /><path d="M10 5.8c-.5-.6-1.2-.8-2-.8-1.2 0-2 .6-2 1.5 0 2 4 1 4 3 0 .9-.8 1.5-2 1.5-.9 0-1.6-.3-2.1-.9M8 3.8V5M8 11v1.2" /></>,
  book: <><path d="M2.5 3c2-.8 3.8-.8 5.5.5v10c-1.7-1.3-3.5-1.3-5.5-.5zM13.5 3c-2-.8-3.8-.8-5.5.5v10c1.7-1.3 3.5-1.3 5.5-.5z" /></>,
  gear: <><circle cx="8" cy="8" r="2.2" /><path d="M8 1.8v1.7M8 12.5v1.7M1.8 8h1.7M12.5 8h1.7M3.6 3.6l1.2 1.2M11.2 11.2l1.2 1.2M3.6 12.4l1.2-1.2M11.2 4.8l1.2-1.2" /></>,
  eye: <><path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z" /><circle cx="8" cy="8" r="2" /></>,
  link: <><path d="M7 9a2.5 2.5 0 0 0 3.5 0l2.5-2.5A2.5 2.5 0 0 0 9.5 3L9 3.5M9 7a2.5 2.5 0 0 0-3.5 0L3 9.5A2.5 2.5 0 0 0 6.5 13l.5-.5" /></>,
  clock: <><circle cx="8" cy="8" r="6" /><path d="M8 4.5V8l2.5 1.5" /></>,
  retry: <><path d="M13 8a5 5 0 1 1-1.5-3.6M13 2.5v2.5h-2.5" /></>,
  pause: <><path d="M5.5 3.5v9M10.5 3.5v9" /></>,
  msg: <><path d="M2.5 3.5h11v7.5H7l-3 2.5V11H2.5z" /></>,
  dash: <><path d="M4 8h8" /></>,
  up: <><path d="M8 13V3M4 7l4-4 4 4" /></>,
  down: <><path d="M8 3v10M4 9l4 4 4-4" /></>,
  lockoff: <><rect x="3" y="7" width="10" height="7" rx="1.5" /><path d="M5.5 7V5a2.5 2.5 0 0 1 4.8-1" /></>,
  menu: <><path d="M2.5 4h11M2.5 8h11M2.5 12h11" /></>,
  dl: <><path d="M8 2.5v8M4.5 7L8 10.5 11.5 7M2.5 13.5h11" /></>,
  spark: <><path d="M8 1.5l1.5 4.9 4.9 1.6-4.9 1.5L8 14.5l-1.5-5L1.5 8l5-1.6z" /></>,
  arrow: <><path d="M3 8h10M9 4l4 4-4 4" /></>,
  lock: <><rect x="3" y="7" width="10" height="7" rx="1.5" /><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" /></>,
  chart: <><path d="M2 13.5h12M4 11l3-4 3 2 4-5" /></>,
  table: <><rect x="2" y="3" width="12" height="10" rx="1" /><path d="M2 6.5h12M6 3v10" /></>,
  upload: <><path d="M8 11V3M5 6l3-3 3 3M3 13.5h10" /></>,
};

export function SiteIcon({ name, size = 16 }: { name: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.5}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: "none" }}>
      {PATHS[name] ?? PATHS.info}
    </svg>
  );
}
