/* PBG data layer: Supabase when configured, otherwise a demo store with sample orders.
   Used by the iPad app, the staff portal and the customer status page. */
(function(){
  const cfg = window.PBG_CONFIG || {};
  const LIVE = !!(cfg.supabaseUrl && cfg.supabaseAnonKey);
  const SB_LIB = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2";

  /* ---------- stages (mirror of the seed rows in schema.sql, used in demo mode) ---------- */
  const DEFAULT_STAGES = [
    ["*pre",1,"checked_in","Checked in at PBG","Your cards are at the shop and logged on your ticket."],
    ["*partner",1,"at_partner","With Restored Rarity for prep","Your cards are with our partner, Restored Rarity TCG, for cleaning or a pre-grade evaluation."],
    ["*partner",2,"prep_done","Prep complete","Prep is finished and your cards are back at PBG."],
    ["*restore",1,"rr_received","Received at Restored Rarity","Restored Rarity has received your cards."],
    ["*restore",2,"rr_in_progress","Restoration in progress","Restored Rarity is restoring your cards."],
    ["*restore",3,"rr_complete","Restoration complete","Restoration is finished. Your cards are still with Restored Rarity."],
    ["*restore",4,"back_at_pbg","Back at PBG","Your cards are back at PBG."],
    ["*ship",1,"shipped_to_grader","On the way to {grader}","Your cards are packed and shipped to {grader} with our next submission."],
    ["PSA",1,"psa_arrived","Arrived at PSA","PSA has the package. It is waiting to be opened and logged."],
    ["PSA",2,"psa_order_prep","Order prep","PSA opened the submission and logged it. Their turnaround clock starts here."],
    ["PSA",3,"psa_research_id","Research & ID","PSA is identifying each card so the label is correct."],
    ["PSA",4,"psa_grading","Grading","Your cards are being graded."],
    ["PSA",5,"psa_assembly","Assembly","Graded cards are being sealed in slabs with their labels."],
    ["PSA",6,"psa_qa1","QA check 1","First quality check on the slabs and labels."],
    ["PSA",7,"psa_qa2","QA check 2","Final quality check before PSA ships the order."],
    ["PSA",8,"psa_shipped","Shipped from PSA","PSA shipped your cards back to PBG."],
    ["CGC",1,"cgc_arrived","Arrived at CGC","CGC has the package. It is waiting to be opened and logged."],
    ["CGC",2,"cgc_received","Received","CGC opened the submission and entered it into their system."],
    ["CGC",3,"cgc_scheduled","Scheduled for grading","Your cards are in line for graders."],
    ["CGC",4,"cgc_grading","Grading, encapsulation & imaging","Your cards are being graded, slabbed and photographed."],
    ["CGC",5,"cgc_qc","Quality control","Final quality check before CGC ships the order."],
    ["CGC",6,"cgc_shipped","Shipped from CGC","CGC shipped your cards back to PBG."],
    ["BGS",1,"bgs_arrived","Arrived at Beckett","Beckett has the package. It is waiting to be opened and logged."],
    ["BGS",2,"bgs_invoiced","Invoiced","Beckett logged and invoiced the submission."],
    ["BGS",3,"bgs_verification","Verification","Beckett is verifying each card against the submission."],
    ["BGS",4,"bgs_grading","Grading","Your cards are being graded and slabbed."],
    ["BGS",5,"bgs_shipped","Shipped from Beckett","Beckett shipped your cards back to PBG."],
    ["SGC",1,"sgc_arrived","Arrived at SGC","SGC has the package. It is waiting to be opened and logged."],
    ["SGC",2,"sgc_received","Received","SGC opened the submission and entered it into their system."],
    ["SGC",3,"sgc_grading","Grading","Your cards are being graded and slabbed."],
    ["SGC",4,"sgc_qc","Quality control","Final quality check before SGC ships the order."],
    ["SGC",5,"sgc_shipped","Shipped from SGC","SGC shipped your cards back to PBG."],
    ["TAG",1,"tag_arrived","Arrived at TAG","TAG has the package. It is waiting to be opened and logged."],
    ["TAG",2,"tag_received","Received","TAG opened the submission and entered each card."],
    ["TAG",3,"tag_grading","Grading","Your cards are being imaged and graded."],
    ["TAG",4,"tag_slabbing","Encapsulation & imaging","Graded cards are being sealed in slabs and photographed."],
    ["TAG",5,"tag_qa","Quality check","Final quality check before TAG ships the order."],
    ["TAG",6,"tag_shipped","Shipped from TAG","TAG shipped your cards back to PBG."],
    ["*generic",1,"gen_arrived","Arrived at {grader}","{grader} has your cards."],
    ["*generic",2,"gen_grading","Grading","Your cards are being graded."],
    ["*generic",3,"gen_shipped","Shipped from {grader}","{grader} shipped your cards back to PBG."],
    ["*post",1,"ready","Ready for pickup","Your cards are back at PBG. Bring your ticket number and a photo ID."],
    ["*post",2,"picked_up","Picked up","You picked up your cards. Thanks for submitting with PBG."],
    ["*auction",1,"auction_sent","Sent to {house}","Your cards are on the way to {house} for auction."],
    ["*auction",2,"auction_received","Received by {house}","{house} has your cards and is placing them in an upcoming auction."],
    ["*auction",3,"auction_live","Auction live","Your cards are up for bidding. We'll send the results when the auction closes."],
    ["*auction",4,"auction_sold","Sold","Your auction closed. We'll pay you 100% of the hammer price as soon as {house} pays us."],
    ["*auction",5,"auction_paid","Paid out","We've paid you 100% of the hammer price. Thanks for consigning with PBG."]
  ].map(([grader,position,code,label,customer_text]) => ({grader,position,code,label,customer_text,
    notify_customer: !["psa_order_prep","psa_qa1","psa_qa2","cgc_received","cgc_qc","bgs_invoiced","sgc_received","sgc_qc","tag_received","tag_qa","auction_received","rr_received","rr_in_progress"].includes(code)}));

  const GRADER_NAMES = { BGS: "Beckett" };
  const graderName = g => GRADER_NAMES[g] || g;
  const r2 = n => Math.round((+n || 0) * 100) / 100;

  // Check-in estimate: the numeric column, or "est. $X" in the note until that column exists.
  function parsedRepairEstimate(c){
    if(!c) return null;
    if(c.repair_estimate != null && c.repair_estimate !== "" && isFinite(+c.repair_estimate)) return r2(c.repair_estimate);
    const m = String(c.repair_note || "").match(/est\. \$([0-9.]+)/);
    return m ? r2(m[1]) : null;
  }
  // Raw value above this has no repair estimate. Staff enter a custom quote instead.
  const REPAIR_CUSTOM_OVER = 5000;
  // Amount owed for one repair. An existing repair_quote (typed earlier, or an over-$5,000
  // custom quote) is the amount. Otherwise the check-in estimate.
  function cardRepairDue(c){
    if(!c || !c.repair) return { amount: 0, source: "none", estimate: null, quote: null };
    const estimate = parsedRepairEstimate(c);
    const quote = c.repair_quote != null && c.repair_quote !== "" && isFinite(+c.repair_quote) && +c.repair_quote > 0 ? r2(c.repair_quote) : null;
    if(quote != null && estimate != null) return { amount: quote, source: "legacy", estimate, quote };
    if(quote != null) return { amount: quote, source: "custom", estimate: null, quote };
    if(estimate != null) return { amount: estimate, source: "estimate", estimate, quote: null };
    return { amount: 0, source: "none", estimate: null, quote: null };
  }
  // The only new quote staff can type: no estimate, and the card is over the $5,000 table.
  function customRepairCard(c){
    if(!c || !c.repair) return false;
    const due = cardRepairDue(c);
    if(due.source === "legacy" || due.source === "estimate") return false;
    return (+c.declared_value > REPAIR_CUSTOM_OVER) || /custom quote/i.test(String(c.repair_note || ""));
  }
  // Gem fee from gem-fee.js. Blank graded value on a card that never had one leaves a
  // legacy drop-off fee alone. A number (including 0) replaces the fee and the order balance.
  function gemFeeFor(value){
    if(!window.PBGGem || typeof PBGGem.gemFeeFor !== "function") throw new Error("Gem fee formula is missing (gem-fee.js).");
    return PBGGem.gemFeeFor(value);
  }
  function gemAdjustment(order, card, gradedValue, pbgGemPct){
    if(!order || !card) throw new Error("That card is not on this order.");
    const blank = gradedValue == null || gradedValue === "";
    const had = card.graded_value != null && card.graded_value !== "";
    if(blank && !had) return null;
    const value = blank ? null : r2(gradedValue);
    if(value != null && (!isFinite(value) || value < 0)) throw new Error("Enter a graded value of 0 or more.");
    const grading = order.grader && order.grader !== "None";
    const fee = grading && value != null ? gemFeeFor(value) : 0;
    const oldFee = +card.gem_fee || 0;
    const delta = r2(fee - oldFee);
    const cards = (order.cards || []).map(c => c.id === card.id ? { ...c, gem_fee: fee } : c);
    const gemFees = r2(cards.reduce((a, c) => a + (+c.gem_fee || 0), 0));
    const gemCount = cards.filter(c => +c.gem_fee > 0).length;
    const repair = +order.repair_included || 0;
    const pretax = r2((+order.subtotal || 0) - repair);
    const taxRate = pretax > 0 ? (+order.tax || 0) / pretax : 0;
    const taxDelta = r2(delta * taxRate);
    const pct = pbgGemPct == null || pbgGemPct === "" || !isFinite(+pbgGemPct) ? 70 : +pbgGemPct;
    const pbgDelta = r2(delta * pct / 100);
    const rrDelta = r2(delta * (100 - pct) / 100);
    const orderPatch = {
      gem_fees: gemFees, gem_count: gemCount,
      tax: r2((+order.tax || 0) + taxDelta),
      total: r2((+order.total || 0) + delta + taxDelta),
      pbg_share: r2((+order.pbg_share || 0) + pbgDelta),
      rr_share: r2((+order.rr_share || 0) + rrDelta)
    };
    if(order.subtotal != null && order.subtotal !== "") orderPatch.subtotal = r2((+order.subtotal || 0) + delta);
    return {
      cardPatch: { graded_value: value, gem_fee: fee, gem: fee > 0 },
      orderPatch, fee, delta, pct
    };
  }
  function orderRepairAmount(cards){
    const rows = (cards || []).filter(c => c.repair).map(cardRepairDue);
    return {
      cards: rows.length,
      amt: r2(rows.reduce((a, row) => a + row.amount, 0)),
      legacy: rows.filter(row => row.source === "legacy").length,
      estimated: rows.filter(row => row.source === "estimate").length,
      custom: rows.filter(row => row.source === "custom").length,
      unpriced: rows.filter(row => row.source === "none").length
    };
  }
  // Ticket total the customer pays. repair_included is the repair dollars already inside orders.total.
  function customerTotal(order){
    if(!order) return 0;
    const due = orderRepairAmount(order.cards).amt, base = +order.total || 0;
    if(order.repair_included == null || order.repair_included === "") return r2(base + due);
    return r2(base + Math.max(0, r2(due - (+order.repair_included || 0))));
  }

  // Evaluate & choose: $17 full grade eval + $20 market evaluation = $37/card.
  // Confirmed split: $12 PBG / $25 Restored Rarity per card.
  // The $17 keeps the existing eval split (PBG $2 / RR $15). The extra $20 is
  // tracked separately (PBG $10 / RR $10) so the $37 total lands on $12 / $25.
  const EVALUATE_CHOOSE = {
    evalPrice: 17,
    marketEvalPrice: 20,
    price: 37,
    pbgShare: 12,
    rrShare: 25,
    pbgPerEval: 2,
    pbgPerMarketEval: 10
  };
  function evaluateChoosePrice(rules){
    const evalPrice = rules && rules.evalPrice != null ? +rules.evalPrice : EVALUATE_CHOOSE.evalPrice;
    const market = rules && rules.marketEvalPrice != null ? +rules.marketEvalPrice : EVALUATE_CHOOSE.marketEvalPrice;
    return r2(evalPrice + market);
  }
  function evaluateChooseSplit(rules){
    const sp = (rules && rules.split) || {};
    const evalPrice = rules && rules.evalPrice != null ? +rules.evalPrice : EVALUATE_CHOOSE.evalPrice;
    const market = rules && rules.marketEvalPrice != null ? +rules.marketEvalPrice : EVALUATE_CHOOSE.marketEvalPrice;
    const pbgEval = sp.pbgPerEval != null ? +sp.pbgPerEval : EVALUATE_CHOOSE.pbgPerEval;
    const pbgMarket = sp.pbgPerMarketEval != null ? +sp.pbgPerMarketEval : EVALUATE_CHOOSE.pbgPerMarketEval;
    const pbg = r2(pbgEval + pbgMarket);
    const rr = r2((evalPrice - pbgEval) + (market - pbgMarket));
    return { price: r2(evalPrice + market), pbg, rr, evalPrice, marketEvalPrice: market, pbgPerEval: pbgEval, pbgPerMarketEval: pbgMarket };
  }
  const EVALUATE_FEE_NOTE = "At drop-off, PBG collects only the $37 Evaluate & Choose fee per card, plus any repair estimate if a repair is added. No grading company fee is collected up front. Grading fees are quoted and collected only after you approve the evaluation and market recommendation. If a card is not worth grading, it can be marked ready for pickup with no grading fee. The $37 evaluation fee is not refunded.";
  function gradingFeesOn(order){
    return r2((+order.grade_each || 0) * (+order.graded_count || 0));
  }
  function dropoffCollected(order){
    if(!order) return 0;
    if(order.dropoff_collected != null && order.dropoff_collected !== "" && isFinite(+order.dropoff_collected)) return r2(order.dropoff_collected);
    if(order.payment_when === "pickup") return 0;
    if(isEvaluateChoose(order)) return r2(Math.max(0, customerTotal(order) - gradingFeesOn(order) - (+order.gem_fees || 0)));
    return customerTotal(order);
  }
  function remainingDue(order){
    if(!order) return 0;
    if(order.payment_when === "pickup") return customerTotal(order);
    return r2(Math.max(0, customerTotal(order) - dropoffCollected(order)));
  }

  function intakePathOf(order){
    if(!order) return null;
    if(order.intake_path) return order.intake_path;
    if(order.intent === "repair" || order.intent === "restore") return "repair";
    if(order.intent === "repair_grade") return "repair_grade";
    if(order.intent === "evaluate") return "evaluate";
    if(order.intent === "auction" || order.auction_mode === "standalone" || (order.auction && order.auction.mode === "standalone")) return "auction";
    if(order.intent === "grade" || (order.grader && order.grader !== "None")) return "grade";
    const cards = order.cards;
    if(Array.isArray(cards) && cards.length && cards.every(c => c && c.market_eval)) return "evaluate";
    if(Array.isArray(cards) && cards.length && cards.every(c => c && c.repair && !c.clean && !c.eval && !c.market_eval)) return "repair";
    return null;
  }
  // Restoration only: no grading company, and every card is a repair with no prep or evaluation.
  function isRepairOnly(order){
    if(!order) return false;
    if(intakePathOf(order) === "repair") return true;
    const auction = order.auction_mode === "standalone" || (order.auction && order.auction.mode === "standalone");
    if(auction) return false;
    if(order.grader && order.grader !== "None") return false;
    const cards = order.cards;
    if(!Array.isArray(cards) || !cards.length) return !!order.repair_only;
    if(cards.length === 1 && cards[0] && cards[0].count != null && cards[0].repair == null) return !!order.repair_only;
    return cards.every(c => c && c.repair && !c.clean && !c.eval && !c.market_eval);
  }
  function isEvaluateChoose(order){
    if(!order) return false;
    if(intakePathOf(order) === "evaluate") return true;
    const cards = order.cards;
    return Array.isArray(cards) && cards.length > 0 && cards.every(c => c && c.market_eval);
  }
  // Restoration Only and Restoration & Then Grading. Grading-prep tickets stay on at_partner / prep_done.
  function isRestorationTicket(order){
    if(!order) return false;
    if(intakePathOf(order) === "repair_grade") return true;
    return isRepairOnly(order);
  }
  const RESTORE_STAGES = ["rr_received","rr_in_progress","rr_complete","back_at_pbg"];
  const PREP_STAGES = ["at_partner","prep_done"];
  function canonicalStage(order){
    if(!order) return null;
    const code = order.current_stage;
    if(!isRestorationTicket(order)) return code;
    if(code === "at_partner") return "rr_received";
    if(code === "prep_done") return "back_at_pbg";
    return code;
  }
  function canonicalEventStage(order, stage){
    if(!isRestorationTicket(order)) return stage;
    if(stage === "at_partner") return "rr_received";
    if(stage === "prep_done") return "back_at_pbg";
    return stage;
  }
  function partnerCanSetStage(order, code){
    if(isRestorationTicket(order)) return RESTORE_STAGES.includes(code) || PREP_STAGES.includes(code);
    return PREP_STAGES.includes(code);
  }
  function restoreStageRows(rows){
    const own = (rows || []).filter(r => r.grader === "*restore").sort((a,b) => a.position - b.position);
    if(own.length) return own;
    return DEFAULT_STAGES.filter(r => r.grader === "*restore");
  }
  function ticketServiceLabel(order){
    if(!order) return "";
    const path = intakePathOf(order);
    if(path === "auction" || order.auction_mode === "standalone") return "Auction only";
    if(isRepairOnly(order) || path === "repair") return "Repairs only, no grading";
    if(path === "repair_grade") return order.grader && order.grader !== "None" ? `Restoration, then ${graderName(order.grader)} ${order.tier || ""}`.trim() : "Restoration, then grading";
    if(isEvaluateChoose(order) || path === "evaluate"){
      if(order.grader && order.grader !== "None") return `Evaluate & choose, then ${graderName(order.grader)} ${order.tier || ""}`.trim();
      return "Evaluate & choose the best option";
    }
    if(!order.grader || order.grader === "None") return "No grading";
    return `${graderName(order.grader)} ${order.tier || ""}`.trim();
  }

  // Every submission stops at Restored Rarity, including a no-grader or auction-only ticket.
  // has_prep is paid prep or a full evaluation. It does not decide this path.
  // Restoration Only and Restoration & Then Grading use *restore instead of *partner.
  function stageList(order, rows){
    rows = rows || DEFAULT_STAGES;
    const by = g => rows.filter(r => r.grader === g).sort((a,b) => a.position - b.position);
    const restore = isRestorationTicket(order);
    let list = by("*pre").concat(restore ? restoreStageRows(rows) : by("*partner"));
    if(order.grader && order.grader !== "None"){
      list = list.concat(by("*ship"));
      const own = by(order.grader);
      list = list.concat(own.length ? own : by("*generic"));
    }
    // auction orders go to the auction house instead of back to the customer (unless a declined card was sent back for pickup)
    const declined = ["ready","picked_up"].includes(order.current_stage);
    list = list.concat(by(order.auction_house && !declined ? "*auction" : "*post"));
    const name = graderName(order.grader), house = order.auction_house && order.auction_house !== "Best fit" ? order.auction_house : "the auction house";
    const fill = t => t.replaceAll("{grader}", name).replaceAll("{house}", house);
    const evaluate = isEvaluateChoose(order);
    return list.map(r => {
      let label = fill(r.label), customer_text = fill(r.customer_text);
      if(evaluate && r.code === "at_partner"){ label = "With Restored Rarity for evaluation"; customer_text = "Your cards are with our partner, Restored Rarity TCG, for a full evaluation and a market recommendation."; }
      if(evaluate && r.code === "prep_done"){ label = "Evaluation complete"; customer_text = "The evaluation is finished. PBG will confirm the recommended grading company with you. Grading fees are quoted and collected only after you approve that recommendation."; }
      if(evaluate && r.code === "ready" && (!order.grader || order.grader === "None")){
        customer_text = "Your cards are back at PBG and ready for pickup. This ticket was not sent for grading, so there is no grading fee. The $37 Evaluate & Choose fee is not refunded. Bring your ticket number and a photo ID.";
      }
      const phase = r.grader === "*pre" || r.grader === "*post" || r.code === "back_at_pbg" ? "shop"
        : r.grader === "*partner" || r.grader === "*restore" ? "partner"
        : r.grader === "*ship" ? "ship" : r.grader === "*auction" ? "auction" : "grader";
      return { ...r, label, customer_text, phase };
    });
  }

  // After Evaluate & choose, staff assign the recommended grading company.
  // Grading fees were not collected at drop-off; they are added to the ticket then.
  function assignGraderPatch(order, grader, tier, rules, graders, gradeEachOverride){
    if(!order) throw new Error("Order not found");
    if(!isEvaluateChoose(order) && order.intake_path !== "evaluate") throw new Error("Only an Evaluate & choose order can have a grading company assigned later.");
    if(!grader || grader === "None") throw new Error("Pick a grading company.");
    if(!tier) throw new Error("Pick a service level.");
    const list = graders || [];
    const g = list.find(x => x.name === grader);
    const t = g && (g.tiers || []).find(x => x.name === tier);
    if(list.length && !t) throw new Error("That service level is not on this grading company.");
    const markup = rules && rules.markup != null ? +rules.markup : 20;
    const fee = t ? +t.fee || 0 : +order.grader_fee_each || 0;
    const lookedUp = r2(fee + markup);
    const gradeEach = gradeEachOverride != null && gradeEachOverride !== "" && isFinite(+gradeEachOverride) ? r2(gradeEachOverride) : lookedUp;
    if(!(gradeEach > 0)) throw new Error("Enter a grading fee greater than zero.");
    const count = (order.cards || []).length || +order.graded_count || 0;
    const oldGraded = +order.graded_count || 0;
    const oldGradeEach = +order.grade_each || 0;
    const oldFees = r2(oldGraded * oldGradeEach);
    const newFees = r2(count * gradeEach);
    const delta = r2(newFees - oldFees);
    const pretaxOld = r2((+order.subtotal || 0) - (+order.repair_included || 0));
    const taxRate = pretaxOld > 0 ? (+order.tax || 0) / pretaxOld : 0;
    const taxDelta = r2(delta * taxRate);
    const sp = (rules && rules.split) || {};
    const pbgGrade = sp.pbgPerGrade != null ? +sp.pbgPerGrade : 12;
    const rrGrade = sp.rrPerGrade != null ? +sp.rrPerGrade : 8;
    const shareDeltaPbg = r2((count - oldGraded) * pbgGrade);
    const shareDeltaRr = r2((count - oldGraded) * rrGrade);
    return {
      grader, tier,
      grade_each: gradeEach,
      grader_fee_each: fee,
      graded_count: count,
      grader_fees: r2(fee * count),
      subtotal: r2((+order.subtotal || 0) + delta),
      tax: r2((+order.tax || 0) + taxDelta),
      total: r2((+order.total || 0) + delta + taxDelta),
      pbg_share: r2((+order.pbg_share || 0) + shareDeltaPbg),
      rr_share: r2((+order.rr_share || 0) + shareDeltaRr),
      intake_path: "evaluate",
      dropoff_collected: dropoffCollected(order)
    };
  }

  /* ---------- helpers ---------- */
  function dataUrlToBlob(d){
    const [head, b64] = d.split(","); const mime = head.match(/data:([^;]+)/)[1];
    const bin = atob(b64); const u = new Uint8Array(bin.length); for(let i=0;i<bin.length;i++) u[i] = bin.charCodeAt(i);
    return new Blob([u], { type: mime });
  }
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, c => { const r = Math.random()*16|0; return (c==="x"?r:(r&3|8)).toString(16); }));
  function statusUrl(token){ return (cfg.statusUrl || "status.html").replace(/#.*$/, "") + "#" + token; }

  function orderRowFromSub(s){
    const t = s.totals || {};
    return {
      ticket: s.ticket, public_token: s.publicToken, created_at: s.createdAt,
      customer_first: s.customer.first, customer_last: s.customer.last, phone: s.customer.phone, email: s.customer.email || null, mailing_address: s.customer.address || null,
      contact_pref: s.customer.contact, customer_notes: s.customer.notes || null,
      grader: s.grader, tier: s.tier || null, grade_each: t.gradeEach || 0, grader_fee_each: t.fee || 0,
      graded_count: t.gradedCards || 0, eval_count: t.evalCount || 0, prep_count: t.prepCount || 0, gem_count: t.gemCount || 0, gem_fees: round(t.gems), mag_count: t.magCount || 0, mag_fees: round(t.mags),
      market_eval_count: t.marketEvalCount || 0, market_eval_fees: round(t.marketEvals),
      intake_path: s.intakePath || s.intent || intakePathOf(s),
      grader_fees: round(t.graderFees), pbg_share: round(t.pbgShare), rr_share: round(t.rrShare),
      // Paid prep or full evaluation. A repair-only order stays false. The stage path does not read this.
      has_prep: s.cards.some(c => c.clean || c.eval || c.market_eval),
      auction_house: s.auction ? s.auction.house : null, auction_mode: s.auction ? s.auction.mode : null,
      payout_method: s.auction ? s.auction.payout : null, payout_details: s.auction ? (s.auction.payoutDetails || null) : null, rr_code: s.rrCode || null, if_low_grade: s.cards.some(c => c.eval) ? s.ifLowGrade : null,
      subtotal: round(t.subtotal), tax: round(t.tax), total: round(t.total),
      repair_included: round(t.repairTotal),
      dropoff_collected: s.payment && s.payment.when === "dropoff" ? round(t.total) : 0,
      payment_when: s.payment.when, payment_method: s.payment.method,
      signed_name: s.signedName, received_by: s.staff, pickup_policy_ack: !!s.agreedPickup,
      ownership_ack: !!s.agreedOwn, terms_version: s.termsVersion || null, terms_text: s.termsText || null, signed_at: s.signedAt || null
    };
  }
  function cardRowFromSub(c, i){
    return { position: i+1, category: c.category, name: c.name, year: c.year || null, set_name: c.set || null, card_number: c.number || null,
      variant: c.variant || null, declared_value: +c.value || 0, clean: !!c.clean, eval: !!c.eval, repair: !!c.repair, market_eval: !!c.market_eval, crack_out: !!c.crackOut, gem: !!c.gem, gem_fee: +c.gemFee || 0, mag_case: !!c.mag,
      grade: c.slabGrade || null, cert_number: c.cert || null,
      repair_note: c.repair ? [(({ base: "Base repair", major: "Major repair", unsure: "Repair, needs a look" })[c.repairType] || c.repairType || "Repair") + (c.repairPrice ? ` (est. $${(+c.repairPrice).toFixed(2)} with PBG ${c.repairOff || 10}% off the $${(+c.repairList).toFixed(2)} total${c.repairSurcharge ? `, incl. $${(+c.repairSurcharge).toFixed(2)} value surcharge` : ""})` : c.repairCustom ? " (custom quote: card value over the surcharge table)" : ""), c.repairNote].filter(Boolean).join(": ") : null,
      repair_estimate: c.repair && c.repairPrice != null && c.repairPrice !== "" ? round(c.repairPrice) : null };
  }
  const round = n => Math.round((+n || 0) * 100) / 100;

  /* =================== LIVE (Supabase) =================== */
  let sb = null, staff = null, stagesCache = null;
  function loadLib(){
    if(window.supabase) return Promise.resolve();
    return new Promise((res, rej) => { const s = document.createElement("script"); s.src = SB_LIB; s.onload = res;
      s.onerror = () => rej(new Error("Couldn't load the Supabase library. Check the internet connection and reload.")); document.head.appendChild(s); });
  }
  const live = {
    async init(){ await loadLib(); sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true, storageKey: "pbg-auth" } }); },
    async currentStaff(){
      const { data: { session } } = await sb.auth.getSession(); if(!session) return null;
      if(staff && staff.user_id === session.user.id) return staff;
      const { data, error } = await sb.from("staff").select("user_id,name,role,active").eq("user_id", session.user.id).maybeSingle();
      if(error) throw error; staff = data && data.active !== false ? { ...data, email: session.user.email } : null; return staff;
    },
    async signIn(email, password){
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if(error) throw new Error(error.message === "Invalid login credentials" ? "That email and password don't match a PBG staff account." : error.message);
      staff = null; const s = await live.currentStaff();
      if(!s){ await sb.auth.signOut(); throw new Error("This account isn't set up as PBG staff yet. Add it to the staff table in Supabase."); }
      return s;
    },
    async signOut(){ staff = null; await sb.auth.signOut(); },
    async staffAuth(action, body = {}, withSession = false){
      const headers = { apikey: cfg.supabaseAnonKey, "Content-Type": "application/json" };
      if(withSession){ const { data: { session } } = await sb.auth.getSession(); if(!session) throw new Error("Sign in again."); headers.Authorization = "Bearer " + session.access_token; }
      else if(/^eyJ/.test(cfg.supabaseAnonKey)) headers.Authorization = "Bearer " + cfg.supabaseAnonKey;   // new sb_publishable_ keys go in apikey only
      let r;
      try{ r = await fetch(cfg.supabaseUrl.replace(/\/$/, "") + "/functions/v1/staff-auth", { method: "POST", headers, body: JSON.stringify({ action, ...body }) }); }
      catch(e){ throw new Error("Can't reach the PBG sign-in service. Check the internet connection."); }
      const out = await r.json().catch(() => ({}));
      if(!r.ok) throw new Error(out.error || "Sign-in service error (" + r.status + ")");
      return out;
    },
    async pinSession(tokenHash){
      const { error } = await sb.auth.verifyOtp({ type: "magiclink", token_hash: tokenHash });
      if(error) throw new Error("Sign-in failed: " + error.message);
      staff = null; const s = await live.currentStaff();
      if(!s || !s.role){ await sb.auth.signOut(); throw new Error("This PIN's account is turned off. Ask the owner."); }
      return s;
    },
    async signInWithPin(pin){ const { token_hash } = await live.staffAuth("login", { pin }); return live.pinSession(token_hash); },
    async needsSetup(){ return !!(await live.staffAuth("status")).needsSetup; },
    async setupOwner(name, pin){ const { token_hash } = await live.staffAuth("setup", { name, pin }); return live.pinSession(token_hash); },
    async team(){ return (await live.staffAuth("team", {}, true)).team; },
    async teamAdd(name, role, pin){ return live.staffAuth("add", { name, role, pin }, true); },
    async teamPin(user_id, pin){ return live.staffAuth("pin", { user_id, pin }, true); },
    async teamUpdate(user_id, patch){ return live.staffAuth("update", { user_id, ...patch }, true); },
    async teamRemove(user_id){ return live.staffAuth("remove", { user_id }, true); },
    async stages(){
      if(stagesCache) return stagesCache;
      const { data, error } = await sb.from("grader_stages").select("grader,position,code,label,customer_text,notify_customer").order("grader").order("position");
      if(error) throw error; stagesCache = data.length ? data : DEFAULT_STAGES; return stagesCache;
    },
    async submitOrder(s){
      const token = s.publicToken, up = async (bucket, path, dataUrl) => {
        const { error } = await sb.storage.from(bucket).upload(path, dataUrlToBlob(dataUrl), { upsert: true, contentType: dataUrl.slice(5, dataUrl.indexOf(";")) });
        if(error) throw new Error("Photo upload failed: " + error.message); return path;
      };
      const cards = [];
      for(let i = 0; i < s.cards.length; i++){
        const c = s.cards[i], row = cardRowFromSub(c, i);
        if(c.front) row.front_path = await up("card-photos", `${token}/${s.ticket}-${i+1}-front.jpg`, c.front);
        if(c.back)  row.back_path  = await up("card-photos", `${token}/${s.ticket}-${i+1}-back.jpg`, c.back);
        cards.push(row);
      }
      const order = orderRowFromSub(s);
      if(s.signature) order.signature_path = await up("signatures", `${s.ticket}.png`, s.signature);
      let { data: existing } = await sb.from("orders").select("id").eq("ticket", s.ticket).maybeSingle();
      let id = existing && existing.id;
      if(!id){
        let row = order, data, error;
        for(let attempt = 0; attempt < 6 && !data; attempt++){
          ({ data, error } = await sb.from("orders").insert(row).select("id").single());
          if(!error) break;
          const msg = error.message || "";
          // Column not added yet: save the ticket without the repair dollars inside the total.
          // The migration adds them once, when it fills repair_included.
          if(/repair_included/.test(msg) && Object.prototype.hasOwnProperty.call(row, "repair_included")){
            const less = round(row.repair_included);
            const { repair_included, ...rest } = row;
            rest.subtotal = round((+rest.subtotal || 0) - less);
            rest.total = round((+rest.total || 0) - less);
            row = rest;
            continue;
          }
          if(/terms_version|terms_text|signed_at|ownership_ack/.test(msg)){
            const { terms_version, terms_text, signed_at, ownership_ack, ...rest } = row;
            row = rest;
            continue;
          }
          if(/intake_path|market_eval_count|market_eval_fees|dropoff_collected/.test(msg)){
            const { intake_path, market_eval_count, market_eval_fees, dropoff_collected, ...rest } = row;
            row = rest;
            continue;
          }
          break;
        }
        if(error) throw new Error("Saving the order failed: " + error.message); id = data.id;
      }
      let cardRows = cards.map(c => ({ ...c, order_id: id }));
      let { error: ce } = await sb.from("cards").upsert(cardRows, { onConflict: "order_id,position" });
      if(ce && /repair_estimate/.test(ce.message || "")){
        cardRows = cardRows.map(({ repair_estimate, ...c }) => c);
        ({ error: ce } = await sb.from("cards").upsert(cardRows, { onConflict: "order_id,position" }));
      }
      if(ce && /market_eval|crack_out/.test(ce.message || "")){
        cardRows = cardRows.map(({ market_eval, crack_out, ...c }) => c);
        ({ error: ce } = await sb.from("cards").upsert(cardRows, { onConflict: "order_id,position" }));
      }
      if(ce) throw new Error("Saving the cards failed: " + ce.message);
      return { id };
    },
    async listOrders(){
      let { data, error } = await sb.from("orders")
        .select("id,ticket,public_token,customer_first,customer_last,phone,email,grader,tier,has_prep,current_stage,created_at,updated_at,total,payment_when,grader_order_no,ready_at,final_notice_at,pickup_deadline,abandoned_at,auction_house,auction_mode,rr_code,intake_path,cards(clean,eval,repair,market_eval)")
        .order("created_at", { ascending: false }).limit(1000);
      if(error && /intake_path|market_eval/.test(error.message || "")){
        ({ data, error } = await sb.from("orders")
          .select("id,ticket,public_token,customer_first,customer_last,phone,email,grader,tier,has_prep,current_stage,created_at,updated_at,total,payment_when,grader_order_no,ready_at,final_notice_at,pickup_deadline,abandoned_at,auction_house,auction_mode,rr_code,cards(clean,eval,repair)")
          .order("created_at", { ascending: false }).limit(1000));
      }
      if(error) throw error;
      return data.map(o => {
        const cards = Array.isArray(o.cards) ? o.cards : [];
        const repair_only = isRepairOnly({ ...o, cards });
        const evaluate_choose = isEvaluateChoose({ ...o, cards });
        const { cards: _cards, ...rest } = o;
        return { ...rest, card_count: cards.length, repair_only, evaluate_choose, intake_path: o.intake_path || intakePathOf({ ...o, cards }) };
      });
    },
    async auctionOrders(){
      const { data, error } = await sb.from("orders")
        .select("id,ticket,customer_first,customer_last,phone,grader,tier,current_stage,created_at,updated_at,auction_house,auction_mode,payout_method,payout_details,auction_paid_at,has_prep,cards(name,year,set_name,grade,cert_number,declared_value,hammer_price,auction_lot_url)")
        .not("auction_house", "is", null).order("created_at", { ascending: false }).limit(1000);
      if(error) throw new Error(error.message); return data;
    },
    async getOrder(id){
      const { data, error } = await sb.from("orders").select("*, cards(*), stage_events(*)").eq("id", id).single();
      if(error) throw error;
      data.cards.sort((a,b) => a.position - b.position); data.stage_events.sort((a,b) => a.created_at.localeCompare(b.created_at));
      if(data.signature_path){ const r = await sb.storage.from("signatures").createSignedUrl(data.signature_path, 3600); data.signature_url = r.data && r.data.signedUrl; }
      return data;
    },
    async setStage(orderId, code, note, visible, email){
      const { error } = await sb.rpc("set_order_stage", { p_order: orderId, p_stage: code, p_note: note || null, p_visible: visible !== false, p_email: email === undefined ? null : !!email });
      if(error) throw new Error(error.message);
    },
    // Owner only. Removes the order's photos and signature, then the order (cards, history and email log go with it).
    async deleteOrder(id, reason){
      const { data: o, error: e1 } = await sb.from("orders").select("signature_path, cards(front_path, back_path)").eq("id", id).single();
      if(e1) throw new Error(e1.message);
      const photos = (o.cards || []).flatMap(c => [c.front_path, c.back_path]).filter(p => p && !p.startsWith("data:"));
      const { error } = await sb.rpc("delete_order", { p_order: id, p_reason: reason || null });
      if(error) throw new Error(/function .*delete_order|schema cache/i.test(error.message) ? "Deleting needs a database update. Run supabase/update-2026-11-16-delete-order.sql in Supabase." : error.message);
      if(photos.length) await sb.storage.from("card-photos").remove(photos).catch(() => {});
      if(o.signature_path) await sb.storage.from("signatures").remove([o.signature_path]).catch(() => {});
    },
    async updateOrder(id, patch){ const { error } = await sb.from("orders").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id); if(error) throw new Error(error.message); },
    async assignGrader(id, grader, tier, gradeEach){
      const st = await live.currentStaff();
      if(!st || !["owner","staff"].includes(st.role)) throw new Error("Only PBG staff can assign a grading company.");
      const order = await live.getOrder(id);
      const pricing = await live.getPricing();
      const patch = assignGraderPatch(order, grader, tier, pricing && pricing.rules, pricing && pricing.graders, gradeEach);
      await live.updateOrder(id, patch);
      return patch;
    },
    async markEvaluateReady(id){
      const st = await live.currentStaff();
      if(!st || !["owner","staff"].includes(st.role)) throw new Error("Only PBG staff can mark an Evaluate & Choose ticket ready for pickup.");
      const order = await live.getOrder(id);
      if(!isEvaluateChoose(order)) throw new Error("Only an Evaluate & Choose ticket can use this pickup path.");
      if(order.grader && order.grader !== "None") throw new Error("A grading company is already assigned. Ship that ticket, or clear the assignment first.");
      await live.setStage(id, "ready", "Not worth grading. Ready for pickup. No grading fee. The $37 Evaluate & Choose fee is not refunded.", true);
    },
    async updateCard(id, patch){ const { error } = await sb.from("cards").update(patch).eq("id", id); if(error) throw new Error(error.message); },
    async getStatus(token){
      if(!/^[0-9a-f-]{36}$/i.test(token)) return null;
      const { data, error } = await sb.rpc("get_order_status", { p_token: token }); if(error) throw error; return data;
    },
    photoUrl(path){ if(!path) return null; if(path.startsWith("data:")) return path; return sb.storage.from("card-photos").getPublicUrl(path).data.publicUrl; },
    async payouts(from, to){ const { data, error } = await sb.rpc("payout_report", { p_from: from, p_to: to }); if(error) throw new Error(error.message); return data; },
    // Payments from PBG to Restored Rarity (owner and partner)
    async rrPayments(from, to){
      let q = sb.from("rr_payments").select("*").order("paid_on", { ascending: false }).order("created_at", { ascending: false });
      if(from) q = q.gte("paid_on", from); if(to) q = q.lte("paid_on", to);
      const { data, error } = await q;
      if(error) throw new Error(/rr_payments/.test(error.message) && /exist|schema cache/.test(error.message) ? "The payment log needs a database update. Run supabase/update-2026-11-16-rr-payments.sql in Supabase." : error.message);
      return data;
    },
    async addRrPayment(p){ const st = await this.currentStaff().catch(() => null);
      const { error } = await sb.from("rr_payments").insert({ paid_on: p.paid_on, amount: +p.amount, method: p.method || null, reference: p.reference || null, note: p.note || null, created_by: st && st.name || null });
      if(error) throw new Error(error.message); },
    async deleteRrPayment(id){ const { error } = await sb.from("rr_payments").delete().eq("id", id); if(error) throw new Error(error.message); },
    // Repair money PBG collected for Scott. The total is calculated in the database
    // and is not added into the services share. Writes go through RPCs that check his code.
    repairDbError(error){
      const m = error && error.message || "";
      if(/repair_payout/i.test(m) && /schema cache|does not exist|could not find/i.test(m))
        return "Repair payouts need a database update. Run supabase/update-2026-11-19-repair-payouts.sql in Supabase, then set Scott's code (HANDOFF.md).";
      return m;
    },
    async repairPayoutSummary(){
      const { data, error } = await sb.rpc("repair_payout_summary");
      if(error) throw new Error(this.repairDbError(error));
      return data || { repairs_due: 0, payouts_recorded: 0, still_owed: 0 };
    },
    async repairPayouts(){
      const { data, error } = await sb.from("repair_payouts").select("id,paid_on,amount,note,created_by,created_at,updated_at,updated_by").order("paid_on", { ascending: false }).order("created_at", { ascending: false });
      if(error) throw new Error(this.repairDbError(error));
      return data;
    },
    async checkRepairPayoutCode(code){
      const { error } = await sb.rpc("repair_payout_unlock", { p_code: code });
      if(error) throw new Error(this.repairDbError(error));
    },
    async addRepairPayout(code, p){
      const { error } = await sb.rpc("repair_payout_add", { p_code: code, p_amount: +p.amount, p_paid_on: p.paid_on, p_note: p.note || null });
      if(error) throw new Error(this.repairDbError(error));
    },
    async updateRepairPayout(code, p){
      const { error } = await sb.rpc("repair_payout_update", { p_code: code, p_id: p.id, p_amount: +p.amount, p_paid_on: p.paid_on, p_note: p.note || null });
      if(error) throw new Error(this.repairDbError(error));
    },
    async deleteRepairPayout(code, id){
      const { error } = await sb.rpc("repair_payout_delete", { p_code: code, p_id: id });
      if(error) throw new Error(this.repairDbError(error));
    },
    async getSite(){
      const { data, error } = await sb.from("site_content").select("key,value,updated_at,updated_by");
      if(error) throw new Error(error.message);
      return Object.fromEntries(data.map(r => [r.key, { value: r.value, updated_at: r.updated_at, updated_by: r.updated_by }]));
    },
    async saveSite(key, value){
      const { error } = await sb.from("site_content").upsert({ key, value }, { onConflict: "key" });
      if(error) throw new Error(error.message);
    },
    async uploadSiteImage(dataUrl){
      const path = `${new Date().toISOString().slice(0,10)}/${uuid()}.jpg`;
      const { error } = await sb.storage.from("site-media").upload(path, dataUrlToBlob(dataUrl), { contentType: "image/jpeg", upsert: false });
      if(error) throw new Error("Photo upload failed: " + error.message);
      return sb.storage.from("site-media").getPublicUrl(path).data.publicUrl;
    },
    async linkRestoredRarity(ticket, code){ const { error } = await sb.from("orders").update({ rr_code: code }).eq("ticket", ticket); if(error) throw new Error(error.message); },
    async getPricing(){ const { data, error } = await sb.from("pricing").select("rules,graders,updated_at,updated_by").eq("id", 1).maybeSingle(); if(error) throw new Error(error.message); return data; },
    async savePricing(rules, graders){
      const who = staff ? staff.name : null;
      const { error } = await sb.from("pricing").update({ rules, graders, updated_at: new Date().toISOString(), updated_by: who }).eq("id", 1);
      if(error) throw new Error(error.message);
    }
  };

  /* =================== DEMO (sample data in this browser) =================== */
  const DKEY = "pbg.demo.v20";
  // Demo only. The live code is a hash in Supabase, set by Scott. This string does nothing once Supabase is connected.
  const DEMO_REPAIR_CODE = "demo-repairs";
  const ph = (bg, fg, label) => "data:image/svg+xml;utf8," + encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 250 350"><rect width="250" height="350" rx="14" fill="${fg}"/><rect x="12" y="12" width="226" height="326" rx="8" fill="${bg}"/><circle cx="125" cy="150" r="60" fill="${fg}" opacity=".85"/><rect x="28" y="262" width="194" height="44" rx="6" fill="#fff"/><text x="125" y="291" font-family="Arial" font-weight="700" font-size="18" text-anchor="middle" fill="#111">${label}</text></svg>`);
  function seed(){
    const now = Date.now(), d = n => new Date(now - n*86400000).toISOString();
    const mk = (o, cards, events) => ({ id: uuid(), public_token: uuid(), updated_at: events[events.length-1][1], grader_order_no: null, outbound_tracking: null, return_tracking: null, internal_notes: null, email: null, customer_notes: null, signature_path: null, payment_method: "Card", if_low_grade: "call", ...o,
      cards: cards.map((c,i) => ({ id: uuid(), position: i+1, clean: false, eval: false, repair: false, eval_result: null, repair_quote: null, grade: null, cert_number: null, card_status: null, year: null, set_name: null, card_number: null, variant: null, repair_note: null, back_path: null, ...c })),
      stage_events: events.map(([stage, at, note]) => ({ id: uuid(), stage, created_at: at, note: note || null, visible_to_customer: true, created_by_name: "Demo Staff" })),
      ready_at: (events.find(e => e[0] === "ready") || [])[1] || null,
      current_stage: events[events.length-1][0] });
    return [
      mk({ ticket: "PBG-261021-K7Q", customer_first: "Marcus", customer_last: "Lee", phone: "832-555-0142", contact_pref: "Text", grader: "PSA", tier: "Value", grade_each: 25, has_prep: true, total: 105, payment_when: "dropoff", created_at: d(19), grader_order_no: "PSA 24418873", received_by: "Jordan", rr_code: "RR-3101", repair_paid: 54, repair_paid_at: d(10), repair_paid_method: "Card" },
        [{ category: "Pokémon", name: "Charizard ex", year: "2023", set_name: "Obsidian Flames", card_number: "223", declared_value: 350, clean: true, eval: true, repair: true, repair_quote: 75, repair_estimate: 54, repair_note: "Base repair (est. $54.00 with PBG 10% off)", eval_result: "Strong 10 candidate. Centering 55/45.", front_path: ph("#E25822","#F3D27A","Charizard ex") },
         { category: "Pokémon", name: "Umbreon VMAX", year: "2021", set_name: "Evolving Skies", card_number: "215", declared_value: 450, clean: true, eval: true, eval_result: "9 likely. Light whitening on back corner.", front_path: ph("#1F2A44","#F3D27A","Umbreon VMAX") },
         { category: "Pokémon", name: "Pikachu VMAX", year: "2020", set_name: "Vivid Voltage", card_number: "188", declared_value: 120, front_path: ph("#F7D02C","#C21F32","Pikachu VMAX") }],
        [["checked_in", d(19)], ["at_partner", d(18)], ["prep_done", d(15), "All three cleaned. Evaluations attached to each card."], ["shipped_to_grader", d(14)], ["psa_arrived", d(11)], ["psa_order_prep", d(9)], ["psa_research_id", d(6)], ["psa_grading", d(2)]]),
      mk({ ticket: "PBG-261002-M3D", customer_first: "Alyssa", customer_last: "Grant", phone: "281-555-0199", contact_pref: "Call", grader: "CGC", tier: "Standard", grade_each: 30, has_prep: false, total: 60, payment_when: "pickup", created_at: d(38), received_by: "Jordan", return_tracking: "1Z999AA10123456784" },
        [{ category: "Sports", name: "Shohei Ohtani", year: "2018", set_name: "Topps Chrome", card_number: "150", variant: "Rookie", declared_value: 400, grade: "CGC 9.5", cert_number: "4183920011", front_path: ph("#0B3D91","#E31B23","Ohtani RC") },
         { category: "Sports", name: "Victor Wembanyama", year: "2023", set_name: "Prizm", card_number: "136", variant: "Silver", declared_value: 8500, grade: "CGC 10 Pristine", cert_number: "4183920012", front_path: ph("#111","#C0C0C0","Wembanyama") }],
        [["checked_in", d(38)], ["shipped_to_grader", d(36)], ["cgc_arrived", d(33)], ["cgc_received", d(31)], ["cgc_scheduled", d(27)], ["cgc_grading", d(20)], ["cgc_qc", d(12)], ["cgc_shipped", d(5)], ["ready", d(2), "Grades are in. Come by any day 11 to 7."]]),
      mk({ ticket: "PBG-261106-R2T", customer_first: "Devon", customer_last: "Price", phone: "713-555-0110", contact_pref: "Text", grader: "BGS", tier: "Express", grade_each: 30, has_prep: true, total: 50, payment_when: "dropoff", created_at: d(3), received_by: "Alex", rr_code: "RR-3103" },
        [{ category: "Sports", name: "C.J. Stroud", year: "2023", set_name: "Donruss Optic", card_number: "201", variant: "Rated Rookie", declared_value: 200, clean: true, eval: true, front_path: ph("#03202F","#A71930","Stroud RR") }],
        [["checked_in", d(3)], ["at_partner", d(2)]]),
      mk({ ticket: "PBG-261109-W8P", customer_first: "Sam", customer_last: "Ortiz", phone: "832-555-0177", contact_pref: "Text", grader: "TAG", tier: "Standard", grade_each: 25, has_prep: false, total: 75, payment_when: "dropoff", created_at: d(0.1), received_by: "Jordan" },
        [{ category: "Sports", name: "Ken Griffey Jr.", year: "1989", set_name: "Upper Deck", card_number: "1", variant: "Rookie", declared_value: 150, front_path: ph("#1D3557","#F1FAEE","Griffey Jr.") },
         { category: "Sports", name: "Derek Jeter", year: "1993", set_name: "SP", card_number: "279", variant: "Foil Rookie", declared_value: 300, front_path: ph("#0C2340","#C4CED4","Jeter SP") },
         { category: "Sports", name: "Hakeem Olajuwon", year: "1986", set_name: "Fleer", card_number: "82", declared_value: 200, front_path: ph("#CE1141","#FDB927","Olajuwon") }],
        [["checked_in", d(0.1)]]),
      mk({ ticket: "PBG-261028-H5N", customer_first: "Priya", customer_last: "Shah", phone: "346-555-0123", contact_pref: "Email", email: "priya@example.com", grader: "None", tier: null, grade_each: 0, has_prep: true, total: 30, payment_when: "dropoff", created_at: d(12), received_by: "Alex", rr_code: "RR-3102", repair_paid: 120, repair_paid_at: d(4), repair_paid_method: "Cash" },
        [{ category: "Pokémon", name: "Lugia", year: "2000", set_name: "Neo Genesis", card_number: "9", variant: "Holo", declared_value: 500, eval: true, repair: true, repair_estimate: 120, repair_note: "Major repair (est. $120.00 with PBG 10% off)", eval_result: "Solid 7. Edge wear top left. Not worth PSA Regular.", front_path: ph("#5B7DB1","#E8E8E8","Lugia Holo") },
         { category: "Pokémon", name: "Typhlosion", year: "2000", set_name: "Neo Genesis", card_number: "17", variant: "Holo", declared_value: 120, eval: true, eval_result: "8 possible after cleaning.", front_path: ph("#D35400","#2C3E50","Typhlosion") }],
        [["checked_in", d(12)], ["at_partner", d(11)], ["prep_done", d(6), "Evaluations done. See notes on each card."]]),
      mk({ ticket: "PBG-260712-Z4C", customer_first: "Tyler", customer_last: "Nguyen", phone: "936-555-0188", contact_pref: "Text", email: "tyler@example.com", mailing_address: "1418 Example Ln, Spring, TX 77386", pickup_policy_ack: true, grader: "PSA", tier: "Value", grade_each: 25, has_prep: false, total: 75, payment_when: "pickup", created_at: d(120), received_by: "Jordan", grader_order_no: "PSA 23991020" },
        [{ category: "Sports", name: "Victor Wembanyama", year: "2023", set_name: "Prizm", card_number: "136", variant: "Base", declared_value: 60, grade: "PSA 9", front_path: ph("#1B1B1B","#C0C0C0","Wemby Prizm") },
         { category: "Sports", name: "C.J. Stroud", year: "2023", set_name: "Donruss Optic", card_number: "203", variant: "Rated Rookie", declared_value: 40, grade: "PSA 10", front_path: ph("#03202F","#A71930","Stroud RR") }],
        [["checked_in", d(120)], ["shipped_to_grader", d(118)], ["psa_arrived", d(110)], ["psa_grading", d(90)], ["psa_shipped", d(70)], ["ready", d(64), "Grades are in. Come by any day 11 to 7."]]),
      mk({ ticket: "PBG-261015-A9G", customer_first: "Kayla", customer_last: "Brooks", phone: "281-555-0161", contact_pref: "Text", email: "kayla@example.com", grader: "None", tier: null, grade_each: 0, has_prep: false, total: 0, payment_when: "dropoff", payment_method: "None due", created_at: d(25), received_by: "Jordan",
          auction_house: "Goldin", auction_mode: "standalone", payout_method: "PayPal", payout_details: "kayla@example.com" },
        [{ category: "Sports", name: "Patrick Mahomes", year: "2017", set_name: "Prizm", card_number: "269", variant: "Rookie", declared_value: 2400, grade: "PSA 10", cert_number: "71234567", hammer_price: 2650, front_path: ph("#E31837","#FFB612","Mahomes RC") },
         { category: "Pokémon", name: "Umbreon VMAX", year: "2021", set_name: "Evolving Skies", card_number: "215", variant: "Alt Art", declared_value: 1500, grade: "CGC 9.5", cert_number: "4210098765", hammer_price: 1320, front_path: ph("#1B1B3A","#F2D16B","Umbreon VMAX") }],
        [["checked_in", d(25)], ["auction_sent", d(23)], ["auction_received", d(18)], ["auction_live", d(9)], ["auction_sold", d(2), "Both cards sold. Goldin pays out in about two weeks, then we pay you."]]),
      mk({ ticket: "PBG-261101-F2X", customer_first: "Chris", customer_last: "Vega", phone: "713-555-0133", contact_pref: "Text", grader: "PSA", tier: "Value", grade_each: 25, has_prep: true, total: 54, payment_when: "dropoff", created_at: d(8), received_by: "Alex",
          auction_house: "Fanatics Collect", auction_mode: "after_grading", payout_method: "Wire transfer", payout_details: "Chris Vega" },
        [{ category: "Pokémon", name: "Charizard ex", year: "2023", set_name: "Obsidian Flames", card_number: "223", variant: "Special Illustration Rare", declared_value: 300, clean: true, front_path: ph("#B3121A","#F5C518","Charizard ex") }],
        [["checked_in", d(8)], ["at_partner", d(7)], ["prep_done", d(4)], ["shipped_to_grader", d(3)]]),
      mk({ ticket: "PBG-261210-E4C", customer_first: "Nina", customer_last: "Patel", phone: "832-555-0166", contact_pref: "Text", email: "nina@example.com", grader: "None", tier: null, grade_each: 0, has_prep: true, intake_path: "evaluate", total: 74, payment_when: "dropoff", created_at: d(1), received_by: "Jordan", rr_code: "RR-3104" },
        [{ category: "Pokémon", name: "Umbreon VMAX", year: "2021", set_name: "Evolving Skies", card_number: "215", variant: "Alt Art", declared_value: 900, eval: true, market_eval: true, eval_result: "Recommend CGC Standard after the market check.", front_path: ph("#1F2A44","#F3D27A","Umbreon VMAX") },
         { category: "Sports", name: "Shohei Ohtani", year: "2018", set_name: "Topps Chrome", card_number: "150", variant: "Rookie", declared_value: 400, eval: true, market_eval: true, front_path: ph("#0B3D91","#E31B23","Ohtani RC") }],
        [["checked_in", d(1)], ["at_partner", d(0.6)]]),
      mk({ ticket: "PBG-261211-R8M", customer_first: "Elena", customer_last: "Ruiz", phone: "281-555-0144", contact_pref: "Call", email: "elena@example.com", grader: "None", tier: null, grade_each: 0, has_prep: false, intake_path: "repair", total: 63, payment_when: "dropoff", created_at: d(2), received_by: "Alex", rr_code: "RR-3105", repair_included: 63 },
        [{ category: "Pokémon", name: "Lugia", year: "2000", set_name: "Neo Genesis", card_number: "9", declared_value: 100, repair: true, repair_estimate: 31.5, repair_note: "Base repair (est. $31.50 with PBG 10% off)", front_path: ph("#5B7DB1","#E8E8E8","Lugia") },
         { category: "Pokémon", name: "Typhlosion", year: "2000", set_name: "Neo Genesis", card_number: "17", declared_value: 200, repair: true, repair_estimate: 31.5, repair_note: "Base repair (est. $31.50 with PBG 10% off)", front_path: ph("#D35400","#2C3E50","Typhlosion") }],
        [["checked_in", d(2)], ["rr_received", d(1.6)], ["rr_in_progress", d(1.1)], ["rr_complete", d(0.4), "Both cards are restored."]]),
      mk({ ticket: "PBG-261212-G3R", customer_first: "Owen", customer_last: "Brooks", phone: "832-555-0188", contact_pref: "Text", email: "owen@example.com", grader: "PSA", tier: "Value", grade_each: 25, has_prep: false, intake_path: "repair_grade", total: 91.49, payment_when: "dropoff", created_at: d(3), received_by: "Jordan", rr_code: "RR-3106", repair_included: 31.5 },
        [{ category: "Pokémon", name: "Blastoise", year: "1999", set_name: "Base Set", card_number: "2", declared_value: 180, repair: true, repair_estimate: 31.5, repair_note: "Base repair (est. $31.50 with PBG 10% off)", front_path: ph("#4A90A4","#F3D27A","Blastoise") }],
        [["checked_in", d(3)], ["rr_received", d(2.5)], ["rr_in_progress", d(1.8)]])
    ];
  }
  // demo orders: price them with the current rules (fee + $20 split PBG $12 / RR $8; full eval $17, PBG $2; prep $7, PBG $2)
  const DEMO_FEES = { PSA: { Value: 39.99, Standard: 59.99, Priority: 79.99 }, CGC: { Economy: 20, Standard: 55 }, BGS: { Express: 79.95 }, TAG: { Base: 39.95, Standard: 59.95 } };
  function priceDemo(o){
    const fee = (DEMO_FEES[o.grader] || {})[o.tier] || 0, g = o.grader === "None" ? 0 : o.cards.length;
    const ev = o.cards.filter(c => c.eval).length, pr = o.cards.filter(c => c.clean).length, mv = o.cards.filter(c => c.market_eval).length, r2 = n => Math.round(n * 100) / 100;
    // Gem is not priced from the raw declared value. Staff enter graded_value later.
    o.cards.forEach(c => { c.gem_fee = 0; c.gem = false; c.graded_value = null; });
    const repairs = orderRepairAmount(o.cards).amt;
    const split = evaluateChooseSplit();
    Object.assign(o, { grader_fee_each: fee, grade_each: g ? r2(fee + 20) : 0, graded_count: g, eval_count: ev, prep_count: pr, gem_count: 0, gem_fees: 0, grader_fees: r2(fee * g),
      market_eval_count: mv, market_eval_fees: r2(mv * split.marketEvalPrice),
      intake_path: o.intake_path || intakePathOf(o),
      pbg_share: r2(g * 12 + ev * 2 + pr * 2 + mv * split.pbgPerMarketEval), rr_share: r2(g * 8 + ev * 15 + pr * 5 + mv * (split.marketEvalPrice - split.pbgPerMarketEval)),
      repair_included: repairs, total: r2((g ? (fee + 20) * g : 0) + ev * 17 + mv * split.marketEvalPrice + pr * 7 + repairs), tax: 0,
      dropoff_collected: o.payment_when === "pickup" ? 0 : r2((g ? (fee + 20) * g : 0) + ev * 17 + mv * split.marketEvalPrice + pr * 7 + repairs) });
    return o;
  }
  function dload(){ try{ const v = JSON.parse(localStorage.getItem(DKEY)); if(v) return v; }catch(e){}
    const orders = seed().map(priceDemo);
    const marcus = orders.find(o => o.ticket === "PBG-261021-K7Q");
    const s = { orders, repairPayouts: marcus ? [{ id: "demo-rp-1", paid_on: String(marcus.repair_paid_at).slice(0, 10), amount: 54, note: "Zelle, first repair batch", created_by: "Scott", created_at: marcus.repair_paid_at }] : [], staff: null, pricing: { rules: { markup: 20, evalPrice: 17, marketEvalPrice: 20, prepPrice: 7,
      magPrice: 15,
      split: { pbgPerGrade: 12, rrPerGrade: 8, pbgPerEval: 2, pbgPerPrep: 2, pbgPerMarketEval: 10, pbgGemPct: 70, pbgMagPct: 100 }, pricesChecked: "Nov 9, 2026" }, graders: null, updated_at: null, updated_by: null } };
    dsave(s); return s; }
  function dsave(s){ try{ localStorage.setItem(DKEY, JSON.stringify(s)); }catch(e){ demoMem = s; } }
  let demoMem = null; const dget = () => demoMem || dload();
  const clone = o => JSON.parse(JSON.stringify(o));
  const SITE_KEY = "pbg.site.v1";
  function siteDemo(){ try{ return JSON.parse(localStorage.getItem(SITE_KEY)) || {}; }catch(e){ return {}; } }
  const demo = {
    async init(){},
    async currentStaff(){ return dget().staff; },
    async signIn(email, password){
      if(!email || !password) throw new Error("Enter an email and password.");
      const st = dget(); const role = /restored/i.test(email) ? "partner" : /^web|website/i.test(email) ? "web" : "owner";
      st.staff = { user_id: "demo", name: { partner: "Restored Rarity", web: "Website Editor", owner: "Demo Staff" }[role], role, email };
      dsave(st); return st.staff;
    },
    async signOut(){ const st = dget(); st.staff = null; dsave(st); },
    demoTeam(){ const st = dget(); if(!st.team){ st.team = [
        { user_id: "d-owner", name: "Jeff", role: "owner", pin: "482913", active: true, created_at: new Date().toISOString() },
        { user_id: "d-staff", name: "Jordan", role: "staff", pin: "517204", active: true, created_at: new Date().toISOString() },
        { user_id: "d-ipad", name: "Shop iPad", role: "staff", pin: "904372", active: true, created_at: new Date().toISOString() },
        { user_id: "d-rr", name: "Restored Rarity", role: "partner", pin: "260815", active: true, created_at: new Date().toISOString() },
        { user_id: "d-web", name: "PBG Website", role: "web", pin: "739461", active: true, created_at: new Date().toISOString() } ]; dsave(st); }
      return st; },
    async signInWithPin(pin){
      const st = demo.demoTeam(), m = st.team.find(t => t.active && t.pin === pin);
      if(!m) throw new Error("That PIN doesn't match anyone at PBG.");
      st.staff = { user_id: m.user_id, name: m.name, role: m.role, email: "" }; dsave(st); return st.staff;
    },
    async needsSetup(){ return false; },
    async setupOwner(){ throw new Error("Demo mode already has an owner (PIN 482913)."); },
    async team(){ const st = demo.demoTeam(); if(!st.staff || st.staff.role !== "owner") throw new Error("Only an owner can manage the team."); return clone(st.team.map(({ pin, ...t }) => ({ ...t, pin_set_at: t.created_at }))); },
    async teamAdd(name, role, pin){ const st = demo.demoTeam();
      if(!/^[0-9]{6}$/.test(pin)) throw new Error("PIN must be 6 digits."); if(!name.trim()) throw new Error("Enter a name.");
      if(st.team.some(t => t.pin === pin)) throw new Error("That PIN is already used by someone else. Pick another.");
      st.team.push({ user_id: uuid(), name: name.trim(), role, pin, active: true, created_at: new Date().toISOString() }); dsave(st); },
    async teamPin(id, pin){ const st = demo.demoTeam();
      if(!/^[0-9]{6}$/.test(pin)) throw new Error("PIN must be 6 digits.");
      if(st.team.some(t => t.pin === pin && t.user_id !== id)) throw new Error("That PIN is already used by someone else. Pick another.");
      st.team.find(t => t.user_id === id).pin = pin; dsave(st); },
    async teamUpdate(id, patch){ const st = demo.demoTeam(), t = st.team.find(x => x.user_id === id);
      const owners = st.team.filter(x => x.role === "owner" && x.active).length;
      if(t.role === "owner" && owners <= 1 && ((patch.role && patch.role !== "owner") || patch.active === false)) throw new Error("PBG needs at least one owner. Make someone else an owner first.");
      Object.assign(t, patch); dsave(st); },
    async teamRemove(id){ const st = demo.demoTeam(), t = st.team.find(x => x.user_id === id);
      if(st.staff && st.staff.user_id === id) throw new Error("You can't remove yourself.");
      if(t.role === "owner" && st.team.filter(x => x.role === "owner" && x.active).length <= 1) throw new Error("PBG needs at least one owner.");
      st.team = st.team.filter(x => x.user_id !== id); dsave(st); },
    async stages(){ return DEFAULT_STAGES; },
    async submitOrder(s){
      const st = dget(); if(st.orders.some(o => o.ticket === s.ticket)) return {};
      const o = { id: uuid(), ...orderRowFromSub(s), current_stage: "checked_in", updated_at: s.createdAt, grader_order_no: null, outbound_tracking: null, return_tracking: null, internal_notes: null, signature_path: null,
        cards: s.cards.map((c,i) => ({ id: uuid(), ...cardRowFromSub(c,i), front_path: c.thumb || null, back_path: null, eval_result: null, repair_quote: null, card_status: null, hammer_price: null, auction_lot_url: null })),
        stage_events: [{ id: uuid(), stage: "checked_in", note: "Cards accepted at PBG by " + s.staff, created_at: s.createdAt, visible_to_customer: true, created_by_name: (st.staff && st.staff.name) || "iPad" }] };
      st.orders.unshift(o); dsave(st); return { id: o.id };
    },
    async listOrders(){ const st = dget(); if(!st.staff) return []; return clone(st.orders.map(o => ({ ...o, card_count: o.cards.length, repair_only: isRepairOnly(o), evaluate_choose: isEvaluateChoose(o), intake_path: o.intake_path || intakePathOf(o) }))); },
    async auctionOrders(){ const st = dget(); if(!st.staff || !["owner","staff"].includes(st.staff.role)) throw new Error("Only PBG staff can see auctions"); return clone(st.orders.filter(o => o.auction_house)); },
    async getOrder(id){ const o = dget().orders.find(x => x.id === id); if(!o) throw new Error("Order not found"); return clone(o); },
    async deleteOrder(id){ const st = dget(); if(!st.staff || st.staff.role !== "owner") throw new Error("Only an owner can delete orders"); st.orders = st.orders.filter(x => x.id !== id); dsave(st); },
    async setStage(id, code, note, visible, email){
      const st = dget(), o = st.orders.find(x => x.id === id);
      if(st.staff && st.staff.role === "partner"){
        if(isRestorationTicket(o) && PREP_STAGES.includes(code)) code = code === "at_partner" ? "rr_received" : "back_at_pbg";
        if(!partnerCanSetStage(o, code)) throw new Error(isRestorationTicket(o) ? "Partners can only set restoration stages" : "Partners can only set prep stages");
      } else if(isRestorationTicket(o) && PREP_STAGES.includes(code)){
        code = code === "at_partner" ? "rr_received" : "back_at_pbg";
      }
      o.current_stage = code; o.updated_at = new Date().toISOString();
      if(code === "ready" && !o.ready_at) o.ready_at = o.updated_at;
      if(code === "auction_paid" && !o.auction_paid_at) o.auction_paid_at = o.updated_at;
      const row = DEFAULT_STAGES.find(r => r.code === code);
      o.stage_events.push({ id: uuid(), stage: code, note: note || null, created_at: o.updated_at, visible_to_customer: visible !== false,
        email_customer: visible !== false && !!o.email && (email === undefined ? (row ? row.notify_customer !== false : true) : !!email), created_by_name: (st.staff && st.staff.name) || "Staff" });
      dsave(st);
    },
    async updateOrder(id, patch){ const st = dget(), o = st.orders.find(x => x.id === id); Object.assign(o, patch, { updated_at: new Date().toISOString() }); dsave(st); },
    async assignGrader(id, grader, tier, gradeEach){
      const st = dget();
      if(!st.staff || !["owner","staff"].includes(st.staff.role)) throw new Error("Only PBG staff can assign a grading company.");
      const o = st.orders.find(x => x.id === id); if(!o) throw new Error("Order not found");
      const pricing = st.pricing || {};
      const graders = (pricing.graders && pricing.graders.length) ? pricing.graders : [
        { name: "PSA", tiers: [{ name: "Value", fee: 39.99 }, { name: "Standard", fee: 59.99 }, { name: "Priority", fee: 79.99 }] },
        { name: "CGC", tiers: [{ name: "Economy", fee: 20 }, { name: "Standard", fee: 55 }] },
        { name: "BGS", tiers: [{ name: "Express", fee: 79.95 }] },
        { name: "SGC", tiers: [{ name: "Standard", fee: 30 }] },
        { name: "TAG", tiers: [{ name: "Base", fee: 39.95 }, { name: "Standard", fee: 59.95 }] }
      ];
      const patch = assignGraderPatch(o, grader, tier, pricing.rules, graders, gradeEach);
      Object.assign(o, patch, { updated_at: new Date().toISOString() }); dsave(st); return patch;
    },
    async markEvaluateReady(id){
      const st = dget();
      if(!st.staff || !["owner","staff"].includes(st.staff.role)) throw new Error("Only PBG staff can mark an Evaluate & Choose ticket ready for pickup.");
      const o = st.orders.find(x => x.id === id); if(!o) throw new Error("Order not found");
      if(!isEvaluateChoose(o)) throw new Error("Only an Evaluate & Choose ticket can use this pickup path.");
      if(o.grader && o.grader !== "None") throw new Error("A grading company is already assigned. Ship that ticket, or clear the assignment first.");
      await demo.setStage(id, "ready", "Not worth grading. Ready for pickup. No grading fee. The $37 Evaluate & Choose fee is not refunded.", true);
    },
    async updateCard(id, patch){ const st = dget(); for(const o of st.orders){ const c = o.cards.find(x => x.id === id); if(c){ Object.assign(c, patch); dsave(st); return; } } },
    async getStatus(token){
      const o = dget().orders.find(x => x.public_token === token); if(!o) return null;
      return { ticket: o.ticket, first_name: o.customer_first, created_at: o.created_at, grader: o.grader, tier: o.tier, has_prep: o.has_prep, current_stage: o.current_stage,
        total: o.total, repair_included: o.repair_included, payment_when: o.payment_when, return_tracking: o.return_tracking, auction_house: o.auction_house || null, auction_mode: o.auction_mode || null,
        intake_path: o.intake_path || intakePathOf(o), market_eval_count: o.market_eval_count || 0, dropoff_collected: o.dropoff_collected, cards: clone(o.cards),
        events: o.stage_events.filter(e => e.visible_to_customer).map(e => ({ stage: e.stage, note: e.note, at: e.created_at })) };
    },
    photoUrl(path){ return path || null; },
    async rrPayments(from, to){ const st = dget(); return clone((st.rrPayments || []).filter(p => (!from || p.paid_on >= from) && (!to || p.paid_on <= to)).sort((a, b) => b.paid_on.localeCompare(a.paid_on))); },
    async addRrPayment(p){ const st = dget(); st.rrPayments = st.rrPayments || []; st.rrPayments.push({ id: uuid(), paid_on: p.paid_on, amount: +p.amount, method: p.method, reference: p.reference, note: p.note, created_by: st.staff && st.staff.name, created_at: new Date().toISOString() }); dsave(st); },
    async deleteRrPayment(id){ const st = dget(); if(!st.staff || st.staff.role !== "owner") throw new Error("Only an owner can delete a payment"); st.rrPayments = (st.rrPayments || []).filter(p => p.id !== id); dsave(st); },
    repairGate(code){
      const st = dget();
      if(!st.staff || !["owner","partner"].includes(st.staff.role)) throw new Error("Only an owner or Restored Rarity can change repair payouts, and only with Scott's code.");
      const now = Date.now();
      demo.repairFails = (demo.repairFails || []).filter(t => now - t < 15 * 60 * 1000);
      if(demo.repairFails.length >= 5) throw new Error("Too many wrong repair payout codes. Wait 15 minutes and try again.");
      if(code !== DEMO_REPAIR_CODE){ demo.repairFails.push(now); throw new Error("That repair payout code is not right."); }
    },
    async repairPayoutSummary(){
      const st = dget(); if(!st.staff || !["owner","partner"].includes(st.staff.role)) throw new Error("Only owners and Restored Rarity can see repair payouts");
      const repairs_due = r2((st.orders || []).reduce((a, o) => a + orderRepairAmount(o.cards).amt, 0));
      const repairs_collected = r2((st.orders || []).reduce((a, o) => a + (+o.repair_paid || 0), 0));
      const payouts_recorded = r2((st.repairPayouts || []).reduce((a, p) => a + (+p.amount || 0), 0));
      return { repairs_due, repairs_collected, payouts_recorded, still_owed: r2(repairs_due - payouts_recorded) };
    },
    async repairPayouts(){
      const st = dget(); if(!st.staff || !["owner","partner"].includes(st.staff.role)) throw new Error("Only owners and Restored Rarity can see repair payouts");
      return clone((st.repairPayouts || []).slice().sort((a, b) => b.paid_on.localeCompare(a.paid_on) || String(b.created_at).localeCompare(String(a.created_at))));
    },
    async checkRepairPayoutCode(code){ demo.repairGate(code); },
    async addRepairPayout(code, p){
      demo.repairGate(code);
      const amount = Math.round((+p.amount) * 100) / 100, paid_on = p.paid_on;
      if(!(amount > 0)) throw new Error("Enter an amount greater than zero.");
      if(!paid_on) throw new Error("Enter the date PBG paid Scott.");
      const st = dget(); st.repairPayouts = st.repairPayouts || [];
      st.repairPayouts.push({ id: uuid(), paid_on, amount, note: (p.note || "").trim() || null, created_by: st.staff && st.staff.name, created_at: new Date().toISOString() });
      dsave(st);
    },
    async updateRepairPayout(code, p){
      demo.repairGate(code);
      const st = dget(), row = (st.repairPayouts || []).find(x => x.id === p.id);
      if(!row) throw new Error("That payout was not found.");
      const amount = Math.round((+p.amount) * 100) / 100;
      if(!(amount > 0)) throw new Error("Enter an amount greater than zero.");
      if(!p.paid_on) throw new Error("Enter the date PBG paid Scott.");
      Object.assign(row, { paid_on: p.paid_on, amount, note: (p.note || "").trim() || null, updated_at: new Date().toISOString(), updated_by: st.staff && st.staff.name });
      dsave(st);
    },
    async deleteRepairPayout(code, id){
      demo.repairGate(code);
      const st = dget();
      if(!(st.repairPayouts || []).some(p => p.id === id)) throw new Error("That payout was not found.");
      st.repairPayouts = st.repairPayouts.filter(p => p.id !== id); dsave(st);
    },
    async payouts(from, to){
      const st = dget(); if(!st.staff || !["owner","partner"].includes(st.staff.role)) throw new Error("Only owners and the partner can see payouts");
      const a = new Date(from + "T00:00:00"), b = new Date(to + "T23:59:59");
      return st.orders.filter(o => { const d = new Date(o.created_at); return d >= a && d <= b; }).sort((x, y) => x.created_at.localeCompare(y.created_at))
        .map(o => ({ ticket: o.ticket, created_at: o.created_at, grader: o.grader, tier: o.tier, auction_mode: o.auction_mode || null, intake_path: o.intake_path || intakePathOf(o), current_stage: o.current_stage, graded_count: o.graded_count || 0,
          eval_count: o.eval_count || 0, prep_count: o.prep_count || 0, market_eval_count: o.market_eval_count || 0, gem_count: o.gem_count || 0, gem_fees: o.gem_fees || 0, mag_count: o.mag_count || 0, mag_fees: o.mag_fees || 0, total: o.total, tax: o.tax || 0, grader_fees: o.grader_fees || 0, pbg_share: o.pbg_share || 0, rr_share: o.rr_share || 0, repair_paid: o.repair_paid || null, repair_paid_at: o.repair_paid_at || null, repair_owed: orderRepairAmount(o.cards).amt, repair_only: isRepairOnly(o), evaluate_choose: isEvaluateChoose(o) }));
    },
    async getSite(){ return clone(siteDemo()); },
    async saveSite(key, value){
      const st = dget(); if(!st.staff || !["owner","web"].includes(st.staff.role)) throw new Error("Only the owner or a website account can edit the website");
      const all = siteDemo(); all[key] = { value, updated_at: new Date().toISOString(), updated_by: st.staff.name };
      try{ localStorage.setItem(SITE_KEY, JSON.stringify(all)); }catch(e){ throw new Error("This browser is out of space for demo photos. Use smaller photos or reset the demo."); }
    },
    async uploadSiteImage(dataUrl){ return dataUrl; },   // demo: the photo is kept inline
    async linkRestoredRarity(ticket, code){ const st = dget(), o = st.orders.find(x => x.ticket === ticket); if(o){ o.rr_code = code; dsave(st); } },
    async getPricing(){ const p = dget().pricing; return p ? clone(p) : null; },
    async savePricing(rules, graders){ const st = dget(); st.pricing = { rules, graders, updated_at: new Date().toISOString(), updated_by: (st.staff && st.staff.name) || "iPad" }; dsave(st); },
    demoTokens(){ return dget().orders.map(o => ({ ticket: o.ticket, token: o.public_token, name: o.customer_first + " " + o.customer_last, grader: o.grader, repair_only: isRepairOnly(o), evaluate_choose: isEvaluateChoose(o), auction: !!o.auction_house, intake_path: o.intake_path || intakePathOf(o) })); },
    resetDemo(){ try{ localStorage.removeItem(DKEY); }catch(e){} demoMem = null; }
  };

  const impl = LIVE ? live : demo;
  let ready = null;
  window.PBG = {
    mode: LIVE ? "live" : "demo",
    init(){ return ready || (ready = impl.init()); },
    currentStaff: (...a) => impl.currentStaff(...a),
    signIn: (...a) => impl.signIn(...a),
    signOut: (...a) => impl.signOut(...a),
    signInWithPin: (...a) => impl.signInWithPin(...a),
    needsSetup: (...a) => impl.needsSetup(...a),
    setupOwner: (...a) => impl.setupOwner(...a),
    team: (...a) => impl.team(...a),
    teamAdd: (...a) => impl.teamAdd(...a),
    teamPin: (...a) => impl.teamPin(...a),
    teamUpdate: (...a) => impl.teamUpdate(...a),
    teamRemove: (...a) => impl.teamRemove(...a),
    stages: (...a) => impl.stages(...a),
    submitOrder: (...a) => impl.submitOrder(...a),
    listOrders: (...a) => impl.listOrders(...a),
    getOrder: (...a) => impl.getOrder(...a),
    setStage: (...a) => impl.setStage(...a),
    updateOrder: (...a) => impl.updateOrder(...a),
    assignGrader: (...a) => impl.assignGrader(...a),
    markEvaluateReady: (...a) => impl.markEvaluateReady(...a),
    updateCard: (...a) => impl.updateCard(...a),
    getStatus: (...a) => impl.getStatus(...a),
    photoUrl: (...a) => impl.photoUrl(...a),
    payouts: (...a) => impl.payouts(...a),
    rrPayments: (...a) => impl.rrPayments(...a), addRrPayment: (...a) => impl.addRrPayment(...a), deleteRrPayment: (...a) => impl.deleteRrPayment(...a),
    repairPayoutSummary: (...a) => impl.repairPayoutSummary(...a), repairPayouts: (...a) => impl.repairPayouts(...a),
    checkRepairPayoutCode: (...a) => impl.checkRepairPayoutCode(...a), addRepairPayout: (...a) => impl.addRepairPayout(...a),
    updateRepairPayout: (...a) => impl.updateRepairPayout(...a), deleteRepairPayout: (...a) => impl.deleteRepairPayout(...a),
    deleteOrder: (...a) => impl.deleteOrder(...a),
    auctionOrders: (...a) => impl.auctionOrders(...a),
    getPricing: (...a) => impl.getPricing(...a),
    linkRestoredRarity: (...a) => impl.linkRestoredRarity(...a),
    savePricing: (...a) => impl.savePricing(...a),
    getSite: (...a) => impl.getSite(...a),
    saveSite: (...a) => impl.saveSite(...a),
    uploadSiteImage: (...a) => impl.uploadSiteImage(...a),
    demoTokens: () => impl.demoTokens ? impl.demoTokens() : [],
    resetDemo: () => impl.resetDemo && impl.resetDemo(),
    stageList, graderName, statusUrl, newToken: uuid, DEFAULT_STAGES,
    cardRepairDue, customRepairCard, orderRepairAmount, customerTotal, isRepairOnly, isEvaluateChoose, isRestorationTicket, intakePathOf, ticketServiceLabel,
    canonicalStage, canonicalEventStage, partnerCanSetStage, RESTORE_STAGES,
    EVALUATE_CHOOSE, EVALUATE_FEE_NOTE, evaluateChoosePrice, evaluateChooseSplit, assignGraderPatch,
    dropoffCollected, remainingDue, gradingFeesOn,
    REPAIR_CUSTOM_OVER, gemFeeFor, gemAdjustment
  };
})();
