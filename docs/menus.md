# Menus: technical report

Malta & Gozo Blast Simulator, v1.0.3. This report covers every menu in the game: what it does, where its code lives, and how its parts connect.

| Menu | Markup | Logic | Style |
|---|---|---|---|
| Title menu | `index.html` `#title` | `public/js/pwa-client.js` (title menu IIFE) | `src/style.css` `#title`, `#t-card`, `.t-menu` |
| Floating attack menu | `index.html` `#fmenu` | `src/main.ts` (floating attack menu section), `src/strike.ts` | `src/style.css` `#fmenu`, `.fm-*` |
| Action button | `index.html` `#go`, `#abort` | `src/main.ts` `updateAction()`, `$("go").onclick` | `.action` |
| Panel (Results / Settings) | `index.html` `#panel` | `src/ui/shell.ts`, `src/main.ts` | `#panel`, `#tabs` |
| PWA dialogs | `index.html` `#nk-*` | `public/js/pwa-client.js`, `public/js/share.js` | PWA dialogs section of `style.css` |
| Top bar | `index.html` `#topbar` | `src/ui/shell.ts`, `src/main.ts` `setMode()` | `#topbar`, `#modes` |

---

## 1. Title menu

The first screen. It covers the whole map until the player presses Play.

**Buttons** (`.t-menu`):

| Button | id / hook | Action |
|---|---|---|
| ▶ Play | `#t-play` | Hides the title and pushes a history entry, so Android Back / browser Back returns to the title (`popstate` → `show(true)`). |
| Options | `#t-options` | Play, then clicks `#menu-btn` to open the Settings tab. |
| Share game | `[data-pwa-share]` | Opens the Share dialog: link, QR code, copy and native share. |
| Install app | `.pwa-install` | Only shown when `beforeinstallprompt` fired (Chrome, Edge, Android). On iOS the `.ios-hint` text shows instead. |
| Exit | `#t-exit` | `window.close()`. If the browser refuses, the goodbye screen `#t-bye` appears after 300 ms, with *Back to menu*. |

**Keys:** the arrow keys move focus between the buttons. Escape returns to the title from the map. Escape is ignored while flying, while the flight-controls overlay `#help-ov` is open, or while the attack menu is open, because there Escape belongs to the attack menu.

**Other ways in:** Settings → *Title menu* (`#to-menu`) calls `window.pwaShowMenu()`, which runs `history.back()`.

---

## 2. Floating attack menu (`#fmenu`)

The main game menu. Tapping anywhere on the map (land, sea or a factory beacon) opens it next to the tapped spot.

### 2.1 Look

There is no card behind the menu: only white pill buttons (`border-radius: 999px`) with black text float over the map. One `filter: drop-shadow(...)` on `#fmenu` gives every pill its shadow.

- Selected options (chosen countdown, current weapon, Next) are black with white text (`button.on`).
- Labels such as *Quantity* and *Countdown* sit on small white pills, so they can be read over any terrain.
- The close button `#m-close` is a red circle. The back button `#fm-back` is a white circle. It is hidden (`visibility: hidden`) on the first screen, so the header layout does not shift.
- The menu's font is `system-ui`, overriding the game's retro uppercase button style for buttons inside `#fmenu` only.

### 2.2 Screens

Each screen is a `.fm-screen[data-screen=…]`, and only one is visible at a time.

```
root ──Explode──▶ explode ──Type──▶ types   (scrollable list of explosives)
  │                  └────Extra──▶ xextra  (burst type, burst height)
  └───Weapon───▶ weapon  ──Type──▶ weapons (scrollable list, grouped)
                     └────Extra──▶ wextra  (strike.ts controls)
```

| Screen | Contents |
|---|---|
| `root` | 💥 Explode, 🚀 Weapon (`[data-act]`) |
| `explode` | Type row (opens `types`) · Quantity: − / number / + and log slider · Countdown chips 0 / 3 / 5 / 10 · Extra, Next |
| `types` | One pill per entry in `EXPLOSIVES` (`src/sim/blastPhysics.ts`), labelled `name · RE x`. A tap selects it and returns to `explode`. |
| `xextra` | Burst type (ground / elevated). Burst height (m) only shows for an elevated burst. |
| `weapon` | Type row (opens `weapons`), weapon note (`#fm-note`), Extra, Next |
| `weapons` | Group headings (`GROUPS` in `strike.ts`: Bombs, Missiles & rockets, Nuclear, Guns & mortars) with one pill per weapon, labelled `name · size`. The current weapon is marked `.on`. A tap selects it and returns to `weapon`. |
| `wextra` | Built by `createStrike()`: bomb release altitude, speed and heading, or gun/rocket range and bearing (whichever fits the weapon) · salvo · spread · fuze (impact or 30 / 100 / 300 / 550 m airburst) · time scale · follow-shot camera |

### 2.3 Navigation model

State in `src/main.ts`:

```ts
let stack = ["root"];          // screen history; top = visible screen
let anchor = { x, y };         // screen point of the last tap
let act: "explode" | "weapon" | null;
let ready = false;             // true after Next: the action button is armed
```

One delegated click listener on `#fmenu` handles everything:

| Element clicked | Effect |
|---|---|
| `[data-go=name]` | `goScreen(name)`: push and show. |
| `[data-act=explode\|weapon]` | Sets `act`, resets the stack to `["root", act]`, shows that screen, refreshes the HUD prediction. |
| `.fm-next` | `ready = true`, hides the menu, collapses the panel, shows the action button. |
| `#fm-back` | `backScreen()`: pop. Going back to `root` clears `act`. |
| `#m-close` | `clearTarget()`: drops the target, hides the menu and the reticle, disarms. |
| Escape | Same as Back. On `root` it is the same as ✕. |

`showScreen()` toggles `hidden` on the screens, refreshes the weapon label and note, builds the weapon list the first time it opens, then calls `placeMenu()`, so the menu is repositioned whenever its height changes.

### 2.4 Placement (`placeMenu()`)

1. Measure the menu.
2. If it fits to the right of the tap (18 px gap), put it there. Otherwise, if it fits to the left, put it there, centred vertically on the tap.
3. On screens too narrow for either side (phones): put it centred horizontally, above the tap if there is more room above, otherwise below.
4. Clamp it inside the viewport: 8 px margins, and never under the top bar.

`max-height: calc(100dvh - var(--top) - 16px)`. Each screen scrolls vertically (`overflow-y: auto`) and never sideways. Lists are capped at `min(60dvh, 440px)`.

### 2.5 Opening and re-opening

`pointerup` on the canvas (when it was not a drag) calls `select(site, {x: clientX, y: clientY})`:

- **On a beacon** (only when *Show fireworks factories* is on): the factory site is the target.
- **Anywhere else:** the target is a custom site named *Target* or *Sea target*, with the nearest locality and lat/lon.

`select()` resets `act = null` and `ready = false`, so a new tap always opens on `root` (Explode / Weapon). It is ignored during a countdown. The orange ground reticle marks the target.

### 2.6 Controls and their bindings

| Control | Element | Binding |
|---|---|---|
| Explosive type | hidden `<select id="expl">` | List pills set `expl.value`, then `sync()`. `#fm-type` shows the label, `#re-val` the RE factor. |
| Quantity number | `#neq-n` (1 – 1,000,000 kg) | `input` → moves the slider (log scale) → `sync()`. |
| Quantity slider | `#neq-r` (0 – 1000) | `kg = 50 × 1000^(v/1000)` (about 50 kg to 50 t across the slider). The number box accepts any value. |
| − / + | `#q-minus`, `#q-plus` | `stepQty()`: step = 10^floor(log10 v), so 24 → 34 / 14 and 100 → 200 / 90. Clamped to 1 – 10⁶. |
| Countdown | `#cd-chips [data-s]` → hidden `#dl` | Sets `dl.value`. `sync()` marks the active chip `.on`. |
| Burst | `#burst`, `#h-n` | `sync()` shows `#h-row` only for an elevated burst. |
| Weapon | hidden `<select id="st-w">` in `strike.ts` | `strike.setWeapon(id)` sets it and fires `input`, which calls `strike.onChange` → `updateHud()`. |

Ids are unchanged from the earlier tab layout, so `input()`, `predict()` and the blast code read the same elements as before.

### 2.7 Prediction while choosing

`predict()` gives the blast input that the HUD and the reticle rings show before firing:

- **Explode:** the quantity, explosive, burst type and height from the menu.
- **Weapon:** `warhead(weapon)` plus the fuze height. Nuclear weapons use `yieldKt × 10⁶` kg of TNT.

The panel's summary line updates live, for example *Target · 1,000 kg · 0.3 psi to …*.

---

## 3. Action button (`#go` / `#abort`)

`updateAction()` shows `#go` only when there is a target, `ready` is true, no countdown is running and the mode is Map. It reads 💥 Detonate (Explode) or 🚀 Fire (Weapon).

- **Detonate:** with countdown 0 it explodes at once. Otherwise it starts the countdown (big number `#count`, ticking sound) and collapses the panel. `#abort` replaces it until the countdown ends.
- **Fire:** `strike.fire(x, z)` solves the bomb drop point or the gun/rocket elevation for the target and launches the salvo. Messages go to the toast. If *follow shot* is on, the camera chases the newest round; dragging switches to a free orbit that rides along with the round.

After Next, a tap on the map only moves the target and reopens the menu on `root`. Choosing again and pressing Next re-arms the button.

---

## 4. Panel: Results and Settings (`#panel`)

- **Phones:** a bottom sheet with three snaps, peek / half / full (`src/ui/shell.ts`). Drag the grip or the summary line, or tap to toggle peek ↔ half. It collapses on its own when something explodes or Next is pressed.
- **Desktop and landscape phones:** docked on the left. `#collapse` (‹) tucks it away.
- **Results** (default tab): the HUD table of distances for each overpressure ring, ring visibility checkboxes, *Reset map*.
- **Settings:** Check for updates, Share game, Install app, Title menu, wind speed and direction, *Show fireworks factories* (default off, saved as `fw-map.factories`), quality, pixel size, visual scale, camera shake, flight assist and controls, help, version.

---

## 5. PWA dialogs

These come from pwa-kit's `pwa-ui.html`, recoloured orange on navy. The kit's template was truncated, so the Share dialog markup was completed here from the ids `share.js` uses.

| Dialog | id | Purpose |
|---|---|---|
| Confirm | `#nk-confirm` | In-app yes/no, used before an update. Escape cancels. |
| Update progress | `#nk-progress` | Bytes downloaded / total, from `js/boot/sizes.js`. |
| Update strip | `#nk-strip` | "New version ready" bar. |
| Offline badge | `#nk-offline` | Shown when there is no network. The game keeps working from the cache. |
| Share | `#nk-share` | Link, QR code (qrcode-generator 2.0.4), Copy, native Share, Close. |

---

## 6. Top bar

☰ opens or toggles the panel. **Map · Fly** switches modes: Fly hides the top bar, panel and action button (`body.flying`) and has its own touch controls. The speaker button mutes sound.

---

## 7. Files touched by the menu system

- `index.html`: all markup above.
- `src/main.ts`: target picking, the floating menu (stack, placement, lists, quantity, countdown), the action button, the HUD.
- `src/strike.ts`: weapon state, the `wextra` screen, `fire()`, the follow camera. Exports `GROUPS` and `size`.
- `src/ui/shell.ts`: panel snaps, tabs, mode switch.
- `src/style.css`: the floating attack menu section (`#fmenu`), title menu, PWA dialogs.
- `public/js/pwa-client.js`: title menu, install, update, Escape handling.

## 8. Known limits

- On small phones a tall screen (Explode, Extra) can cover the tapped spot and run over the bottom panel. Its screen scrolls.
- The quantity slider covers about 50 kg to 50 t. Larger or smaller amounts need the number box or − / +.
- Not yet tested on real devices: iOS Safari's `100dvh` and touch scrolling inside lists.
