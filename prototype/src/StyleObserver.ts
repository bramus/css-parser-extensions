import type {
  CSSConditionalRuleHandle,
  CSSPseudoClassStateHandle,
  PolyfillRuleRef,
  StyleObserverCallback,
  StyleObserverEntry,
  StyleObserverOptions,
} from './types.js';

export interface ObserverSubscription {
  root: Document | ShadowRoot | Element;
  options: StyleObserverOptions;
  callback: StyleObserverCallback;
}

export class StyleObserverRegistry {
  private subscriptions = new Set<ObserverSubscription>();

  public add(sub: ObserverSubscription): void {
    this.subscriptions.add(sub);
  }

  public remove(sub: ObserverSubscription): void {
    this.subscriptions.delete(sub);
  }

  public getSubscriptions(): ReadonlySet<ObserverSubscription> {
    return this.subscriptions;
  }
}

export function createStyleObserverClass(
  registry: StyleObserverRegistry,
  onObserve: (sub: ObserverSubscription) => void
) {
  return class StyleObserver {
    private callback: StyleObserverCallback;
    private activeSubs: ObserverSubscription[] = [];

    constructor(callback: StyleObserverCallback) {
      this.callback = callback;
    }

    public observe(root: Document | ShadowRoot | Element, options: StyleObserverOptions): void {
      const sub: ObserverSubscription = {
        root,
        options,
        callback: this.callback,
      };
      this.activeSubs.push(sub);
      registry.add(sub);
      onObserve(sub);
    }

    public disconnect(): void {
      for (const sub of this.activeSubs) {
        registry.remove(sub);
      }
      this.activeSubs = [];
    }
  };
}

/**
 * Layer 4: Conditional group rule toggle handle (`@supports`, `@container`).
 */
export class ConditionalRuleHandleImpl implements CSSConditionalRuleHandle {
  private atRuleName: string;
  private onToggle: (atRuleName: string, rule: PolyfillRuleRef, active: boolean, target?: Element) => void;

  constructor(
    atRuleName: string,
    onToggle: (atRuleName: string, rule: PolyfillRuleRef, active: boolean, target?: Element) => void
  ) {
    this.atRuleName = atRuleName;
    this.onToggle = onToggle;
  }

  public setActive(rule: PolyfillRuleRef, active: boolean, targetElement?: Element): void {
    this.onToggle(this.atRuleName, rule, active, targetElement);
  }
}

/**
 * Layer 4: Polyfill pseudo-class state bitmask handle (e.g. `:blank`, `:stuck`).
 * Emulated in userland via a space-separated `data-cpe-state` token attribute
 * so `element.classList` and `element.style` remain untouched.
 */
export class PseudoClassStateHandleImpl implements CSSPseudoClassStateHandle {
  private token: string;

  constructor(pseudoClassName: string) {
    this.token = pseudoClassName.replace(/^:+/, '').replace(/[^a-zA-Z0-9_-]/g, '');
  }

  public set(element: Element, active: boolean): void {
    const current = (element.getAttribute('data-cpe-state') ?? '')
      .split(/\s+/)
      .filter(Boolean);
    const set = new Set(current);

    if (active) {
      set.add(this.token);
    } else {
      set.delete(this.token);
    }

    if (set.size === 0) {
      element.removeAttribute('data-cpe-state');
    } else {
      element.setAttribute('data-cpe-state', Array.from(set).join(' '));
    }
  }

  public has(element: Element): boolean {
    const current = (element.getAttribute('data-cpe-state') ?? '')
      .split(/\s+/)
      .filter(Boolean);
    return current.includes(this.token);
  }
}

export function createFeatureFunctionEntry(
  rule: PolyfillRuleRef,
  featureFunction: string,
  captures: Record<string, { toString(): string }>
): StyleObserverEntry {
  return {
    element: null,
    pseudoElement: null,
    rule,
    property: null,
    featureFunction,
    status: 'matched',
    declaredValue: null,
    computedValue: null,
    captures,
    substitute() {
      // Not applicable to rule-level conditional feature functions
    },
    substituteFunction() {
      // Not applicable to rule-level conditional feature functions
    },
    setCompanionValue() {
      // Not applicable to rule-level conditional feature functions
    },
  };
}
