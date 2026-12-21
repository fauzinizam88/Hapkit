# Hapkit: design

This app's own visual identity. It must differ from my other apps (`/app-design` checks) and pass the quality bar in `~/.claude/kilau-kit/templates/design/AI-TELLS.md`. Consistency applies within this app: every screen follows this file.

## Direction

- **Purpose:** Kids feel Newton's three laws through a one-axis force-feedback knob (Hapkit) and see the same physics happen on screen as a 3D tabletop experiment.
- **Audience and context:** Students aged 10–14 in a school lab or classroom, in sessions of 20–60 minutes, usually in pairs, on a Windows laptop (Electron app, 1280–1920 px wide), sometimes projected for the class. A teacher sets up the device and changes settings.
- **Personality:** hands-on, friendly, real.
- **Reference point:** a wooden tabletop science kit (dynamics track, painted metal cart, steel rails, rubber bumpers) under classroom daylight. It should feel like a real object you can touch, not a game and not a lab instrument.
- **Signature detail:** the rubber bumper squashes and springs back when the cart hits it, and the cart's wheels turn with its real speed.
- **Density:** airy. One lesson sentence, two live numbers and one main button over the scene; everything else is one tap away.

## References

Real sites studied before choosing this look (`/app-design` step 0). They set the craft bar, not the palette or fonts.

| Site | What it does well (layout, type, colour, spacing) | What we take | What we leave |
|---|---|---|---|
| https://phet.colorado.edu/en/simulations/forces-and-motion-basics | The physical scene fills the frame; forces drawn as labelled arrows on the objects; minimal chrome | The scene is the interface; force arrows on the object | Cartoon art style, purple brand, crowded toolbar |
| https://www.desmos.com/calculator | The graph is the hero; a narrow, quiet control list; no decoration | One thing is the hero, controls stay out of its way | The split sidebar layout, grey-blue UI |
| https://www.ableton.com/en/live/ | Confident colour blocks; each feature owns a colour; big type with clear hierarchy | A colour per law that carries through the whole screen | Hand-drawn scribbles, editorial layout |
| https://ciechanow.ski/mechanical-watch/ | Interactive 3D physics right where it is explained, with soft realistic rendering | Realistic but friendly 3D; one sentence of explanation beside the model | Long-form reading layout |
| https://teenage.engineering/products/op-1 | Objects that feel engineered; each control maps to a colour | Physical, tactile objects with honest materials | Grey industrial palette, tiny type |
| https://www.vernier.com/product/graphical-analysis/ | Classroom data tool with live sensor charts | A live chart kids can open when they want it | Dense marketing page, stock photos |

Stranger-judge benchmark: PhET Forces and Motion, Desmos, Ableton Live.

## Look

Machine-readable: `tools/app-looks.py` reads this block to compare apps. Keep the keys.

<!-- kilau-look:start -->
Accent: #d33a3f
Background: #dfe9ef
Surface: #ffffff
Text: #1d2a33
Muted: #52616b
Heading font: Lexend
Body font: Atkinson Hyperlegible Next
Mono font: Atkinson Hyperlegible Mono
Radius: 16px
Mode: light
Colour strategy: domain-palette
Background family: tinted
Type genre: geometric
Layout: canvas
Surfaces: raised
Shape: round
Density: airy
Motion: expressive
<!-- kilau-look:end -->

Allowed values:

- Colour strategy: neutral-accent, tinted, dark-first, duotone, domain-palette
- Background family: white, paper, cool-grey, tinted, dark
- Type genre (the heading voice): serif, grotesk, humanist, geometric, mono, slab, condensed, rounded
- Layout: sidebar, top-tabs, command-bar, split-view, single-column, bottom-tabs, canvas
- Surfaces: flat, bordered, raised, inset, colour-blocks
- Shape: sharp (0-2px), soft (4-8px), round (12px+), pill
- Density: dense, balanced, airy
- Motion: crisp (short ease-out), springy (spring physics on sheets and toggles), still (opacity only), expressive (one signature transition the app is known for)

Why these choices:

- **Domain palette:** colour means physics. Each law owns a colour (Law 1 red, Law 2 amber, Law 3 green) used for its tab, its motor-force arrow and its chart line; your own push is always teal. Kids learn "red arrow = motor" without reading.
- **Tinted background:** the pale blue-grey is the classroom wall behind the table; it frames the warm wood and makes the white cards read as objects lifted off the scene.
- **Geometric type:** Lexend was designed to reduce reading effort, which suits 10–14-year-olds; Atkinson Hyperlegible keeps body text and numbers unambiguous on a projector.
- **Canvas layout:** the experiment is the app. Cards float over the 3D scene at the edges, never over the track.
- **Raised surfaces, round shape:** the cards are physical-feeling tiles on top of the tabletop, matching the toy-kit objects below.
- **Airy:** one idea per screen for this age group.
- **Expressive motion:** real physics motion is the point of the app; the UI itself stays calm so the scene's motion is what you notice.

### Palette

| Token | Value | Use | Contrast |
|---|---|---|---|
| `--bg` | `#dfe9ef` | Wall behind the scene, app background | Text 11.9:1 |
| `--card` | `#ffffff` | Floating cards, sheets | Text 14.7:1, muted 6.4:1 |
| `--chip` | `#eef2f5` | Secondary buttons, inactive tabs | Muted 5.7:1 |
| `--text` | `#1d2a33` | Text, position line on charts | |
| `--muted` | `#52616b` | Labels, explanations | 5.2:1 on `--bg` |
| `--law1` / `--accent` | `#d33a3f` | Law 1, main button, motor push | White on it 4.7:1 |
| `--law2` | `#e39a1b` (scene) / `#9a6200` (text) | Law 2 | Text form ≥ 4.5:1 on white |
| `--law3` | `#2f7d4f` | Law 3 | 5.0:1 on white |
| `--hand` | `#0d7f6f` | Your push (hand-force arrow, chart) | 4.9:1 on white |
| `--danger` | `#b42318` | Real errors only (device lost, encoder missing) | |

Scene materials (3D, not text): table wood `#b98a5e`, track board `#d9b98c`, wall posts `#8a5a34`, bumpers `#f2c230`, rails brushed steel `#c9cfd4`, cart paint = the active law's colour.

## Type scale

| Role | Size / line height | Weight |
|---|---|---|
| Lesson title (one per screen) | 26 / 30 px, Lexend | 700 |
| Live number | 34 / 34 px, Lexend, tabular figures | 700 |
| Section / card label | 15 / 20 px, Lexend | 600 |
| Body | 16 / 23 px, Atkinson Hyperlegible Next | 400 |
| Small / meta | 14 / 20 px, Atkinson Hyperlegible Next | 400 |
| Serial log | 13 / 18 px, Atkinson Hyperlegible Mono | 400 |

No text below 13 px. Sentence case everywhere; no all-caps labels.

## Spacing and layout

- Spacing scale: 4, 8, 12, 16, 20, 24, 32, 48.
- Layout: full-window 3D canvas. Floating cards: law switcher top-left, lesson card under it, live numbers top-right, main dock bottom-centre, camera controls bottom-right. The track always stays clear of cards in the default camera view.
- Breakpoints and mobile behaviour: designed for 1280–1920 px desktop windows (Electron). Below 860 px the lesson card moves above the dock, tab labels shrink to numbers, camera buttons hide (pinch and drag still work), and the camera pulls back so both walls stay visible.

## Components (how they look in this app)

- **Buttons:** primary = solid accent, white text, 52 px tall, 14 px radius, one per screen (Start / Stop). Secondary = `--chip` fill, text colour. No shadows on buttons, no gradients, no icons unless the label is a symbol (+, −, ⌂). Press: scale to 0.97.
- **Inputs and forms:** teacher settings only. Label above the field, the firmware name in small muted text after it, validation on blur, errors in `--danger` saying what to change.
- **Tables / lists:** the serial log is a plain mono list on white; incoming and outgoing lines told apart by a small leading marker, not colour alone.
- **Navigation:** the law switcher is one raised card with three numbered chips; the active chip is tinted in the law's colour with its number in a filled circle. "Teacher" (settings, device, log) sits as a quiet text button in the top-right corner of the switcher row.
- **Empty, loading and error states:** while the 3D scene loads, the background colour shows with the lesson card already in place (no spinner). Device lost: a white card in the dock area says "Hapkit was unplugged. Plug it back in, then press Reconnect." with one Reconnect button.

## Motion

Motion marks state changes only (open, close, load, success), never decoration. The physics scene is the exception by design: the cart, wheels, arrows and bumpers move because the physics says so.

- **Motion personality:** expressive in the scene, calm in the UI. Objects move with real (simulated or measured) physics; cards and sheets slide in quickly and quietly.
- **Signature transition:** when the cart hits a wall, the rubber bumper squashes (up to 45%) and springs back with a damped oscillation over ~0.8 s, scaled by impact speed. On Law 3 the bumper's squash shows the penetration into the wall continuously.

| Use | Duration | Easing |
|---|---|---|
| Press feedback (buttons, chips) | 120 ms | `--ease-out` |
| Small UI (tooltip, chip state) | 160 ms | `--ease-out` |
| Larger UI (graph sheet, teacher panel) | 260 ms in, 180 ms out | `--ease-out` |
| Camera reset / law change camera glide | 600 ms | `--ease-in-out` |
| Signature transition (bumper squash) | ~800 ms damped spring (decay 9/s, 38 rad/s) | spring |

- Entering uses ease-out, leaving is faster than entering, never `linear` for UI.
- UI animates only `transform` and `opacity`.
- `prefers-reduced-motion: reduce`: no camera glides (jump cuts), no bumper oscillation (it just compresses to the penetration), sheets fade only. The physics motion of the cart itself stays, because it is the content.
- Tokens: `--dur-press`, `--dur-small`, `--dur-sheet`, `--dur-camera`, `--ease-out: cubic-bezier(.22,1,.36,1)`, `--ease-in-out: cubic-bezier(.65,0,.35,1)` in `gui-src/src/index.css`.

## Dark mode

Light only. The app is used in lit classrooms and on projectors, where a light scene reads better; the 3D lighting is tuned for daylight.

## Do not

- No glowing shadows, gradient buttons, text glow, dot-grid or sci-fi HUD styling (the old "cockpit" look).
- No made-up technical jargon on kids' screens ("SCANNER NODE", "PHYSICAL ENGINE RENDERER"). Firmware variable names appear only in teacher settings, next to a plain label.
- No emoji in buttons or headings.
- No all-caps mono labels; no pulsing badges.
- Cards never cover the track in the default view.
- Do not load fonts or 3D assets from a CDN at runtime: everything is bundled (the app must work offline in a school). The packaged app's Content Security Policy (`gui-src/vite.config.ts`) blocks anything not shipped with it.
- Do not fake the physics: the scene must show what the firmware law (or the real device) is doing.
