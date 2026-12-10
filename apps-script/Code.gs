/**
 * Chumbera Owners – Villa Service Order sender
 * Runs in the Chumbera Owners Google account. Receives orders from the web form,
 * emails Nicosol (full passport number) and sends the owner a copy (passport masked).
 * Nothing is saved anywhere; sent order emails are permanently deleted every day.
 */

// ===== SETTINGS =====
const TEST_MODE = true;               // true while testing: nothing goes to Nicosol
const NICOSOL_EMAIL = "";             // Nicosol's address, added when going live
const FROM_NAME = "Chumbera Owners";
const SUBJECT_TAG = "Villa service order";   // every order email's subject starts with this
const MAX_ORDERS_PER_HOUR = 20;       // simple protection against misuse
// ====================

function doPost(e) {
  try {
    const d = JSON.parse(e.postData.contents || "{}");

    if (d.website) return reply_(true);                 // hidden trap field filled in: ignore quietly
    const copyTo = String(d.copyTo || "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(copyTo)) return reply_(false, "Please check the email address.");
    const body = String(d.body || "");
    if (!body || body.length > 20000) return reply_(false, "The order could not be read.");
    const villa = clean_(d.villa, 60), arrival = clean_(d.arrival, 20);
    const passport = clean_(d.passport, 40);

    const lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      const cache = CacheService.getScriptCache();
      const count = Number(cache.get("hour") || 0);
      if (count >= MAX_ORDERS_PER_HOUR) return reply_(false, "The form is busy. Please try again in an hour.");
      if (MailApp.getRemainingDailyQuota() < 2) return reply_(false, "Too many orders today. Please try again tomorrow.");
      cache.put("hour", String(count + 1), 3600);
    } finally {
      lock.releaseLock();
    }

    const subject = (TEST_MODE ? "TEST – " : "") + SUBJECT_TAG + " – " + villa + " – arrival " + arrival;
    const footer = "\n\n—\nSent from the Chumbera Owners villa service order form.";
    const full = body.replace("{{PASSPORT}}", passport || "(not given)") + footer;
    const masked = body.replace("{{PASSPORT}}", mask_(passport)) + footer;

    // To Nicosol (in test mode, to this account instead so you can see what Nicosol would get)
    const nicosolTo = TEST_MODE ? Session.getEffectiveUser().getEmail() : NICOSOL_EMAIL;
    if (nicosolTo) {
      MailApp.sendEmail({ to: nicosolTo, subject: subject, body: full, name: FROM_NAME, replyTo: copyTo });
    }
    // Owner's copy, passport masked
    MailApp.sendEmail({
      to: copyTo,
      subject: "Your copy: " + subject,
      body: "Thank you – your order has been sent to Nicosol. This is your copy.\n\n" + masked,
      name: FROM_NAME,
      replyTo: NICOSOL_EMAIL || copyTo
    });
    return reply_(true);
  } catch (err) {
    console.error(err);
    return reply_(false, "Sorry, something went wrong. Please try again, or use Copy order text.");
  }
}

function doGet() {
  return ContentService.createTextOutput("Chumbera order sender is running.");
}

// Permanently deletes all order emails in this account (sent and received). Runs every day.
function deleteOrderEmails() {
  const threads = GmailApp.search('subject:"' + SUBJECT_TAG + '"', 0, 500);
  threads.forEach(t => Gmail.Users.Threads.remove("me", t.getId()));
  console.log("Deleted " + threads.length + " order email thread(s).");
}

// Run this ONCE after pasting the script: sets up the daily clean-up at about 3am.
function setup() {
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("deleteOrderEmails").timeBased().everyDays(1).atHour(3).create();
  console.log("Daily clean-up set up. Emails left today: " + MailApp.getRemainingDailyQuota());
}

function mask_(p) {
  p = String(p || "").replace(/\s+/g, "");
  if (!p) return "(not given)";
  return p.length <= 3 ? "•••" : "•".repeat(p.length - 3) + p.slice(-3);
}
function clean_(v, n) { return String(v || "").replace(/[\r\n]+/g, " ").trim().slice(0, n); }
function reply_(ok, error) {
  return ContentService.createTextOutput(JSON.stringify(ok ? { ok: true } : { ok: false, error: error }))
    .setMimeType(ContentService.MimeType.JSON);
}
