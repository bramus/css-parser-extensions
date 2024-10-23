# CSS Parser Extensions

_Write robust, smaller, and more efficient CSS polyfills._

Author(s): [Bramus](https://www.bram.us)

## Table of Contents

- [Status of this document](#status-of-this-document)
- [Introduction](#introduction)
- [Problem Statement](#problem-statement)
    - [1 Gathering all styles](#1-gathering-all-styles)
    - [2 Parsing the styles](#2-parsing-the-styles)
    - [3 Applying the styles](#3-applying-the-styles)
- [Proposed solution](#proposed-solution)
    - [Description](#description)
    - [Benefits](#benefits)
    - [API Shape](#api-shape)
    - [Considerations](#considerations)
- [Practical](#practical)
    - [Registering CSS selectors](#registering-css-selectors)
        - [Example: `headings`](#example-headings)
        - [Example: `:blank`](#example-blank)
    - [Registering CSS Functions](#registering-css-functions)
        - [Example: `light-dark()`](#example-light-dark)
        - [Example: `at-rule()`](#example-at-rule)
        - [Example: `random()`](#example-random)
    - [Registering a Keyword](#registering-a-keyword)
        - [Example: the `random` keyword](#example-the-random-keyword)
    - [Registering a Syntax](#registering-a-syntax)
        - [Using the CSS Syntax syntax](#using-the-css-syntax-syntax)
        - [Using a function](#using-a-function)
    - [Registering CSS properties](#registering-css-properties)
      - [Base examples](#base-examples)
    - [Computing registered CSS properties](#computing-registered-css-properties)
        - [Example: `size` property](#example-size-property)
        - [Example: `position: fixed / visual`](#example-position-fixed--visual)
        - [Example: Scroll-Driven Animations](#example-scroll-driven-animations)
- [Case Study: The scroll-driven animations polyfill](#case-study-the-scroll-driven-animations-polyfill)

## Status of this document

**⚠️ THIS IS IDEA IS STILL VERY ROUGH. AS A RESULT, THIS DOCUMENT IS STILL VERY MUCH WORK IN PROGRESS**

This document is intended as a starting point for engaging the community and standards bodies in developing collaborative solutions fit for standardization. As the solutions to problems described in this document progress along the standards-track, we will retain this document as an archive and use this section to keep the community up-to-date with the most current standards venue and content location of future work and discussions.

- This document status: Inception, Active
- Expected venue: [CSSWG](https://drafts.csswg.org/)
- Current version: this document

## Introduction

A common type of feedback heard from authors on new CSS features is that they they won’t use it because said feature does not have cross-browser support. This feedback is also heard for features that can be used as a Progressive Enhancement. Within their organization there are often still expectations that [websites need to look exactly the same in every browser](https://web.archive.org/web/20230326062701/https://dowebsitesneedtolookexactlythesameineverybrowser.com/). As a result, the adoption of new CSS features – PE-capable or not – is blocked until it is [Baseline Widely Available](https://web.dev/baseline).

To aid in the adoption of new CSS features, polyfills can be created. The [polyfill for container queries](https://github.com/GoogleChromeLabs/container-query-polyfill) for example has proven its worth. However, this polyfill – like any other CSS polyfill – is not perfect and comes with limitations because [polyfilling CSS features comes with a lot of challenges and pitfalls](https://philipwalton.com/articles/the-dark-side-of-polyfilling-css/).

CSS Parser Extensions aims to remove these limitations by allowing authors to extend the CSS Parser with new syntaxes, properties, and rules for it to support. By tapping directly into the CSS parser, CSS polyfills become easier to author, have a reduced size & performance footprint, and become more robust.

## Problem Statement

Because the CSS Parser throws away tokens it can’t successfully parse, authors need to gather and re-process the stylesheets themselves to get the tokens for the feature that they want to polyfill.

While this looks as simple as performing these 3 steps, it’s more complicated than it looks.

1. Gathering all styles
2. Parsing the styles
3. Applying the styles

Note: Go watch the talk [The Dark Side of Polyfilling CSS](https://philipwalton.com/articles/the-dark-side-of-polyfilling-css/) by [Philip Walton](https://philipwalton.com/) for more details.

### 1 Gathering all styles

Collecting all styles in itself already is challenging, as authors need to gather these from a various sources:

1. `document.styleSheets` which returns all inlined style blocks.
2. `document.adoptedStyleSheets`
3. External style sheets loaded via `<link rel="…">`
4. Element attached styles

Even after collecting all of these it’s not done, as authors now also need to keep an eye out for mutations in any of those sources.

### 2 Parsing the styles

With all style sheets in hands, authors can then parse the contents of the style sheets. This sounds like a no-brainer but it already comes with challenges as in many cases they can’t access the style sheet’s contents – external style sheets vs CORS.

When they do have access to the style sheet’s contents, authors need to manually tokenize and parse the contents, duplicating work that was already done by the UA.

The custom CSS parser let loose on the source code must also work with the entire CSS Syntax. For example, when a UA ships a feature like CSS nesting, the polyfill’s CSS parser also needs to support it.

### 3 Applying the styles

With the styles parsed authors must then figure out which elements to apply things to. For declarations for example, this basically means that they need to write their own cascade. They also need to implement CSS features such as Media Queries and take those into account.

And oh, there’s also something called Shadow DOM which complicates things.

## Proposed solution

### Description

To allow authors to more easily write polyfills, this explainer proposes a JavaScript interface to the CSS Parser that allows authors to extend it with new syntax support. Authors can use it to register various CSS aspects:

- CSS Selectors
- CSS Functions
- CSS Syntaxes
- CSS Properties
- CSS Keywords

After registering one of these features, the parser won’t discard the tokens associated with it and authors can use the feature as if the parser never discarded it. For example, when registering an unsupported CSS Property + Syntax, the parser will keep the declaration and the property will show up in `window.getComputedStyle()`.

By extending the CSS Parser that ships with the UA, authors don’t need to play catching-up as new CSS features are supported by the UA.

@TODO: Explain that this doesn’t do custom function or custom selectors or custom properties registrations, which are already handled by the platform.

### Benefits

- Better polyfills (smaller, more robust)
- Easier to write polyfills
- Increased adoption rate of many new CSS features
- Polyfills can now be WPT tested (e.g. tests that rely on gCS)

### API Shape

In the UA, the CSSParser is exposed to authors as `CSS.parser`

#### Registering a new feature

- CSS Selectors: `CSS.parser.registerSelector(name, callback)`
- CSS Functions: `CSS.parser.registerFunction(…)`
- CSS Syntaxes: `CSS.parser.registerSyntax(…)`
- CSS Declarations: `CSS.parser.registerProperty(…)`
- CSS Keywords: `CSS.parser.registerKeyword(…)`
- @TODO: At-Rules? (`@container`, `@keyframes` with range info, …)

#### Detecting if a feature is supported

- CSS Selectors: `CSS.parser.supportsSelector(name)`
- CSS Functions: `CSS.parser.supportsFunction(…)`
- CSS Syntaxes: `CSS.parser.supportsSyntax(…)`
- CSS Declarations: `CSS.parser.supportsProperty(…)`
- CSS Keywords: `CSS.parser.supportsKeyword(…)`

_Note: These methods should typically not be used as you most likely want registrations made with CSS Parser Extensions to override UA-defined things for compatibility reasons. That way, UAs can ship new features without breaking websites that use the polyfill._

#### Utility Functions

- _([w3c/csswg-drafts#10002](https://github.com/w3c/csswg-drafts/issues/10002))_ `window.getSpecifiedStyle(HTMLElement elt, optional CSSOMString? pseudoElt)`
- `CSS.resolveLength(CSSUnitValue value, optional HTMLElement? elt)`
- `CSS.isAbsoluteLength` and friends.

#### Constants

- @TODO: `CSS.parser.ANIMATABLE_DISCRETE` and friends

#### Registrations

@TODO: This is a vague idea … needs work

- E.g. `CSS.parser.registrations.properties.has('animation-range');`
- E.g. `CSS.parser.registrations.functions.has('animation-range');`

#### Interfaces

@TODO: Define all the interfaces (`CSSParserMatchCollection`, `CSSParserMatch`, …)

```js
interface CSSParserMatchCollection {
    readonly attribute array<CSSParserMatch> matches;

}

interface CSSParserMatch {
    readonly attribute HTMLElement element;
    readonly attribute CSSStyleDeclarationValue value; // Specified Value
    attribute array data; // Data to pass between various callbacks …
}
```

### Considerations

@TODO: Timing of the registration: must be done upfront, or the parser will already have thrown away things. Not possible in a ServiceWorker, as you need access to the DOM and other things. Registrations need to happen using blocking JavaScript in the head, before any CSS is referenced.

@TODO: Timing of the execution: parsed value time

## Practical

### Registering CSS Selectors

#### Example: `headings`

@TODO

#### Example: `:blank`

```js
CSS.parser.registerSelector(':blank', (element) => {
    if (!(element instanceof HTMLTextAreaElement) || !(element instanceof HTMLInputElement)) {
        return false;
    }

    if (element instanceof HTMLInputElement) {
        if (element.type == 'checkbox' || element.type == 'radio') {
            return !element.checked;
        }
    }
    
    return !element.value;
}, {
    idl_attributes: ['checked', 'value'], // IDL Attributes to watch
});
```

### Registering CSS Functions

#### Example: `light-dark()`

```js
if (!CSS.parser.supportsFunction('light-dark(<color>, <color>)')) {
    CSS.parser.registerFunction(
        'light-dark(light:<color>, dark:<color>):<color>',
        ({ element, properties }, args) => {
            const colorScheme = properties['color-scheme'];
            if (colorScheme == 'light') return args.light;
            return args.dark;
        }, {
            // CSS Properties to watch. When their computed value changes, the code re-executes.
            // The monitored computed values are available in the function, on the `properties` variable.
            // If authors need to have access to more Computed Values, they can expand the array below
            // If authors need access to the Declared/Specified Values they can use 
            // window.getSpecifiedStyle(…) in the callback
            properties: ['color-scheme'],
        }
    );
}
```

#### Example: `at-rule()`

This polyfills [the `at-rule()` function](https://brm.us/at-rule) which authors can use to feature detect support for certain at-rules such as `@property`, `@view-transition`, `@starting-style`, etc. Only the simple form that checks for `@keyword` support is implemented.

```js
CSS.parser
    .registerFunction(
        'at-rule(string:<keyword>):<boolean>',
        ({ keyword }) => {
            switch (keyword) {
                case 'property':
                    return ("registerProperty" in CSS);

                case 'view-transition':
                    return ("CSSViewTransitionRule" in window);

                case 'starting-style':
                    return ("CSSStartingStyleRule" in window);

                // @TODO: Other at-rules …

                default:
                    return false;
            }
        }
    );
```

#### Example: `random()`

```js
const registeredRandomValues = new WeakMap(); // Used to persist a generated random value per element
CSS.parser
    .registerFunction(
        'random(min:<number> = 0, max:<number> = 1):<number>',
        ({ min, max }) => {
            return Math.floor(min + Math.random() * max);
        }
    )
    .onMatch(parserMatch => {
        const { element, registeredFunction } = parserMatch;

        if (!registeredRandomValues.has(element)) {
            registeredRandomValues.set(
                element,
                registeredFunction()
            );
        }
    })
    .computeTo(parserMatch => {
        const { element } = parserMatch;
        return registeredRandomValues.get(element);
    });
```

@TODO: What about allowing the value to change when a MQ matches?

### Registering a Keyword

### Example: the `random` keyword

```js
const randomValuesStore = new WeakMap();

CSS.parser
    .registerKeyword('random')
    .onMatch(parserMatch => {
        const { element } = parserMatch;

        if (!randomValuesStore.has(element)) {
            randomValuesStore.set(
                element,
                Math.random()
            );
        }
    })
    .computeTo(parserMatch => {
        const { element } = parserMatch;
        return randomValuesStore.get(element);
    });
```

@TODO: What about allowing the value to change when a MQ matches?

### Registering a Syntax

#### Using the CSS Syntax syntax

```js
CSS.parser.registerSyntax('<scroll-timeline-name>', '[ none | <dashed-ident> ]#');
```

#### Using a function

@TODO: This needs work

```js
CSS.parser.registerSyntax('<foo-bar>', function(str) {
    const { value1, value2 } = parseFooBarThing(str);

    return {
        prop1: value1,
        prop2: value2,
    }
});
```

### Registering CSS properties

### Base examples

```js
CSS.parser.registerSyntax('<position-arg>', 'layout | visual | visual-unzoomed');

CSS.parser.registerProperty('position', {
    extends: 'position', // Take the existing `position` property as the base
    syntax: '<position> [/ arg:<position-arg>]',
});
```

```js
CSS.parser.registerProperty('scroll-timeline-name', {
    syntax: '<scroll-timeline-name>', // References the registered syntax from earlier
    initialValue: 'none',
    inherits: false,
    animatable: CSS.parser.ANIMATABLE_DISCRETE,
});
```

### Computing registered CSS properties

#### Example: `size` property

```js
// Register the `size` property registration, using whatever the `width` property supports.
CSS.parser.registerProperty('size', {
    extends: 'width',
});

const matchedElemements = CSS.parser
    .matchProperty('size')
    .onMatch(parserMatch => {
        const { element, value } = parserMatch;

        // The size property is a shorthand for setting the width and height directly
        return {
            'width': value.toString(),
            'height': value.toString()
        };
    })
    .computeTo(parserMatch => {
        const { element, value } = parserMatch;
        const styles = getComputedStyle(element);

        if (isAbsoluteLength(value)) return value;
        if (isViewportRelativeLengths(value)) return resolveViewportLength(value);

        if (isFontRelativeLengths(value)) return resolveFontRelativeLength(value, styles);
        if (isPercentage(value)) return resolvePercentage(value, styles.getPropertyValue('width'));

        // @TODO: Incorporate CSS.resolveLength
        // @TODO: Keyword computation

        throw new Error('Cannot resolve length'); // IACVT
    });
```

#### Example: `position: fixed / visual`

This implements `position: fixed / visual`, as discussed in [w3c/csswg-drafts#7475](https://github.com/w3c/csswg-drafts/issues/7475#issuecomment-1182982687)

```js
// Register syntaxes used by the polyfill.
CSS.parser.registerSyntax('<position>', 'static | relative | absolute | sticky | fixed');
CSS.parser.registerSyntax('<position-arg>', 'layout | visual | visual-unzoomed');

// Extend the existing `position` property registration, only overriding certain parts.
// The non-overriden parts remain untouched
CSS.parser.registerProperty('position', {
    extends: 'position',
    syntax: '<position> [/ arg:<position-arg>]',
});

const cssPositionFixed = CSS.parser
    .matchProperty('position')
    .with('position', 'fixed')
    .with('arg') // Any arg value
    .computeTo(parserMatch => {
        const { element, value } = parserMatch;
        const { position, arg } = value;

        const styles = CSS.parser.getSpecifiedStylesForElement(element);
        const visualViewport = determineVisualViewport();

        switch (arg) {
            case 'layout':
                return {
                    position: 'fixed',
                };

            case 'visual':                    
                return {
                    position: 'fixed',
                    bottom: () => {
                        if (styles.bottom.toString() != 'auto') {
                            return styles.bottom.add(CSS.px(visualViewport.height));
                        }
                    }
                };

            case 'visual-unzoomed':
                return {
                    position: 'fixed',
                    // @TODO: change all other properties
                };
        }
    });

window.visualViewport.addEventListener('resize', () => {
    cssPositionFixed.triggerMatch();
});
```

#### Example: Scroll-Driven Animations

```js
if (!CSS.parser.supportsDeclaration('scroll-timeline: --foo')) {    

    CSS.parser.registerProperty('scroll-timeline-name', {
        syntax: '[ none | <dashed-ident> ]#',
        initialValue: 'none',
        inherits: false,
        animatable: CSS.parser.ANIMATABLE_DISCRETE,
    });
    CSS.parser.registerProperty('scroll-timeline-axis', {
        syntax: '[ block | inline | x | y ]#',
        initialValue: 'block',
        inherits: false,
        animatable: CSS.parser.ANIMATABLE_DISCRETE,
    });
    CSS.parser.registerProperty('scroll-timeline', {
        syntax: '[ name:<scroll-timeline-name> axis:<scroll-timeline-axis>? ]#',
        // initialValue would be automatically determined from the longhands
        inherits: false,
        animatable: CSS.parser.ANIMATABLE_DISCRETE,
    });
    
    const scrollTimelineMatches = CSS.parser
        .matchProperty('scroll-timeline')
        .computeTo(parserMatch => {
            const { element, value } = parserMatch;
            const { name, axis } = value;

            // @TODO: Do we need to store name somewhere?
            // E.g. the element with the name --custom is this one

            // The computed value is the declared one
            return {
                'scroll-timeline': value.toString(),
            };
        })
        .onMatch(parserMatch => {
            const resizeObserver = new ResizeObserver((entries) => {
                // Change total size
            });
            resizeObserver.observe(parserMatch.element);
            parserMatch.data.set('ro', resizeObserver);
        })
        .onUnMatch(parserMatch => {
            const resizeObserver = parserMatch.data.get('ro');
            resizeObserver.disconnect();
        });

    CSS.parser.registerSyntax('<single-animation-timeline>', 'auto | none | <dashed-ident> | <scroll()> | <view()>');
    CSS.parser.registerProperty('animation-timeline', {
        syntax: '<single-animation-timeline>#',
        initialValue: 'auto',
        inherits: false,
        animatable: CSS.parser.ANIMATABLE_NO,
    });

    const animationTimelineMatches = CSS.parser
        .matchProperty('animation-timeline')
        // No .computeTo … so it would just return the declared value
        .onMatch(parserMatch => {
            switch(parserMatch.value.toString()) {
                case 'auto':
                    // …
                    break;
                case 'none':
                    // …
                    break;
                case 'scroll()':
                    // …
                    break;
                case 'view()':
                    // …
                    break;
                default: // Catches <dashed-ident>
                    // …

                    // @TODO: What about the order of things?
                    // animation-timeline relies on scroll-timeline 
                    break;
            }

            // The computed value is the declared one
            return {
                'animation-timeline': value.toString(),
            };
        })
        .onUnMatch(parserMatch => {
            // @TODO: Get all animations and set their timeline to DocumentTimeline?
        });

}
```

## Case Study: The scroll-driven animations polyfill

@TODO: dissect the SDA polyfill, showing how many bugs have been reported wrt parsing, and showing how big the css-parser+css-om part of the polyfill is.