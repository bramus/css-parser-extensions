/**
 * Layer 2 `CSSValueWorklet` Module:
 * Pure, deterministic evaluators for `randomBetween()`, `random` keyword,
 * `sibling-index()`, `sibling-count()`, and `light-dark()`.
 */

function hashToUnitFloat(seed, ...parts) {
  let h = seed >>> 0;
  for (const part of parts) {
    h = Math.imul(h ^ (part >>> 0), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  }
  return ((h ^ (h >>> 16)) >>> 0) / 0x100000000;
}

registerValueEvaluator('randomBetween', (args, ctx) => {
  const hasMode = args.length === 3;
  const mode = hasMode ? args[0].toString() : 'per-element';
  const min = Number((hasMode ? args[1] : args[0]).value ?? 0);
  const max = Number((hasMode ? args[2] : args[1]).value ?? 1);

  const { documentSeed, ruleId, declarationIndex, elementId, occurrenceIndex } = ctx.identity;
  const unit =
    mode === 'element-shared'
      ? hashToUnitFloat(documentSeed, ruleId, declarationIndex, occurrenceIndex)
      : hashToUnitFloat(documentSeed, ruleId, declarationIndex, elementId, occurrenceIndex);

  const value = Number((min + unit * (max - min)).toFixed(3));
  return typeof CSS.number === 'function' ? CSS.number(value) : value;
});

registerKeywordEvaluator('random', (ctx) => {
  const { documentSeed, ruleId, declarationIndex, elementId, occurrenceIndex } = ctx.identity;
  const unit = hashToUnitFloat(documentSeed, ruleId, declarationIndex, elementId, occurrenceIndex);
  const value = Number(unit.toFixed(4));
  return typeof CSS.number === 'function' ? CSS.number(value) : value;
});

registerValueEvaluator('sibling-index', (_args, ctx) => {
  return typeof CSS.number === 'function' ? CSS.number(ctx.siblingIndex) : ctx.siblingIndex;
});

registerValueEvaluator('sibling-count', (_args, ctx) => {
  return typeof CSS.number === 'function' ? CSS.number(ctx.siblingCount) : ctx.siblingCount;
});

registerValueEvaluator('children-count', (_args, ctx) => {
  return typeof CSS.number === 'function' ? CSS.number(ctx.childrenCount) : ctx.childrenCount;
});

registerValueEvaluator('light-dark', (args, ctx) => {
  const [lightColor, darkColor] = args;
  return ctx.usedColorScheme === 'dark' ? darkColor : lightColor;
});
