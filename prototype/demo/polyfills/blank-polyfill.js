/**
 * Layer 4 Polyfill: `:blank` pseudo-class state bitmask
 * Rewritten from `add-prototype` — zero JS runs during selector matching!
 */

if (CSS.parser.getStatus('pseudo-class', ':blank') === 'polyfilled') {
  const blankState = CSS.parser.getStateHandle(':blank');

  function isBlankControl(el) {
    if (el instanceof HTMLInputElement) {
      if (el.type === 'checkbox' || el.type === 'radio') {
        return !el.checked;
      }
      return el.value.trim() === '';
    }
    if (el instanceof HTMLTextAreaElement) {
      return el.value.trim() === '';
    }
    return false;
  }

  function syncElement(target) {
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
      blankState.set(target, isBlankControl(target));
    }
  }

  document.querySelectorAll('input, textarea').forEach(syncElement);
  document.addEventListener('input', (event) => syncElement(event.target), true);
  document.addEventListener('change', (event) => syncElement(event.target), true);
  document.addEventListener(
    'reset',
    (event) => {
      const form = event.target;
      if (form instanceof HTMLFormElement) {
        queueMicrotask(() => form.querySelectorAll('input, textarea').forEach(syncElement));
      }
    },
    true
  );
}
