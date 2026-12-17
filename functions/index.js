const {onCall, HttpsError} = require("firebase-functions/v2/https");
const admin = require("firebase-admin");
admin.initializeApp();
const db = admin.database();
const ADMIN_UID = "tF7hlpgjPfQcZ6CcmZ7DKzHd9eE2";
const ADMIN_EMAIL = "aranass230@gmail.com";
const DAY = 24 * 60 * 60 * 1000;
const CODE_TTL = 30 * DAY;
function isAdmin(auth) {
  if (!auth || !auth.uid) return false;
  if (auth.uid === ADMIN_UID) return true;
  const email = String((auth.token && auth.token.email) || "").trim().toLowerCase();
  return email === ADMIN_EMAIL;
}
function requireAuth(req) {
  if (!req.auth || !req.auth.uid) throw new HttpsError("unauthenticated", "يجب تسجيل الدخول باستخدام Google أولاً");
}
function requireAdmin(req) {
  requireAuth(req);
  if (!isAdmin(req.auth)) throw new HttpsError("permission-denied", "غير مصرح: لوحة المدير لحساب الإدارة فقط.");
}
function makeCode() {
  const chars = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 4; j++) out += chars[Math.floor(Math.random() * chars.length)];
    if (i < 3) out += "-";
  }
  return out;
}
const codesRef = () => db.ref("gold-market/indicatorCodes");
exports.createGoldIndicatorCode = onCall(async (req) => {
  requireAdmin(req);
  const name = String((req.data && req.data.name) || "").trim().slice(0, 80);
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = makeCode();
    const ref = codesRef().child(code);
    const snap = await ref.once("value");
    if (snap.exists()) continue;
    const now = Date.now();
    await ref.set({ code, name, createdAt: now, createdBy: req.auth.uid, expiresAt: now + CODE_TTL, used: false, usedBy: null, usedInstallId: null, usedAt: null });
    return { code, expiresAt: now + CODE_TTL };
  }
  throw new HttpsError("internal", "تعذر إنشاء كود، حاول مجدداً");
});
exports.redeemGoldIndicatorCode = onCall(async (req) => {
  requireAuth(req);
  const code = String((req.data && req.data.code) || "").trim().toUpperCase();
  const installId = String((req.data && req.data.installId) || "").trim().slice(0, 120);
  if (!code) throw new HttpsError("invalid-argument", "أدخل الرمز أولاً");
  const ref = codesRef().child(code);
  const snap = await ref.once("value");
  const data = snap.val();
  if (!data) throw new HttpsError("not-found", "الرمز غير صحيح");
  if (data.used) throw new HttpsError("already-exists", "الرمز مستعمل من قبل");
  if (Number(data.expiresAt) <= Date.now()) throw new HttpsError("failed-precondition", "الرمز منتهي");
  const now = Date.now();
  const expiresAt = now + 30 * DAY;
  const tx = await ref.transaction((cur) => {
    if (!cur) return cur;
    if (cur.used) return;
    cur.used = true; cur.usedBy = req.auth.uid; cur.usedInstallId = installId || null; cur.usedAt = now; cur.redeemedExpiresAt = expiresAt;
    return cur;
  });
  if (!tx.committed) throw new HttpsError("already-exists", "الرمز مستعمل من قبل");
  return { expiresAt };
});
exports.listGoldIndicatorCodes = onCall(async (req) => {
  requireAdmin(req);
  const snap = await codesRef().once("value");
  const val = snap.val() || {};
  const codes = Object.values(val).sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
  return { codes };
});
