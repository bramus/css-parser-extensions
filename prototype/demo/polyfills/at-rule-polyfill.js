/**
 * Layer 3 + Layer 4 Polyfill: `@supports at-rule(<at-keyword-token>)`
 * Rewritten from `add-prototype` to use `<script type="css-grammar">`,
 * `StyleObserver`, and `CSS.parser.getConditionalRuleHandle('supports')`.
 */

function isAtRuleSupported(keyword) {
  switch (keyword) {
    case '@property':
      return 'registerProperty' in CSS;
    case '@view-transition':
      return 'CSSViewTransitionRule' in self;
    case '@starting-style':
      return 'CSSStartingStyleRule' in self;
    case '@layer':
      return 'CSSLayerStatementRule' in self;
    case '@scope':
      return 'CSSScopeRule' in self;
    case '@container':
      return 'CSSContainerRule' in self;
    case '@page': {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync('@page { margin: 1cm; }');
      return sheet.cssRules.length > 0;
    }
    default:
      return false;
  }
}

if (CSS.parser.getStatus('function', 'at-rule') === 'polyfilled') {
  const supportsHandle = CSS.parser.getConditionalRuleHandle('supports');

  const observer = new StyleObserver((entries) => {
    for (const entry of entries) {
      if (!entry.rule || !entry.captures.keyword) continue;
      const keyword = entry.captures.keyword.toString();
      supportsHandle.setActive(entry.rule, isAtRuleSupported(keyword));
    }
  });

  observer.observe(document, { functions: ['at-rule'] });
}
