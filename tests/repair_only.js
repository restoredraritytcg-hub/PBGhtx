/* node tests/repair_only.js
   A restoration-only ticket has grader None, repair on every card, no prep or
   evaluation, no grading fee, and the repair estimate inside the customer total
   and owed to Restored Rarity (not inside rr_share). */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..");
const store = new Map();
const localStorage = {
  getItem(k){ return store.has(k) ? store.get(k) : null; },
  setItem(k, v){ store.set(k, String(v)); },
  removeItem(k){ store.delete(k); }
};
const sandbox = {
  window: { PBG_CONFIG: {} },
  localStorage,
  crypto,
  console,
  setTimeout,
  clearTimeout
};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(root, "pbg-api.js"), "utf8"), sandbox);
vm.runInContext(fs.readFileSync(path.join(root, "intake/rr-push.js"), "utf8"), sandbox);
const PBG = sandbox.window.PBG;
const RR = sandbox.window.RR;

const base = RR.quote("base", 100);
assert.ok(base && !base.custom, "base repair under $250 has a price");
assert.strictEqual(base.base, 35);
assert.strictEqual(base.surcharge, 0);
assert.strictEqual(base.pbg, 31.5);

function card(name, extra){
  return Object.assign({ category: "Pokémon", year: "2023", set: "Test", number: "1", variant: "", value: "100",
    clean: false, eval: false, repair: true, repairType: "base", repairNote: "corner",
    repairPrice: 31.5, repairList: 35, repairBase: 35, repairSurcharge: 0, repairOff: 10, repairCustom: false }, extra, { name });
}
function sub(over){
  const cards = over.cards;
  const repairTotal = Math.round(cards.filter(c => c.repair && c.repairPrice).reduce((a, c) => a + c.repairPrice, 0) * 100) / 100;
  const grading = over.grader && over.grader !== "None";
  const gradeEach = grading ? 59.99 : 0;
  const prep = cards.filter(c => c.clean).length, ev = cards.filter(c => c.eval).length;
  const pretax = Math.round((gradeEach * cards.length + prep * 7 + ev * 17) * 100) / 100;
  return Object.assign({
    publicToken: "tok-" + over.ticket, createdAt: new Date().toISOString(),
    customer: { first: "Rae", last: "Stone", phone: "832-555-0100", email: "rae@example.com", address: "1 Main St, Spring, TX 77386", contact: "Text", notes: "" },
    tier: null, auction: null, intent: null, ifLowGrade: "call",
    payment: { when: "dropoff", method: "Card" }, staff: "Jordan", signedName: "Rae Stone", agreedPickup: true, agreedOwn: true,
    termsVersion: "2026-11-13", termsText: "terms", signedAt: new Date().toISOString()
  }, over, {
    totals: {
      gradeEach, fee: grading ? 39.99 : 0, grading: gradeEach * cards.length, cleaning: prep * 7, evals: ev * 17,
      repairs: cards.filter(c => c.repair).length, repairTotal, subtotal: pretax + repairTotal, tax: 0, total: pretax + repairTotal,
      count: cards.length, gradedCards: grading ? cards.length : 0, prepCount: prep, evalCount: ev,
      graderFees: grading ? 39.99 * cards.length : 0,
      pbgShare: (grading ? 12 * cards.length : 0) + ev * 2 + prep * 2,
      rrShare: (grading ? 8 * cards.length : 0) + ev * 15 + prep * 5,
      magCount: 0, mags: 0, gems: 0, gemCount: 0
    }
  });
}

(async () => {
  await PBG.init();
  const restore = sub({
    ticket: "PBG-TEST-R1", grader: "None", intent: "restore",
    cards: [card("Card A"), card("Card B", { number: "2", value: "200", repairNote: "edge" })]
  });
  const prep = sub({
    ticket: "PBG-TEST-P1", grader: "None", intent: "prep",
    cards: [card("Prep card", { repair: false, repairPrice: null, clean: true })]
  });
  const grading = sub({
    ticket: "PBG-TEST-G1", grader: "PSA", tier: "Value", intent: null,
    cards: [card("Grade card", { repair: false, repairPrice: null, value: "80" })]
  });
  await PBG.submitOrder(restore);
  await PBG.submitOrder(prep);
  await PBG.submitOrder(grading);
  await PBG.signIn("owner@pbg.example", "demo");

  const orders = await PBG.listOrders();
  const saved = orders.find(o => o.ticket === "PBG-TEST-R1");
  assert.ok(saved, "restoration order is in the staff list");
  assert.strictEqual(saved.repair_only, true);
  assert.strictEqual(saved.grader, "None");
  assert.strictEqual(saved.has_prep, false);
  assert.strictEqual(saved.grader_fees, 0);
  assert.strictEqual(saved.graded_count, 0);
  assert.strictEqual(saved.rr_share, 0);
  assert.strictEqual(saved.repair_included, 63);
  assert.strictEqual(saved.total, 63);
  assert.strictEqual(PBG.customerTotal(saved), 63);
  assert.strictEqual(PBG.orderRepairAmount(saved.cards).amt, 63);
  assert.strictEqual(PBG.stageList(saved).find(s => s.code === "at_partner").label, "With Restored Rarity for restoration");
  assert.strictEqual(PBG.stageList(saved).find(s => s.code === "prep_done").label, "Restoration complete");
  assert.ok(!PBG.stageList(saved).some(s => s.code === "shipped_to_grader"));
  assert.ok(saved.cards.every(c => c.repair && c.repair_estimate === 31.5 && !c.clean && !c.eval));

  const prepSaved = orders.find(o => o.ticket === "PBG-TEST-P1");
  assert.strictEqual(prepSaved.repair_only, false);
  assert.strictEqual(prepSaved.has_prep, true);
  assert.strictEqual(prepSaved.grader_fees, 0);
  assert.strictEqual(PBG.customerTotal(prepSaved), 7);

  const gradeSaved = orders.find(o => o.ticket === "PBG-TEST-G1");
  assert.strictEqual(gradeSaved.repair_only, false);
  assert.ok(gradeSaved.grader_fees > 0);
  assert.ok(gradeSaved.graded_count === 1);
  assert.ok(PBG.stageList(gradeSaved).some(s => s.code === "shipped_to_grader"));
  assert.strictEqual(PBG.stageList(gradeSaved).find(s => s.code === "at_partner").label, "With Restored Rarity for prep");

  const rows = await PBG.payouts("2000-01-01", "2099-01-01");
  const pay = rows.find(r => r.ticket === "PBG-TEST-R1");
  assert.strictEqual(pay.repair_only, true);
  assert.strictEqual(pay.repair_owed, 63);
  assert.strictEqual(pay.grader_fees, 0);
  assert.strictEqual(pay.rr_share, 0);

  const intake = fs.readFileSync(path.join(root, "intake/index.html"), "utf8");
  assert.ok(intake.includes("Send your cards for grading or restoration"));
  assert.ok(intake.includes("Add each card you want restored."));
  assert.ok(intake.includes("Add each card you want prepped."));
  assert.ok(intake.includes('data-g="Restore"'));
  assert.ok(intake.includes(">Restoration only</b>"));
  assert.ok(intake.includes("Prep or a full evaluation."));
  assert.ok(intake.includes("None (restoration only)"));
  const staff = fs.readFileSync(path.join(root, "staff/index.html"), "utf8");
  assert.ok(staff.includes("Restoration only, no grading"));
  assert.ok(staff.includes("payoutRepairOnly"));
  const status = fs.readFileSync(path.join(root, "status.html"), "utf8");
  assert.ok(status.includes("for restoration with Restored Rarity TCG"));
  const notify = fs.readFileSync(path.join(root, "supabase/functions/pbg-notify/index.ts"), "utf8");
  assert.ok(notify.includes("restoration only (no grading)"));
  assert.ok(notify.includes("handed off for restoration"));
  assert.ok(notify.includes('if (order.has_prep && env("PARTNER_EMAIL"))'));
  const rr = fs.readFileSync(path.join(root, "intake/rr-push.js"), "utf8");
  assert.ok(rr.includes("Restoration only, with no grading."));
  assert.ok(fs.readFileSync(path.join(root, "intake/sw.js"), "utf8").includes("pbg-intake-v30"));

  const inline = html => html.slice(html.indexOf("<script>\n") + "<script>\n".length, html.lastIndexOf("</script>"));
  new vm.Script(inline(intake), { filename: "intake/index.html" });
  new vm.Script(inline(staff), { filename: "staff/index.html" });
  new vm.Script(inline(status), { filename: "status.html" });
  console.log("repair-only tests passed");
})().catch(err => { console.error(err); process.exit(1); });
