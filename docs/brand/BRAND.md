# SignalReach brand guidelines

The visual version of this document lives in `docs/brand/brand-book.html` (open it in a browser).
To change it, edit `docs/brand/source/book.tpl.html` and run
`node docs/brand/source/build-book.cjs .` from the repo root (it embeds the fonts, logo and icons).
Logo files are in `public/brand/`. Tokens live in `app/globals.css` and `tailwind.config.ts`.

## The idea: the highlighter

Every minute, someone posts "can anyone recommend…", "we're hiring…", "happy to pay for…".
Most of it scrolls past. SignalReach reads the conversation, finds the one line that matters
and highlights it, so you can reply while it is still warm.

Everything in the brand comes from that one gesture: a bright marker swipe across a real
sentence. It is what the product does, so it is what the brand looks like.

**Positioning.** For freelancers, agencies and SaaS founders who sell what they know.
SignalReach finds people already asking for what you sell across Reddit, X, LinkedIn,
Hacker News and Bluesky, explains why each post matters, and helps you write a helpful reply
that you post yourself.

**Personality.**

| We are | We are not |
| --- | --- |
| Liberating: less scrolling, more replying | Another dashboard to babysit |
| Expressive: colour, marker notes, real posts | Corporate, beige, stock-photo |
| Plain-spoken: says exactly what it does | Growth-hacky, "10x your pipeline" |
| Helpful, never spammy: you post, always | A bot that blasts DMs |

## Logo

**The mark** is a speech bubble (a conversation) with a lemon highlighter swipe across it
that breaks out of the right edge (the line that matters, pulled out of the noise).

**The wordmark** is "signalreach" in lower case, outlined from Mona Sans ExtraBold at 112%
width with -2% tracking. Lower case keeps it friendly and conversational.

| File | Use |
| --- | --- |
| `lockup.svg` / `lockup-inverse.svg` | Default. Mark + wordmark, on light / dark grounds |
| `wordmark.svg` / `wordmark-inverse.svg` | Tight horizontal spaces, footers, on lemon |
| `mark.svg` / `mark-inverse.svg` | Avatars, small UI, favicons on light / dark |
| `app-icon.svg` | App icon, favicon (`app/icon.svg`), social avatars |

**Clear space.** Keep at least the height of the swipe (about a third of the bubble) clear on
every side.

**Minimum size.** Mark 16px. Lockup 96px wide. Wordmark 72px wide.

**Colour versions.** Ink on paper or canvas. Paper on ink. On a lemon ground the swipe
disappears, so use the wordmark alone or the app icon.

**Don't:** recolour the swipe, rotate or stretch the logo, add shadows, outlines or gradients,
put the mark on a busy photo without the app-icon tile, rebuild the wordmark in another font,
or set the wordmark in lemon on white.

## Colour

Ink and canvas carry the brand. Lemon is the one loud colour and means "this matters".
The pastels are highlighter colours and each one means a kind of intent.

| Name | Hex | Role |
| --- | --- | --- |
| Ink | `#141414` | Text, sidebar, primary buttons, dark sections |
| Paper | `#FFFFFF` | Cards and panels |
| Canvas | `#F4F4F0` | Page background |
| Lemon | `#FFE600` | The highlighter. Active states, hot scores, key CTAs |
| Lemon soft | `#FFF6B0` | Tinted notices, suggestion areas |
| Mint | `#93EDB4` | Hiring intent, won |
| Sky | `#A6D9FF` | Wants recommendations, replied |
| Lilac | `#CDBDFF` | Asking how-to, saved |
| Peach | `#FFC07A` | Unhappy with competitor, in conversation |
| Pink | `#FFB1DC` | Spare highlighter for campaigns |
| Muted | `#5F5E58` | Secondary text |
| Faint | `#71706A` | Tertiary text on canvas |
| Line | `#E2E1DB` | Dividers |
| Success | `#0F7A40` | Confirmations (with an icon) |
| Danger | `#CF3418` | Destructive actions and errors (with an icon) |
| Chart lilac | `#6247E0` | The single data hue in charts (3:1+ on white) |

**Proportions.** Roughly 60% canvas and paper, 25% ink, 10% lemon, 5% pastels.

**Contrast (WCAG).** Ink on paper 18.4:1. Ink on canvas 16.7:1. Ink on lemon 14.5:1,
mint 13.2:1, sky 12.3:1, lilac 10.8:1, peach 11.5:1, pink 11.0:1. Muted on paper 6.5:1.
Danger on paper 5.1:1. Success on paper 5.4:1. Lemon on white is 1.3:1, so lemon is never
text on a light ground: it is a background, a swipe or a fill behind ink.

## Intent colours

The same colour means the same thing everywhere: the chip, the highlight on the matched words,
the pipeline column.

| Intent | Colour |
| --- | --- |
| Ready to buy | Lemon |
| Hiring | Mint |
| Wants recommendations | Sky |
| Unhappy with competitor | Peach |
| Asking how-to | Lilac |
| Other | Neutral grey |

Scores: 75+ is hot (lemon badge), 50–74 is warm (light ink tint), under 50 is cool (outline).

## Typography

| Role | Typeface | Settings |
| --- | --- | --- |
| Display: headlines, page titles, prices | Mona Sans | ExtraBold 800, width 112%, tracking -2% to -3%, line height 0.98–1.05 |
| Text and UI | Figtree | 400 body, 500–600 labels, 700 buttons. 15–17px body |
| Marker notes | Caveat Brush | One note per view at most. Never for anything you must read to use the product |
| Numbers and codes | Geist Mono | Reference IDs, API values |

All four are open source (SIL Open Font License). Labels are sentence case. No tracked
capitals, no all-caps eyebrows.

Scale (desktop): display 100 / 56 / 36px, page title 34px, card title 17px, body 15–16px,
small 13px, smallest 12px.

## Voice and tone

Talk like a sharp friend who has done this before. Short sentences. Concrete nouns.
No hype, no exclamation marks, no "unlock", "supercharge" or "10x".

| Principle | Write | Not |
| --- | --- | --- |
| Say what it does | "Finds posts where people ask for what you sell." | "AI-powered social intelligence platform." |
| Peer, not salesperson | "Reply while it's warm." | "Don't miss out on hot leads!!" |
| Honest about limits | "LinkedIn is in beta. Some posts arrive late." | "Full coverage of every network." |
| Respect the communities | "You post every reply yourself." | "Automate your outreach." |
| Calm errors | "That didn't save. Try again." | "Oops! Something went wrong :(" |

Buttons say what happens: "Scan now", "Generate", "Copy & open thread", "Mark replied".
Empty states say what to do next. Numbers are written as numerals.

## Iconography

Phosphor Icons. Regular weight in navigation, bold inside buttons and chips, fill for status
(success, warning, error). 16px in UI, 20px in navigation, 28px in feature tiles. Icons sit
next to a label unless the control has an accessible name and a tooltip.

## Illustration and imagery

- **Real conversation cards** are the hero image: a post, its platform, its score, with the
  matched line highlighted. Example posts use invented handles and are marked as examples.
- **Highlighter swipes** go behind words that matter. One or two per screen.
- **Marker notes and hand-drawn arrows** add a human aside. One per view, never essential copy.
- **Colour blocks**: large rounded sections in a single pastel or ink, edge to edge.
- **Boards**: Pinterest-style masonry for collections of posts.

Never: stock photos, 3D blobs, purple gradients, glassmorphism, emoji as icons, fake
testimonials or invented results.

## Components

- **Buttons** are pills. Primary ink, lemon for the one key action on a screen, secondary is
  an outlined pill, ghost for low emphasis, danger in red.
- **Cards** are paper with an 18–24px radius and a soft shadow. Colour-blocked cards use a
  pastel fill and no border.
- **Inputs** are 44px tall, 12px radius, with a lemon focus ring and an ink border on focus.
- **Chips** are rounded-full, intent coloured, 12px text.
- **Score badge**: a pill with four signal bars and the number. Lemon when hot.
- **Sidebar** is ink with a lemon active item.

## Motion

Quick and physical. The highlighter swipe draws left to right in about 600ms (ease-out).
Cards lift slightly on hover and tilt a couple of degrees while dragged. Nothing loops,
nothing bounces. Everything respects `prefers-reduced-motion`.

## Accessibility

- Body text 4.5:1 minimum, large text 3:1; the palette above is checked.
- Colour never carries meaning alone: intents always have a text label, statuses an icon.
- Visible 2px ink focus outline everywhere; 44px touch targets on mobile.
- Charts ship with a table view.
