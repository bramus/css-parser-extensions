# CSS Parser Extensions

_Write robust, smaller, and more efficient CSS polyfills._

Author(s): [Bramus](https://www.bram.us)

## Table of Contents

- [Status of this document](#status-of-this-document)
- [Introduction](#introduction)
  - [Build-Time vs. Run-Time Polyfilling](#build-time-vs-run-time-polyfilling)
- [How to (try to) polyfill CSS today](#how-to-try-to-polyfill-css-today)
  - [1. Gathering all styles](#1-gathering-all-styles)
  - [2. Parsing the styles](#2-parsing-the-styles)
  - [3. Applying the styles](#3-applying-the-styles)
- [Proposed Solution](#proposed-solution)
  - [Architecture Overview: Four Decoupled Layers](#architecture-overview-four-decoupled-layers)
  - [Benefits](#benefits)
  - [Scope & Relationship to Existing Platform Extensibility](#scope--relationship-to-existing-platform-extensibility)
    - [Author Extensions vs. Polyfill Extensions](#author-extensions-vs-polyfill-extensions)
    - [Why Arbitrary Custom Selectors Are Excluded (and What Replaces Them)](#why-arbitrary-custom-selectors-are-excluded-and-what-replaces-them)
- [Detailed Design](#detailed-design)
  - [Layer 1: Declarative Grammar Extensions](#layer-1-declarative-grammar-extensions)
    - [Early Registration via `<script type="css-grammar">` ("Import Maps for CSS")](#early-registration-via-script-typecss-grammar-import-maps-for-css)
    - [Supported Grammar Extension Points](#supported-grammar-extension-points)
    - [Declarative Shorthand Desugaring & Existing Shorthand Resets](#declarative-shorthand-desugaring--existing-shorthand-resets)
    - [Why Pure CSS Value Definition Syntax (No JS Parser Callbacks)](#why-pure-css-value-definition-syntax-no-js-parser-callbacks)
  - [Layer 2: Pure Value Computation (`CSS.valueWorklet`)](#layer-2-pure-value-computation-cssvalueworklet)
    - [Automatic Dependency Tracking (No Manual Invalidation Lists)](#automatic-dependency-tracking-no-manual-invalidation-lists)
    - [Stable Identity Keys (Separating Semantics from Caching)](#stable-identity-keys-separating-semantics-from-caching)
  - [Layer 3: Post-Layout Observation & Typed OM Utilities](#layer-3-post-layout-observation--typed-om-utilities)
    - [Native `StyleObserver`](#native-styleobserver)
    - [Typed OM Additions](#typed-om-additions)
  - [Layer 4: Cascade-Safe Output Primitives](#layer-4-cascade-safe-output-primitives)
  - [Rendering Pipeline & Execution Timing](#rendering-pipeline--execution-timing)
  - [Native Interoperability & Preventing "CSS SmooshGate"](#native-interoperability--preventing-css-smooshgate)
    - [Override-by-Default vs. `unless` Native Guards](#override-by-default-vs-unless-native-guards)
    - [Safe Property Extension via `<super>`](#safe-property-extension-via-super)
    - [Feature Detection: `CSS.supports()` vs. `CSS.supportsNative()`](#feature-detection-csssupports-vs-csssupportsnative)
  - [Cascade, Composition, CSSOM & Edge Cases](#cascade-composition-cssom--edge-cases)
  - [Security, Privacy & Encapsulation](#security-privacy--encapsulation)
  - [Scoping, Double Opt-In & The Bootstrap Paradox](#scoping-double-opt-in--the-bootstrap-paradox)
- [API & Interface Definitions](#api--interface-definitions)
- [Practical Examples](#practical-examples)
  - [1. Declarative Shorthand (Zero JS): the `size` property](#1-declarative-shorthand-zero-js-the-size-property)
  - [2. Pure Computed Value (`CSSValueWorklet`): `light-dark()`](#2-pure-computed-value-cssvalueworklet-light-dark)
  - [3. Deterministic Randomness (`CSSValueWorklet` + Identity Keys): `randomBetween()` & the `random` keyword](#3-deterministic-randomness-cssvalueworklet--identity-keys-randombetween--the-random-keyword)
  - [4. Tree-Dependent Functions (`CSSValueWorklet`): `sibling-index()`, `sibling-count()`, and `children-count()`](#4-tree-dependent-functions-cssvalueworklet-sibling-index-sibling-count-and-children-count)
  - [5. Conditional Feature Function: `@supports at-rule()`](#5-conditional-feature-function-supports-at-rule)
  - [6. Pseudo-Class Aliases & State Bitmasks: `:heading` and `:blank`](#6-pseudo-class-aliases--state-bitmasks-heading-and-blank)
  - [7. Extending an Existing Property Safely: `position: fixed / visual`](#7-extending-an-existing-property-safely-position-fixed--visual)
  - [8. Conditional Group At-Rule & Custom Units: `@container` & `cqi`](#8-conditional-group-at-rule--custom-units-container--cqi)
  - [9. Full Multi-Layer Polyfill: Scroll-Driven Animations](#9-full-multi-layer-polyfill-scroll-driven-animations)
- [Prototype & Live Demos](#prototype--live-demos)
- [Case Studies](#case-studies)
  - [The `css-anchor-positioning` polyfill package](#the-css-anchor-positioning-polyfill-package)
  - [The `container-query-polyfill` package](#the-container-query-polyfill-package)
  - [The `scroll-timeline-polyfill` package](#the-scroll-timeline-polyfill-package)
- [Phased Standardization Roadmap](#phased-standardization-roadmap)

## Status of this document

**⚠️ THIS PROPOSAL IS IN ACTIVE INCUBATION AND SUBJECT TO CHANGE**

This document is intended as a starting point for engaging the community and standards bodies in developing collaborative solutions fit for standardization. As the solutions to problems described in this document progress along the standards-track, we will retain this document as an archive and use this section to keep the community up-to-date with the most current standards venue and content location of future work and discussions.

- This document status: Inception, Active
- Expected venue: [CSSWG](https://drafts.csswg.org/)
- Current version: this document

## Introduction

A common type of feedback heard from authors on new CSS features is that they won’t use it because said feature does not have cross-browser support. This feedback is heard for all sorts of features, including those that can be used as a Progressive Enhancement. Within their organization there are often still expectations that [websites need to look exactly the same in every browser](https://web.archive.org/web/20230326062701/https://dowebsitesneedtolookexactlythesameineverybrowser.com/). As a result, the adoption of new CSS features – PE-capable or not – is blocked until the feature is [Baseline Widely available](https://web.dev/baseline). Assuming an average time-to-interop of ±1.5 years, this means a CSS feature is only ready for adoption after 4 years.

![](./assets/reaction-production-5-years.png)  
*Figure: Screenshot of a typical comment on a new CSS feature, sourced from [a video by Theo on the CSS if() function](https://www.youtube.com/watch?v=JZ_P5iYhiA4).*

To aid in the adoption of new CSS features, polyfills can be created. The [polyfill for container queries](https://github.com/GoogleChromeLabs/container-query-polyfill) for example has proven its worth. However, this polyfill – like any other CSS polyfill – is not perfect and comes with limitations because [polyfilling CSS features comes with a lot of challenges and pitfalls](https://philipwalton.com/articles/the-dark-side-of-polyfilling-css/). Above that, 48%–85% of the code in real-world CSS polyfills is dedicated purely to fetching, tokenizing, parsing, and re-cascading stylesheets.

CSS Parser Extensions aims to eliminate this duplicated work by providing a **layered set of browser primitives**—starting with zero-JS declarative grammar registration—so polyfills can hook directly into the UA’s own parser, cascade, and Typed OM instead of rebuilding them in JavaScript.

### Build-Time vs. Run-Time Polyfilling

Build-time CSS transformers (such as Lightning CSS or PostCSS) are already the right tool for purely static syntax transformations (e.g., CSS Nesting, static media query ranges, or static color conversions). CSS Parser Extensions specifically targets what **build tools fundamentally cannot solve**:

- **Dynamic cascade & `var()` interactions**: e.g. `light-dark()` with dynamic `color-scheme` or custom properties, `if(style(--x: 1): ...)`, or `color-mix()` over runtime variables.
- **DOM- and layout-dependent CSS**: e.g. `anchor()` / `anchor-size()`, `@container` queries and `cq*` units, Scroll-Driven Animations, `sibling-index()`, and `position: fixed / visual`.
- **Runtime and encapsulated styles**: dynamically injected stylesheets, CSSOM mutations, `adoptedStyleSheets`, inline `style` attributes, and Shadow DOM.

# How to (try to) polyfill CSS today

*The problem is clearly stated in the talk [The Dark Side of Polyfilling CSS](https://philipwalton.com/articles/the-dark-side-of-polyfilling-css/) by [Philip Walton](mailto:philipwalton@google.com). It is recommended to watch this presentation to get a good understanding of the problem. Below is an abbreviated and less-detailed version of the problem statement.*

When authors create a polyfill for a CSS feature, they can’t rely on the CSS parser giving them the information about, for example, the declarations they want to polyfill. This is because the CSS Parser throws away rules and declarations it couldn’t successfully parse. Therefore, polyfills need to gather and re-process the stylesheets themselves in order to get the tokens for the feature that they want to polyfill.

While this looks as simple as performing these 3 steps, it’s more complicated than it looks:

1. Gathering all styles
2. Parsing the styles
3. Applying the styles

Each step has its own challenges and limitations, detailed below, and nicely summarized by this quote by Philip Walton from 2016:

*“If you’ve never tried writing a CSS polyfill yourself, then you’ve probably never experienced the pain”*  
– Philip Walton

## 1. Gathering all styles

Collecting all styles in itself is challenging, as authors need to gather them from various sources:

1. `document.styleSheets` (`<style>` and `<link rel="stylesheet">`)
2. `document.adoptedStyleSheets` and Shadow Root `adoptedStyleSheets`
3. Element-attached inline `style` attributes and `<style>` tags inside Shadow DOM trees

After collecting all references, authors also need to observe ongoing DOM and CSSOM mutations across all of those sources.

## 2. Parsing the styles

With all stylesheets in hand, authors must fetch and re-parse their raw source text. This introduces several major problems:

- **Duplicated work & bundle bloat**: Polyfills bundle their own tokenizers and parsers (e.g., `css-tree` adds ~175 kB minified) to redo work the browser’s native parser already performed.
- **Perpetual syntax catch-up**: Every time CSS ships new syntax—such as CSS Nesting, `@layer`, `@scope`, or relative color syntax—every polyfill’s embedded parser breaks until updated.
- **Cross-origin stylesheets**: Stylesheets served from third-party origins without CORS headers cannot be inspected via `CSSStyleSheet.cssRules` for security reasons, leaving userland parsers unable to apply even purely declarative transforms to them.

## 3. Applying the styles

With styles parsed, polyfills must figure out which elements are affected and how to apply emulated behavior:

- **Re-implementing the cascade**: Specificity, source order, `@layer`, `@scope`, `@media`, `@supports`, `!important`, inheritance, and Shadow DOM encapsulation must all be re-implemented or simulated by rewriting selectors and injecting generated stylesheets.
- **Clobbering `element.style`**: Imperative polyfills frequently fall back to mutating `el.style`, which overrides author stylesheets at inline specificity, mutates the DOM `style` attribute, triggers `MutationObserver`, and breaks framework hydration (React, Vue, Lit, etc.).
- **Missing unit & value utilities**: Resolving relative units (`em`, `vh`, `cqi`, `%`) and `calc()` expressions requires duplicating chunks of the CSS Values & Units engine.

# Proposed Solution

## Architecture Overview: Four Decoupled Layers

Earlier iterations of CSS extensibility (such as the Houdini CSS Parser API and CSS Layout API) stalled because coupling parser hooks, synchronous main-thread JavaScript, and layout mutation into one monolithic API conflicts with modern browser engine architectures (such as Firefox’s parallel Stylo style engine, Blink/WebKit’s Matched Properties Cache, and the HTML preload scanner).

To avoid those pitfalls, **CSS Parser Extensions is structured as four cleanly decoupled, independently shippable layers**. Most importantly, **grammar registration is 100% declarative (zero JavaScript during CSS parsing)**, and **computed-value evaluation runs in an isolated Worklet rather than synchronously on the main thread**.

```mermaid
flowchart TD
    subgraph L1["Layer 1: Declarative Grammar Extensions (Parse Time, Zero JS)"]
        GM["script type=css-grammar or CSS.parser.registerGrammar()"]
        GM --> G1["Properties, Shorthands, Syntaxes, Functions, Units, At-Rules"]
        GM --> G2["Zero-JS Declarative Shorthand Desugaring"]
    end

    subgraph L2["Layer 2: Pure Value Computation (Computed-Value Time)"]
        VW["CSS.valueWorklet (Isolated, Side-Effect-Free)"]
        VW --> V1["Auto Dependency Tracking + Stable Identity Keys"]
        VW --> V2["Typed OM In -> Typed OM Out (Stylo & CORS Safe)"]
    end

    subgraph L3["Layer 3: Post-Layout Observation & Typed OM (Main Thread)"]
        SO["StyleObserver (ResizeObserver Timing, DOM-Depth Ordered)"]
        SO --> S1["Element.declaredStyleMap() + CSSNumericValue.to('px', ctx)"]
        SO --> S2["Same-Origin / CORS Sheets & Opted-In ShadowRoots"]
    end

    subgraph L4["Layer 4: Cascade-Safe Output Primitives"]
        CO1["Declaration-Site Value Substitution"]
        CO2["Conditional Group At-Rule Activation Toggle"]
        CO3["Polyfill Pseudo-Class State Bitmask"]
    end

    L1 --> L2
    L1 --> L3
    L2 -->|"Native Cascade"| Render["Native Layout & Paint"]
    L3 --> L4
    L4 -->|"Cascade-Safe Re-Style (Depth-Bounded)"| Render
```

1. **Layer 1 — Declarative Grammar Extensions**: Pure declarative grammar definitions (loaded via `<script type="css-grammar">` or `CSS.parser.registerGrammar()`) teach the native CSS parser not to discard registered properties, shorthands, syntaxes, functions, units, and at-rules. Pure shorthands desugar natively at parse time with zero JavaScript.
2. **Layer 2 — Pure Value Computation (`CSS.valueWorklet`)**: An isolated, side-effect-free worklet evaluates computed-value functions and custom units (e.g., `light-dark()`, `random()`, `sibling-index()`, `cqi`) using CSS Typed OM inputs/outputs, automatic dependency tracking, and deterministic identity keys.
3. **Layer 3 — Post-Layout Observation & Typed OM**: A native `StyleObserver` (modeled on `ResizeObserver` timing and DOM-depth cycle breaking) pairs with `Element.declaredStyleMap()` and context-aware `CSSNumericValue.to('px', ctx)` for layout- and DOM-dependent polyfills (e.g., Scroll-Driven Animations, Anchor Positioning, Container Queries).
4. **Layer 4 — Cascade-Safe Output Primitives**: Instead of mutating `element.style` or rewriting stylesheet strings, imperative polyfills emit updates through three cascade-preserving channels: in-place declaration value substitution, conditional at-rule activation toggles, and pseudo-class state bitmasks.

## Benefits

- **Dramatically smaller polyfills**: Eliminates bundled CSS parsers/tokenizers (`css-tree` alone is ~175 kB minified) and duplicated cascade logic—cutting typical polyfill codebases by **50%–85%**.
- **Zero syntax catch-up**: Because the UA’s native parser processes all stylesheets, polyfills automatically work with CSS Nesting, `@layer`, `@scope`, Shadow DOM, `adoptedStyleSheets`, and inline styles.
- **No render-blocking JavaScript**: Separating `<script type="css-grammar">` from async JS/Worklet execution lets the HTML preload scanner parse stylesheets immediately on the first pass.
- **Engine-safe & parallel-friendly**: Zero JS runs during parsing, and computed-value evaluators run inside an isolated worklet—compatible with Firefox Stylo’s parallel styling and Blink/WebKit style caching.
- **Cascade- and hydration-safe**: Polyfills never clobber `element.style`, specificity, `@layer` order, or CSS transitions.

## Scope & Relationship to Existing Platform Extensibility

### Author Extensions vs. Polyfill Extensions

CSS already provides (or is actively standardizing) author-facing extensibility mechanisms such as `@property` / `CSS.registerProperty()`, `@function`, `@custom-media`, and `@custom-selector`. CSS Parser Extensions **does not replace or overlap with those APIs**:

| Mechanism | Namespace | Purpose | Lifespan |
| :--- | :--- | :--- | :--- |
| `@property` / `CSS.registerProperty` | `--*` | Typed custom properties for design systems & animations | Permanent author API |
| `@function` (CSS Functions & Mixins 1) | `--*()` | Author-defined reusable CSS value macros | Permanent author API |
| `@custom-media` / `@custom-selector` | `--*` | Author aliases for media queries & selectors | Permanent author API |
| **CSS Parser Extensions** | **Unprefixed standard CSS** | **Polyfilling future/unimplemented W3C CSS features** | **Bridge until Baseline** |

Without unprefixed polyfill support, authors cannot write standard CSS such as `animation-timeline: scroll()`, `light-dark(white, black)`, or `@container (width > 400px)`—they are forced to adopt non-standard `--*` dialects and later rewrite their entire CSS codebase.

### Why Arbitrary Custom Selectors Are Excluded (and What Replaces Them)

CSS Parser Extensions intentionally **excludes arbitrary JavaScript-evaluated custom selectors** (custom combinators or JS predicate pseudo-classes):

- **Hot-loop performance**: Selector matching executes right-to-left across thousands of DOM nodes per style recalculation, relying on ancestor Bloom filters, rule hash tables, and precomputed invalidation sets.
- **Parallelism & undecidable invalidation**: Invoking arbitrary JS predicates inside selector matching breaks Stylo’s parallel matching, defeats Bloom-filter pruning, and makes it impossible for the engine to know which DOM/state mutations invalidate a selector.

However, completely ignoring pseudo-classes would leave many modern CSS features unpolyfillable (`:popover-open`, `:user-valid`, `:open`, `:stuck`, `:snapped`). To bridge this gap safely, **Layer 4 provides Polyfill Pseudo-Class States** (generalizing `ElementInternals.states` / `:state()` to registered standard pseudo-class names):
- The grammar registers a standard pseudo-class name (e.g., `:stuck`).
- Imperative JS asynchronously toggles a boolean bitmask on an element (`stateHandle.set(element, true)`).
- Selector matching remains **100% native C++/Rust bitmask checks at full engine speed**, with native invalidation and zero JS invoked during matching.

---

# Detailed Design

## Layer 1: Declarative Grammar Extensions

### Early Registration via `<script type="css-grammar">` ("Import Maps for CSS")

A fundamental challenge for parser extensions is **registration timing**: if the CSS parser has already parsed `<link rel="stylesheet">` before a polyfill script loads, unknown rules and declarations have already been discarded. Requiring render-blocking `<script>` in `<head>` before any CSS would regress FCP/LCP and sabotage the browser’s speculative HTML preload scanner.

Borrowing the exact platform pattern that solved early specifier registration for ES modules (`<script type="importmap">`), CSS Parser Extensions decouples **grammar registration** from **behavior execution** via a declarative `<script type="css-grammar">` JSON block (with a programmatic `CSS.parser.registerGrammar()` equivalent for dynamic registration):

```html
<head>
  <!-- 1. Pure declarative grammar (zero JS execution, preload-scanner readable) -->
  <script type="css-grammar">
  {
    "properties": {
      "size": {
        "syntax": "[ $w:<length-percentage [0,∞]> | $w:auto ] [ $h:<length-percentage [0,∞]> | $h:auto ]?",
        "shorthand": {
          "width": "$w",
          "height": "$h ?? $w"
        }
      }
    }
  }
  </script>

  <!-- 2. Browser parses stylesheets immediately off-main-thread, retaining registered constructs -->
  <link rel="stylesheet" href="/styles.css">

  <!-- 3. Imperative polyfill / worklet loads asynchronously without blocking CSS parsing -->
  <script type="module" async src="/polyfill.js"></script>
</head>
```

**Registration timing rules:**
- **Early registration (fast path)**: Any `<script type="css-grammar">` appearing in `<head>` before stylesheets is parsed synchronously by the HTML parser / preload scanner. Stylesheets are parsed once on the first pass with zero wasted work.
- **Late registration (`CSS.parser.registerGrammar()`)**: If a grammar is registered programmatically *after* stylesheets have already been parsed (e.g., lazy-loaded component or dynamic script), the UA re-parses affected stylesheets from cached source bytes (for stylesheets eligible under the same-origin / opt-in rules) and triggers style invalidation—mirroring the invalidation behavior of `CSS.registerProperty()`.
- **Inline styles & CSSOM**: `element.style`, `element.attributeStyleMap`, `CSSStyleSheet.replace()`, and `sheet.insertRule()` automatically honor all active registered grammars.

### Supported Grammar Extension Points

Layer 1 supports six declarative grammar extension points—all expressed in standard [CSS Value Definition Syntax](https://drafts.csswg.org/css-values-4/#value-defs) with optional `$name:` capture bindings:

1. **Syntaxes (`syntaxes`)**: Named reusable grammar productions (e.g., `<scroll-timeline-name>: "[ none | <dashed-ident> ]#"`). Cannot shadow built-in CSS productions unless explicitly extending them.
2. **Properties (`properties`)**: New longhands (`syntax`, `initialValue`, `inherits`, `animationType`), new shorthands (`shorthand`), or extensions to existing native properties (`mode: "extend"` using `<super>`).
3. **Functions (`functions`)**: New functional notations scoped by **grammar context**:
   - `context: "value"` *(default)*: Property value functions (e.g., `light-dark()`, `random()`, `sibling-index()`, `anchor()`), specifying `argumentsSyntax` and `returnSyntax`. Valid anywhere `returnSyntax` is accepted—including nested inside `calc()`, `linear-gradient()`, `color-mix()`, and `@property` custom properties!
   - `context: "supports" | "media" | "container"`: Query feature functions evaluated inside conditional rule preludes (e.g., `@supports at-rule(@layer)`, `@container scroll-state(stuck: top)`).
4. **Keywords (`keywords`)**: New value keywords typed to a production (e.g., `random` returning `<number>`), or extending a property via `mode: "extend"`.
5. **Units / Dimensions (`units`)**: New `<dimension-token>` units mapped to a numeric type (e.g., `"cqi": { "type": "<length>" }`), allowing `10cqi` anywhere `<length>` is accepted—including inside `calc(10cqi + 1rem)`.
6. **At-Rules (`atRules`)**: Explicitly typed into CSS Syntax Level 3’s four structural kinds:
   - **`statement`**: `@name <prelude>;` (e.g., custom statement directives).
   - **`descriptors`**: `@name <prelude> { desc: val; }` (e.g., `@position-try`, `@view-transition`, `@font-palette-values`). Exposes validated descriptor maps keyed by prelude.
   - **`conditional`**: `@name <prelude> { <style-rules> }` (e.g., `@container`, custom conditional blocks). Nested style rules are parsed natively and toggled in/out of the cascade via Layer 4.
   - **`extend`**: Augments an *existing* built-in at-rule’s prelude, descriptor table, or nested rule selector grammar (e.g., adding `<timeline-range-name> <percentage>` keyframe selectors to `@keyframes`, or new descriptors to `@font-face`).
7. **Pseudo-Class States (`pseudoClasses`)**: Registers unprefixed state pseudo-classes (e.g., `":stuck"`, `":popover-open"`) backed by Layer 4’s native bitmask flags.

### Declarative Shorthand Desugaring & Existing Shorthand Resets

Many CSS features are pure shorthands or need to participate in existing native shorthands:
- **Shorthand expansion (`shorthand`)**: Maps named grammar captures (`$w`, `$h`) to target longhands (`width`, `height`), with optional `resetOnly` longhands reset to their `initialValue`. Expansion happens at **parse time**, preserving 100% native cascade order, specificity, `@layer`, `!important`, transitions, and animations—with **zero JavaScript**.
- **Existing shorthand resets (`resetByShorthands`)**: New longhands often need to be reset by an existing native shorthand (for example, the native `animation` shorthand resets `animation-timeline` and `animation-range-*` to their initial values). Declaring `"resetByShorthands": ["animation"]` instructs the native `animation` shorthand parser to reset those registered longhands automatically.

### Why Pure CSS Value Definition Syntax (No JS Parser Callbacks)

Imperative syntax callbacks (such as `registerSyntax('<foo>', str => ...)`) are **deliberately omitted**:
- CSS parsers operate on **component-value token streams**, not strings; serializing back to strings loses escape boundaries, comment stripping, and balanced-block structure.
- An opaque JS string function cannot compose inside CSS grammar combinators (e.g., `[ <foo> | <length> ]+`) because the parser cannot determine token consumption boundaries or backtrack without exposing internal parser cursors as a frozen ABI.
- Pure CSS Value Definition Syntax keeps parsing 100% declarative, off-main-thread, and safe across engines.

---

## Layer 2: Pure Value Computation (`CSS.valueWorklet`)

Features like `light-dark()`, `random()`, `sibling-index()`, `contrast-color()`, or custom length units (`cqi`, `dvh`) need to resolve to a computed CSS value during style calculation. Running arbitrary main-thread JavaScript during style recalculation is unsafe (re-entrant layout crashes, DOM mutations mid-traversal) and breaks parallel styling engines like Firefox Stylo.

Instead, computed-value evaluators run inside an isolated **`CSSValueWorklet`** (modeled on `PaintWorklet` and `AudioWorklet`):

- **Strictly pure & isolated**: No DOM node references, no layout reads (`getBoundingClientRect`), no network access, no shared main-thread state.
- **Engine-thread friendly**: Browsers can pool and run worklet instances off the main thread (compatible with Stylo’s parallel style calculation) and safely evaluate them on opaque cross-origin stylesheets and closed Shadow DOM without leaking secrets to main-thread JS.
- **CSS Typed OM in, CSS Typed OM out**: Evaluators receive parsed `CSSStyleValue` arguments (after `var()` / `env()` substitution!) and return a `CSSStyleValue` (or throw to trigger IACVT).

```js
// value-worklet.js (loaded via CSS.valueWorklet.addModule('/value-worklet.js'))
registerValueEvaluator('light-dark', (args, ctx) => {
  const [lightColor, darkColor] = args;
  return ctx.usedColorScheme === 'dark' ? darkColor : lightColor;
});
```

### Automatic Dependency Tracking (No Manual Invalidation Lists)

Requiring authors to manually declare invalidation flags (e.g., `invalidation: ['color-scheme']`) is brittle—it is far too easy to forget an indirect dependency such as `(prefers-color-scheme: dark)` and ship stale-style bugs.

Instead, **`CSSValueWorklet` uses automatic reactive dependency tracking**:
- Every capability exposed on `ctx` is an engine-tracked getter/method:
  - `ctx.getComputedStyle(property)` (with cycle detection; reading a property that transitively depends on the current property triggers IACVT)
  - `ctx.usedColorScheme` (automatically tracks both inherited `color-scheme` and user preferred color scheme)
  - `ctx.matchMedia(query)` (tracks media query state changes)
  - `ctx.siblingIndex` / `ctx.siblingCount` / `ctx.childrenCount` (tracks element-sibling or direct `HTMLElement`-child mutations only, avoiding document-wide `MutationObserver` overhead)
  - `ctx.viewport` / `ctx.visualViewport` (tracks viewport geometry)
  - `ctx.getAttribute(name)` (tracks specific content attributes on the matched element)
- Whatever properties/signals an evaluator actually reads during execution are **automatically recorded as its invalidation dependencies**.

### Stable Identity Keys (Separating Semantics from Caching)

Earlier drafts conflated *performance caching* (`PER_RULE`, `PER_ELEMENT`, `PER_MATCH`) with *observable value-sharing semantics* (such as CSS `random()`). A cache must be an invisible optimization—evicting a cache under memory pressure must never cause visible elements to jump to new random colors!

Instead, `ctx.identity` exposes **stable, deterministic identity tokens**:
- `ctx.identity.documentSeed`: Per-document random seed.
- `ctx.identity.ruleId`: Stable identifier for the matched style rule.
- `ctx.identity.declarationIndex`: Stable index of the declaration within the rule.
- `ctx.identity.elementId`: Stable identifier for the matched element (and pseudo-element).
- `ctx.identity.occurrenceIndex`: Index of this function call within the declaration.

With stable identity keys, `random()` is a **100% pure deterministic PRNG** `prng(documentSeed, scopeKey)`. The engine is free to cache or recompute it arbitrarily without ever altering observable output!

---

## Layer 3: Post-Layout Observation & Typed OM Utilities

Layout-dependent polyfills (`anchor()`, `@container`, `position: fixed / visual`, Scroll-Driven Animations) **cannot** run during style computation because box geometry does not exist yet—and they often need DOM/WAAPI access (`Element.animate()`, `ResizeObserver`, `visualViewport`).

### Native `StyleObserver`

Rather than inventing ad-hoc `.onMatch()` / `.onElementUnmatch()` hooks on `CSS.parser`, Layer 3 builds on a general-purpose **`StyleObserver`** (modeled directly after `ResizeObserver`):

- Observes any registered or native CSS properties (and registered at-rules) across a `Document` or `ShadowRoot`.
- **Batched delivery**: Delivers matched, changed, and unmatched entries together in one callback—solving cross-property ordering (e.g., `scroll-timeline` and `animation-timeline` are both visible in the same batch!).
- **ResizeObserver timing & cycle breaking**: Fires after layout, in **increasing DOM depth order** (shallowest elements first). If a callback writes a Layer 4 polyfill output that triggers another style/layout pass, only observations strictly deeper than the shallowest modified element re-run in the same frame (preventing infinite ancestor-descendant layout loops).
- **Supports pseudo-elements & non-HTML elements**: Entries provide `element: Element` (covering HTML, SVG, and MathML) plus `pseudoElement: string | null`.

### Typed OM Additions

Now that **CSS Typed OM** (`CSSStyleValue`, `CSSUnitValue`, `CSSMathSum`, `element.computedStyleMap()`) is Baseline Newly Available across Chrome, Safari, and Firefox, utility helpers should extend Typed OM directly rather than introducing a parallel `CSS.utils.*` namespace:

1. **`Element.declaredStyleMap(pseudoElement?)`** ([w3c/csswg-drafts#10002](https://github.com/w3c/csswg-drafts/issues/10002)): Returns the winning cascaded/authored Typed OM value before layout/used-value resolution (e.g., `90vh` instead of `810px`), allowing polyfills to distinguish authored relative units from resolved pixels.
2. **Context-aware `CSSNumericValue.to(unit, context)`**: Extends Typed OM’s existing `.to('px')` (which currently only converts absolute lengths like `cm` -> `px`) with an optional `{ element, property, pseudoElement }` context so relative lengths and percentages (`em`, `vh`, `cqi`, `%`, `calc()`) resolve using the engine’s exact layout math—automatically staying up to date whenever CSS adds new units.
3. **Rule / Descriptor Registry Access**: `CSS.parser.getDescriptorRules(atRuleName, root?)` returns parsed descriptor maps for registered descriptor-block at-rules (such as `@position-try --flip-top { ... }`).

---

## Layer 4: Cascade-Safe Output Primitives

Returning `{ width, height }` from `.onMatch()` or mutating `element.style` breaks CSS specificity, `@layer`, transitions, and framework hydration. Layer 4 provides three non-DOM-mutating output primitives that preserve the native cascade:

1. **Declaration-Site Value Substitution (`entry.substitute(value)` / `entry.substituteFunction(index, value)`)**:
   - Used for registered functions (`anchor(--foo bottom)` -> `CSS.px(142)`) or extended property values (`position: fixed / visual` -> `fixed`).
   - Substitutes the resolved Typed OM value **in place at the exact winning declaration** (e.g., inside `top: calc(anchor(--foo bottom) + 8px)`), preserving exact specificity, source order, `@layer`, `!important`, and CSS transitions without touching `element.style`!
   - For extended properties that also require adjusting companion properties (such as `position: fixed / visual` adjusting `bottom`), `entry.setCompanionValue(property, value)` writes to a non-DOM-mutating polyfill override slot tied to the winning declaration’s cascade position—never mutating `element.getAttribute('style')` or breaking framework hydration.
2. **Conditional Group Rule Activation (`ruleHandle.setActive(target, boolean)`)**:
   - Used for conditional group at-rules (`@container`, `@supports` feature functions).
   - Tells the engine whether a conditional rule block is active globally (for `@supports`) or for a given element/subtree (for `@container`). The browser includes or excludes the nested rules natively—preserving **100% native specificity, cascade order, `@layer`, and `@scope`** without ever serializing or rewriting CSS text!
3. **Polyfill Pseudo-Class State Bitmask (`stateHandle.set(element, boolean)`)**:
   - Used for registered pseudo-classes (`:stuck`, `:snapped`, `:popover-open`).
   - Toggles an internal bitmask matched natively by the selector engine.

---

## Rendering Pipeline & Execution Timing

Combining Layers 1–4 produces a deterministic, cycle-safe frame pipeline:

```mermaid
flowchart LR
    P["1. Parse & Shorthand Expand (Layer 1: Zero JS)"] --> C["2. Cascade & Substitution (var, env, attr, layers, !important)"]
    C --> V["3. Computed Value Pass (Layer 2: CSSValueWorklet, Pure)"]
    V --> L["4. Layout"]
    L --> O["5. StyleObserver Pass (Layer 3: DOM-Depth Ordered)"]
    O -->|"Layer 4 Outputs (Substitution / Rule Toggle / State)"| C
    O -->|"Converged or Depth Limit Hit"| Paint["6. Paint & Composite"]
```

- **Phase 1 (Parse)**: Declarative grammar validates syntax and expands pure shorthands. Zero JS executes.
- **Phase 2 (Cascade & Substitution)**: Native specificity, `@layer`, `@scope`, `!important`, CSS-wide keywords (`inherit`, `initial`, `unset`, `revert`, `revert-layer`), and `var()`/`env()` substitution run natively.
- **Phase 3 (Computed Value)**: `CSSValueWorklet` resolves pure value functions and custom units with already-substituted arguments.
- **Phase 4 (Layout)**: Native layout computes box geometry.
- **Phase 5 (Post-Layout Observation)**: `StyleObserver` callbacks fire in increasing DOM-depth order and apply Layer 4 outputs. Any re-style/re-layout pass is depth-bounded (identically to `ResizeObserver`) to guarantee frame termination.

---

## Native Interoperability & Preventing "CSS SmooshGate"

### Override-by-Default vs. `unless` Native Guards

There is a classic web-compatibility tension whenever polyfills inhabit the unprefixed standard namespace:

1. **The "SmooshGate" Risk (Why Override-by-Default Matters for Draft Specs)**:
   In the well-known [SmooshGate](https://developer.chrome.com/blog/smooshgate) incident, MooTools shipped an `Array.prototype.flatten` whose semantics differed from the eventual standard. When browsers attempted to ship native `Array.prototype.flatten`, existing sites broke—forcing TC39 to rename the standard API to `.flat()`.
   In CSS, if a polyfill is written against an **early/draft specification** whose syntax or behavior changes before browsers ship native support, having the browser’s native implementation silently take over would break existing sites—**holding up browsers from shipping the standard feature**.
2. **The Permanent Lock-In Risk (Why Finalized Specs Need Native Opt-Out)**:
   Conversely, once a CSS feature is **spec-stable and already shipped in one or more engines** (the core "waiting for Baseline" scenario from the Introduction!), sites *want* to run at 100% native engine speed on browsers that already support it—and automatically drop the polyfill the day the remaining browsers ship support.

CSS Parser Extensions resolves **both** failure modes cleanly:

- **Default behavior (`mode: "override"`)**: An unconditional registration **overrides UA-defined behavior**, ensuring draft-stage polyfills can never cause a CSS SmooshGate when browsers later ship a changed spec.
- **Declarative native guard (`unless`)**: Polyfills targeting finalized / Baseline-track specs include an `"unless"` condition tested strictly against **native UA support**:

```json
{
  "functions": {
    "light-dark": {
      "unless": "(color: light-dark(white, black))",
      "argumentsSyntax": "<color> , <color>",
      "returnSyntax": "<color>"
    }
  }
}
```

If the browser **natively** satisfies `"unless"`, the entire registration becomes a **zero-cost no-op** (and its worklet/observer never runs). Thus:
- **Experimental / draft polyfills** omit `"unless"` -> safe from SmooshGate.
- **Baseline-bridging polyfills** specify `"unless"` -> zero overhead in supporting browsers and automatic upgrade when lagging browsers ship!

### Safe Property Extension via `<super>`

When extending an existing native property (e.g., adding `/ visual` to `position`), polyfills must **never** redeclare the native keyword list (`static | relative | absolute | sticky | fixed`), because doing so would break any *future* native keyword added to `position` (such as `position: running(header)`).

Instead, `mode: "extend"` provides the built-in **`<super>`** grammar combinator, which dynamically delegates to the UA’s *current and future* native grammar for that property:

```json
{
  "properties": {
    "position": {
      "mode": "extend",
      "syntax": "<super> [ / $arg:<position-arg> ]?"
    }
  }
}
```

### Feature Detection: `CSS.supports()` vs. `CSS.supportsNative()`

- **`@supports` and `CSS.supports()`**: Reflect active polyfilled features (returning `true`), so author stylesheets using `@supports` work seamlessly.
- **`CSS.supportsNative(condition)` & `CSS.parser.getStatus(kind, name)`**: Always inspect **unmodified UA support** (and return `'native' | 'polyfilled' | 'extended' | 'unsupported'`), allowing polyfills, frameworks, and telemetry to reliably distinguish native support from active polyfills.

---

## Cascade, Composition, CSSOM & Edge Cases

1. **CSS-Wide Keywords**: `initial`, `inherit`, `unset`, `revert`, and `revert-layer` are handled natively by the UA cascade *before* invoking `CSSValueWorklet` or `StyleObserver`.
2. **Parse-Time Fallbacks vs. IACVT**:
   ```css
   .card {
     color: black;
     color: light-dark(black, white);
   }
   ```
   Once Layer 1 accepts `light-dark(...)`, the fallback `color: black` is overwritten during the cascade. If the `CSSValueWorklet` evaluator later throws an error at computed-value time, standard CSS **IACVT (Invalid At Computed-Value Time)** semantics apply (resolving to `unset`, *not* `black`). Invalid syntax that fails Layer 1 grammar validation is rejected at parse time, preserving `color: black` as usual.
3. **Deep Nesting & Cross-Polyfill Composition**:
   Registered functions and units compose automatically anywhere their `returnSyntax` / `type` is valid—including inside `calc(sibling-index() * 10cqi)`, `linear-gradient(light-dark(white, black), transparent)`, `var()` substitutions, `@property`-typed custom properties, and other registered functions/properties.
4. **CSSOM & Serialization**:
   - `CSSStyleDeclaration.getPropertyValue()` / `setProperty()` and `StylePropertyMap` (`attributeStyleMap`, `computedStyleMap()`, `declaredStyleMap()`) fully support registered properties.
   - `CSSRule.cssText` preserves registered declarations and at-rules cleanly.
   - CamelCase IDL properties (e.g., `el.style.scrollTimeline`) are **not** dynamically patched onto `CSSStyleDeclaration.prototype` to avoid WebIDL prototype pollution and performance cliffs; authors access polyfilled properties via `getPropertyValue()` / `setProperty()` or Typed OM.
5. **Registration Collisions & Cleanup**:
   - Duplicate registrations for the exact same unprefixed property/function/at-rule throw `InvalidModificationError` (unless skipped by an `unless` guard).
   - Multiple `mode: "extend"` registrations on the same property compose their grammars as an ordered union (`<super> | <ext1> | <ext2>`).
   - Programmatic registrations accept an optional `AbortSignal` (or return a handle with `.unregister()`) for clean teardown in SPAs and tests.

---

## Security, Privacy & Encapsulation

Exposing stylesheet data across trust boundaries is a major security risk if left unspecified. CSS Parser Extensions enforces strict, capability-based boundaries across its four layers:

1. **Cross-Origin (Opaque) Stylesheets (Same-Origin Policy)**:
   - **Layers 1 & 2 (Safe)**: Pure declarative grammar extensions (shorthand desugaring) and isolated `CSSValueWorklet` evaluators **may safely operate on opaque cross-origin stylesheets**, because neither exposes stylesheet tokens or values back to main-thread JavaScript!
   - **Layer 3 (SOP-Restricted)**: Main-thread `StyleObserver` and `Element.declaredStyleMap()` **must NOT expose declared values originating from opaque cross-origin stylesheets** without CORS (`crossorigin="anonymous"` + `Access-Control-Allow-Origin`), matching the exact security boundary of `CSSStyleSheet.cssRules`.
2. **`:visited` History Sniffing Protection**:
   - Evaluators and observers never receive `:visited`-matched styles. `CSSValueWorklet` evaluates declarations against unvisited styles (matching `getComputedStyle` privacy protections), and `StyleObserver` never fires notifications driven by `:visited` state.
3. **Shadow DOM Encapsulation**:
   - **Layers 1 & 2**: Declarative grammars and isolated `CSSValueWorklet` evaluators can safely apply across Shadow DOM boundaries without exposing shadow node references.
   - **Layer 3**: Document-level `StyleObserver` instances **never pierce `mode: "closed"` ShadowRoots** (preventing host scripts from leaking private shadow DOM elements). Component authors can explicitly attach a `StyleObserver` to their own `ShadowRoot` (`observer.observe(shadowRoot, ...)`).

---

## Scoping, Double Opt-In & The Bootstrap Paradox

### Scoping & Double Opt-In

To address multi-team / third-party widget isolation concerns (such as Tab Atkins-Bittner’s suggestion of double opt-in or stylesheet scoping):
- **Default scope**: A `<script type="css-grammar">` applies to its owning `Document` or `ShadowRoot` (it never crosses `<iframe>` boundaries or leaks into closed Shadow DOM).
- **Optional per-stylesheet scoping**: Individual `CSSStyleSheet` constructors or `<link>` elements can opt out or restrict active extension sets if needed (e.g., isolating an embedded third-party component from host-page draft polyfills), while keeping the default drop-in developer experience simple for standard sites.

### Addressing the Bootstrap Paradox (Meta-Polyfill Path)

Because CSS Parser Extensions is itself a new browser capability, waiting for all four layers to reach Baseline Widely Available before writing polyfills against it would create a chicken-and-egg problem. Two design choices directly solve this:

1. **Staged adoption (see [Phased Standardization Roadmap](#phased-standardization-roadmap))**: Stage 1 (Declarative Grammar Retention + `declaredStyleMap` + `StyleObserver`) requires zero JS in the parser or style engine and can ship far faster than a monolithic API.
2. **Shared userland meta-polyfill**: Because `<script type="css-grammar">` is a pure JSON manifest, a **single shared userland meta-polyfill** (powered by `css-tree` on browsers that don’t yet support `CSS.parser`) can power *every* polyfill on a page—deduplicating the CSS parser across polyfills today, and dropping to **0 bytes** as browsers ship native support!

---

# API & Interface Definitions

```ts
type CSSExtensionMode = 'override' | 'extend';

type CSSFeatureStatus = 'native' | 'polyfilled' | 'extended' | 'unsupported';

interface CSSGrammarManifest {
  syntaxes?: Record<string, string>;
  properties?: Record<string, CSSPropertyGrammar>;
  functions?: Record<string, CSSFunctionGrammar>;
  keywords?: Record<string, CSSKeywordGrammar>;
  units?: Record<string, CSSUnitGrammar>;
  atRules?: Record<string, CSSAtRuleGrammar>;
  pseudoClasses?: Record<string, CSSPseudoClassGrammar>;
}

interface CSSBaseExtensionGrammar {
  /** Native @supports condition; if natively supported by the UA, this entry is a no-op. */
  unless?: string;
  /** Default: 'override' (prevents SmooshGate on draft specs). Use 'extend' with <super>. */
  mode?: CSSExtensionMode;
}

interface CSSPropertyGrammar extends CSSBaseExtensionGrammar {
  syntax: string;
  initialValue?: string;
  inherits?: boolean;
  animationType?: 'not-animatable' | 'discrete' | 'by-computed-value' | 'repeatable-list';
  /** Declarative shorthand expansion mapping longhand names to $capture expressions. */
  shorthand?: Record<string, string>;
  /** Longhands reset to initialValue when this shorthand is specified. */
  resetOnly?: string[];
  /** Existing shorthands (e.g. 'animation') that should reset this registered longhand. */
  resetByShorthands?: string[];
}

interface CSSFunctionGrammar extends CSSBaseExtensionGrammar {
  context?: 'value' | 'supports' | 'media' | 'container';
  argumentsSyntax: string;
  returnSyntax: string;
}

interface CSSKeywordGrammar extends CSSBaseExtensionGrammar {
  returnSyntax: string;
}

interface CSSUnitGrammar extends CSSBaseExtensionGrammar {
  type: '<length>' | '<angle>' | '<time>' | '<frequency>' | '<resolution>';
}

interface CSSAtRuleGrammar extends CSSBaseExtensionGrammar {
  kind: 'statement' | 'descriptors' | 'conditional' | 'extend';
  prelude?: string;
  descriptors?: Record<string, { syntax: string; initialValue?: string }>;
  /** For kind: 'extend', the built-in at-rule being extended (e.g. 'keyframes'). */
  extendsAtRule?: string;
  nestedSelectorSyntax?: string;
}

interface CSSPseudoClassGrammar extends CSSBaseExtensionGrammar {
  /** Pure declarative selector alias (e.g. ":is(h1, h2, h3, h4, h5, h6)" for :heading). Zero JS. */
  alias?: string;
  /** Optional functional pseudo-class argument syntax (omit for simple state flags). */
  argumentsSyntax?: string;
}

// --- Main-Thread Parser & Introspection API ---

interface CSSGrammarHandle {
  unregister(): void;
}

interface CSSDescriptorRuleRecord {
  readonly rule: CSSRule;
  readonly prelude: CSSStyleValue;
  readonly descriptors: StylePropertyMapReadOnly;
}

interface CSSParser {
  registerGrammar(manifest: CSSGrammarManifest, options?: { signal?: AbortSignal }): CSSGrammarHandle;
  getStatus(kind: 'property' | 'function' | 'keyword' | 'unit' | 'at-rule' | 'pseudo-class' | 'syntax', name: string): CSSFeatureStatus;
  getDescriptorRules(atRuleName: string, root?: Document | ShadowRoot): ReadonlyArray<CSSDescriptorRuleRecord>;
  getConditionalRuleHandle(atRuleName: string): CSSConditionalRuleHandle;
  getStateHandle(pseudoClassName: string): CSSPseudoClassStateHandle;
}

interface CSSNamespaceAdditions {
  readonly parser: CSSParser;
  readonly valueWorklet: Worklet;
  supportsNative(conditionText: string): boolean;
  supportsNative(property: string, value: string): boolean;
}

// --- Layer 2: CSSValueWorklet Scope ---

interface CSSValueIdentity {
  readonly documentSeed: number;
  readonly ruleId: number;
  readonly declarationIndex: number;
  readonly elementId: number;
  readonly occurrenceIndex: number;
}

interface CSSValueWorkletContext {
  readonly property: string;
  readonly pseudoElement: string | null;
  readonly usedColorScheme: 'light' | 'dark';
  readonly siblingIndex: number;
  readonly siblingCount: number;
  readonly childrenCount: number;
  readonly viewport: { readonly width: number; readonly height: number };
  readonly visualViewport: { readonly width: number; readonly height: number; readonly scale: number };
  readonly identity: CSSValueIdentity;
  getComputedStyle(property: string): CSSStyleValue | undefined;
  getAttribute(name: string): string | null;
  matchMedia(query: string): boolean;
}

declare function registerValueEvaluator(
  name: string,
  evaluator: (args: ReadonlyArray<CSSStyleValue>, ctx: CSSValueWorkletContext) => CSSStyleValue
): void;

declare function registerKeywordEvaluator(
  keyword: string,
  evaluator: (ctx: CSSValueWorkletContext) => CSSStyleValue
): void;

declare function registerUnitEvaluator(
  unit: string,
  evaluator: (value: number, ctx: CSSValueWorkletContext) => CSSUnitValue
): void;

// --- Layer 3 & 4: StyleObserver, Typed OM & Cascade-Safe Outputs ---

interface StyleObserverEntry {
  readonly element: Element | null;         // Null for document/rule-level matches (e.g. @supports)
  readonly pseudoElement: string | null;
  readonly rule: CSSRule | null;            // Present for at-rule / query feature function matches
  readonly property: string | null;         // Present for property matches
  readonly status: 'matched' | 'changed' | 'unmatched';
  readonly declaredValue: CSSStyleValue | null;
  readonly computedValue: CSSStyleValue | null;
  readonly captures: Readonly<Record<string, CSSStyleValue>>;
  /** Layer 4: Substitute the resolved value in place at the winning declaration site. */
  substitute(value: CSSStyleValue | null): void;
  /** Layer 4: Substitute a specific registered function occurrence within the declaration. */
  substituteFunction(occurrenceIndex: number, value: CSSStyleValue | null): void;
  /** Layer 4: Apply a non-DOM-mutating companion property value at this declaration's cascade slot. */
  setCompanionValue(property: string, value: CSSStyleValue | null): void;
}

interface StyleObserver {
  observe(
    root: Document | ShadowRoot | Element,
    options: { properties?: string[]; functions?: string[]; atRules?: string[] }
  ): void;
  disconnect(): void;
}

interface CSSConditionalRuleHandle {
  /** Toggle a conditional rule globally (@supports) or per-element (@container). */
  setActive(rule: CSSRule, active: boolean, targetElement?: Element): void;
}

interface CSSPseudoClassStateHandle {
  set(element: Element, active: boolean): void;
}

interface ElementAdditions {
  declaredStyleMap(pseudoElement?: string | null): StylePropertyMapReadOnly;
}

interface CSSNumericValueAdditions {
  to(unit: string, context?: { element: Element; property?: string; pseudoElement?: string | null }): CSSUnitValue;
}
```

---

# Practical Examples

## 1. Declarative Shorthand (Zero JS): the `size` property

Because `size` is a pure shorthand for `width` and `height`, Layer 1 handles it **completely without JavaScript**—preserving exact cascade order, specificity, `@layer`, `auto`, `%`, `calc()`, `!important`, and transitions (even on opaque cross-origin stylesheets!):

```html
<script type="css-grammar">
{
  "properties": {
    "size": {
      "unless": "(size: 50%)",
      "syntax": "[ $w:<length-percentage [0,∞]> | $w:auto ] [ $h:<length-percentage [0,∞]> | $h:auto ]?",
      "shorthand": {
        "width": "$w",
        "height": "$h ?? $w"
      }
    }
  }
}
</script>
```

*(Note: Testing `(size: 50%)` instead of `(size: 10px)` avoids a Blink quirk where `CSS.supports('(size: 10px)')` returns `true` due to the `@page` `size` descriptor, which only accepts lengths and not percentages.)*

## 2. Pure Computed Value (`CSSValueWorklet`): `light-dark()`

Handles inherited `color-scheme`, `light dark` paired with user preference, `var()` arguments, and arbitrary nesting (e.g., `linear-gradient(light-dark(white, black), transparent)`), with automatic dependency tracking:

```html
<script type="css-grammar">
{
  "functions": {
    "light-dark": {
      "unless": "(color: light-dark(white, black))",
      "argumentsSyntax": "<color> , <color>",
      "returnSyntax": "<color>"
    }
  }
}
</script>
```

```js
// light-dark-worklet.js (loaded via CSS.valueWorklet.addModule)
registerValueEvaluator('light-dark', ([lightColor, darkColor], ctx) => {
  // Automatically tracks inherited `color-scheme` AND `prefers-color-scheme` changes!
  return ctx.usedColorScheme === 'dark' ? darkColor : lightColor;
});
```

## 3. Deterministic Randomness (`CSSValueWorklet` + Identity Keys): `randomBetween()` & the `random` keyword

Uses stable `ctx.identity` keys so randomness is deterministic across repaints and cache evictions, and naturally supports `@media` changes (because a different matched rule gets a different `ruleId`!). Both a parameterized `randomBetween()` function and a bare `random` keyword follow the exact same pure-worklet pattern:

```html
<script type="css-grammar">
{
  "functions": {
    "randomBetween": {
      "argumentsSyntax": "[ [ per-element | element-shared ] , ]? <number> , <number>",
      "returnSyntax": "<number>"
    }
  },
  "keywords": {
    "random": {
      "returnSyntax": "<number>"
    }
  }
}
</script>
```

```js
// random-worklet.js
function hashToUnitFloat(seed, ...parts) {
  let h = seed >>> 0;
  for (const p of parts) {
    h = Math.imul(h ^ (p >>> 0), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  }
  return ((h ^ (h >>> 16)) >>> 0) / 0x100000000;
}

registerValueEvaluator('randomBetween', (args, ctx) => {
  const hasMode = args.length === 3;
  const mode = hasMode ? args[0].toString() : 'per-element';
  const min = (hasMode ? args[1] : args[0]).value;
  const max = (hasMode ? args[2] : args[1]).value;

  const { documentSeed, ruleId, declarationIndex, elementId, occurrenceIndex } = ctx.identity;
  const r = mode === 'element-shared'
    ? hashToUnitFloat(documentSeed, ruleId, declarationIndex, occurrenceIndex)
    : hashToUnitFloat(documentSeed, ruleId, declarationIndex, elementId, occurrenceIndex);

  return CSS.number(min + r * (max - min));
});

registerKeywordEvaluator('random', (ctx) => {
  const { documentSeed, ruleId, declarationIndex, elementId, occurrenceIndex } = ctx.identity;
  return CSS.number(hashToUnitFloat(documentSeed, ruleId, declarationIndex, elementId, occurrenceIndex));
});
```

## 4. Tree-Dependent Functions (`CSSValueWorklet`): `sibling-index()`, `sibling-count()`, and `children-count()`

Because their `returnSyntax` is `<integer>`, the parser automatically accepts them inside `calc()` and `repeat()`—e.g. `transition-delay: calc((sibling-index() - 1) * 50ms)` on children and `grid-template-columns: repeat(children-count(), 1fr)` on a parent element. Reading `ctx.siblingIndex` / `ctx.siblingCount` subscribes to sibling mutations, while reading `ctx.childrenCount` returns the number of direct `HTMLElement` children and subscribes to child-list mutations on the element itself:

```html
<script type="css-grammar">
{
  "functions": {
    "sibling-index": {
      "unless": "(z-index: sibling-index())",
      "argumentsSyntax": "",
      "returnSyntax": "<integer>"
    },
    "sibling-count": {
      "unless": "(z-index: sibling-count())",
      "argumentsSyntax": "",
      "returnSyntax": "<integer>"
    },
    "children-count": {
      "unless": "(z-index: children-count())",
      "argumentsSyntax": "",
      "returnSyntax": "<integer>"
    }
  }
}
</script>
```

```js
// tree-functions-worklet.js
registerValueEvaluator('sibling-index', (_args, ctx) => CSS.number(ctx.siblingIndex));
registerValueEvaluator('sibling-count', (_args, ctx) => CSS.number(ctx.siblingCount));
registerValueEvaluator('children-count', (_args, ctx) => CSS.number(ctx.childrenCount));
```

```css
.grid {
  display: grid;
  grid-template-columns: repeat(children-count(), minmax(0, 1fr));
}

.grid > .item {
  --hue: calc((sibling-index() - 1) * (300 / sibling-count()) * 1deg);
  background-color: hsl(var(--hue) 70% 42%);
}
```

## 5. Conditional Feature Function: `@supports at-rule()`

Properly registered in the `"supports"` context with `<at-keyword-token>` (not `<string>`), toggling native `@supports` rule activation without string-rewriting stylesheets:

```html
<script type="css-grammar">
{
  "functions": {
    "at-rule": {
      "unless": "at-rule(@supports)",
      "context": "supports",
      "argumentsSyntax": "$keyword:<at-keyword-token>",
      "returnSyntax": "<boolean>"
    }
  }
}
</script>
```

```js
// at-rule-polyfill.js
function isAtRuleSupported(keyword) {
  switch (keyword) {
    case '@property':        return 'registerProperty' in CSS;
    case '@view-transition': return 'CSSViewTransitionRule' in self;
    case '@starting-style':  return 'CSSStartingStyleRule' in self;
    case '@layer':           return 'CSSLayerStatementRule' in self;
    case '@scope':           return 'CSSScopeRule' in self;
    case '@container':       return 'CSSContainerRule' in self;
    case '@page': {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync('@page { margin: 1cm; }');
      return sheet.cssRules.length > 0;
    }
    default: return false;
  }
}

const supportsHandle = CSS.parser.getConditionalRuleHandle('supports');
const observer = new StyleObserver((entries) => {
  for (const entry of entries) {
    const keyword = entry.captures.keyword.toString();
    supportsHandle.setActive(entry.rule, isAtRuleSupported(keyword));
  }
});
observer.observe(document, { functions: ['at-rule'] });
```

## 6. Pseudo-Class Aliases & State Bitmasks: `:heading` and `:blank`

Demonstrates both safe selector-extension mechanisms—with **zero JavaScript executed during selector matching**:

- **`:heading`** is a pure **declarative alias** (`alias: ":is(h1, h2, h3, h4, h5, h6)"`) expanded at parse time with zero runtime JS.
- **`:blank`** is a **Layer 4 Polyfill Pseudo-Class State** whose boolean bitmask is toggled asynchronously on form-control events (`input`, `change`, `reset`, and DOM mutations), while the selector engine matches `:blank` at full native speed.

```html
<script type="css-grammar">
{
  "pseudoClasses": {
    ":heading": {
      "unless": "selector(:heading)",
      "alias": ":is(h1, h2, h3, h4, h5, h6)"
    },
    ":blank": {
      "unless": "selector(:blank)"
    }
  }
}
</script>
```

```js
// blank-polyfill.js
const blankState = CSS.parser.getStateHandle(':blank');

function isBlankControl(el) {
  if (el instanceof HTMLInputElement) {
    if (el.type === 'checkbox' || el.type === 'radio') return !el.checked;
    return el.value.trim() === '';
  }
  if (el instanceof HTMLTextAreaElement) {
    return el.value.trim() === '';
  }
  return false;
}

function syncElement(el) {
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    blankState.set(el, isBlankControl(el));
  }
}

document.querySelectorAll('input, textarea').forEach(syncElement);
document.addEventListener('input', (e) => syncElement(e.target), true);
document.addEventListener('change', (e) => syncElement(e.target), true);
document.addEventListener('reset', (e) => {
  queueMicrotask(() => e.target.querySelectorAll?.('input, textarea').forEach(syncElement));
}, true);
```

## 7. Extending an Existing Property Safely: `position: fixed / visual`

Implements `position: fixed / visual` ([w3c/csswg-drafts#7475](https://github.com/w3c/csswg-drafts/issues/7475#issuecomment-1182982687)) using `<super>` so future native `position` values are never broken, `declaredStyleMap()` to inspect authored insets without feedback loops, and declaration-site substitution:

```html
<script type="css-grammar">
{
  "syntaxes": {
    "<position-viewport-arg>": "layout | visual | visual-unzoomed"
  },
  "properties": {
    "position": {
      "mode": "extend",
      "unless": "(position: fixed / visual)",
      "syntax": "$base:<super> [ / $arg:<position-viewport-arg> ]?"
    }
  }
}
</script>
```

```js
// position-visual-polyfill.js
const trackedEntries = new Map();

function updateElement(entry) {
  const { element, captures } = entry;
  const arg = captures.arg?.toString();
  if (!arg || captures.base?.toString() !== 'fixed') return;

  // Resolve the extended `position` declaration cleanly to native `fixed`
  entry.substitute(new CSSKeywordValue('fixed'));

  if (arg === 'visual') {
    const declaredBottom = element.declaredStyleMap().get('bottom');
    if (declaredBottom && declaredBottom.toString() !== 'auto') {
      const vv = window.visualViewport;
      const offsetBottom = window.innerHeight - (vv.offsetTop + vv.height);
      const resolved = declaredBottom.to('px', { element, property: 'bottom' });
      // Write via Layer 4 companion slot — never mutates `element.style` or causes feedback loops
      entry.setCompanionValue('bottom', CSS.px(resolved.value + offsetBottom));
    }
    trackedEntries.set(element, entry);
  }
}

const observer = new StyleObserver((entries) => {
  for (const entry of entries) {
    if (entry.status === 'unmatched') {
      entry.setCompanionValue('bottom', null);
      trackedEntries.delete(entry.element);
    } else {
      updateElement(entry);
    }
  }
});
observer.observe(document, { properties: ['position'] });

window.visualViewport?.addEventListener('resize', () => {
  for (const entry of trackedEntries.values()) updateElement(entry);
});
```

## 8. Conditional Group At-Rule & Custom Units: `@container` & `cqi`

Demonstrates how `container-query-polyfill` can drop its entire CSS parser, unit evaluator, and stylesheet rewriter while preserving exact cascade specificity and `@layer` order:

```html
<script type="css-grammar">
{
  "syntaxes": {
    "<container-condition>": "not <query-in-parens> | <query-in-parens> [ [ and <query-in-parens> ]* | [ or <query-in-parens> ]* ]",
    "<query-in-parens>": "( <general-enclosed> )"
  },
  "properties": {
    "container-type": {
      "unless": "(container-type: inline-size)",
      "syntax": "normal | [ [ size | inline-size ] || scroll-state ]",
      "initialValue": "normal",
      "inherits": false
    },
    "container-name": {
      "unless": "(container-name: test)",
      "syntax": "none | <custom-ident>+",
      "initialValue": "none",
      "inherits": false
    },
    "container": {
      "unless": "(container: test / inline-size)",
      "syntax": "$name:<'container-name'> [ / $type:<'container-type'> ]?",
      "shorthand": { "container-name": "$name", "container-type": "$type ?? normal" }
    }
  },
  "units": {
    "cqi": { "unless": "(width: 1cqi)", "type": "<length>" },
    "cqb": { "unless": "(width: 1cqb)", "type": "<length>" }
  },
  "atRules": {
    "container": {
      "unless": "at-rule(@container)",
      "kind": "conditional",
      "prelude": "<custom-ident>? <container-condition>"
    }
  }
}
</script>
```

The polyfill then observes `container-type` / `container-name` with `StyleObserver` + `ResizeObserver`, evaluates each `@container` prelude against container geometry, and calls `containerRuleHandle.setActive(rule, matches, containerElement)`—letting the native cascade apply all nested rules untouched!

## 9. Full Multi-Layer Polyfill: Scroll-Driven Animations

This complete sketch resolves all the gaps in earlier drafts: `animation` shorthand resets (`resetByShorthands`), `@keyframes` timeline-range selectors (`kind: "extend"`), optional unordered `scroll()`/`view()` arguments, and batched `StyleObserver` ordering across `scroll-timeline` and `animation-timeline`:

```html
<script type="css-grammar">
{
  "syntaxes": {
    "<single-scroll-timeline-name>": "none | <dashed-ident>",
    "<scroll-axis>": "block | inline | x | y",
    "<scroller>": "nearest | root | self",
    "<timeline-range-name>": "cover | contain | entry | exit | entry-crossing | exit-crossing",
    "<single-animation-timeline>": "auto | none | <dashed-ident> | scroll( [ <scroller> || <scroll-axis> ]? ) | view( [ <scroll-axis> || <length-percentage>{1,2} ]? )",
    "<single-animation-range>": "normal | <length-percentage> | <timeline-range-name> <length-percentage>?"
  },
  "properties": {
    "scroll-timeline-name": {
      "unless": "(scroll-timeline-name: --a)",
      "syntax": "<single-scroll-timeline-name>#",
      "initialValue": "none",
      "inherits": false
    },
    "scroll-timeline-axis": {
      "unless": "(scroll-timeline-axis: block)",
      "syntax": "<scroll-axis>#",
      "initialValue": "block",
      "inherits": false
    },
    "scroll-timeline": {
      "unless": "(scroll-timeline: --a block)",
      "syntax": "[ $name:<single-scroll-timeline-name> $axis:<scroll-axis>? ]#",
      "shorthand": {
        "scroll-timeline-name": "$name",
        "scroll-timeline-axis": "$axis ?? block"
      }
    },
    "timeline-scope": {
      "unless": "(timeline-scope: --a)",
      "syntax": "none | all | <dashed-ident>#",
      "initialValue": "none",
      "inherits": false
    },
    "animation-timeline": {
      "unless": "(animation-timeline: scroll())",
      "syntax": "<single-animation-timeline>#",
      "initialValue": "auto",
      "inherits": false,
      "resetByShorthands": ["animation"]
    },
    "animation-range-start": {
      "unless": "(animation-range-start: entry 0%)",
      "syntax": "<single-animation-range>#",
      "initialValue": "normal",
      "inherits": false,
      "resetByShorthands": ["animation"]
    },
    "animation-range-end": {
      "unless": "(animation-range-end: exit 100%)",
      "syntax": "<single-animation-range>#",
      "initialValue": "normal",
      "inherits": false,
      "resetByShorthands": ["animation"]
    },
    "animation-range": {
      "unless": "(animation-range: entry exit)",
      "syntax": "[ $start:<single-animation-range> $end:<single-animation-range>? ]#",
      "shorthand": {
        "animation-range-start": "$start",
        "animation-range-end": "$end ?? normal"
      },
      "resetByShorthands": ["animation"]
    }
  },
  "atRules": {
    "keyframes": {
      "mode": "extend",
      "unless": "(animation-timeline: scroll())",
      "kind": "extend",
      "extendsAtRule": "keyframes",
      "nestedSelectorSyntax": "<timeline-range-name> <percentage>"
    }
  }
}
</script>
```

```js
// scroll-timeline-polyfill.js
const namedTimelines = new Map(); // element -> ScrollTimeline

const observer = new StyleObserver((entries) => {
  // Phase A: Process all timeline producers & scopes first (solving cross-property ordering!)
  for (const entry of entries) {
    if (entry.property === 'scroll-timeline-name' || entry.property === 'scroll-timeline-axis') {
      syncNamedScrollTimeline(entry.element, namedTimelines);
    }
  }

  // Phase B: Bind animation consumers using the updated timeline registry & Typed OM ranges
  for (const entry of entries) {
    if (
      entry.property === 'animation-timeline' ||
      entry.property === 'animation-range-start' ||
      entry.property === 'animation-range-end'
    ) {
      if (entry.status === 'unmatched') {
        restoreDocumentTimeline(entry.element);
      } else {
        const declared = entry.element.declaredStyleMap();
        const timelineVal = declared.get('animation-timeline');
        const rangeStart = declared.get('animation-range-start');
        const rangeEnd = declared.get('animation-range-end');
        bindAnimationTimeline(entry.element, timelineVal, rangeStart, rangeEnd, namedTimelines);
      }
    }
  }
});

observer.observe(document, {
  properties: [
    'scroll-timeline-name',
    'scroll-timeline-axis',
    'timeline-scope',
    'animation-timeline',
    'animation-range-start',
    'animation-range-end',
  ],
});
```

---

# Prototype & Live Demos

A working userland **meta-polyfill** and interactive browser demo suite implementing the 4-layer architecture (`<script type="css-grammar">`, `CSS.valueWorklet`, `StyleObserver`, and Layer 4 cascade-safe output primitives) lives in [`prototype/`](./prototype/):

```bash
cd prototype
npm install
npm start
```

Open `http://127.0.0.1:3000/` to test live demonstrations of:
- **Layer 1 Declarative Shorthand**: `size` (`width`/`height` expansion with zero JS)
- **Layer 1 Declarative Pseudo-Class Alias**: `:heading`
- **Layer 1 + Layer 4 Pseudo-Class State Bitmask**: `:blank` on live form inputs
- **Layer 1 + Layer 3 + Layer 4 Conditional Feature Function**: `@supports at-rule(...)`
- **Layer 1 + Layer 2 `CSSValueWorklet` + `ctx.identity`**: `randomBetween()` (`per-element` & `element-shared`) and the `random` keyword
- **Layer 1 + Layer 2 `CSSValueWorklet` + Auto Dependency Tracking**: `children-count()` on a parent grid, `sibling-index()` / `sibling-count()` inside `calc()`, and `light-dark()` with component-level `color-scheme` switching

---

# Case Studies

Taking a look at three real-world CSS polyfills and how the layered CSS Parser Extensions architecture impacts both their bundle footprint and correctness—while staying honest about which runtime complexities remain in userland JS.

## The `css-anchor-positioning` polyfill package

### Metadata

- Source Code: [https://github.com/oddbird/css-anchor-positioning](https://github.com/oddbird/css-anchor-positioning)
- Source Size: 120 kB
- Bundlephobia: [https://bundlephobia.com/package/@oddbird/css-anchor-positioning@0.3.1](https://bundlephobia.com/package/@oddbird/css-anchor-positioning@0.3.1)
- Bundle size: 221.5 kB minified, 62.6 kB minified + gzipped

### Impact on source/bundle size & architecture

*tl;dr projected savings ≈ 85%*

Of the 221.5 kB minified bundle, ~79% is taken up by [`css-tree@3.0.0`](https://bundlephobia.com/package/css-tree@3.0.0) (174.8 kB). With Layer 1 declarative grammar registration (`anchor-name`, `position-anchor`, `position-area`, `anchor()` / `anchor-size()` functions, and `@position-try` descriptor-block at-rules), `css-tree` and ~34 kB of source files (`cascade.ts`, `fetch.ts`, `parse.ts`, `transform.ts`) are removed.

Combined, a CSS Parser Extensions–backed version shrinks to ~15% of the current bundle size *(15% = (1 − 174/221) × (1 − 34/120))*.

**What stays in the polyfill**: Cross-element post-layout geometry math, top-layer/transform coordinate conversion, and iterative overflow-testing for `position-try-fallbacks` remain in the polyfill’s Layer 3 `StyleObserver` logic—applying computed insets cleanly via Layer 4 declaration-site substitution (`entry.substituteFunction(...)`) instead of stylesheet rewriting.

## The `container-query-polyfill` package

### Metadata

- Source Code: [https://github.com/GoogleChromeLabs/container-query-polyfill](https://github.com/GoogleChromeLabs/container-query-polyfill)
- Source Size: 156 kB
- Bundlephobia: [https://bundlephobia.com/package/container-query-polyfill@1.0.2](https://bundlephobia.com/package/container-query-polyfill@1.0.2)
- Bundle size: 29.6 kB minified, 9.8 kB minified + gzipped

### Impact on source/bundle size

*tl;dr projected savings ≈ 64%*

Because `container-query-polyfill` wrote a custom lightweight parser instead of bundling `css-tree`, its gzipped footprint is already compact (9.8 kB). Even so, ~100 kB (64%) of its 156 kB source code can be eliminated:
- `utils/` (`ast.ts`, `css.ts`, `parse-media-feature.ts`, `parse-media-query.ts` — 60 kB)
- `evaluate.ts` (11 kB — replaced by `CSSValueWorklet` custom units + Typed OM `.to('px', ctx)`)
- `parser.ts` (11 kB — replaced by Layer 1 declarative grammar)
- `transform.ts` (18 kB — replaced by Layer 4 conditional group rule toggles)

### Impact on correctness

Eliminates the polyfill’s biggest documented [limitation](https://github.com/GoogleChromeLabs/container-query-polyfill?tab=readme-ov-file#limitations):
- Inline `style` attributes, `adoptedStyleSheets`, Shadow DOM, and CSSOM mutations all work automatically.
- `@supports` / `CSS.supports()` reflect active container query support.
- Native specificity, `@layer`, and `@scope` inside `@container` blocks are preserved verbatim via Layer 4’s conditional rule activation toggle.
- **What stays in the polyfill**: Container-size tracking (`ResizeObserver`) and size-containment cycle enforcement remain in Layer 3, and `CSSContainerRule`-specific IDL getters remain outside Layer 1’s scope.

## The `scroll-timeline-polyfill` package

### Metadata

- Source Code: [https://github.com/flackr/scroll-timeline](https://github.com/flackr/scroll-timeline)
- Source Size: 236 kB
- Bundlephobia: [https://bundlephobia.com/package/scroll-timeline-polyfill](https://bundlephobia.com/package/scroll-timeline-polyfill)
- Bundle size: 61.34 kB minified, 17.6 kB minified + gzipped

### Impact on source/bundle size

*tl;dr projected savings ≈ 48%*

With Layer 1 (`scroll-timeline`, `view-timeline`, `animation-timeline`, `animation-range`, `timeline-scope`, `resetByShorthands: ["animation"]`, and `@keyframes` range-selector extensions) plus Layer 3 (`StyleObserver` + Typed OM `.to('px', ctx)`), **112.2 kB** of parsing, tokenization, Typed OM shims, and `calc()` evaluation can be deleted:
- `numeric-values.js` (31 kB), `tokenizer.js` (28 kB), `scroll-timeline-css-parser.js` (25 kB), `simplify-calculation.js` (13 kB), `scroll-timeline-css.js` (6.7 kB), `proxy-cssom.js` (6.3 kB), and parts of `utils.js` (2.2 kB).

### Impact on correctness

All **parser, syntax, unit, and cascade bugs** disappear automatically:
- **Syntax & cascade bugs eliminated**: [`#80` (`@layer`)](https://github.com/flackr/scroll-timeline/issues/80), [`#100` (`prefers-reduced-motion` breaking parser)](https://github.com/flackr/scroll-timeline/issues/100), [`#130` (`animation` shorthand timing functions)](https://github.com/flackr/scroll-timeline/issues/130), [`#133` (CSS Nesting)](https://github.com/flackr/scroll-timeline/issues/133), [`#134` (`view-timeline-inset` shorthand)](https://github.com/flackr/scroll-timeline/issues/134), [`#236` (parsing `animation-range` values)](https://github.com/flackr/scroll-timeline/issues/236), [`#261` (rewriting relative `url()` paths)](https://github.com/flackr/scroll-timeline/issues/261), [`#240` (Next.js integration)](https://github.com/flackr/scroll-timeline/issues/240), [`#283` (Astro integration)](https://github.com/flackr/scroll-timeline/issues/283).
- **Unit & calculation bugs eliminated** (via Typed OM `.to('px', ctx)`): [`#38` (Safari `%` unit)](https://github.com/flackr/scroll-timeline/issues/38), [`#265` (relative units)](https://github.com/flackr/scroll-timeline/issues/265), [`#266` (viewport units)](https://github.com/flackr/scroll-timeline/issues/266), [`#290` (`exit-crossing` with `px`)](https://github.com/flackr/scroll-timeline/issues/290).
- **Runtime bugs that still belong to the JS timeline engine** (not solved by parsing alone, though simplified by `StyleObserver`): e.g. [`#98` (`ViewTimeline` reacting to layout changes)](https://github.com/flackr/scroll-timeline/issues/98), [`#123` (`timeline-scope` DOM tree resolution)](https://github.com/flackr/scroll-timeline/issues/123), and browser-specific WAAPI discrepancies ([#254](https://github.com/flackr/scroll-timeline/issues/254), [#262](https://github.com/flackr/scroll-timeline/issues/262)).

---

# Phased Standardization Roadmap

Rather than standardizing all four layers as one monolithic specification, each stage delivers standalone platform value and keeps engine complexity incremental:

| Stage | Deliverables | Engine Risk | Polyfills Unlocked |
| :--- | :--- | :--- | :--- |
| **Stage 1 (MVP)** | Declarative Grammar Retention (`<script type="css-grammar">` for properties, shorthands, statement & descriptor at-rules) + `Element.declaredStyleMap()` (`#10002`) + `CSSNumericValue.to('px', ctx)` + `StyleObserver` + `CSS.supportsNative()` | **Low** — zero JS in parser or style calc | `size`, declarative shorthands, `scroll-timeline` / `animation-range` properties, `@position-try`, custom descriptors |
| **Stage 2** | Layer 4 Cascade-Safe Outputs: Conditional Group Rule Toggles (`@container`, `@supports`), Declaration-Site Value Substitution (`anchor()`), Polyfill Pseudo-Class States (`:stuck`, `:popover-open`) | **Medium** — rule activation & post-layout substitution at `ResizeObserver` timing | `container-query-polyfill`, `css-anchor-positioning`, `@supports at-rule()`, state pseudo-classes |
| **Stage 3** | Modular Grammar Extensions: `mode: "extend"` with `<super>`, `resetByShorthands`, extending existing at-rules (`@keyframes` range selectors, `@font-face` descriptors) | **Medium** — targeted hooks in existing grammar tables | Full Scroll-Driven Animations (`@keyframes` ranges + `animation` reset), `position: fixed / visual` |
| **Stage 4** | `CSS.valueWorklet` (pure, auto-dependency-tracked computed-value functions, deterministic `ctx.identity`, custom `<dimension>` units) | **Higher** — new worklet context in style pipeline | `light-dark()`, `random()`, `sibling-index()`, `sibling-count()`, `cqi`/`dvh`, `contrast-color()` |
