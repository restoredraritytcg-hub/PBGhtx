/* node tests/gem_fee.js */
const assert = require("assert");
const { gemFeeFor } = require("../gem-fee.js");

assert.strictEqual(gemFeeFor(0), 0);
assert.strictEqual(gemFeeFor(1999), 0);
assert.strictEqual(gemFeeFor(2000), 20);
assert.strictEqual(gemFeeFor(17000), 160);
assert.strictEqual(gemFeeFor(50000), 500);
assert.strictEqual(gemFeeFor(80000), 500);

assert.strictEqual(gemFeeFor(3999), 20, "partial $2,000 block rounds down");
assert.strictEqual(gemFeeFor(4000), 40);
assert.strictEqual(gemFeeFor(-10), 0, "no minimum and no negative fee");
assert.strictEqual(gemFeeFor(49999), 480);
assert.strictEqual(gemFeeFor(50000.5), 500, "value above $50,000 still caps at $500");

console.log("gem fee tests passed");
