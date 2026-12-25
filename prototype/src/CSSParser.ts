import {
  findFunctionCalls,
  parseRules,
  replacePseudoClassInSelector,
  replaceStandaloneKeywords,
  splitWhitespaceValues,
  type ParsedAtRule,
  type ParsedDeclaration,
  type ParsedRule,
  type ParsedStyleRule,
} from './CSSTokenizer.js';
import {
  CSSValueWorkletImpl,
  toCSSValueLike,
  type TrackedDependencies,
} from './CSSValueWorklet.js';
import {
  ConditionalRuleHandleImpl,
  PseudoClassStateHandleImpl,
  StyleObserverRegistry,
  createFeatureFunctionEntry,
  type ObserverSubscription,
} from './StyleObserver.js';
import type {
  CSSAtRuleGrammar,
  CSSConditionalRuleHandle,
  CSSExtensionKind,
  CSSFeatureStatus,
  CSSFunctionGrammar,
  CSSGrammarHandle,
  CSSGrammarManifest,
  CSSKeywordGrammar,
  CSSParserAPI,
  CSSPropertyGrammar,
  CSSPseudoClassGrammar,
  CSSPseudoClassStateHandle,
  CSSUnitGrammar,
  PolyfillRuleRef,
  StyleObserverEntry,
} from './types.js';

interface DynamicDeclarationRecord {
  ruleId: number;
  declarationIndex: number;
  selector: string;
  property: string;
  rawValue: string;
  important: boolean;
}

interface ConditionalMatchRecord {
  ruleRef: PolyfillRuleRef;
  atRule: ParsedAtRule;
  featureFunction: string;
  captureName: string;
  rawArg: string;
  negated: boolean;
}

/**
 * Evaluate a native `@supports` condition strictly against the browser's
 * unmodified `CSS.supports` implementation.
 */
export function nativeSupports(conditionOrProperty: string, value?: string): boolean {
  if (typeof CSS === 'undefined' || typeof CSS.supports !== 'function') {
    return false;
  }
  try {
    if (typeof value === 'string') {
      return CSS.supports(conditionOrProperty, value);
    }
    return CSS.supports(conditionOrProperty);
  } catch {
    return false;
  }
}

export class CSSParserImpl implements CSSParserAPI {
  private syntaxes = new Map<string, string>();
  private properties = new Map<string, CSSPropertyGrammar>();
  private valueFunctions = new Map<string, CSSFunctionGrammar>();
  private supportsFunctions = new Map<string, CSSFunctionGrammar>();
  private keywords = new Map<string, CSSKeywordGrammar>();
  private units = new Map<string, CSSUnitGrammar>();
  private atRules = new Map<string, CSSAtRuleGrammar>();
  private pseudoClasses = new Map<string, CSSPseudoClassGrammar>();

  // Track features skipped due to `unless` passing natively
  private nativeSkipped = new Set<string>();

  // Original raw stylesheet sources (so reprocess() is idempotent)
  private originalSources = new WeakMap<HTMLStyleElement, string>();
  private parsedTrees = new WeakMap<HTMLStyleElement, ParsedRule[]>();

  // Dynamic Layer 2 evaluations & adopted sheet output (never mutates `element.style`)
  private dynamicDeclarations: DynamicDeclarationRecord[] = [];
  private dynamicSheet: CSSStyleSheet | null = null;
  private elementIds = new WeakMap<Element, number>();
  private nextElementId = 1;
  private documentSeed: number;

  // Layer 3 & 4 state
  private conditionalMatches = new Map<number, ConditionalMatchRecord>();
  private conditionalActiveState = new Map<number, boolean>();
  private stateHandles = new Map<string, PseudoClassStateHandleImpl>();
  private observerRegistry: StyleObserverRegistry;
  private worklet: CSSValueWorkletImpl;

  // Reactive dependency listeners
  private trackedDeps: TrackedDependencies = {
    colorScheme: false,
    siblings: false,
    children: false,
    viewport: false,
    mediaQueries: new Set(),
  };
  private observersInstalled = false;
  private isScheduled = false;
  private isApplyingDynamic = false;

  constructor(observerRegistry: StyleObserverRegistry, worklet: CSSValueWorkletImpl) {
    this.observerRegistry = observerRegistry;
    this.worklet = worklet;

    // Cryptographically random per-document seed for deterministic Layer 2 `ctx.identity`
    const seedBuf = new Uint32Array(1);
    crypto.getRandomValues(seedBuf);
    this.documentSeed = seedBuf[0];
  }

  public registerGrammar(
    manifest: CSSGrammarManifest,
    options?: { signal?: AbortSignal }
  ): CSSGrammarHandle {
    const addedKeys: Array<{ kind: CSSExtensionKind; name: string }> = [];

    if (manifest.syntaxes) {
      for (const [name, grammar] of Object.entries(manifest.syntaxes)) {
        this.syntaxes.set(name, grammar);
        addedKeys.push({ kind: 'syntax', name });
      }
    }

    if (manifest.properties) {
      for (const [name, def] of Object.entries(manifest.properties)) {
        if (def.unless && nativeSupports(def.unless)) {
          this.nativeSkipped.add(`property:${name}`);
          continue;
        }
        this.properties.set(name, def);
        addedKeys.push({ kind: 'property', name });
      }
    }

    if (manifest.functions) {
      for (const [name, def] of Object.entries(manifest.functions)) {
        if (def.unless && nativeSupports(def.unless)) {
          this.nativeSkipped.add(`function:${name}`);
          continue;
        }
        if (def.context === 'supports') {
          this.supportsFunctions.set(name, def);
        } else {
          this.valueFunctions.set(name, def);
        }
        addedKeys.push({ kind: 'function', name });
      }
    }

    if (manifest.keywords) {
      for (const [name, def] of Object.entries(manifest.keywords)) {
        if (def.unless && nativeSupports(def.unless)) {
          this.nativeSkipped.add(`keyword:${name}`);
          continue;
        }
        this.keywords.set(name, def);
        addedKeys.push({ kind: 'keyword', name });
      }
    }

    if (manifest.units) {
      for (const [name, def] of Object.entries(manifest.units)) {
        if (def.unless && nativeSupports(def.unless)) {
          this.nativeSkipped.add(`unit:${name}`);
          continue;
        }
        this.units.set(name, def);
        addedKeys.push({ kind: 'unit', name });
      }
    }

    if (manifest.atRules) {
      for (const [name, def] of Object.entries(manifest.atRules)) {
        if (def.unless && nativeSupports(def.unless)) {
          this.nativeSkipped.add(`at-rule:${name}`);
          continue;
        }
        this.atRules.set(name, def);
        addedKeys.push({ kind: 'at-rule', name });
      }
    }

    if (manifest.pseudoClasses) {
      for (const [name, def] of Object.entries(manifest.pseudoClasses)) {
        if (def.unless && nativeSupports(def.unless)) {
          this.nativeSkipped.add(`pseudo-class:${name}`);
          continue;
        }
        this.pseudoClasses.set(name, def);
        addedKeys.push({ kind: 'pseudo-class', name });
      }
    }

    const handle: CSSGrammarHandle = {
      unregister: () => {
        for (const item of addedKeys) {
          this.removeEntry(item.kind, item.name);
        }
        this.scheduleReprocess();
      },
    };

    if (options?.signal) {
      options.signal.addEventListener('abort', () => handle.unregister(), { once: true });
    }

    this.scheduleReprocess();
    return handle;
  }

  private removeEntry(kind: CSSExtensionKind, name: string): void {
    switch (kind) {
      case 'syntax': this.syntaxes.delete(name); break;
      case 'property': this.properties.delete(name); break;
      case 'function':
        this.valueFunctions.delete(name);
        this.supportsFunctions.delete(name);
        break;
      case 'keyword': this.keywords.delete(name); break;
      case 'unit': this.units.delete(name); break;
      case 'at-rule': this.atRules.delete(name); break;
      case 'pseudo-class': this.pseudoClasses.delete(name); break;
    }
  }

  public getStatus(kind: CSSExtensionKind, name: string): CSSFeatureStatus {
    if (this.nativeSkipped.has(`${kind}:${name}`)) {
      return 'native';
    }
    switch (kind) {
      case 'property': {
        const def = this.properties.get(name);
        if (def) return def.mode === 'extend' ? 'extended' : 'polyfilled';
        return 'unsupported';
      }
      case 'function':
        if (this.valueFunctions.has(name) || this.supportsFunctions.has(name)) {
          return 'polyfilled';
        }
        return 'unsupported';
      case 'keyword':
        return this.keywords.has(name) ? 'polyfilled' : 'unsupported';
      case 'unit':
        return this.units.has(name) ? 'polyfilled' : 'unsupported';
      case 'at-rule':
        return this.atRules.has(name) ? 'polyfilled' : 'unsupported';
      case 'pseudo-class':
        return this.pseudoClasses.has(name) ? 'polyfilled' : 'unsupported';
      case 'syntax':
        return this.syntaxes.has(name) ? 'polyfilled' : 'unsupported';
    }
  }

  public getConditionalRuleHandle(atRuleName: string): CSSConditionalRuleHandle {
    return new ConditionalRuleHandleImpl(atRuleName, (_name, rule, active) => {
      const prev = this.conditionalActiveState.get(rule.id);
      if (prev === active) return;
      this.conditionalActiveState.set(rule.id, active);
      this.emitStaticSheets();
    });
  }

  public getStateHandle(pseudoClassName: string): CSSPseudoClassStateHandle {
    const normalized = pseudoClassName.startsWith(':') ? pseudoClassName : `:${pseudoClassName}`;
    let handle = this.stateHandles.get(normalized);
    if (!handle) {
      handle = new PseudoClassStateHandleImpl(normalized);
      this.stateHandles.set(normalized, handle);
    }
    return handle;
  }

  /**
   * Parse all inline `<script type="css-grammar">` JSON manifests in the document.
   */
  public loadDocumentGrammarScripts(): void {
    const scripts = document.querySelectorAll<HTMLScriptElement>('script[type="css-grammar"]');
    for (const script of scripts) {
      if (script.dataset.cpeLoaded === 'true') continue;
      const raw = script.textContent?.trim();
      if (!raw) continue;
      try {
        const manifest = JSON.parse(raw) as CSSGrammarManifest;
        script.dataset.cpeLoaded = 'true';
        this.registerGrammar(manifest);
      } catch (err) {
        console.error('[CSS Parser Extensions] Invalid <script type="css-grammar"> JSON:', err);
      }
    }
  }

  public deliverToSubscription(sub: ObserverSubscription): void {
    const requestedFns = sub.options.functions;
    if (!requestedFns || requestedFns.length === 0) return;

    const entries: StyleObserverEntry[] = [];
    for (const match of this.conditionalMatches.values()) {
      if (requestedFns.includes(match.featureFunction)) {
        entries.push(
          createFeatureFunctionEntry(match.ruleRef, match.featureFunction, {
            [match.captureName]: toCSSValueLike(match.rawArg),
          })
        );
      }
    }

    if (entries.length > 0) {
      sub.callback(entries);
    }
  }

  public scheduleReprocess(): void {
    if (this.isScheduled) return;
    this.isScheduled = true;
    queueMicrotask(() => {
      this.isScheduled = false;
      this.reprocess();
    });
  }

  public reprocess(): void {
    this.loadDocumentGrammarScripts();
    this.parseAllStyleElements();
    this.emitStaticSheets();
    this.notifyAllConditionalObservers();
    this.evaluateDynamicDeclarations();
    this.ensureReactiveObservers();
  }

  private parseAllStyleElements(): void {
    const styleElements = document.querySelectorAll<HTMLStyleElement>('style');
    const ruleIdCounter = { next: 1 };

    this.conditionalMatches.clear();
    this.dynamicDeclarations = [];

    for (const styleEl of styleElements) {
      if (!this.originalSources.has(styleEl)) {
        this.originalSources.set(styleEl, styleEl.textContent ?? '');
      }
      const source = this.originalSources.get(styleEl) ?? '';
      const ast = parseRules(source, ruleIdCounter);
      this.parsedTrees.set(styleEl, ast);
      this.indexRules(ast);
    }
  }

  private indexRules(rules: ParsedRule[]): void {
    const supportsFnNames = new Set(this.supportsFunctions.keys());
    const valueFnNames = new Set(this.valueFunctions.keys());
    const keywordNames = new Set(this.keywords.keys());

    for (const rule of rules) {
      if (rule.type === 'at-rule') {
        if (rule.name === 'supports' && supportsFnNames.size > 0) {
          const calls = findFunctionCalls(rule.prelude, supportsFnNames);
          if (calls.length > 0) {
            const call = calls[0];
            const fnDef = this.supportsFunctions.get(call.name);
            const captureMatch = /\$([a-zA-Z0-9_-]+):/.exec(fnDef?.argumentsSyntax ?? '');
            const captureName = captureMatch ? captureMatch[1] : 'arg';
            const negated = /^\s*not\b/i.test(rule.prelude.slice(0, call.start));

            const ruleRef: PolyfillRuleRef = {
              id: rule.ruleId,
              kind: 'supports',
              prelude: rule.prelude,
              cssText: `@supports ${rule.prelude} { ${rule.rawBlock ?? ''} }`,
            };

            this.conditionalMatches.set(rule.ruleId, {
              ruleRef,
              atRule: rule,
              featureFunction: call.name,
              captureName,
              rawArg: call.rawArgs,
              negated,
            });
          }
        }
        if (rule.body) {
          this.indexRules(rule.body);
        }
      } else {
        const rewrittenSelector = this.rewriteSelector(rule.selector);
        for (const decl of rule.declarations) {
          const hasFn = valueFnNames.size > 0 && findFunctionCalls(decl.value, valueFnNames).length > 0;
          const hasKw =
            keywordNames.size > 0 &&
            replaceStandaloneKeywords(decl.value, keywordNames, (k) => k).matched;

          if (hasFn || hasKw) {
            this.dynamicDeclarations.push({
              ruleId: rule.ruleId,
              declarationIndex: decl.index,
              selector: rewrittenSelector,
              property: decl.property,
              rawValue: decl.value,
              important: decl.important,
            });
          }
        }
      }
    }
  }

  private notifyAllConditionalObservers(): void {
    for (const sub of this.observerRegistry.getSubscriptions()) {
      this.deliverToSubscription(sub);
    }
  }

  private emitStaticSheets(): void {
    const styleElements = document.querySelectorAll<HTMLStyleElement>('style');
    for (const styleEl of styleElements) {
      const ast = this.parsedTrees.get(styleEl);
      if (!ast) continue;
      const compiled = this.serializeRules(ast);
      if (styleEl.textContent !== compiled) {
        styleEl.textContent = compiled;
      }
    }
  }

  private serializeRules(rules: ParsedRule[]): string {
    const chunks: string[] = [];

    for (const rule of rules) {
      if (rule.type === 'at-rule') {
        const condMatch = this.conditionalMatches.get(rule.ruleId);
        if (condMatch) {
          const isActive = this.conditionalActiveState.get(rule.ruleId);
          const effective = isActive === undefined ? false : condMatch.negated ? !isActive : isActive;
          if (effective && rule.body) {
            chunks.push(this.serializeRules(rule.body));
          }
          continue;
        }

        if (rule.body) {
          chunks.push(`@${rule.name} ${rule.prelude} {\n${this.serializeRules(rule.body)}\n}`);
        } else if (rule.rawBlock !== null) {
          chunks.push(`@${rule.name} ${rule.prelude} {${rule.rawBlock}}`);
        } else {
          chunks.push(`@${rule.name} ${rule.prelude};`);
        }
        continue;
      }

      const selector = this.rewriteSelector(rule.selector);
      const declLines: string[] = [];

      for (const decl of rule.declarations) {
        const expanded = this.expandDeclarativeShorthand(decl);
        if (expanded) {
          declLines.push(...expanded);
          continue;
        }
        declLines.push(`  ${decl.property}: ${decl.value}${decl.important ? ' !important' : ''};`);
      }

      chunks.push(`${selector} {\n${declLines.join('\n')}\n}`);
    }

    return chunks.join('\n\n');
  }

  /**
   * Layer 1: Rewrite registered declarative pseudo-class aliases (`:heading`)
   * and Layer 4 state pseudo-classes (`:blank`).
   */
  private rewriteSelector(selector: string): string {
    let out = selector;
    for (const [pseudo, def] of this.pseudoClasses.entries()) {
      const normalized = pseudo.startsWith(':') ? pseudo : `:${pseudo}`;
      if (def.alias) {
        out = replacePseudoClassInSelector(out, normalized, def.alias);
      } else {
        const token = normalized.replace(/^:+/, '').replace(/[^a-zA-Z0-9_-]/g, '');
        out = replacePseudoClassInSelector(out, normalized, `[data-cpe-state~="${token}"]`);
      }
    }
    return out;
  }

  /**
   * Layer 1: Pure declarative shorthand expansion (e.g. `size: 120px 60px` -> `width: 120px; height: 60px;`).
   */
  private expandDeclarativeShorthand(decl: ParsedDeclaration): string[] | null {
    const def = this.properties.get(decl.property);
    if (!def?.shorthand) return null;

    // Extract ordered distinct $capture names from grammar syntax
    const captureOrder: string[] = [];
    const seen = new Set<string>();
    const captureRe = /\$([a-zA-Z0-9_-]+):/g;
    let m: RegExpExecArray | null;
    while ((m = captureRe.exec(def.syntax)) !== null) {
      if (!seen.has(m[1])) {
        seen.add(m[1]);
        captureOrder.push(m[1]);
      }
    }

    const tokens = splitWhitespaceValues(decl.value);
    if (tokens.length === 0) return null;

    const captures = new Map<string, string>();
    for (let i = 0; i < captureOrder.length; i++) {
      if (i < tokens.length) {
        captures.set(captureOrder[i], tokens[i]);
      }
    }

    const suffix = decl.important ? ' !important' : '';
    const out: string[] = [];

    for (const [longhand, expr] of Object.entries(def.shorthand)) {
      const fallbackParts = expr.split('??').map((p) => p.trim());
      let resolved: string | undefined;

      for (const part of fallbackParts) {
        if (part.startsWith('$')) {
          const val = captures.get(part.slice(1));
          if (val !== undefined) {
            resolved = val;
            break;
          }
        } else {
          resolved = part;
          break;
        }
      }

      if (resolved !== undefined) {
        out.push(`  ${longhand}: ${resolved}${suffix};`);
      }
    }

    if (def.resetOnly) {
      for (const resetProp of def.resetOnly) {
        const init = this.properties.get(resetProp)?.initialValue ?? 'initial';
        out.push(`  ${resetProp}: ${init}${suffix};`);
      }
    }

    return out;
  }

  /**
   * Layer 2: Evaluate `CSSValueWorklet` functions & keywords per matched element
   * and publish results into an adopted CSSStyleSheet (never touching `element.style`).
   */
  public evaluateDynamicDeclarations(): void {
    if (this.isApplyingDynamic) return;
    this.isApplyingDynamic = true;

    try {
      if (!this.dynamicSheet && typeof CSSStyleSheet !== 'undefined') {
        this.dynamicSheet = new CSSStyleSheet();
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, this.dynamicSheet];
      }

      if (!this.dynamicSheet) return;
      if (this.dynamicDeclarations.length === 0) {
        this.dynamicSheet.replaceSync('');
        return;
      }

      const rulesOut: string[] = [];
      const valueFnNames = new Set(this.valueFunctions.keys());
      const keywordNames = new Set(this.keywords.keys());

      for (const rec of this.dynamicDeclarations) {
        let matchedElements: NodeListOf<Element>;
        try {
          matchedElements = document.querySelectorAll(rec.selector);
        } catch {
          continue;
        }

        for (const el of matchedElements) {
          const elementId = this.getOrAssignElementId(el);
          const resolved = this.resolveValueExpression(
            rec.rawValue,
            el,
            rec.property,
            rec.ruleId,
            rec.declarationIndex,
            elementId,
            valueFnNames,
            keywordNames
          );

          if (resolved !== null) {
            const scopedSelector = this.scopeSelectorToElement(rec.selector, elementId);
            const imp = rec.important ? ' !important' : '';
            rulesOut.push(`${scopedSelector} { ${rec.property}: ${resolved}${imp}; }`);
          }
        }
      }

      this.dynamicSheet.replaceSync(rulesOut.join('\n'));
    } finally {
      this.isApplyingDynamic = false;
    }
  }

  private resolveValueExpression(
    rawValue: string,
    element: Element,
    property: string,
    ruleId: number,
    declarationIndex: number,
    elementId: number,
    valueFnNames: ReadonlySet<string>,
    keywordNames: ReadonlySet<string>
  ): string | null {
    let occurrenceCounter = 0;
    let changed = false;

    const resolveRecursive = (expr: string): string => {
      let current = expr;

      // 1. Resolve registered functions (recursively evaluating nested args first)
      if (valueFnNames.size > 0) {
        const calls = findFunctionCalls(current, valueFnNames);
        if (calls.length > 0) {
          let out = '';
          let lastIdx = 0;

          for (const call of calls) {
            out += current.slice(lastIdx, call.start);
            const evaluator = this.worklet.getValueEvaluator(call.name);
            const occ = occurrenceCounter++;

            if (evaluator) {
              const resolvedArgs = call.args.map((arg) => toCSSValueLike(resolveRecursive(arg)));
              const ctx = this.worklet.createContext(
                element,
                property,
                {
                  documentSeed: this.documentSeed,
                  ruleId,
                  declarationIndex,
                  elementId,
                  occurrenceIndex: occ,
                },
                this.trackedDeps
              );
              const result = evaluator(resolvedArgs, ctx);
              out += String(result);
              changed = true;
            } else {
              out += current.slice(call.start, call.end);
            }
            lastIdx = call.end;
          }

          out += current.slice(lastIdx);
          current = out;
        }
      }

      // 2. Resolve standalone registered keywords (e.g. `random`)
      if (keywordNames.size > 0) {
        const kwRes = replaceStandaloneKeywords(current, keywordNames, (kw) => {
          const evaluator = this.worklet.getKeywordEvaluator(kw);
          const occ = occurrenceCounter++;
          if (!evaluator) return kw;
          const ctx = this.worklet.createContext(
            element,
            property,
            {
              documentSeed: this.documentSeed,
              ruleId,
              declarationIndex,
              elementId,
              occurrenceIndex: occ,
            },
            this.trackedDeps
          );
          changed = true;
          return String(evaluator(ctx));
        });
        current = kwRes.value;
      }

      return current;
    };

    const finalValue = resolveRecursive(rawValue);
    return changed ? finalValue : null;
  }

  private getOrAssignElementId(element: Element): number {
    let id = this.elementIds.get(element);
    if (id === undefined) {
      id = this.nextElementId++;
      this.elementIds.set(element, id);
      element.setAttribute('data-cpe-id', String(id));
    }
    return id;
  }

  private scopeSelectorToElement(selector: string, elementId: number): string {
    const idAttr = `[data-cpe-id="${elementId}"]`;
    // Keep simple selectors clean and preserve specificity
    if (selector.includes('::')) {
      return selector.replace(/(::[a-zA-Z0-9_-]+)/, `${idAttr}$1`);
    }
    return `:is(${selector})${idAttr}`;
  }

  private ensureReactiveObservers(): void {
    if (this.observersInstalled) return;
    this.observersInstalled = true;

    // Auto-invalidation for prefers-color-scheme changes
    const darkMql = window.matchMedia('(prefers-color-scheme: dark)');
    darkMql.addEventListener('change', () => {
      if (this.trackedDeps.colorScheme) {
        this.evaluateDynamicDeclarations();
      }
    });

    // Auto-invalidation for sibling mutations and theme/color-scheme attribute toggles
    const mo = new MutationObserver((records) => {
      if (this.isApplyingDynamic) return;
      let needsDynamic = false;

      for (const rec of records) {
        if (rec.type === 'childList' && (this.trackedDeps.siblings || this.trackedDeps.children)) {
          needsDynamic = true;
          break;
        }
        if (
          rec.type === 'attributes' &&
          rec.attributeName !== 'data-cpe-id' &&
          (this.trackedDeps.colorScheme || rec.attributeName === 'data-cpe-state')
        ) {
          needsDynamic = true;
          break;
        }
      }

      if (needsDynamic) {
        queueMicrotask(() => this.evaluateDynamicDeclarations());
      }
    });

    mo.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'data-scheme', 'data-cpe-state'],
    });
  }
}
