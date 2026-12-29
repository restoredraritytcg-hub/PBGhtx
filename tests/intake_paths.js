/* node tests/intake_paths.js
   Five direct-start intake paths: grading, restoration only, restoration then grading,
   evaluate & choose, and auction only. Covers pricing, the $37 split, and staff grader assignment. */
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
const sandbox = { window: { PBG_CONFIG: {} }, localStorage, crypto, console, setTimeout, clearTimeout };
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(root, "pbg-api.js"), "utf8"), sandbox);
vm.runInContext(fs.readFileSync(path.join(root, "intake/rr-push.js"), "utf8"), sandbox);
const PBG = sandbox.window.PBG;
const RR = sandbox.window.RR;

const split = PBG.evaluateChooseSplit();
assert.strictEqual(PBG.EVALUATE_CHOOSE.price, 37);
assert.strictEqual(PBG.evaluateChoosePrice(), 37);
assert.strictEqual(split.price, 37);
assert.strictEqual(split.pbg, 12, "Evaluate & choose is $12 to PBG per card");
assert.strictEqual(split.rr, 25, "Evaluate & choose is $25 to Restored Rarity per card");
assert.strictEqual(split.pbgPerEval, 2);
assert.strictEqual(split.pbgPerMarketEval, 10);

const base100 = RR.quote("Base Repair", 100);
assert.ok(base100 && !base100.custom);
assert.strictEqual(base100.base, 35);
assert.strictEqual(base100.surcharge, 0);
assert.strictEqual(base100.pbg, 31.5, "Base $35 with 10% PBG off");

const major800 = RR.quote("Major Repair", 800);
assert.strictEqual(major800.surcharge, 80, "10% of $800 rounded up");
assert.strictEqual(major800.list, 130);
assert.strictEqual(major800.pbg, 117);

const over = RR.quote("Base Repair", 5001);
assert.ok(over.custom, "cards over $5,000 are a custom quote");

const repairOrder = {
  intake_path: "repair", grader: "None", auction_mode: null, current_stage: "checked_in",
  cards: [{ repair: true, clean: false, eval: false, declared_value: 100, repair_estimate: 31.5 }]
};
assert.ok(PBG.isRepairOnly(repairOrder));
assert.strictEqual(PBG.ticketServiceLabel(repairOrder), "Repairs only, no grading");
assert.strictEqual(PBG.stageList(repairOrder).map(s => s.code).slice(0, 5).join(","), "checked_in,rr_received,rr_in_progress,rr_complete,back_at_pbg");
assert.strictEqual(PBG.stageList(repairOrder).find(s => s.code === "rr_received").label, "Received at Restored Rarity");
assert.strictEqual(PBG.stageList(repairOrder).find(s => s.code === "rr_complete").customer_text, "Restoration is finished. Your cards are still with Restored Rarity.");
assert.ok(!PBG.stageList(repairOrder).find(s => s.code === "rr_complete").customer_text.toLowerCase().includes("back at pbg"));
assert.ok(!PBG.stageList(repairOrder).some(s => s.code === "shipped_to_grader"));
assert.ok(!PBG.stageList(repairOrder).some(s => s.code === "at_partner" || s.code === "prep_done"));
assert.strictEqual(PBG.customerTotal({ ...repairOrder, total: 31.5, repair_included: 31.5 }), 31.5);

const repairGrade = {
  intake_path: "repair_grade", grader: "PSA", tier: "Value", current_stage: "checked_in",
  cards: [{ repair: true, clean: false, eval: false, declared_value: 100, repair_estimate: 31.5 }]
};
assert.ok(!PBG.isRepairOnly(repairGrade), "restoration then grading still has a grader");
assert.strictEqual(PBG.intakePathOf(repairGrade), "repair_grade");
assert.strictEqual(PBG.ticketServiceLabel(repairGrade), "Restoration, then PSA Value");
assert.ok(PBG.stageList(repairGrade).some(s => s.code === "shipped_to_grader"));
assert.strictEqual(PBG.stageList(repairGrade).map(s => s.code).slice(0, 6).join(","), "checked_in,rr_received,rr_in_progress,rr_complete,back_at_pbg,shipped_to_grader");

const gradeRepair = {
  intake_path: "grade", grader: "PSA", tier: "Value", current_stage: "checked_in",
  cards: [{ repair: true, clean: true, eval: true, declared_value: 100, repair_estimate: 31.5 }]
};
assert.ok(!PBG.isRepairOnly(gradeRepair));
assert.ok(PBG.stageList(gradeRepair).some(s => s.code === "shipped_to_grader"));
assert.strictEqual(PBG.stageList(gradeRepair).map(s => s.code).slice(0, 4).join(","), "checked_in,at_partner,prep_done,shipped_to_grader");

const evaluate = {
  intake_path: "evaluate", grader: "None", current_stage: "checked_in",
  cards: [{ eval: true, market_eval: true }, { eval: true, market_eval: true }]
};
assert.ok(PBG.isEvaluateChoose(evaluate));
assert.strictEqual(PBG.ticketServiceLabel(evaluate), "Evaluate & choose the best option");
assert.ok(!PBG.stageList(evaluate).some(s => s.code === "shipped_to_grader"));
assert.strictEqual(PBG.stageList(evaluate).find(s => s.code === "at_partner").label, "With Restored Rarity for evaluation");
const twoCard = { price: 74, pbg: 24, rr: 50 };
assert.strictEqual(split.price * 2, twoCard.price);
assert.strictEqual(split.pbg * 2, twoCard.pbg);
assert.strictEqual(split.rr * 2, twoCard.rr);

const auction = { intake_path: "auction", grader: "None", auction_house: "Goldin", auction_mode: "standalone", current_stage: "checked_in" };
assert.strictEqual(PBG.stageList(auction).map(s => s.code).slice(0, 3).join(","), "checked_in,at_partner,prep_done");
assert.ok(PBG.stageList(auction).some(s => s.code === "auction_sent"));

const assigned = PBG.assignGraderPatch(
  { ...evaluate, cards: evaluate.cards, subtotal: 74, tax: 0, total: 74, graded_count: 0, grade_each: 0, pbg_share: 24, rr_share: 50, repair_included: 0 },
  "CGC", "Standard",
  { markup: 20, split: { pbgPerGrade: 12, rrPerGrade: 8 } },
  [{ name: "CGC", tiers: [{ name: "Standard", fee: 55 }] }]
);
assert.strictEqual(assigned.grader, "CGC");
assert.strictEqual(assigned.tier, "Standard");
assert.strictEqual(assigned.grade_each, 75);
assert.strictEqual(assigned.graded_count, 2);
assert.strictEqual(assigned.total, 224);
assert.strictEqual(assigned.pbg_share, 48);
assert.strictEqual(assigned.rr_share, 66);
assert.strictEqual(assigned.dropoff_collected, 74);
assert.strictEqual(PBG.remainingDue({ ...evaluate, ...assigned, payment_when: "dropoff", cards: evaluate.cards }), 150);
assert.ok(PBG.stageList({ ...evaluate, grader: "CGC", tier: "Standard" }).some(s => s.code === "shipped_to_grader"));
assert.ok(PBG.EVALUATE_FEE_NOTE.includes("No grading company fee is collected up front"));
assert.ok(PBG.EVALUATE_FEE_NOTE.includes("not refunded"));
const noGradeReady = { ...evaluate, current_stage: "ready", payment_when: "dropoff", total: 74, dropoff_collected: 74 };
assert.ok(!PBG.stageList(noGradeReady).some(s => s.code === "shipped_to_grader"));
assert.ok(PBG.stageList(noGradeReady).find(s => s.code === "ready").customer_text.includes("no grading fee"));
assert.strictEqual(PBG.remainingDue(noGradeReady), 0);

const intake = fs.readFileSync(path.join(root, "intake/index.html"), "utf8");
assert.ok(intake.includes("Submit for Grading"));
assert.ok(intake.includes("Restoration Only"));
assert.ok(intake.includes("Restoration &amp; Then Grading"));
assert.ok(intake.includes("Not Sure? Let Us Guide You"));
assert.ok(intake.includes("Auction Only"));
assert.ok(intake.includes('data-start="grade"'));
assert.ok(intake.includes('data-start="repair"'));
assert.ok(intake.includes('data-start="repair_grade"'));
assert.ok(intake.includes('data-start="evaluate"'));
assert.ok(intake.includes('data-start="auction"'));
assert.ok(intake.includes("Change path"));
assert.ok(!intake.includes("Start a submission"));
assert.ok(!intake.includes("What are we doing with your cards?"));
assert.ok(intake.includes("(based on natural wear, excluding any damage)"));
assert.ok(intake.includes("Repair this card before grading"));
assert.ok(intake.includes("No grading company fee is collected"));
assert.ok(intake.includes("EVALUATE_FEE_NOTE"));
assert.ok(!intake.includes("[to confirm]"));
assert.ok(!intake.includes("10Point"));
assert.ok(fs.readFileSync(path.join(root, "intake/sw.js"), "utf8").includes('pbg-intake-v34'));
const statusPage = fs.readFileSync(path.join(root, "status.html"), "utf8");
assert.ok(statusPage.includes("No grading company is selected yet."));
assert.ok(!statusPage.includes("No grading company is selected yet.."));
assert.ok(!statusPage.includes("No grading company is selected yet.</"));

const staff = fs.readFileSync(path.join(root, "staff/index.html"), "utf8");
assert.ok(staff.includes("Assign and add grading fee"));
assert.ok(staff.includes("PBG.assignGrader"));
assert.ok(staff.includes("Not worth grading: mark ready for pickup"));
assert.ok(staff.includes("Remaining balance due"));
assert.ok(!staff.includes("[to confirm]"));

const notify = fs.readFileSync(path.join(root, "supabase/functions/pbg-notify/index.ts"), "utf8");
assert.ok(notify.includes("evaluate & choose"));
assert.ok(notify.includes("repairs only"));
assert.ok(notify.includes("No grading company fee was collected up front"));
assert.ok(notify.includes("not refunded"));
assert.ok(!notify.includes("[to confirm]"));

const migration = fs.readFileSync(path.join(root, "supabase/update-2026-12-19-intake-paths.sql"), "utf8");
assert.ok(migration.includes("market_eval_count"));
assert.ok(migration.includes("pbgPerMarketEval"));
assert.ok(migration.includes("$12 PBG / $25 Restored Rarity"));
assert.ok(migration.includes("dropoff_collected"));
assert.ok(fs.readFileSync(path.join(root, "status.html"), "utf8").includes("EVALUATE_FEE_NOTE"));

(async () => {
  await PBG.init();
  await PBG.signIn("owner@pbg.example", "demo");
  const orders = await PBG.listOrders();
  const nina = orders.find(o => o.ticket === "PBG-261210-E4C");
  assert.ok(nina, "demo has an Evaluate & choose order");
  assert.strictEqual(nina.intake_path, "evaluate");
  assert.strictEqual(nina.grader, "None");
  const full = await PBG.getOrder(nina.id);
  assert.strictEqual(full.total, 74);
  assert.strictEqual(full.pbg_share, 24);
  assert.strictEqual(full.rr_share, 50);
  assert.strictEqual(full.graded_count, 0);
  assert.strictEqual(+full.grade_each || 0, 0);
  assert.strictEqual(PBG.dropoffCollected(full), 74);
  assert.strictEqual(PBG.remainingDue(full), 0);
  assert.ok(full.cards.every(c => c.market_eval && c.eval));
  const patch = await PBG.assignGrader(nina.id, "PSA", "Value");
  assert.strictEqual(patch.grader, "PSA");
  const after = await PBG.getOrder(nina.id);
  assert.strictEqual(after.grader, "PSA");
  assert.strictEqual(after.tier, "Value");
  assert.ok(after.graded_count === 2);
  assert.ok(after.total > 74, "grading fees are added only after assignment");
  assert.strictEqual(PBG.dropoffCollected(after), 74);
  assert.ok(PBG.remainingDue(after) > 0, "remaining balance is the grading fee");
  assert.ok(PBG.stageList(after).some(s => s.code === "shipped_to_grader"));

  const elena = orders.find(o => o.ticket === "PBG-261211-R8M");
  assert.ok(elena.repair_only);
  const repairFull = await PBG.getOrder(elena.id);
  assert.strictEqual(PBG.orderRepairAmount(repairFull.cards).amt, 63);
  assert.strictEqual(PBG.customerTotal(repairFull), 63);

  await PBG.signOut();
  await PBG.signIn("owner@pbg.example", "demo");
  PBG.resetDemo();
  await PBG.signIn("owner@pbg.example", "demo");
  const fresh = (await PBG.listOrders()).find(o => o.ticket === "PBG-261210-E4C");
  await PBG.markEvaluateReady(fresh.id);
  const ready = await PBG.getOrder(fresh.id);
  assert.strictEqual(ready.current_stage, "ready");
  assert.strictEqual(ready.grader, "None");
  assert.strictEqual(ready.total, 74);
  assert.strictEqual(PBG.remainingDue(ready), 0);
  assert.ok(ready.stage_events.some(e => /not refunded/i.test(e.note || "")));

  await PBG.signOut();
  await PBG.signIn("scott@restoredrarity.example", "demo");
  await assert.rejects(() => PBG.assignGrader(fresh.id, "CGC", "Standard"), /Only PBG staff/);
  await assert.rejects(() => PBG.markEvaluateReady(fresh.id), /Only PBG staff/);
  console.log("intake path tests passed");
})().catch(err => { console.error(err); process.exit(1); });
