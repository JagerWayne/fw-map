/** Next value after pressing a step button: clamped to [min, max], or wrapped around when `wrap` (compass headings). */
export function nextValue(v: number, dir: 1 | -1, amount: number, min: number, max: number, wrap: boolean): number {
  const n = v + dir * amount;
  if (!wrap) return Math.min(max, Math.max(min, n));
  const span = max - min + 1;
  return ((((n - min) % span) + span) % span) + min;
}

const SIZES = [100, 10, 1]; // « ‹‹ ‹ ... multiples of the control's own step

/**
 * Compact stepper over an existing <input type=number|range> or <select>: `TITLE` above, then `[‹‹‹][‹‹][‹] value [›][››][›››]`
 * (lists get `[‹] value [›]`). The original element stays in the DOM, hidden, and receives value + `input` events, so existing code keeps working.
 */
export function stepper(el: HTMLInputElement | HTMLSelectElement, title: string): HTMLElement {
  const box = document.createElement("div");
  box.className = "stp";
  const isList = el instanceof HTMLSelectElement;
  const min = isList ? 0 : +(el.min || 0), max = isList ? el.options.length - 1 : +(el.max || 100), unit = isList ? 1 : +(el.step || 1) || 1;
  const wrap = isList ? true : max - min === 359; // 0..359 headings wrap; everything else clamps
  const sizes = isList ? [1] : SIZES.filter((s) => s * unit <= max - min);
  const out = document.createElement("output"), txt = document.createElement("span"), cap = document.createElement("div");
  cap.className = "stp-t"; out.className = "stp-v"; txt.className = "stp-txt"; out.append(txt);
  if (isList) { // the small ⌄ opens the native picker of the original <select>
    const dd = document.createElement("button");
    dd.type = "button"; dd.className = "stp-dd"; dd.textContent = "⌄"; dd.setAttribute("aria-label", `Choose ${title}`);
    dd.onclick = () => { try { (el as HTMLSelectElement).showPicker(); } catch { el.focus(); } };
    out.append(dd);
  }
  const btn = (dir: 1 | -1, s: number) => {
    const b = document.createElement("button");
    b.type = "button"; b.dataset.dir = String(dir); b.dataset.s = String(s);
    b.textContent = dir < 0 ? "‹".repeat(Math.log10(s) + 1) : "›".repeat(Math.log10(s) + 1);
    b.setAttribute("aria-label", `${dir < 0 ? "Decrease" : "Increase"} ${title} by ${s * unit}`);
    return b;
  };
  const row = document.createElement("div");
  row.className = "stp-row";
  row.append(...sizes.map((s) => btn(-1, s)), out, ...[...sizes].reverse().map((s) => btn(1, s)));
  box.append(cap, row);

  const cur = () => (isList ? (el as HTMLSelectElement).selectedIndex : +el.value);
  const show = () => {
    cap.textContent = title;
    if (isList) {
      const o = (el as HTMLSelectElement).selectedOptions[0], g = o?.parentElement instanceof HTMLOptGroupElement ? o.parentElement.label : "";
      txt.textContent = o?.textContent ?? ""; if (g) cap.textContent = `${title} · ${g}`;
    } else txt.textContent = Number(el.value).toLocaleString();
  };
  const step = (dir: 1 | -1, s: number) => {
    const v = nextValue(cur(), dir, s * unit, min, max, wrap);
    if (v === cur()) return;
    if (isList) (el as HTMLSelectElement).selectedIndex = v; else el.value = String(v);
    el.dispatchEvent(new Event("input", { bubbles: true })); show();
  };
  // press once to step, hold to repeat
  let t = 0, iv = 0;
  const stop = () => { clearTimeout(t); clearInterval(iv); };
  row.addEventListener("pointerdown", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("button");
    if (!b?.dataset.dir) return; // the dropdown button handles its own click
    e.preventDefault(); stop();
    const dir = +b.dataset.dir! as 1 | -1, s = +b.dataset.s!;
    step(dir, s);
    t = window.setTimeout(() => { iv = window.setInterval(() => step(dir, s), 90); }, 420);
  });
  for (const ev of ["pointerup", "pointercancel", "pointerleave"]) row.addEventListener(ev, stop);
  addEventListener("blur", stop);
  row.addEventListener("keydown", (e) => { // keyboard: Enter / Space on a focused button steps once
    const b = (e.target as HTMLElement).closest<HTMLElement>("button");
    if (b?.dataset.dir && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); step(+b.dataset.dir! as 1 | -1, +b.dataset.s!); }
  });
  el.addEventListener("input", show); el.addEventListener("change", show);
  // lists keep their <select> rendered (invisible, under the value) so showPicker() has something to anchor to
  if (isList) { el.before(box); box.append(el); el.classList.add("stp-native"); } else { el.hidden = true; el.before(box); }
  if (isList) box.style.position = "relative";
  show();
  return box;
}

/** Mount a stepper on every control under `root` that has a data-title. */
export function mountSteppers(root: ParentNode) {
  for (const el of root.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-title]")) stepper(el, el.dataset.title!);
}
