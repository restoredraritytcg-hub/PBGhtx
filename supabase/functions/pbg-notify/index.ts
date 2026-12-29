// PBG email automation (Supabase Edge Function, Deno)
// Called by the database every time an order gets a new history entry.
// Sends: customer receipt + stage updates, PBG new-order copy, Restored Rarity prep notices.
//
// Secrets (Supabase > Edge Functions > Secrets, or `supabase secrets set ...`):
//   RESEND_API_KEY       from resend.com
//   PBG_NOTIFY_SECRET    any long random string; also stored in app_settings.notify_secret
//   FROM_EMAIL           e.g. "PBG Cards & Collectibles <orders@pbgcardshtx.com>" (domain verified in Resend)
//   REPLY_TO             e.g. the shop's Gmail, where customer replies should go
//   SHOP_EMAIL           gets a copy of every new order (comma-separate for several)
//   PARTNER_EMAIL        Restored Rarity: check-in notice when has_prep is true, and a handoff when any order reaches at_partner or rr_received
//   STATUS_URL           public status page, e.g. https://pbgcardshtx.com/status.html
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided automatically.
//
// Deploy:  supabase functions deploy pbg-notify --no-verify-jwt

import { createClient } from "npm:@supabase/supabase-js@2";

const env = (k: string, d = "") => Deno.env.get(k) ?? d;
const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });

const SHOP = { name: "PBG Cards & Collectibles HTX", addr: "25170 I-45 N, Unit 9, Spring, TX 77386", phone: "832-610-7081", hours: "Open daily, 11 AM to 7 PM" };
const GRADER_NAMES: Record<string, string> = { BGS: "Beckett" };
const gname = (g: string) => GRADER_NAMES[g] ?? g;
const h = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const money = (n: unknown) => "$" + (Number(n) || 0).toFixed(2);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Stage = { grader: string; position: number; code: string; label: string; customer_text: string; notify_customer: boolean };

function intakePathOf(order: any) {
  if (!order) return null;
  if (order.intake_path) return order.intake_path;
  if (order.auction_mode === "standalone") return "auction";
  if (order.grader && order.grader !== "None") return "grade";
  const cards = order.cards || [];
  if (cards.length && cards.every((c: any) => c.market_eval)) return "evaluate";
  if (cards.length && cards.every((c: any) => c.repair && !c.clean && !c.eval && !c.market_eval)) return "repair";
  return null;
}
function restorationTicket(order: any) {
  if (!order || order.auction_mode === "standalone") return false;
  if (order.intake_path === "repair" || order.intake_path === "repair_grade") return true;
  if (intakePathOf(order) === "repair_grade") return true;
  return repairOnlyOrder(order);
}
function restoreRows(rows: Stage[]) {
  const own = rows.filter((r) => r.grader === "*restore").sort((a, b) => a.position - b.position);
  if (own.length) return own;
  return [
    { grader: "*restore", position: 1, code: "rr_received", label: "Received at Restored Rarity", customer_text: "Restored Rarity has received your cards.", notify_customer: false },
    { grader: "*restore", position: 2, code: "rr_in_progress", label: "Restoration in progress", customer_text: "Restored Rarity is restoring your cards.", notify_customer: false },
    { grader: "*restore", position: 3, code: "rr_complete", label: "Restoration complete", customer_text: "Restoration is finished. Your cards are still with Restored Rarity.", notify_customer: true },
    { grader: "*restore", position: 4, code: "back_at_pbg", label: "Back at PBG", customer_text: "Your cards are back at PBG.", notify_customer: true },
  ];
}

// Keep in step with PBG.stageList in pbg-api.js. Restoration tickets use *restore.
function stageList(order: any, rows: Stage[]) {
  const by = (g: string) => rows.filter((r) => r.grader === g).sort((a, b) => a.position - b.position);
  let list = by("*pre").concat(restorationTicket(order) ? restoreRows(rows) : by("*partner"));
  if (order.grader && order.grader !== "None") {
    list = list.concat(by("*ship"));
    const own = by(order.grader);
    list = list.concat(own.length ? own : by("*generic"));
  }
  const declined = ["ready", "picked_up"].includes(order.current_stage);
  list = list.concat(by(order.auction_house && !declined ? "*auction" : "*post"));
  const n = gname(order.grader), house = order.auction_house && order.auction_house !== "Best fit" ? order.auction_house : "the auction house";
  const fill = (t: string) => t.replaceAll("{grader}", n).replaceAll("{house}", house);
  return list.map((r) => ({ ...r, label: fill(r.label), customer_text: fill(r.customer_text) }));
}

function layout(title: string, body: string) {
  return `<!doctype html><html><body style="margin:0;background:#f2f2f2;font-family:Arial,Helvetica,sans-serif;color:#141414">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f2f2f2;padding:24px 0"><tr><td align="center">
  <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:12px;overflow:hidden">
    <tr><td style="background:#000;padding:18px 24px;color:#fff;font-size:20px;font-weight:900;font-style:italic">PBG <span style="font-size:13px;font-weight:400;font-style:normal;opacity:.75">Cards &amp; Collectibles HTX</span></td></tr>
    <tr><td style="height:4px;background:#E31B23"></td></tr>
    <tr><td style="padding:28px 24px">
      <h1 style="margin:0 0 12px;font-size:24px;font-style:italic">${h(title)}</h1>
      ${body}
    </td></tr>
    <tr><td style="padding:18px 24px;background:#fafafa;font-size:13px;color:#666;border-top:1px solid #eee">${h(SHOP.name)}<br>${h(SHOP.addr)}<br>${h(SHOP.phone)}. ${h(SHOP.hours)}</td></tr>
  </table></td></tr></table></body></html>`;
}
const button = (url: string, label: string) =>
  `<p style="margin:22px 0"><a href="${h(url)}" style="background:#E31B23;color:#fff;text-decoration:none;font-weight:700;padding:13px 22px;border-radius:6px;display:inline-block">${h(label)}</a></p>`;

// Terms: orders signed from 2026-11-13 use the expanded terms, where unclaimed cards are section 12 (was 10).
const termsSec = (o: any) => (o.terms_version && o.terms_version >= "2026-11-13") ? 12 : 10;
const termsLink = (o: any) => `${env("STATUS_URL", "https://pbgcardshtx.com/status.html").replace(/status\.html.*$/, "")}terms.html${o.terms_version ? "#" + encodeURIComponent(o.terms_version) : ""}`;

// Amount owed for one repair: an existing repair_quote, otherwise the estimate
// (numeric column, or "est. $X" in the note).
function cardRepairDue(c: any) {
  if (!c?.repair) return 0;
  const quote = c.repair_quote != null && +c.repair_quote > 0 ? +c.repair_quote : null;
  const field = c.repair_estimate != null && c.repair_estimate !== "" && Number.isFinite(+c.repair_estimate) ? +c.repair_estimate : null;
  const note = +((String(c.repair_note || "").match(/est\. \$([0-9.]+)/) || [])[1] || 0);
  const estimate = field != null ? field : (note || null);
  if (quote != null) return quote;
  return estimate || 0;
}
const repairDue = (cards: any[]) => Math.round((cards || []).reduce((a, c) => a + cardRepairDue(c), 0) * 100) / 100;
function repairOnlyOrder(order: any) {
  if (!order || order.auction_mode === "standalone") return false;
  if (order.intake_path === "repair") return true;
  if (order.intake_path === "repair_grade") return false;
  if (order.grader && order.grader !== "None") return false;
  const cards = order.cards || [];
  return cards.length > 0 && cards.every((c: any) => c.repair && !c.clean && !c.eval && !c.market_eval);
}
function repairThenGradeOrder(order: any) {
  return !!order && order.intake_path === "repair_grade";
}
function evaluateOrder(order: any) {
  if (!order) return false;
  if (order.intake_path === "evaluate") return true;
  const cards = order.cards || [];
  return cards.length > 0 && cards.every((c: any) => c.market_eval);
}
function serviceLabel(order: any) {
  if (order.auction_mode === "standalone") return "auction only";
  if (repairOnlyOrder(order)) return "repairs only (no grading)";
  if (repairThenGradeOrder(order)) {
    if (order.grader && order.grader !== "None") return `restoration, then ${gname(order.grader)} ${order.tier ?? ""}`.trim();
    return "restoration, then grading";
  }
  if (evaluateOrder(order)) {
    if (order.grader && order.grader !== "None") return `evaluate & choose, then ${gname(order.grader)} ${order.tier ?? ""}`.trim();
    return "evaluate & choose (no grading company yet)";
  }
  if (!order.grader || order.grader === "None") return "prep only (no grading)";
  return `${gname(order.grader)} ${order.tier ?? ""}`.trim();
}
function customerTotal(order: any) {
  const due = repairDue(order.cards || []);
  const base = +order.total || 0;
  if (order.repair_included == null || order.repair_included === "") return Math.round((base + due) * 100) / 100;
  const extra = Math.max(0, Math.round((due - (+order.repair_included || 0)) * 100) / 100);
  return Math.round((base + extra) * 100) / 100;
}

// The customer's full receipt: what they're paying for, line by line, plus pickup and auction terms.
function receipt(order: any, link: string, grading: string, rules: any = {}) {
  const evalPrice = +rules.evalPrice || 17, prepPrice = +rules.prepPrice || 7, marketEvalPrice = +rules.marketEvalPrice || 20;
  const n = (x: any) => +x || 0, row = (l: string, v: string, b = false) =>
    `<tr><td style="padding:6px 0;${b ? "font-weight:700;border-top:2px solid #141414;padding-top:10px" : ""}">${l}</td><td align="right" style="padding:6px 0;${b ? "font-weight:700;border-top:2px solid #141414;padding-top:10px" : ""}">${v}</td></tr>`;
  const gc = n(order.graded_count), house = order.auction_house === "Best fit" ? "the best-fit auction house" : order.auction_house;
  const when = new Date(order.created_at).toLocaleString("en-US", { timeZone: "America/Chicago", month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
  const lines = [
    gc ? row(`${h(grading)} grading &times; ${gc}`, money(n(order.grade_each) * gc)) : "",
    n(order.market_eval_count) ? row(`Evaluate &amp; choose (${money(evalPrice + marketEvalPrice)} per card: ${money(evalPrice)} full grade eval + ${money(marketEvalPrice)} market evaluation) &times; ${n(order.market_eval_count)}`, money((evalPrice + marketEvalPrice) * n(order.market_eval_count))) : (n(order.eval_count) ? row(`Full evaluation with magnification &times; ${n(order.eval_count)}`, money(evalPrice * n(order.eval_count))) : ""),
    n(order.prep_count) ? row(`Prep &times; ${n(order.prep_count)}`, money(prepPrice * n(order.prep_count))) : "",
    n(order.gem_fees) ? row(`Gem service with magnetic case &times; ${n(order.gem_count)}`, money(order.gem_fees)) : "",
    n(order.mag_fees) ? row(`Matching magnetic slab case &times; ${n(order.mag_count)} (handed over at pickup)`, money(order.mag_fees)) : "",
    order.cards.some((c: any) => c.repair) ? row(`Repairs by Restored Rarity, collected at PBG (an estimate from Restored Rarity's prices with PBG's 10% off, or a quote already on the card). Adjust later if Restored Rarity's final price differs.`, repairDue(order.cards) ? money(repairDue(order.cards)) : "Custom quote") : "",
    order.auction_house ? row(`Auction consignment to ${h(house)}`, "No seller fee") : "",
    n(order.tax) ? row("Tax", money(order.tax)) : "",
    row(customerTotal(order) ? (order.payment_when === "pickup" ? "Total due at pickup" : `Total paid${order.payment_method ? " (" + h(order.payment_method) + ")" : ""}`) : "Total", money(customerTotal(order)), true),
  ].join("");
  return `
    <p style="margin:0 0 4px;font-size:13px;color:#666;text-transform:uppercase;letter-spacing:.06em">Ticket</p>
    <p style="margin:0 0 16px;font-size:26px;font-weight:900">${h(order.ticket)}</p>
    <p style="margin:0 0 16px;font-size:14px;color:#444">Checked in ${h(when)}${order.received_by ? ` &middot; accepted by ${h(order.received_by)}` : ""}${order.signed_name ? ` &middot; signed by ${h(order.signed_name)}` : ""}</p>
    ${button(link, "Open your customer portal")}
    <p style="font-size:13px;color:#555;margin:-6px 0 18px">Follow every stage of your order here, any time: <a href="${link}" style="color:#E31B23;word-break:break-all">${link}</a></p>
    ${cardTable(order.cards, !!order.auction_mode && order.auction_mode === "standalone")}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:15px;margin-top:18px">${lines}</table>
    ${repairOnlyOrder(order) ? `<p style="font-size:13px;color:#555;margin-top:14px">Repairs only. No grading company and no grading fee. The total includes the repair estimate, collected at PBG and owed to Restored Rarity.</p>` : ""}
    ${evaluateOrder(order) ? `<p style="font-size:13px;color:#555;margin-top:14px">At drop-off, PBG collected only the $37 Evaluate &amp; Choose fee per card, plus any repair estimate if a repair was added. No grading company fee was collected up front. Grading fees are quoted and collected only after you approve the evaluation and market recommendation. If a card is not worth grading, it can be marked ready for pickup with no grading fee. The $37 evaluation fee is not refunded.</p>` : ""}
    ${order.auction_house ? `<p style="font-size:14px;background:#eef3fa;padding:12px 14px;border-radius:8px;margin-top:18px"><b>Auction:</b> your cards go to ${h(house)}${order.auction_mode === "after_grading" ? " as soon as they're graded" : ""}. You receive <b>100% of the hammer price</b>; the buyer's premium is paid by the buyer. We pay you by ${h(order.payout_method ?? "your chosen method")}${order.payout_details ? " (" + h(order.payout_details) + ")" : ""} once ${h(house)} pays us.</p>` : ""}
    <p style="font-size:13px;color:#555;margin-top:18px">Pickup: bring your ticket number and a photo ID. Storage is free for 30 days after we tell you your cards are ready, then $1 per card per day. Unclaimed cards are handled as described in section ${termsSec(order)} of the terms you signed.</p>
    <p style="font-size:13px;color:#555">Your signed terms${order.terms_version ? ` (version ${h(order.terms_version)})` : ""}: <a href="${termsLink(order)}" style="color:#E31B23">${termsLink(order)}</a></p>`;
}

function cardTable(cards: any[], showGrades = false) {
  return `<table role="presentation" width="100%" cellpadding="8" cellspacing="0" style="border-collapse:collapse;font-size:14px;margin-top:8px">
    <tr style="background:#141414;color:#fff"><th align="left">Card</th><th align="left">Services</th>${showGrades ? '<th align="left">Grade</th>' : ""}</tr>
    ${cards.map((c) => `<tr style="border-bottom:1px solid #eee"><td>${h([c.year, c.set_name, c.name, c.card_number && "#" + c.card_number, c.variant].filter(Boolean).join(" "))}${c.eval_result ? `<br><span style="color:#5B3FA8;font-size:13px">Evaluation: ${h(c.eval_result)}</span>` : ""}</td>
      <td>${[c.gem && "Gem service + magnetic case", c.mag_case && "Magnetic slab case (at pickup)", c.market_eval && "Evaluate & choose", !c.market_eval && c.eval && "Full evaluation", c.clean && "Prep", c.repair && ("Restored Rarity repair" + (c.repair_note ? ": " + h(c.repair_note) : "")), c.crack_out && "Slab crack-out"].filter(Boolean).join(", ") || "None"}</td>
      ${showGrades ? `<td><b>${h(c.grade || "")}</b>${c.cert_number ? `<br><span style="font-size:12px;color:#666">Cert ${h(c.cert_number)}</span>` : ""}</td>` : ""}</tr>`).join("")}
  </table>`;
}

async function send(kind: string, to: string, subject: string, html: string, order: any, eventId: number) {
  const recipients = to.split(",").map((s) => s.trim()).filter(Boolean);
  if (!recipients.length) return;
  // one email per event and kind, even if the function is called twice
  const { data: done } = await db.from("email_log").select("id").eq("event_id", eventId).eq("kind", kind).eq("status", "sent").maybeSingle();
  if (done) return;
  let status = "sent", error: string | null = null;
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${env("RESEND_API_KEY")}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: env("FROM_EMAIL"), to: recipients, subject, html, reply_to: env("REPLY_TO") || undefined }),
    });
    if (!r.ok) { status = "failed"; error = `${r.status} ${await r.text()}`; }
  } catch (e) { status = "failed"; error = String(e); }
  await db.from("email_log").upsert({ order_id: order.id, event_id: eventId, kind, to_email: recipients.join(", "), status, error }, { onConflict: "event_id,kind" });
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  if (!env("PBG_NOTIFY_SECRET") || req.headers.get("x-pbg-secret") !== env("PBG_NOTIFY_SECRET")) return new Response("Forbidden", { status: 403 });
  const { event_id } = await req.json().catch(() => ({}));
  if (!event_id) return new Response("Missing event_id", { status: 400 });

  const { data: ev } = await db.from("stage_events").select("*").eq("id", event_id).single();
  if (!ev) return new Response("Event not found", { status: 404 });

  // At check-in the cards are saved right after the order, so wait for them.
  let order: any = null;
  for (let i = 0; i < 8; i++) {
    const { data } = await db.from("orders").select("*, cards(*)").eq("id", ev.order_id).single();
    order = data;
    if (ev.stage !== "checked_in" || (order?.cards?.length ?? 0) > 0) break;
    await sleep(1500);
  }
  if (!order) return new Response("Order not found", { status: 404 });
  order.cards.sort((a: any, b: any) => a.position - b.position);

  const { data: rows } = await db.from("grader_stages").select("*");
  const list = stageList(order, (rows ?? []) as Stage[]);
  const eventStage = restorationTicket(order) && ev.stage === "at_partner" ? "rr_received"
    : restorationTicket(order) && ev.stage === "prep_done" ? "back_at_pbg"
    : ev.stage;
  const stage = list.find((s) => s.code === eventStage) ?? { label: ev.stage, customer_text: "" };
  const idx = list.findIndex((s) => s.code === eventStage);
  const link = `${env("STATUS_URL", "https://pbgcardshtx.com/status.html").replace(/#.*$/, "")}#${order.public_token}`;
  const grading = serviceLabel(order);
  const repairOnly = repairOnlyOrder(order);
  const repairThenGrade = repairThenGradeOrder(order);
  const restoration = repairOnly || repairThenGrade;
  const evaluate = evaluateOrder(order);
  if (evaluate) {
    for (const s of list) {
      if (s.code === "at_partner") { s.label = "With Restored Rarity for evaluation"; s.customer_text = "Your cards are with our partner, Restored Rarity TCG, for a full evaluation and a market recommendation."; }
      if (s.code === "prep_done") { s.label = "Evaluation complete"; s.customer_text = "The evaluation is finished. PBG will confirm the recommended grading company with you. Grading fees are quoted and collected only after you approve that recommendation."; }
      if (s.code === "ready" && (!order.grader || order.grader === "None")) {
        s.customer_text = "Your cards are back at PBG and ready for pickup. This ticket was not sent for grading, so there is no grading fee. The $37 Evaluate & Choose fee is not refunded. Bring your ticket number and a photo ID.";
      }
    }
  }
  const note = ev.note && ev.stage !== "checked_in" ? `<p style="background:#f6f6f6;border-left:4px solid #E31B23;padding:12px 14px;margin:16px 0">${h(ev.note)}</p>` : "";

  if (ev.stage === "checked_in") {
    // Customer receipt
    if (order.email && ev.email_customer) {
      await send("receipt", order.email, `Your PBG receipt: ticket ${order.ticket}`, layout(`Thanks, ${order.customer_first}. Here's your receipt.`, `
        ${receipt(order, link, grading, ((await db.from("pricing").select("rules").eq("id", 1).maybeSingle()).data ?? {}).rules ?? {})}
        <p style="font-size:14px;color:#555">We'll email you as your cards move through each stage. Keep this email for pickup.</p>
        ${repairOnly ? `<p style="font-size:13px;color:#555;margin-top:16px">This ticket is repairs only, with no grading. Repairs are done by Restored Rarity TCG. PBG collects the estimate at payment.</p>` : evaluate ? `<p style="font-size:13px;color:#555;margin-top:16px">This ticket is Evaluate &amp; choose at $37 per card. Drop-off collected only that fee, plus any repair estimate. No grading company fee was collected up front. Restored Rarity assesses each card and recommends a grading company. Grading fees are quoted and collected only after you approve that recommendation. If a card is not worth grading, it can be marked ready for pickup with no grading fee. The $37 evaluation fee is not refunded.</p>` : order.has_prep ? `<p style="font-size:13px;color:#555;margin-top:16px">Full evaluations, prep and repairs are done by restoration professionals at our partner, Restored Rarity TCG.</p>` : ""}`), order, ev.id);
    }
    // Shop copy
    if (env("SHOP_EMAIL")) {
      await send("shop_new", env("SHOP_EMAIL"), `New intake ${order.ticket}: ${order.customer_first} ${order.customer_last}, ${order.cards.length} card(s)`, layout(`New order ${order.ticket}`, `
        <p><b>${h(order.customer_first)} ${h(order.customer_last)}</b><br>${h(order.phone)}${order.email ? " | " + h(order.email) : ""}<br>Reach by ${h(order.contact_pref ?? "")}</p>
        <p>${repairOnly || evaluate ? "Service" : "Grading"}: ${h(grading)}<br>Total: ${money(customerTotal(order))} (${order.payment_when === "pickup" ? "due at pickup" : "paid, " + h(order.payment_method ?? "")})<br>Cards accepted by ${h(order.received_by ?? "")}</p>
        ${order.customer_notes ? `<p><b>Customer note:</b> ${h(order.customer_notes)}</p>` : ""}
        ${cardTable(order.cards)}`), order, ev.id);
    }
    // Restored Rarity
    if (order.has_prep && env("PARTNER_EMAIL")) {
      const prep = order.cards.filter((c: any) => c.clean || c.eval || c.repair);
      const ifLow = ({ call: "Call the customer first", submit: "Submit anyway", return: "Don't grade it, return the card" } as Record<string, string>)[order.if_low_grade] ?? "";
      await send("partner_new", env("PARTNER_EMAIL"), `PBG prep job ${order.ticket}: ${prep.length} card(s)`, layout(`New prep job from PBG`, `
        <p>Ticket <b>${h(order.ticket)}</b> has ${prep.length} card${prep.length === 1 ? "" : "s"} for prep. The cards are still at PBG until they're handed off.</p>
        <p>Grading after prep: ${h(grading)}${ifLow ? `<br>If an evaluation comes back low: <b>${h(ifLow)}</b>` : ""}</p>
        ${cardTable(prep)}`), order, ev.id);
    }
  } else {
    // Partner handoff
    if ((ev.stage === "at_partner" || ev.stage === "rr_received") && env("PARTNER_EMAIL")) {
      await send("partner_handoff", env("PARTNER_EMAIL"), restoration ? `PBG ticket ${order.ticket} handed off for restoration` : evaluate ? `PBG ticket ${order.ticket} handed off for evaluation` : `PBG ticket ${order.ticket} handed off for prep`, layout(`Cards handed off: ${order.ticket}`, `
        ${repairOnly
          ? `<p>PBG marked ticket <b>${h(order.ticket)}</b> as received at Restored Rarity for repairs only. There is no grading on this ticket. The repair estimate was collected at PBG and is owed to Restored Rarity. Move the order through Restoration in progress and Restoration complete while the cards are still with Restored Rarity, then set Back at PBG when the cards return.</p>`
          : repairThenGrade
          ? `<p>PBG marked ticket <b>${h(order.ticket)}</b> as received at Restored Rarity for restoration, then grading. Restore each card, then set Back at PBG when the cards return so PBG can send them to the grader.</p>`
          : evaluate
          ? `<p>PBG marked ticket <b>${h(order.ticket)}</b> as with Restored Rarity for Evaluate &amp; choose. Assess each card, recommend a grading company, add evaluation results in the staff portal, then set the order to "Evaluation complete". No grading company is selected yet.</p>`
          : `<p>PBG marked ticket <b>${h(order.ticket)}</b> as with Restored Rarity. Add evaluation results in the staff portal, then set the order to "Prep complete".</p>`}
        ${note}${cardTable(restoration ? order.cards.filter((c: any) => c.repair) : order.cards)}`), order, ev.id);
    }
    // Customer stage update
    if (order.email && ev.email_customer && ev.visible_to_customer) {
      const ready = ev.stage === "ready", done = ev.stage === "picked_up";
      const title = ready ? `Your cards are ready for pickup` : done ? `Thanks for submitting with PBG` : `Update on ticket ${order.ticket}: ${stage.label}`;
      const graded = order.cards.some((c: any) => c.grade);
      await send("update", order.email, ready ? `Ready for pickup: PBG ticket ${order.ticket}` : `${stage.label}: PBG ticket ${order.ticket}`, layout(title, `
        <p>Hi ${h(order.customer_first)},</p>
        <p>${h(stage.customer_text)}</p>
        ${note}
        ${idx >= 0 ? `<p style="font-size:14px;color:#555">Step ${idx + 1} of ${list.length} for your ${h(grading)} order.</p>` : ""}
        ${ready && order.payment_when === "pickup" ? `<p>Balance due at pickup: <b>${money(customerTotal(order))}</b>. Bring your ticket number and a photo ID.</p>` : ""}
        ${ready ? `<p style="font-size:14px;background:#fff4cc;padding:10px 12px;border-radius:8px">Storage is free until <b>${new Date(new Date(order.ready_at ?? ev.created_at).getTime() + 30 * 86400000).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "America/Chicago" })}</b>. After that, a holding fee of $1 per card per day applies (terms section ${termsSec(order)}).</p>` : ""}
        ${button(link, done ? (repairOnly || evaluate ? "See your order" : "See your grades") : "Track your order")}
        ${graded || order.cards.some((c: any) => c.eval_result) ? cardTable(order.cards, graded) : ""}`), order, ev.id);
    }
  }
  return new Response(JSON.stringify({ ok: true }), { headers: { "Content-Type": "application/json" } });
});
