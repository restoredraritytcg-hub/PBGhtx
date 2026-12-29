/* node tests/restoration_stages.js
   Restoration Only and Restoration & Then Grading use four Restored Rarity steps.
   Grading-prep tickets keep at_partner and prep_done. */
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
const PBG = sandbox.window.PBG;

const codes = order => PBG.stageList(order).map(s => s.code);
const restoreOnly = {
  intake_path: "repair", grader: "None", current_stage: "checked_in",
  cards: [{ repair: true, clean: false, eval: false, declared_value: 100 }]
};
const restoreGrade = {
  intake_path: "repair_grade", grader: "PSA", tier: "Value", current_stage: "checked_in",
  cards: [{ repair: true, clean: false, eval: false, declared_value: 100 }]
};
const gradePrep = { intake_path: "grade", grader: "PSA", tier: "Value", has_prep: true, current_stage: "checked_in" };
const gradeRepair = {
  intake_path: "grade", grader: "PSA", tier: "Value", current_stage: "checked_in",
  cards: [{ repair: true, clean: true, eval: true, declared_value: 100 }]
};

assert.ok(PBG.isRestorationTicket(restoreOnly));
assert.ok(PBG.isRestorationTicket(restoreGrade));
assert.ok(!PBG.isRestorationTicket(gradePrep));
assert.ok(!PBG.isRestorationTicket(gradeRepair), "Submit for Grading with a repair add-on stays on the prep path");

assert.strictEqual(codes(restoreOnly).join(","), "checked_in,rr_received,rr_in_progress,rr_complete,back_at_pbg,ready,picked_up");
assert.strictEqual(codes(restoreGrade).slice(0, 6).join(","), "checked_in,rr_received,rr_in_progress,rr_complete,back_at_pbg,shipped_to_grader");
assert.ok(codes(restoreGrade).includes("psa_grading"));
assert.ok(codes(restoreGrade).includes("ready"));
assert.strictEqual(codes(gradePrep).slice(0, 4).join(","), "checked_in,at_partner,prep_done,shipped_to_grader");
assert.strictEqual(codes(gradeRepair).slice(0, 4).join(","), "checked_in,at_partner,prep_done,shipped_to_grader");

const restoreList = PBG.stageList(restoreOnly);
assert.strictEqual(restoreList.find(s => s.code === "rr_received").label, "Received at Restored Rarity");
assert.strictEqual(restoreList.find(s => s.code === "rr_in_progress").label, "Restoration in progress");
assert.strictEqual(restoreList.find(s => s.code === "rr_complete").label, "Restoration complete");
assert.strictEqual(restoreList.find(s => s.code === "back_at_pbg").label, "Back at PBG");
assert.strictEqual(restoreList.find(s => s.code === "rr_received").customer_text, "Restored Rarity has received your cards.");
assert.strictEqual(restoreList.find(s => s.code === "rr_in_progress").customer_text, "Restored Rarity is restoring your cards.");
assert.strictEqual(restoreList.find(s => s.code === "rr_complete").customer_text, "Restoration is finished. Your cards are still with Restored Rarity.");
assert.ok(!/back at pbg/i.test(restoreList.find(s => s.code === "rr_complete").customer_text));
assert.strictEqual(restoreList.find(s => s.code === "back_at_pbg").customer_text, "Your cards are back at PBG.");
assert.strictEqual(restoreList.find(s => s.code === "rr_received").notify_customer, false);
assert.strictEqual(restoreList.find(s => s.code === "rr_in_progress").notify_customer, false);
assert.strictEqual(restoreList.find(s => s.code === "rr_complete").notify_customer, true);
assert.strictEqual(restoreList.find(s => s.code === "back_at_pbg").notify_customer, true);
assert.strictEqual(restoreList.find(s => s.code === "ready").notify_customer, true);
assert.strictEqual(restoreList.find(s => s.code === "rr_complete").phase, "partner");
assert.strictEqual(restoreList.find(s => s.code === "back_at_pbg").phase, "shop");

assert.strictEqual(PBG.canonicalStage({ ...restoreOnly, current_stage: "at_partner" }), "rr_received");
assert.strictEqual(PBG.canonicalStage({ ...restoreOnly, current_stage: "prep_done" }), "back_at_pbg");
assert.strictEqual(PBG.canonicalStage({ ...gradePrep, current_stage: "at_partner" }), "at_partner");
assert.ok(PBG.partnerCanSetStage(restoreOnly, "rr_received"));
assert.ok(PBG.partnerCanSetStage(restoreOnly, "back_at_pbg"));
assert.ok(!PBG.partnerCanSetStage(restoreOnly, "ready"));
assert.ok(PBG.partnerCanSetStage(gradePrep, "at_partner"));
assert.ok(!PBG.partnerCanSetStage(gradePrep, "rr_received"));

const schema = fs.readFileSync(path.join(root, "supabase/schema.sql"), "utf8");
const migration = fs.readFileSync(path.join(root, "supabase/update-2026-12-29-restoration-stages.sql"), "utf8");
for(const file of [schema, migration]){
  assert.ok(file.includes("rr_received"));
  assert.ok(file.includes("rr_in_progress"));
  assert.ok(file.includes("rr_complete"));
  assert.ok(file.includes("back_at_pbg"));
  assert.ok(file.includes("Restoration is finished. Your cards are still with Restored Rarity."));
  assert.ok(file.includes("Partners can only set restoration stages"));
  assert.ok(file.includes("is_restoration_ticket"));
}
assert.ok(migration.includes("at_partner") && migration.includes("rr_received"));
assert.ok(migration.includes("prep_done") && migration.includes("back_at_pbg"));
assert.ok(migration.includes("notify_customer"));
assert.ok(/rr_received[\s\S]{0,80}false/.test(migration));
assert.ok(/rr_in_progress[\s\S]{0,80}false/.test(migration));
assert.ok(schema.includes("'rr_received','rr_in_progress'"));

const notify = fs.readFileSync(path.join(root, "supabase/functions/pbg-notify/index.ts"), "utf8");
assert.ok(notify.includes("rr_received"));
assert.ok(notify.includes("Restoration is finished. Your cards are still with Restored Rarity."));
assert.ok(!notify.includes("The repair is finished and your cards are back at PBG."));
assert.ok(notify.includes('ev.stage === "rr_received"'));

const staff = fs.readFileSync(path.join(root, "staff/index.html"), "utf8");
assert.ok(staff.includes("PBG.partnerCanSetStage"));
assert.ok(staff.includes("back_at_pbg"));
const status = fs.readFileSync(path.join(root, "status.html"), "utf8");
assert.ok(status.includes("PBG.canonicalStage"));
assert.ok(status.includes("isRestorationTicket"));

(async () => {
  await PBG.init();
  await PBG.signIn("scott@restoredrarity.example", "demo");
  const orders = await PBG.listOrders();
  const elena = orders.find(o => o.ticket === "PBG-261211-R8M");
  assert.ok(elena);
  assert.strictEqual(elena.intake_path, "repair");
  assert.strictEqual(elena.current_stage, "rr_complete");
  assert.strictEqual(PBG.stageList(elena).find(s => s.code === "rr_complete").label, "Restoration complete");
  await PBG.setStage(elena.id, "back_at_pbg", "Cards returned to PBG", true);
  const back = await PBG.getOrder(elena.id);
  assert.strictEqual(back.current_stage, "back_at_pbg");
  await assert.rejects(() => PBG.setStage(elena.id, "ready", null, true), /Partners can only set restoration stages/);

  const owen = orders.find(o => o.ticket === "PBG-261212-G3R");
  assert.ok(owen);
  assert.strictEqual(owen.intake_path, "repair_grade");
  assert.strictEqual(PBG.stageList(owen).map(s => s.code).slice(0, 6).join(","), "checked_in,rr_received,rr_in_progress,rr_complete,back_at_pbg,shipped_to_grader");
  await PBG.setStage(owen.id, "rr_complete", null, true);
  await PBG.setStage(owen.id, "back_at_pbg", null, true);
  await assert.rejects(() => PBG.setStage(owen.id, "shipped_to_grader", null, true), /Partners can only set restoration stages/);

  const sam = orders.find(o => o.ticket === "PBG-261109-W8P");
  await assert.rejects(() => PBG.setStage(sam.id, "rr_received", null, true), /Partners can only set prep stages/);
  await PBG.setStage(sam.id, "at_partner", "Handed to Restored Rarity", true);
  const samMoved = await PBG.getOrder(sam.id);
  assert.strictEqual(samMoved.current_stage, "at_partner");

  await PBG.signOut();
  await PBG.signIn("owner@pbg.example", "demo");
  await PBG.setStage(elena.id, "ready", null, true);
  const ready = await PBG.getOrder(elena.id);
  assert.strictEqual(ready.current_stage, "ready");
  const statusPage = await PBG.getStatus(ready.public_token);
  assert.strictEqual(statusPage.current_stage, "ready");
  console.log("restoration stage tests passed");
})().catch(err => { console.error(err); process.exit(1); });
