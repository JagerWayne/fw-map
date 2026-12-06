export type Mode = "map" | "fly";
type Snap = "peek" | "half" | "full";

const byId = (id: string) => document.getElementById(id)!;
/** Desktop and landscape phones dock the panel at the side; portrait phones get a bottom sheet. Keep in sync with style.css. */
const SIDE = matchMedia("(min-width: 900px), (orientation: landscape) and (max-height: 560px)");
const PEEK_H = 64;
const DESKTOP = () => innerWidth >= 900; // only desktop keeps the panel open; phones (any orientation) favour the view

/** Page chrome: top bar mode switch, tabbed panel (bottom sheet with peek/half/full snaps, or side dock), summary line. */
export function createShell() {
  const panel = byId("panel"), grip = byId("grip"), peekLine = byId("peek-line");
  let snap: Snap = "peek";
  let onMode: (m: Mode) => void = () => {};
  let onSheet = () => {};
  const vv = window.visualViewport;
  const vh = () => vv?.height ?? innerHeight;

  const heightOf = (s: Snap) => (s === "peek" ? PEEK_H : s === "half" ? Math.round(vh() * 0.46) : vh() - 60);
  const applyH = (h: number) => document.documentElement.style.setProperty("--sheet-h", SIDE.matches ? "0px" : `${h}px`);
  function setSnap(s: Snap) {
    snap = s; panel.classList.toggle("peek", s === "peek"); applyH(heightOf(s));
    if (s !== "peek" && !DESKTOP()) onSheet(); // sheet pulled up: the attack menu steps aside
    byId("collapse").textContent = SIDE.matches ? "‹" : "⌄";
  }
  function showTab(name: string) {
    for (const b of document.querySelectorAll<HTMLElement>("#tabs [data-tab]")) b.classList.toggle("on", b.dataset.tab === name);
    for (const t of document.querySelectorAll<HTMLElement>(".tab")) t.hidden = t.id !== "tab-" + name;
  }

  // drag the grip / summary line to resize; a tap toggles peek <-> half
  let drag: { id: number; y: number; h: number; moved: boolean } | null = null;
  for (const handle of [grip, peekLine]) {
    handle.addEventListener("pointerdown", (e) => {
      if (SIDE.matches) { if (snap === "peek") setSnap("half"); return; }
      drag = { id: e.pointerId, y: e.clientY, h: heightOf(snap), moved: false };
      handle.setPointerCapture(e.pointerId); panel.classList.add("dragging");
    });
    handle.addEventListener("pointermove", (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dy = e.clientY - drag.y;
      if (Math.abs(dy) > 6) drag.moved = true;
      if (!drag.moved) return;
      const h = Math.max(PEEK_H, Math.min(heightOf("full"), drag.h - dy));
      panel.classList.toggle("peek", h < PEEK_H + 30); applyH(h);
    });
    const end = (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.id) return;
      panel.classList.remove("dragging");
      if (!drag.moved) setSnap(snap === "peek" ? "half" : "peek");
      else { // snap to the nearest stop
        const h = drag.h - (e.clientY - drag.y);
        const best = (["peek", "half", "full"] as Snap[]).reduce((a, b) => (Math.abs(heightOf(b) - h) < Math.abs(heightOf(a) - h) ? b : a));
        setSnap(best);
      }
      drag = null;
    };
    handle.addEventListener("pointerup", end); handle.addEventListener("pointercancel", end);
  }

  byId("tabs").addEventListener("click", (e) => {
    const t = (e.target as HTMLElement).dataset.tab;
    if (t) showTab(t);
  });
  byId("collapse").onclick = () => setSnap("peek");
  byId("menu-btn").onclick = () => api.open("settings");
  byId("modes").addEventListener("click", (e) => {
    const m = (e.target as HTMLElement).dataset.mode as Mode | undefined;
    if (m) onMode(m);
  });
  // iOS Safari: toolbars change the visual viewport without a window resize; --vvh / --vv-b keep the sheet and #go on screen
  const syncVv = () => {
    const h = vh(), top = vv?.offsetTop ?? 0, root = document.documentElement.style;
    root.setProperty("--vvh", `${h}px`); root.setProperty("--vv-b", `${Math.max(0, innerHeight - h - top)}px`);
  };
  vv?.addEventListener("resize", () => { syncVv(); setSnap(snap); }); vv?.addEventListener("scroll", syncVv); syncVv();
  addEventListener("resize", () => setSnap(snap));
  SIDE.addEventListener("change", () => setSnap(snap));

  const api = {
    get side() { return SIDE.matches; },
    /** Open the panel on a tab. On a phone in portrait, `s` picks the sheet height. */
    open(tab: string, s: Snap = "half") { showTab(tab); if (snap === "peek" || s === "full") setSnap(s); },
    /** Get the panel out of the way of the view (phones only; the desktop dock stays open). */
    collapse() { if (!DESKTOP()) setSnap("peek"); },
    peek(text: string) { peekLine.textContent = text; },
    setMode(m: Mode) { for (const b of document.querySelectorAll<HTMLElement>("#modes [data-mode]")) b.classList.toggle("on", b.dataset.mode === m); },
    set onMode(f: (m: Mode) => void) { onMode = f; },
    set onSheet(f: () => void) { onSheet = f; },
  };
  setSnap(DESKTOP() ? "half" : "peek");
  showTab("results");
  return api;
}
