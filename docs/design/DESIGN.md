# SwiftDrop design system

One look for the customer app, the merchant portal and the admin console. It follows the structure of the
[Globera logistics template](https://globera-tambe.framer.website/) (white logo tile, red bar, photo-led hero, square
corners, large light headlines, dark sections) and is written for a Sri Lankan courier: Colombo, Kandy, Galle and
Jaffna, real photographs, plain words.

- Code: `frontend/projects/shared/` (`styles/` CSS, `assets/img/` photos, icons and favicon, `assets/fonts/`).
- Live reference: `frontend/projects/shared/preview/index.html` (serve the `shared` folder with any static server,
  for example `python -m http.server 4310` inside `frontend/projects/shared`, then open `/preview/index.html`).
- Every app imports it in `src/styles.css`: `@import '../../shared/styles/swiftdrop-ui.css';`

## 1. What the interface must never do

These came from the first review of the old UI and are rules for every page.

1. **Show internals.** No UUIDs, database ids, port numbers, host names, service names ("Identity service",
   "Member 2", "port 8081"), token or key material (except once, in the dialog that creates a key), correlation ids,
   enum names (`IN_TRANSIT`), raw ISO timestamps, or raw HTTP errors. People see a tracking number, an order number,
   a name, a date like `5 Dec 2026, 2:40 pm`, and money like `LKR 1,240.00`.
   - If support really needs an id (admin audit entries, webhook deliveries), put it inside a closed
     `Technical details` disclosure, shortened to 8 characters with a copy button, never in the main table or title.
   - The merchant developer docs may show the public API base URL and sample ids inside code samples, and the key and
     webhook pages may show key prefixes, client ids and HTTP status codes. Nowhere else. Mark those elements with the
     attribute `data-technical` so the automated leak scan skips them.
2. **Fake content.** No "simulator", "demo", "live demo" labels, no hard-coded sample parcels, addresses, phone
   numbers, statistics or testimonials. Show real data from the API, or an honest empty state.
3. **Leave people guessing.** Every field has a visible label, a realistic example as placeholder, a hint when the
   rule is not obvious, and an error that says how to fix it (see section 6).
4. **Break on a phone.** Every page works from 360 px wide with no sideways scrolling (see section 5).
5. **Fight the theme.** The UI is one light theme. Never rely on `prefers-color-scheme`; never write a colour that
   is not a token (`#hex`, `rgb()` only inside `rgb(... / alpha)` of an existing token colour is tolerated).

## 2. Voice

Write for the person using the screen, in plain English, sentence case, active voice.

- Buttons say what happens: `Book a delivery`, `Track parcel`, `Get price`, `Save changes`, `Cancel booking`, `Create order`.
  Never `Submit`, `OK`, `Click here`. The same action keeps the same name everywhere (the button says `Cancel booking`,
  the toast says `Booking cancelled`).
- Errors say what went wrong and what to do next. They do not apologise and are never vague.
  `We could not find that parcel. Check the tracking number and try again.`
- Empty screens invite the next step: icon, one line, one button. `No deliveries yet. Book your first parcel and it will show up here.`
- Use the vocabulary people use: parcel, delivery, rider (courier in the courier app), pick-up, drop-off, fare/price,
  receipt, business (merchant is fine in the merchant portal itself), order.
- Status words: `Booked`, `Rider assigned`, `Picked up`, `In transit`, `Out for delivery`, `Delivered`, `Cancelled`,
  `Delivery failed`, `Returned`, `Rescheduled`.
- Dates `5 Dec 2026, 2:40 pm`; money `LKR 1,240.00`; weight `1.5 kg`; phone `077 123 4567`.
- Contact details that may be shown: `hello@swiftdrop.lk`, "every day, 8 am to 8 pm". Do not invent phone numbers or street addresses.

## 3. Visual language

| Thing | Rule |
|---|---|
| Colour | Red `--sd-red` (#d9290f) for the one thing to do and for the brand bar; ink `--sd-ink` (#161616) for text, dark sections and the sidebar; white and warm paper `--sd-paper` (#f6f5f2) for surfaces. Status colours only for status (`--tone-*`). |
| Type | DM Sans (variable) for everything, DM Mono for tracking numbers and codes (`.ref`). Headlines weight 400 with tight tracking (`--tracking-display`), UI titles weight 500. Body 16 px, line height 1.55, lines under 70 characters. |
| Shape | Square corners everywhere (`--radius-*` are 0). Round only avatars, dots and chips. Flat surfaces with 1 px lines; shadows only for floating things (header, menus, dialogs). |
| Photography | Real photographs in `assets/img/photos/` (see `CREDITS.md` there). Warm, documentary, people at work. Heroes and banners sit under a dark gradient scrim for white text. Never stock-smile collages, never AI images. |
| Icons | Lucide line icons from the sprite `img/icons.svg`, 1.75 stroke. One size per context. Never emoji. |
| Motion | One orchestrated moment: the hero text settles in on load. Everything else only answers an action (hover, open, expand). No scroll-reveal on every section. `prefers-reduced-motion` is honoured by the base stylesheet. |
| Emphasis | Spend the red in one place per screen. Do not add gradients, glass, glows or decorative blobs. |

Section rhythm on marketing-style pages: hero, white section, paper section, dark section, white section, footer.
Labels above headings (`.eyebrow`) only where they name something (a category, a stage). Numbered markers only for
a real sequence (`.steps`).

## 4. Using the stylesheet

`swiftdrop-ui.css` = `fonts` + `tokens` + `base` + `layout` + `components` + `utilities`. The old class names used by
the three apps (`btn`, `btn-primary`, `card`, `badge--*`, `table`, `alert--*`, `toolbar`, `tabs`, `form-group`, `field`,
`page`, `stack`, `cluster`, `grid-2`, ...) still work and now look right. Prefer these building blocks over component CSS:

| Need | Use |
|---|---|
| Page width | `.container` (`--narrow`, `--form`, `--wide`), `.section` (`--paper`, `--dark`, `--red`, `--tight`) |
| Heading block | `.section-head` (`--center`), `.eyebrow`, `.title-xl`, `.title-lg`, `.lead` |
| Layout | `.grid-2/3/4`, `.grid-auto`, `.split` (`--reverse`), `.stack`, `.cluster` |
| App page | `.page`, `.page--narrow`, `.page--medium`, `.page__header` / `.page-head` (title block + actions) |
| Buttons | `.btn` + `.btn-primary` / `-secondary` / `-dark` / `-light` / `-outline-light` / `-ghost` / `-danger`, `.btn-sm`, `.btn-lg`, `.btn-block`, `.btn--arrow`, `.icon-btn`, `.link-button`, `.link-arrow` |
| Forms | `.field` (`.field__label`, `.field__req`, `.field__opt`, `.field__hint`, `.field__error`), `.input` or a bare `input/select/textarea`, `.input-group` + `.input-group__affix`, `.option-grid` + `.option`, `.checkbox`, `.form-grid` (+ `.span-2`), `.form-section`, `.form-actions` |
| Surfaces | `.card` (`--paper`, `--dark`, `--red`, `--interactive`), `.tile`, `.photo-card`, `.kpi`, `.stat`, `.feature` |
| Status | `.badge` + `.badge--created|assigned|picked_up|in_transit|out_for_delivery|delivered|cancelled|failed|returned` or `--success|warning|danger|info|neutral|brand`, `.badge--dot`, `.tag`, `.chip` |
| Data | `.table-wrap` > `.table` (+ `.table--stacked`, `.num`), `.toolbar` + `.filter`, `.pagination`, `.details` (dl), `.timeline`, `.progress-steps`, `.empty`, `.skeleton`, `.spinner` |
| Messages | `.alert--success|danger|warning|info`, native `<dialog>` + `.dialog__head|body|foot` |
| Marketing blocks | `.hero`, `.page-banner`, `.tabcard`, `.steps`, `.accordion` (`<details>`), `.site-footer` |
| Map | `.lk-map` + `img/lk-dots.svg` (`lk-dots-light.svg` on dark) with `.lk-map__pin` per city; pin positions are in the comment above the rule in `components.css` |
| Chrome | `.site-header` (public, customer, merchant), `.app-shell` + `.app-sidebar` + `.app-topbar` (admin) |

Component stylesheets (inside a component) are for layout that is specific to that component. They must use tokens
(`var(--sd-red)`, `var(--space-4)`, `var(--color-border)`), never hex values, and must not restyle `.btn`, `.input`, etc.

### Header (customer app, merchant portal)

```html
<header class="site-header" [class.is-open]="menuOpen()">
  <div class="site-header__inner">
    <a class="site-header__brand" routerLink="/" aria-label="SwiftDrop home">
      <svg class="brand-mark" aria-hidden="true" viewBox="0 0 32 32"><!-- mark, see preview/index.html --></svg>
      <span class="brand-word">Swift<span>Drop</span></span>
    </a>
    <div class="site-header__bar">
      <nav class="site-nav" id="site-nav" aria-label="Main">
        <a class="site-nav__link" routerLink="/track" routerLinkActive aria-current-when-active>Track a parcel</a>
      </nav>
      <div class="site-header__actions">
        <a class="btn btn-light btn--arrow hide-sm" routerLink="/book">Book a delivery</a>
        <button type="button" class="site-header__toggle" [attr.aria-expanded]="menuOpen()" aria-controls="site-nav"
                (click)="menuOpen.set(!menuOpen())"><svg class="icon" aria-hidden="true"><use href="img/icons.svg#menu"/></svg><span class="visually-hidden">Menu</span></button>
      </div>
    </div>
  </div>
</header>
```

Set `aria-current="page"` on the active link (`routerLinkActive="..." ariaCurrentWhenActive="page"`). Close the menu on
navigation and on Escape. The header floats over the page (it takes no space), so pages that do not start with a
`.hero` or `.page-banner` sit in `<main class="site-main">`, which leaves room for it. Pages that start with a hero use
`<main class="site-main site-main--flush">`.

The brand mark is the SVG in `preview/index.html` (`<symbol id="mark">`); define it once per app (an inline SVG in the
header component is fine).

### Icons

`<svg class="icon" aria-hidden="true"><use href="img/icons.svg#package"/></svg>`. The path is relative to `<base href="/">`.
The sprite lists 147 icons (`img/icons.svg`); if you need one that is missing, add it to the sprite (copy it from the
`lucide-static` package) instead of drawing your own. Angular treats a **bound** `href` on `<use>` as an unsafe resource
URL: keep the name static in the template, or build a small `IconComponent` that sets the attribute through `Renderer2`.

### Images

`<img src="img/photos/hero-rider.webp" alt="" width="1920" height="1080" fetchpriority="high">` for the one image above
the fold, `loading="lazy" decoding="async"` for the rest, always with `width` and `height`, and `object-fit: cover`
through `.cover`, `.hero__media img`, `.photo-card > img`. Decorative photos have `alt=""`. A photo that carries meaning
has a real description. The CSP only allows `'self'` and `data:` images, so never hot-link.

## 5. Responsive rules

- Mobile first. Breakpoints: 36rem, 48rem, 64rem, 80rem. Test at 360, 768, 1024 and 1440 px.
- No horizontal scrolling at any width (`document.documentElement.scrollWidth <= innerWidth`). Wide things scroll
  inside their own box (`.table-wrap`, `.code-block`).
- Touch targets at least 44 x 44 px (buttons and inputs are 48 px high; `.btn-sm` is for dense desktop tables only).
- Tables: wrap in `.table-wrap`, add `table--stacked` and a `data-label` on every `<td>`. Below 40rem each row becomes a card.
- Forms are one column on a phone, two from 40rem. Primary action at the end of the form, full width on a phone
  (`.btn-block` inside `.form-actions` is fine).
- The header collapses into a menu below 64rem. The admin sidebar becomes a drawer below 64rem (`.app-shell.is-open`).
- Use `clamp()` tokens for type (`--text-3xl` ... `--text-5xl`); do not set fixed pixel font sizes on headlines.
- Images never exceed the container; set an `aspect-ratio` so nothing jumps while loading.

## 6. Forms

```html
<div class="field">
  <label class="field__label" for="weight">Weight <span class="field__req" aria-hidden="true">*</span></label>
  <div class="input-group">
    <input id="weight" class="input" type="text" inputmode="decimal" placeholder="e.g. 1.5"
           formControlName="weight" [attr.aria-invalid]="invalid('weight')" aria-describedby="weight-hint weight-err" />
    <span class="input-group__affix">kg</span>
  </div>
  <p class="field__hint" id="weight-hint">Up to 20 kg.</p>
  @if (invalid('weight')) { <p class="field__error" id="weight-err">Enter a weight between 0.1 and 20 kg.</p> }
</div>
```

- Label above the control, always visible. The placeholder is a **realistic example** (`e.g. 077 123 4567`), never the label.
- Mark required fields with `*` (`.field__req`, hidden from screen readers; the control keeps `required`/`aria-required`)
  and optional ones with `(optional)` (`.field__opt`). Say once, near the top, `Fields marked * are required` if the form is long.
- Hints state the rule before the person breaks it (length, format, units, why we ask). Errors say how to fix it and only
  appear after the field was touched or the form was submitted (`ng-touched`, or `:user-invalid`).
- Correct input attributes: `type="email"`, `autocomplete` (`name`, `email`, `tel`, `street-address`, `current-password`,
  `new-password`, `one-time-code`), `inputmode` (`numeric`, `decimal`, `tel`), `autocapitalize="characters"` and
  `spellcheck="false"` for tracking numbers, `enterkeyhint`.
- Choosing one of a few options (parcel size, service level, role): `.option-grid` with radio inputs, not a lone select.
  Long lists (cities, countries): `select` with a first option `Choose a city`.
- Group long forms into `fieldset.form-section` blocks with a `legend` (`Pick-up`, `Delivery`, `Parcel`, `Payment`).
- The submit button names the action. While busy: `aria-busy="true"` and disable only the button, not the whole form. After a
  server error, put the message in an `.alert--danger` with `role="alert"` at the top of the form and move focus to it,
  or to the first invalid field.
- Passwords: show a visibility toggle, state the rule in the hint (read it from the validator, do not guess it).

## 7. Page patterns

- **Landing (customer app `/`)**: hero with photo and the track / price card, services as photo cards, features, how it
  works (dark, `.steps`), questions (`.accordion`), footer with the big wordmark.
- **Sign in / sign up**: two columns from 64rem: form on the left (max 28rem), a full-height photo (`auth-portrait.webp`)
  on the right; on a phone the form only, with the brand tile above it. Link to the other form and to password reset.
- **Dashboard**: greeting, 3 to 4 `.kpi` or quick-action cards, the current work (active deliveries as cards with
  `.progress-steps`), recent history as a `.table--stacked`. Empty state when there is nothing.
- **List**: `.page-head` (title, count, primary action), `.toolbar` filters, `.table-wrap`, `.pagination`. Loading uses
  `.skeleton` rows, failure uses `.alert--danger` with a retry button, empty uses `.empty`.
- **Detail**: `.page-head` with the reference and a status badge, two columns from 64rem (facts + history on the left,
  summary card on the right), `.timeline` for history, destructive actions at the bottom with a confirm dialog.
- **Money summary**: a `.card` styled like a receipt: rows label/amount, one total row in larger type, small print
  below (validity, taxes). Show the quote's expiry as a time (`Valid until 8:36 pm`), never its id.

## 8. Accessibility

AA contrast (tokens are checked; do not lighten text), visible focus (base stylesheet), semantic landmarks
(`header`, `nav`, `main`, `footer`; one `h1` per page), `aria-current="page"` in navigation, `aria-live="polite"` for
results that appear after an action, labelled regions for scrollable tables, `aria-expanded` on every disclosure,
dialogs that trap focus and restore it (native `<dialog>.showModal()`), no information by colour alone (status badges
carry text), `lang="en"`, keyboard operable everything, 200% zoom without loss.

## 9. Angular conventions

Standalone components, `ChangeDetectionStrategy.OnPush`, signals for state, `@if/@for/@switch` control flow, `inject()`.
Keep services, API clients, routes, guards and models as they are unless a page needs a new route. Keep the public
inputs, outputs and selectors of the shared UI components (`form-field`, `status-badge`, `toast`, `pagination`,
`empty-state`, `error-alert`, `confirm-dialog`, `spinner`) so other pages keep compiling; restyle them with tokens.
Presentation helpers (`formatMoney`, `statusLabel`, `shortRef`) belong in a pipe or a small util per app, with a spec.

Specs that assert on old copy or old class names must be updated to the new copy; do not delete a spec to make it pass.
Add specs for new behaviour (a new page, a pipe, a menu).

## 10. Verifying a page

1. `npx ng build <app> --configuration development` (type-checks templates) and `npx ng lint <app>`.
2. Unit tests for what you touched: `npx ng test <app> --watch=false --browsers=ChromeHeadless --include='**/<area>/**/*.spec.ts'`.
3. Look at it in a browser at 360, 768 and 1440 px, signed in with the right role. Check: no overflow, focus ring visible,
   every field has label + placeholder + hint where needed, no id/port/enum text, empty/error/loading states exist.
4. Rendered-text scan for leaks (run in the browser console on every page you touched):
   `/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|:\d{4}\b|localhost|Member \d|[A-Z]+_[A-Z_]+/.test(document.body.innerText)` must be `false`.
