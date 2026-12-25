import type {
  CSSValueIdentity,
  CSSValueLike,
  CSSValueWorkletAPI,
  CSSValueWorkletContext,
  KeywordEvaluatorFn,
  UnitEvaluatorFn,
  ValueEvaluatorFn,
} from './types.js';

export interface TrackedDependencies {
  colorScheme: boolean;
  siblings: boolean;
  children: boolean;
  viewport: boolean;
  mediaQueries: Set<string>;
}

/**
 * Typed-OM-compatible wrapper for parsed CSS token arguments in the userland
 * meta-polyfill. Uses native CSS.number / CSS.px when available, and falls back
 * gracefully for raw values like colors (`#1a1a2e`, `oklch(...)`).
 */
export function toCSSValueLike(raw: string): CSSValueLike {
  const trimmed = raw.trim();

  // Pure number (integer or float)
  if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(trimmed)) {
    const num = Number(trimmed);
    if (typeof CSS !== 'undefined' && typeof CSS.number === 'function') {
      return CSS.number(num);
    }
    return { value: num, unit: 'number', toString: () => String(num) };
  }

  // Simple dimension (e.g. 12px, 50%, 1.5rem)
  const dimMatch = /^([+-]?(?:\d+\.?\d*|\.\d+))([a-z%]+)$/i.exec(trimmed);
  if (dimMatch) {
    const num = Number(dimMatch[1]);
    const unit = dimMatch[2];
    return { value: num, unit, toString: () => trimmed };
  }

  return { toString: () => trimmed };
}

/**
 * Resolve the used color scheme ('light' | 'dark') of an element per
 * CSS Color Adjustment Level 1.
 */
export function resolveUsedColorScheme(element: Element): 'light' | 'dark' {
  const computed = window.getComputedStyle(element);
  const raw = (computed.colorScheme || 'normal').toLowerCase().trim();
  const tokens = raw.split(/\s+/);
  const hasLight = tokens.includes('light');
  const hasDark = tokens.includes('dark');

  if (hasDark && !hasLight) return 'dark';
  if (hasLight && !hasDark) return 'light';
  if (hasLight && hasDark) {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

export class CSSValueWorkletImpl implements CSSValueWorkletAPI {
  private valueEvaluators = new Map<string, ValueEvaluatorFn>();
  private keywordEvaluators = new Map<string, KeywordEvaluatorFn>();
  private unitEvaluators = new Map<string, UnitEvaluatorFn>();
  private onEvaluatorRegistered: () => void;

  constructor(onEvaluatorRegistered: () => void) {
    this.onEvaluatorRegistered = onEvaluatorRegistered;
  }

  public async addModule(moduleURL: string): Promise<void> {
    // Security: strictly restrict dynamic module loading to same-origin URLs
    const resolved = new URL(moduleURL, window.location.href);
    if (resolved.origin !== window.location.origin) {
      throw new SecurityErrorLike(
        `CSSValueWorklet.addModule blocked cross-origin module URL: ${resolved.origin}`
      );
    }
    await import(resolved.href);
    this.onEvaluatorRegistered();
  }

  public registerValueEvaluator(name: string, evaluator: ValueEvaluatorFn): void {
    this.valueEvaluators.set(name, evaluator);
    this.onEvaluatorRegistered();
  }

  public registerKeywordEvaluator(keyword: string, evaluator: KeywordEvaluatorFn): void {
    this.keywordEvaluators.set(keyword, evaluator);
    this.onEvaluatorRegistered();
  }

  public registerUnitEvaluator(unit: string, evaluator: UnitEvaluatorFn): void {
    this.unitEvaluators.set(unit, evaluator);
    this.onEvaluatorRegistered();
  }

  public getValueEvaluator(name: string): ValueEvaluatorFn | undefined {
    return this.valueEvaluators.get(name);
  }

  public getKeywordEvaluator(keyword: string): KeywordEvaluatorFn | undefined {
    return this.keywordEvaluators.get(keyword);
  }

  public getUnitEvaluator(unit: string): UnitEvaluatorFn | undefined {
    return this.unitEvaluators.get(unit);
  }

  public createContext(
    element: Element,
    property: string,
    identity: CSSValueIdentity,
    deps: TrackedDependencies
  ): CSSValueWorkletContext {
    return {
      property,
      pseudoElement: null,
      identity,
      get usedColorScheme(): 'light' | 'dark' {
        deps.colorScheme = true;
        return resolveUsedColorScheme(element);
      },
      get siblingIndex(): number {
        deps.siblings = true;
        let idx = 1;
        let prev = element.previousElementSibling;
        while (prev) {
          idx++;
          prev = prev.previousElementSibling;
        }
        return idx;
      },
      get siblingCount(): number {
        deps.siblings = true;
        return element.parentElement ? element.parentElement.children.length : 1;
      },
      get childrenCount(): number {
        deps.children = true;
        let count = 0;
        for (const child of element.children) {
          if (typeof HTMLElement === 'undefined' || child instanceof HTMLElement) {
            count++;
          }
        }
        return count;
      },
      get viewport(): { readonly width: number; readonly height: number } {
        deps.viewport = true;
        return { width: window.innerWidth, height: window.innerHeight };
      },
      get visualViewport(): { readonly width: number; readonly height: number; readonly scale: number } {
        deps.viewport = true;
        const vv = window.visualViewport;
        return {
          width: vv ? vv.width : window.innerWidth,
          height: vv ? vv.height : window.innerHeight,
          scale: vv ? vv.scale : 1,
        };
      },
      getComputedStyle(prop: string): CSSValueLike | undefined {
        const val = window.getComputedStyle(element).getPropertyValue(prop).trim();
        return val ? toCSSValueLike(val) : undefined;
      },
      getAttribute(name: string): string | null {
        return element.getAttribute(name);
      },
      matchMedia(query: string): boolean {
        deps.mediaQueries.add(query);
        return window.matchMedia(query).matches;
      },
    };
  }
}

class SecurityErrorLike extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SecurityError';
  }
}
