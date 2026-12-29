/* node tests/stage_path.js
   Every submission includes at_partner and prep_done, including a standalone
   auction or no-grader ticket with has_prep false. The partner role can see
   and advance any of those orders through those two stages. */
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
const PBG = sandbox.window.PBG;

const codes = order => PBG.stageList(order).map(s => s.code);
function partnerBetween(list, before, after){
  const names = [...list];
  const i = names.indexOf(before), j = names.indexOf(after);
  assert.ok(i >= 0 && j > i + 2, `${before} then partner stages then ${after}: ${names.join(",")}`);
  assert.strictEqual(names.slice(i + 1, i + 3).join(","), "at_partner,prep_done");
}

const prep = { grader: "PSA", tier: "Value", has_prep: true, current_stage: "checked_in" };
const plain = { grader: "PSA", tier: "Value", has_prep: false, current_stage: "checked_in" };
assert.strictEqual([...codes(prep)].join("|"), [...codes(plain)].join("|"), "has_prep must not change a grading submission's path");
partnerBetween(codes(plain), "checked_in", "shipped_to_grader");
partnerBetween(codes(prep), "checked_in", "shipped_to_grader");
assert.strictEqual(PBG.stageList(plain)[1].phase, "partner");
assert.strictEqual(PBG.stageList(plain)[2].phase, "partner");
assert.strictEqual(PBG.stageList(plain).find(s => s.code === "at_partner").label, "With Restored Rarity for prep");
assert.strictEqual(PBG.stageList(plain).find(s => s.code === "prep_done").label, "Prep complete");
assert.strictEqual(PBG.stageList(plain).find(s => s.code === "at_partner").customer_text, "Your cards are with our partner, Restored Rarity TCG, for cleaning or a pre-grade evaluation.");
assert.strictEqual(PBG.stageList(plain).find(s => s.code === "prep_done").customer_text, "Prep is finished and your cards are back at PBG.");
for(const grader of ["PSA", "CGC", "BGS", "SGC", "TAG"]){
  partnerBetween(codes({ grader, has_prep: false, current_stage: "checked_in" }), "checked_in", "shipped_to_grader");
  partnerBetween(codes({ grader, has_prep: true, current_stage: "checked_in" }), "checked_in", "shipped_to_grader");
}

const none = { grader: "None", has_prep: false, current_stage: "checked_in" };
partnerBetween(codes(none), "checked_in", "ready");
assert.ok(!codes(none).includes("shipped_to_grader"));
partnerBetween(codes({ grader: "None", has_prep: true, current_stage: "checked_in" }), "checked_in", "ready");
partnerBetween(codes({ grader: "", has_prep: false, current_stage: "checked_in" }), "checked_in", "ready");
partnerBetween(codes({ has_prep: false, current_stage: "checked_in" }), "checked_in", "ready");

const auction = { grader: "None", has_prep: false, auction_house: "Goldin", auction_mode: "standalone", current_stage: "checked_in" };
partnerBetween(codes(auction), "checked_in", "auction_sent");
assert.strictEqual([...codes(auction)].join("|"), [...codes({ ...auction, has_prep: true })].join("|"));

const back = { grader: "CGC", has_prep: false, current_stage: "cgc_grading" };
assert.ok(codes(back).includes("cgc_grading"));
assert.strictEqual(codes(back).indexOf("prep_done") < codes(back).indexOf("cgc_grading"), true);

const declined = { grader: "PSA", has_prep: false, auction_house: "Goldin", current_stage: "ready" };
assert.ok(codes(declined).includes("ready"));
assert.ok(!codes(declined).includes("auction_sent"));
partnerBetween(codes(declined), "checked_in", "shipped_to_grader");

(async () => {
  await PBG.init();
  await PBG.signIn("scott@restoredrarity.example", "demo");
  const me = await PBG.currentStaff();
  assert.strictEqual(me.role, "partner");
  const orders = await PBG.listOrders();
  const plainOrders = orders.filter(o => !o.has_prep);
  const prepOrders = orders.filter(o => o.has_prep);
  assert.ok(plainOrders.length > 0, "partner sees orders with no paid prep");
  assert.ok(prepOrders.length > 0, "partner still sees paid prep orders");
  assert.ok(orders.some(o => o.grader === "None" && !o.has_prep), "partner sees a no-grader order with no paid prep");
  const sam = orders.find(o => o.ticket === "PBG-261109-W8P");
  assert.strictEqual(sam.has_prep, false);
  assert.strictEqual(sam.current_stage, "checked_in");
  assert.strictEqual(PBG.stageList(sam)[1].code, "at_partner");
  const full = await PBG.getOrder(sam.id);
  assert.ok(full.cards.length > 0);
  assert.ok(full.cards.every(c => !c.clean && !c.eval && !c.repair));
  await PBG.setStage(sam.id, "at_partner", "Handed to Restored Rarity", true);
  await PBG.setStage(sam.id, "prep_done", null, true);
  const moved = await PBG.getOrder(sam.id);
  assert.strictEqual(moved.current_stage, "prep_done");
  assert.strictEqual(moved.stage_events.slice(-2).map(e => e.stage).join(","), "at_partner,prep_done");
  await assert.rejects(() => PBG.setStage(sam.id, "shipped_to_grader", null, true), /Partners can only set prep stages/);
  const kayla = orders.find(o => o.ticket === "PBG-261015-A9G");
  assert.strictEqual(kayla.has_prep, false);
  assert.strictEqual(kayla.grader, "None");
  assert.ok(kayla.auction_house);
  partnerBetween(codes(kayla), "checked_in", "auction_sent");
  const opened = await PBG.getOrder(kayla.id);
  assert.strictEqual(opened.ticket, kayla.ticket);
  await PBG.setStage(kayla.id, "at_partner", "Handed to Restored Rarity", true);
  await PBG.setStage(kayla.id, "prep_done", null, true);
  const kaylaMoved = await PBG.getOrder(kayla.id);
  assert.strictEqual(kaylaMoved.current_stage, "prep_done");
  await assert.rejects(() => PBG.setStage(kayla.id, "auction_sent", null, true), /Partners can only set prep stages/);
  const status = await PBG.getStatus(moved.public_token);
  assert.strictEqual(status.has_prep, false);
  assert.strictEqual(status.current_stage, "prep_done");
  const statusCodes = PBG.stageList(status).map(s => s.code);
  partnerBetween(statusCodes, "checked_in", "shipped_to_grader");
  assert.ok(statusCodes.includes(status.current_stage));

  const schema = fs.readFileSync(path.join(root, "supabase/schema.sql"), "utf8");
  const migration = fs.readFileSync(path.join(root, "supabase/update-2026-11-30-partner-path.sql"), "utf8");
  assert.ok(!schema.includes("grader <> 'None'"));
  assert.ok(!migration.includes("grader <> 'None'"));
  assert.ok(!schema.includes("Order has no prep work"));
  assert.ok(!migration.includes("Order has no prep work"));
  assert.ok(schema.includes("using ((select public.is_partner()));"));
  assert.ok(migration.includes("using ((select public.is_partner()));"));
  assert.ok(schema.includes("Partners can only set prep stages"));
  assert.ok(/cards_partner_update[\s\S]{0,280}clean or eval or repair/.test(schema));
  const notify = fs.readFileSync(path.join(root, "supabase/functions/pbg-notify/index.ts"), "utf8");
  assert.ok(notify.includes('restorationTicket(order) ? restoreRows(rows) : by("*partner")'));
  assert.ok(notify.includes("rr_complete"));
  assert.ok(notify.includes("Your cards are still with Restored Rarity."));
  assert.ok(notify.includes("if (order.has_prep && env(\"PARTNER_EMAIL\"))"));
  assert.ok(fs.readFileSync(path.join(root, "staff/index.html"), "utf8").includes("every submission"));
  const staff = fs.readFileSync(path.join(root, "staff/index.html"), "utf8");
  assert.ok(staff.includes("const samePath = sel.every(o => pathOf(o) === pathOf(sel[0]));"));
  assert.ok(staff.includes("partner && !paidPartner"));
  assert.ok(!staff.includes("o.has_prep === sel[0].has_prep"));
  const inline = staff.slice(staff.indexOf("<script>\n") + "<script>\n".length, staff.lastIndexOf("</script>"));
  new vm.Script(inline, { filename: "staff/index.html" });
  console.log("stage path tests passed");
})().catch(err => { console.error(err); process.exit(1); });
