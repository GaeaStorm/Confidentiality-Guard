export interface Appearance {
  theme: "system" | "light" | "dark";
  opaque: boolean;
  showLens?: boolean;
}

export const defaults: Appearance = { theme: "system", opaque: false };

export function bindAppearance(root = document.documentElement, signal?: AbortSignal, onLoad?: (value: Appearance) => void) {
  const system = matchMedia("(prefers-color-scheme: dark)");
  let current = defaults;
  const apply = () => {
    root.dataset.appearance = current.theme;
    root.dataset.theme = current.theme === "system" ? (system.matches ? "dark" : "light") : current.theme;
    root.toggleAttribute("data-opaque", current.opaque);
    root.toggleAttribute("data-hide-lens", current.showLens === false);
  };
  const update = (value?: Appearance) => {
    current = value ?? defaults;
    apply();
    onLoad?.(current);
  };
  const changed = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === "local" && changes.appearance) update(changes.appearance.newValue as Appearance | undefined);
  };
  apply();
  system.addEventListener("change", apply, signal ? { signal } : {});
  if (typeof chrome === "undefined" || !chrome.storage) return;
  chrome.storage.onChanged.addListener(changed);
  signal?.addEventListener("abort", () => chrome.storage.onChanged.removeListener(changed), { once: true });
  void chrome.storage.local.get("appearance").then(data => update(data.appearance as Appearance | undefined));
}
