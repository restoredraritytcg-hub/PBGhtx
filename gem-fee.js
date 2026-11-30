/* Gem fee for a graded card. One formula, used by the staff portal when a card
   comes back and by tests/gem_fee.js. Not charged at drop-off.
   $20 for every full $2,000 of the graded value (partial blocks round down,
   no minimum). The value is capped at $50,000, so the fee never exceeds $500. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.PBGGem = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const GEM_BLOCK = 2000;
  const GEM_RATE = 20;
  const GEM_CAP = 50000;

  function gemFeeFor(value) {
    const n = typeof value === "string" ? Number(String(value).replace(/[$,\s]/g, "")) : Number(value);
    if (!Number.isFinite(n) || n <= 0) return 0;
    const capped = Math.min(n, GEM_CAP);
    return Math.floor(capped / GEM_BLOCK) * GEM_RATE;
  }

  return { gemFeeFor, GEM_BLOCK, GEM_RATE, GEM_CAP, GEM_MAX_FEE: Math.floor(GEM_CAP / GEM_BLOCK) * GEM_RATE };
});
