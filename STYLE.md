# Style profile — findr

## Product
- What it is: a dark, instrument-panel hackathon finder for students and early-career developers (desktop and phone, occasional visits).
- Primary job / success: find a relevant hackathon across Online / Fly-out / Hungary in under a minute; success = a search/filter narrows real source-linked events and a save or source click completes.
- Platform / first viewport: server-rendered responsive web app; 1440×900 shell shows top bar, three track counts, deadline strip, search/filters and first rows.
- Flow spec: open `/` -> scan counts and deadline density -> pick track/search/filter (format, ending window, source, prize, travel) -> paginate results -> open detail panel -> open official source or save -> refresh/source-status on failure; saved count persists in cookie on return.
- Category trust conventions: every row links to its official source; fetched/last-checked timestamps and per-source status are visible; undated/unstructured hits are labelled Needs verification instead of being presented as confirmed.
- Product stance: quiet-data instrument; the gap is that hackathon aggregators default to card grids, decorative hero stats or opaque listings; findr shows deadline density and source honesty as working instruments.
- Differentiator / one idea: one catalogue, three non-overlapping lenses (Online / Fly-out / Hungary) with an honest "can I actually get there?" status.
- Visitor 5-second job: see how many opportunities exist per track and the nearest deadline, then search or switch track.
- Genre + material: data/quiet hybrid; the material is real source payloads, dates, track counts and source health — no decorative charts.
- Retention stance: none

## Stack
- Framework / language: Bun 1.4.2, TypeScript, server-rendered HTML + vendored htmx 2.0.11 (0BSD); no frontend framework, no custom client scripts.
- Styling / tokens: hand-authored `public/styles.css` with CSS custom properties; palette derived by `palette.py`.
- Components to reuse: server render functions in `src/render.ts`; no UI library.
- Dark/light: dark-only by brief (reference is near-black); `color-scheme: dark`.
- Verify: `bun run typecheck`, `bun test`, `bun run ui:check`, product-ui `design_lint.py` + `check.mjs`.
- Devices / scale: desktop 1440×900 + mobile 390×844; compact scale, body 14px, inputs 16px on mobile.

## Style source
- Style answer (verbatim): "techy", "easy to use", "like commandcode panel reference"; confirmed: near-black, hairline borders, compact mono labels, violet primary bars, restrained teal/peach data accents; avoid glow, glass blur, gradients and large rounded cards.
- Derived values: grotesque heading + mono metadata/numbers; sharp 2px/4px shapes; flat hairline surfaces; compact density; state-only motion; near-monochrome with violet on actions/active and semantic colours on data marks.
- Visual direction: precise, instrumented, quiet-tech — repeated mechanism = 1px hairline panels containing dense tabular/monospaced data.
- Primary reference style: supplied CommandCode Usage panel — take hierarchy of top-line counts, hairline metric panels, segmented density marks and a flat evidence table; do not copy its layout, wording, logo or exact palette.
- Loves: dense scanability, mono numerals, restrained violet bars, clear active nav mark.
- Hates: glow, aurora/glass blur, gradient text, huge rounded cards, card-in-card stacks, marketing hero fluff.
- Conflicts: reference uses flat black + violet/teal/peach; palette.py derives accessible dark main `#9177F8` and green accent — use violet for actions/bars and semantic success/warning tokens for data marks; dark-only wins over light/dark system.

## Composition plan
- Hero family: instrument/overview (not marketing hero): top bar + three track count panels + deadline density strip, then the finder controls and ruled opportunity rows.
- Argument order: what exists now (counts, nearest deadline) -> narrow it (search, track tabs, format/ending/source/prize/travel filters, pagination, saved) -> inspect one event (detail panel + source link) -> verify/status (Needs verification + source health).
- Section rhythm: 3-column hairline metric grid; full-width filter bar; ruled list rows with right-side save action; split detail panel; compact status footer.
- Shell: slim left track rail on desktop with active violet square marker; top bar with wordmark, checked time and Refresh; no hamburger as primary nav on mobile (track tabs stay visible); fold ends after first rows.
- Signature move: **deadline density strip** — 12 weekly segments under the overview, violet fill height by real upcoming deadlines, with the nearest deadline in tabular mono; appears under overview only.
- Content object -> layout: live confirmed counts and nearest deadline become the top-line numerals and segmented strip; source statuses become the bottom status ledger, not cards.
- Differences from closest exemplar: not a single usage dashboard; three-track filter rail, search-first rows, honest Needs-verification/source ledger and an empty Hungarian state replace usage limits and billing tables.

## Tokens
- Main colour (user's pick): `#7C5CFF`.
- Derived (`palette.py --main "#7C5CFF"`): light main `#471AFF`; dark main `#9177F8`, hover `#A994F9`, subtle `#1C143D`; accent `#84F877`; tone-light `#C3BCE1`; tone-dark `#1A0085`; dark bg `#0E0D0F`, surface `#171719`, surface-hover `#1F1E21`, border `#29282C`, border-strong `#3A393F`, control border `#6A6970`, text `#EFEFF0`, muted `#A6A4AD`; success `#61D19D`, warning `#F0B44C`, danger `#F36871`, info `#68A4F3`.
- Colour mode: golden-angle.
- Secondary colour role: `--accent` is not a second CTA; semantic `success` marks open/confirmed, `warning` marks approaching/needs verification; violet `--main` carries active/selected/action and density bars.
- Type: heading/body `ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`; labels/metadata/numerals `ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace`; weights 400/500/600.
- Size preference: compact.
- Mode: dark only.

## Style lock
| Scale | Values |
|---|---|
| Spacing | 0, 4, 8, 12, 16, 24, 32, 48 |
| Type | UI 12, 13, 14, 16, 20; display 28, 40; line-height 1.2 headings / 1.45 body |
| Weights | 400, 500, 600 |
| Radius | 2px, 4px, 999px (dots only) |
| Elevation | 1px hairline borders + focus ring only; no drop shadows |
| Motion | 120ms ease-out state changes; 80ms press; no idle/entrance motion; reduced-motion instant |

## Overrides of house defaults
allow: dark-only ground, mono metadata/numerals, compact density, 2px shapes, no shadows/glow/gradients; control-border `#6A6970` replaces palette border-strong on interactive boundaries to keep non-text contrast ≥3:1 on surface/bg.

## Decisions log
| Decision | Options (recommended marked) | Tradeoffs | Stakes | Chosen | Why others lost |
|---|---|---|---|---|---|
| Main colour | A #7C5CFF (Proposed) / B #5EEAD4 / C #F4F4F5 | violet matches reference bars; teal competes with success; monochrome loses active clarity | decide carefully | A | user selected 3A |
| Stack | A Bun SSR + htmx (Proposed) / B plain SSR / C React | htmx partial swaps avoid custom JS while SSR fallback works | decide carefully | A | user chose 3A after SSR question |
| Layout | A instrument overview + deadline strip (Proposed) / B card grid / C directory table only | overview stays scannable; card grid breaks dense scan; table hides counts | clear answer | A | user reference and quiet-data goal |
| Track empty state | A honest empty + sources checked (Proposed) / B fake placeholder / C hide tab | honest state preserves trust; hiding track hides a core lens | clear answer | A | no fake events allowed |
| Prototype direction | A keep prototype layout (Proposed) / B revise density/layout | prototype validated rail + counts + deadline strip + detail panel; keeping direction avoids redesign drift | clear answer | A | user replied `keep`; only small review fixes applied |

## Open decisions
- none — prototype feedback was applied and the throwaway prototype was removed before final markup (history remains in git).

## Terms
- Opportunity = one normalized public hackathon listing; Fly-out = international in-person; Needs verification = unverified source-linked lead; Source status = adapter health; Saved = cookie shortlist.

## Signature move
- Twelve-week deadline density strip: 12 thin violet segments encode real near-term deadlines and sit directly under the three track counts; on mobile it stays one row of 12 segments.

## Voice
- Tone: plain, specific, calm technical. Actions: "Search", "Refresh", "Save", "Saved", "Clear filters", "Open event", "Open source". Banned: seamless/supercharge/unleash/elevate/effortless/intuitive/cutting-edge/next-generation/game-changing/revolutionary, hype claims, fake urgency.

## Real content available
| Fact | Source (page/file) | Where it lands |
|---|---|---|
| 195 confirmed live events (97 Online, 97 Fly-out, 1 Hungary), 2 Needs verification at 2026-12-20 probe | live `GET /api/opportunities` | overview counts + deadline strip |
| Source item counts: Devpost 149, MLH 24, Hack Club 14, TAIKAI 1, Hackathon Hub 6, university 5, search disabled (missing keys) | live `/api/opportunities` probe 2026-12-20 | source status ledger |
| Track names Online / Fly-out / Hungary; travel support `not-stated` unless explicit | `src/normalize.ts`, `docs/CONSTRAINTS.md` | rail tabs, filters, detail metadata |
| Reference mechanism: top counts, hairline metric panels, segmented density marks, flat evidence table | user-supplied CommandCode Usage panel screenshot | overview, deadline strip, source ledger |
