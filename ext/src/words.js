// What only the extension says. Everything else comes from the app's own list (app/src/i18n.js).
import { phrases } from "../../app/src/i18n.js";
Object.assign(phrases, {
  "Paste the link from your provider.": "لینکی را که از فروشنده گرفته‌اید اینجا بچسبانید.",
  "This link did not work. Copy it again from your page.": "این لینک کار نکرد. دوباره از صفحه‌تان کپی کنید.",
  "The server can't be reached. Check your internet.": "به سرور دسترسی نیست. اینترنت‌تان را بررسی کنید.",
  "Browser access isn't available yet. Please contact your seller.": "دسترسی مرورگر هنوز آماده نیست. به فروشنده خبر دهید.",
  "Your data is used up. Renew your plan.": "حجم‌تان تمام شده. اشتراک را تمدید کنید.",
  "Your plan has ended. Renew it to connect.": "اشتراک‌تان تمام شده. برای اتصال تمدیدش کنید.",
  "Your plan is paused. Please contact your seller.": "اشتراک‌تان متوقف است. به فروشنده خبر دهید.",
  "Your network blocks this. Try another internet, or use the AcclineVPN app.": "اینترنت شما این راه را بسته است. اینترنت دیگری را امتحان کنید یا از برنامهٔ AcclineVPN استفاده کنید.",
  "This location did not answer. Choose another one.": "این لوکیشن جواب نداد. لوکیشن دیگری انتخاب کنید.",
  "Another extension controls the proxy. Turn it off, then try again.": "افزونهٔ دیگری پراکسی را در دست دارد. خاموشش کنید و دوباره امتحان کنید.",
  "Your organization controls the proxy on this computer.": "پراکسی این کامپیوتر در دست سازمان شماست.",
  "Checking the connection": "در حال بررسی اتصال",
  "Sites ending in .ir skip the VPN": "سایت‌های ‎.ir از VPN رد نمی‌شوند",
  "This extension protects this browser only. For the whole computer, use the AcclineVPN app.": "این افزونه فقط همین مرورگر را محافظت می‌کند. برای کل کامپیوتر از برنامهٔ AcclineVPN استفاده کنید.",
  "Private windows: allow this extension in Incognito in its settings.": "برای پنجرهٔ ناشناس: در تنظیمات افزونه، اجرا در Incognito را روشن کنید.",
  "Private windows: allow this extension in private windows in Add-ons.": "برای پنجرهٔ خصوصی: در بخش Add-ons اجرا در پنجرهٔ خصوصی را روشن کنید.",
});
export const WHY = {
  badlink: "This link did not work. Copy it again from your page.", offline: "The server can't be reached. Check your internet.", notready: "Browser access isn't available yet. Please contact your seller.",
  limited: "Your data is used up. Renew your plan.", expired: "Your plan has ended. Renew it to connect.", paused: "Your plan is paused. Please contact your seller.",
  blocked: "Your network blocks this. Try another internet, or use the AcclineVPN app.", noway: "This location did not answer. Choose another one.",
  other: "Another extension controls the proxy. Turn it off, then try again.", policy: "Your organization controls the proxy on this computer.",
};
