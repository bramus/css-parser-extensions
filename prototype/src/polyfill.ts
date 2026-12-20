import { CSSParserImpl, nativeSupports } from './CSSParser.js';
import { CSSValueWorkletImpl } from './CSSValueWorklet.js';
import { StyleObserverRegistry, createStyleObserverClass } from './StyleObserver.js';
import type { KeywordEvaluatorFn, UnitEvaluatorFn, ValueEvaluatorFn } from './types.js';

declare global {
  interface Window {
    StyleObserver?: ReturnType<typeof createStyleObserverClass>;
    registerValueEvaluator?: (name: string, evaluator: ValueEvaluatorFn) => void;
    registerKeywordEvaluator?: (keyword: string, evaluator: KeywordEvaluatorFn) => void;
    registerUnitEvaluator?: (unit: string, evaluator: UnitEvaluatorFn) => void;
  }
}

if (typeof window !== 'undefined' && typeof window.CSS !== 'undefined' && !('parser' in window.CSS)) {
  const observerRegistry = new StyleObserverRegistry();
  let parserRef: CSSParserImpl | null = null;

  const valueWorklet = new CSSValueWorkletImpl(() => {
    parserRef?.scheduleReprocess();
  });

  const parser = new CSSParserImpl(observerRegistry, valueWorklet);
  parserRef = parser;

  const StyleObserverClass = createStyleObserverClass(observerRegistry, (sub) => {
    // Ensure document grammar scripts and sheets are parsed before initial delivery
    parser.reprocess();
    parser.deliverToSubscription(sub);
  });

  Object.defineProperty(window.CSS, 'parser', {
    value: parser,
    configurable: true,
  });

  Object.defineProperty(window.CSS, 'valueWorklet', {
    value: valueWorklet,
    configurable: true,
  });

  if (!('supportsNative' in window.CSS)) {
    Object.defineProperty(window.CSS, 'supportsNative', {
      value: nativeSupports,
      configurable: true,
    });
  }

  if (!('StyleObserver' in window)) {
    window.StyleObserver = StyleObserverClass;
  }

  // Expose Worklet registration globals for userland emulation of CSS.valueWorklet
  window.registerValueEvaluator = (name, evaluator) =>
    valueWorklet.registerValueEvaluator(name, evaluator);
  window.registerKeywordEvaluator = (keyword, evaluator) =>
    valueWorklet.registerKeywordEvaluator(keyword, evaluator);
  window.registerUnitEvaluator = (unit, evaluator) =>
    valueWorklet.registerUnitEvaluator(unit, evaluator);

  // Load any <script type="css-grammar"> blocks already in the DOM immediately
  parser.loadDocumentGrammarScripts();

  const boot = () => {
    parser.reprocess();
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
}
