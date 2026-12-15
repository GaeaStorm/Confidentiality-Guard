import lens from "../static/lens.svg";

// Only bundled artwork and fixed labels use markup. Drafts and findings use text nodes.
export const brand = `${lens}<span class="wordmark"><span>Local</span> <span>Lens</span></span>`;

const paths = {
  compare: "M12 3v18m-4-15H5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h3m8-12h3a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-3",
  edit: "m14 5 5 5M4 21l5-1L21 8a2 2 0 0 0 0-3l-2-2a2 2 0 0 0-3 0L4 15Z",
  more: "M5 12h.1M12 12h.1M19 12h.1",
  expand: "m6 15 6-6 6 6",
  shield: "M12 2 21 5v6q0 7-9 11-9-4-9-11V5Z M8 9h8M8 13h5",
  lock: "M6 10h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Zm2 0V7a4 4 0 1 1 8 0v3m-4 4v3",
  settings: "M10 2h4l.7 2.5 2.1 1.2 2.5-.6 2 3.5-1.8 1.9v3l1.8 1.9-2 3.5-2.5-.6-2.1 1.2L14 22h-4l-.7-2.5-2.1-1.2-2.5.6-2-3.5 1.8-1.9v-3L2.7 8.6l2-3.5 2.5.6 2.1-1.2ZM16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0",
  check: "M5 12l4 4 10-10",
  allow: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M7.5 12l3 3 6-6",
  sanitize: "M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M19 9v5m0 3v.2",
  flag: "M10.3 4a2 2 0 0 1 3.4 0l8 14a2 2 0 0 1-1.7 3H4a2 2 0 0 1-1.7-3ZM12 9v4m0 3v.3",
  block: "M8 2h8l6 6v8l-6 6H8l-6-6V8ZM8 12h8",
  info: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 11v5m0-9v.3",
  left: "m15 5-7 7 7 7",
  right: "m9 5 7 7-7 7",
  arrow: "M4 12h16m-7-7 7 7-7 7",
  close: "M6 6l12 12M18 6 6 18",
  minus: "M5 12h14",
  plus: "M5 12h14m-7-7v14",
  grip: "M9 5v.5M9 12v.5M9 19v.5M15 5v.5M15 12v.5M15 19v.5",
  laptop: "M4 17V5h16v12M2 19h20M9 11l2 2 4-4",
  prompt: "M4 4h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9l-6 4v-4a2 2 0 0 1-1-2V6a2 2 0 0 1 2-2ZM7 9h10M7 13h6",
  file: "M5 2h9l5 5v15H5ZM14 2v6h5M9 12h6m-6 4h4",
  copy: "M9 8h12v13H9zM15 5V3H3v13h3",
  undo: "M9 5 3 11l6 6M4 11h10a7 7 0 0 1 7 7",
  redo: "m15 5 6 6-6 6M20 11H10a7 7 0 0 0-7 7",
  upload: "M4 15v5h16v-5m-8 0V3M6 9l6-6 6 6",
  download: "M4 16v5h16v-5m-8-13v12M6 9l6 6 6-6",
  palette: "M12 2a10 10 0 1 0 0 20c4 0 0-6 4-6h2c7 0 4-14-6-14ZM7 10v.3m4-4v.3m5 1v.3",
  history: "M3 11a9 9 0 1 1 2 7M3 5v6h6m3-4v6l4 2",
  fit: "M3 9V5h4m10 0h4v4m0 6v4h-4M7 19H3v-4M8 12h8",
};

type IconName = keyof typeof paths | "lens";
export const icon = (name: IconName): string => name === "lens" ? lens :
  `<svg aria-hidden="true" class="icon ${name}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${name === "more" || name === "grip" ? 3.5 : 1.8}" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;

export const mountIcons = (root: ParentNode = document): void => {
  root.querySelectorAll<HTMLElement>(".brand").forEach(element => { element.innerHTML = brand; });
  root.querySelectorAll<HTMLElement>("[data-icon]").forEach(element => {
    element.innerHTML = icon(element.dataset.icon as IconName);
  });
};
