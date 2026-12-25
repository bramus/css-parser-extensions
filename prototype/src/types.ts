export type CSSExtensionMode = 'override' | 'extend';

export type CSSFeatureStatus = 'native' | 'polyfilled' | 'extended' | 'unsupported';

export type CSSExtensionKind =
  | 'property'
  | 'function'
  | 'keyword'
  | 'unit'
  | 'at-rule'
  | 'pseudo-class'
  | 'syntax';

export interface CSSBaseExtensionGrammar {
  /** Native @supports condition; if natively supported by the UA, this entry is a no-op. */
  unless?: string;
  /** Default: 'override' (prevents SmooshGate on draft specs). Use 'extend' with <super>. */
  mode?: CSSExtensionMode;
}

export interface CSSPropertyGrammar extends CSSBaseExtensionGrammar {
  syntax: string;
  initialValue?: string;
  inherits?: boolean;
  animationType?: 'not-animatable' | 'discrete' | 'by-computed-value' | 'repeatable-list';
  shorthand?: Record<string, string>;
  resetOnly?: string[];
  resetByShorthands?: string[];
}

export interface CSSFunctionGrammar extends CSSBaseExtensionGrammar {
  context?: 'value' | 'supports' | 'media' | 'container';
  argumentsSyntax: string;
  returnSyntax: string;
}

export interface CSSKeywordGrammar extends CSSBaseExtensionGrammar {
  returnSyntax: string;
}

export interface CSSUnitGrammar extends CSSBaseExtensionGrammar {
  type: '<length>' | '<angle>' | '<time>' | '<frequency>' | '<resolution>';
}

export interface CSSAtRuleGrammar extends CSSBaseExtensionGrammar {
  kind: 'statement' | 'descriptors' | 'conditional' | 'extend';
  prelude?: string;
  descriptors?: Record<string, { syntax: string; initialValue?: string }>;
  extendsAtRule?: string;
  nestedSelectorSyntax?: string;
}

export interface CSSPseudoClassGrammar extends CSSBaseExtensionGrammar {
  alias?: string;
  argumentsSyntax?: string;
}

export interface CSSGrammarManifest {
  syntaxes?: Record<string, string>;
  properties?: Record<string, CSSPropertyGrammar>;
  functions?: Record<string, CSSFunctionGrammar>;
  keywords?: Record<string, CSSKeywordGrammar>;
  units?: Record<string, CSSUnitGrammar>;
  atRules?: Record<string, CSSAtRuleGrammar>;
  pseudoClasses?: Record<string, CSSPseudoClassGrammar>;
}

export interface CSSGrammarHandle {
  unregister(): void;
}

export interface CSSValueLike {
  readonly value?: number;
  readonly unit?: string;
  toString(): string;
}

export interface CSSValueIdentity {
  readonly documentSeed: number;
  readonly ruleId: number;
  readonly declarationIndex: number;
  readonly elementId: number;
  readonly occurrenceIndex: number;
}

export interface CSSValueWorkletContext {
  readonly property: string;
  readonly pseudoElement: string | null;
  readonly usedColorScheme: 'light' | 'dark';
  readonly siblingIndex: number;
  readonly siblingCount: number;
  readonly childrenCount: number;
  readonly viewport: { readonly width: number; readonly height: number };
  readonly visualViewport: { readonly width: number; readonly height: number; readonly scale: number };
  readonly identity: CSSValueIdentity;
  getComputedStyle(property: string): CSSValueLike | undefined;
  getAttribute(name: string): string | null;
  matchMedia(query: string): boolean;
}

export type ValueEvaluatorFn = (
  args: ReadonlyArray<CSSValueLike>,
  ctx: CSSValueWorkletContext
) => CSSValueLike | string | number;

export type KeywordEvaluatorFn = (
  ctx: CSSValueWorkletContext
) => CSSValueLike | string | number;

export type UnitEvaluatorFn = (
  value: number,
  ctx: CSSValueWorkletContext
) => CSSValueLike | string;

export interface PolyfillRuleRef {
  readonly id: number;
  readonly kind: 'supports' | 'container' | 'style';
  readonly prelude: string;
  readonly cssText: string;
}

export interface StyleObserverEntry {
  readonly element: Element | null;
  readonly pseudoElement: string | null;
  readonly rule: PolyfillRuleRef | null;
  readonly property: string | null;
  readonly featureFunction: string | null;
  readonly status: 'matched' | 'changed' | 'unmatched';
  readonly declaredValue: CSSValueLike | null;
  readonly computedValue: CSSValueLike | null;
  readonly captures: Readonly<Record<string, CSSValueLike>>;
  substitute(value: CSSValueLike | string | null): void;
  substituteFunction(occurrenceIndex: number, value: CSSValueLike | string | null): void;
  setCompanionValue(property: string, value: CSSValueLike | string | null): void;
}

export interface StyleObserverOptions {
  properties?: string[];
  functions?: string[];
  atRules?: string[];
}

export type StyleObserverCallback = (entries: ReadonlyArray<StyleObserverEntry>) => void;

export interface CSSConditionalRuleHandle {
  setActive(rule: PolyfillRuleRef, active: boolean, targetElement?: Element): void;
}

export interface CSSPseudoClassStateHandle {
  set(element: Element, active: boolean): void;
  has(element: Element): boolean;
}

export interface CSSValueWorkletAPI {
  addModule(moduleURL: string): Promise<void>;
}

export interface CSSParserAPI {
  registerGrammar(manifest: CSSGrammarManifest, options?: { signal?: AbortSignal }): CSSGrammarHandle;
  getStatus(kind: CSSExtensionKind, name: string): CSSFeatureStatus;
  getConditionalRuleHandle(atRuleName: string): CSSConditionalRuleHandle;
  getStateHandle(pseudoClassName: string): CSSPseudoClassStateHandle;
  reprocess(): void;
}
