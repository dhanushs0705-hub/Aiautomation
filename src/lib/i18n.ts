export const LOCALES = ["en", "kn", "hi"] as const;
export type Locale = typeof LOCALES[number];
export const localeLabels: Record<Locale, string> = { en: "English", kn: "ಕನ್ನಡ", hi: "हिन्दी" };
export function parseLocale(value: string | undefined | null): Locale {
  return LOCALES.includes(value as Locale) ? value as Locale : "en";
}
const strings = {
  home: ["Dashboard", "ಡ್ಯಾಶ್‌ಬೋರ್ಡ್", "डैशबोर्ड"],
  upload: ["Upload & archive", "ಅಪ್‌ಲೋಡ್ ಮತ್ತು ಸಂಗ್ರಹ", "अपलोड और संग्रह"],
  create: ["New invoice", "ಹೊಸ ಬಿಲ್", "नया बिल"],
  invoices: ["Sales invoices", "ಮಾರಾಟದ ಬಿಲ್‌ಗಳು", "बिक्री के बिल"],
  estimate: ["Estimates", "ಅಂದಾಜು ಪತ್ರಗಳು", "अनुमान पत्र"],
  ledger: ["Parties & ledger", "ಗ್ರಾಹಕರು ಮತ್ತು ಲೆಕ್ಕ", "पक्ष और बहीखाता"],
  profit: ["Profit & investment", "ಲಾಭ ಮತ್ತು ಹೂಡಿಕೆ", "लाभ और निवेश"],
  inventory: ["Inventory", "ದಾಸ್ತಾನು", "भंडार"],
  pdf: ["PDF builder", "PDF ರಚನೆ", "PDF निर्माता"],
  chat: ["AI invoice finder", "AI ಬಿಲ್ ಹುಡುಕಾಟ", "AI बिल खोज"],
  vault: ["Invoice vault", "ಬಿಲ್ ಸಂಗ್ರಹ", "बिल संग्रह"],
  owner: ["Platform admin", "ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ನಿರ್ವಾಹಕ", "प्लेटफ़ॉर्म व्यवस्थापक"],
  ownerBadge: ["Admin", "ನಿರ್ವಾಹಕ", "व्यवस्थापक"],
  recent: ["Recent searches", "ಇತ್ತೀಚಿನ ಹುಡುಕಾಟಗಳು", "हाल की खोजें"],
  recentEmpty: ["Find an invoice by date or category.", "ದಿನಾಂಕ ಅಥವಾ ವರ್ಗದ ಮೂಲಕ ಬಿಲ್ ಹುಡುಕಿ.", "तारीख या श्रेणी से बिल खोजें।"],
  linkWhatsApp: ["Link WhatsApp number", "WhatsApp ಸಂಖ್ಯೆ ಜೋಡಿಸಿ", "WhatsApp नंबर जोड़ें"],
  signOut: ["Sign out", "ಸೈನ್ ಔಟ್", "साइन आउट"],
  language: ["Language", "ಭಾಷೆ", "भाषा"],
  expand: ["Expand menu", "ಮೆನು ವಿಸ್ತರಿಸಿ", "मेनू खोलें"],
  collapse: ["Collapse menu", "ಮೆನು ಮುಚ್ಚಿ", "मेनू बंद करें"],
  more: ["More", "ಇನ್ನಷ್ಟು", "अधिक"],
  hero: ["Your shop. Your books. One workspace.", "ನಿಮ್ಮ ಅಂಗಡಿ. ನಿಮ್ಮ ಲೆಕ್ಕ. ಒಂದೇ ಸ್ಥಳದಲ್ಲಿ.", "आपकी दुकान। आपके खाते। एक जगह।"],
  heroSub: ["Invoices, inventory and accounts, organized for the way Indian shops work.", "ಭಾರತೀಯ ಅಂಗಡಿಗಳಿಗಾಗಿ ಬಿಲ್ಲುಗಳು, ದಾಸ್ತಾನು ಮತ್ತು ಲೆಕ್ಕಗಳು.", "भारतीय दुकानों के लिए बिल, भंडार और खाते।"],
  heroBilling: ["Billing and estimates", "ಬಿಲ್ಲಿಂಗ್ ಮತ್ತು ಅಂದಾಜು", "बिल और अनुमान"],
  heroStock: ["Stock and suppliers", "ದಾಸ್ತಾನು ಮತ್ತು ಪೂರೈಕೆದಾರರು", "भंडार और आपूर्तिकर्ता"],
  heroAccounts: ["Accounts and reports", "ಲೆಕ್ಕ ಮತ್ತು ವರದಿಗಳು", "खाते और रिपोर्ट"],
  loginTitle: ["Welcome to Negociu", "Negociu ಗೆ ಸ್ವಾಗತ", "Negociu में आपका स्वागत है"],
  loginSubtitle: ["Billing, stock and accounts for your shop, together in one workspace.", "ನಿಮ್ಮ ಅಂಗಡಿಯ ಬಿಲ್ಲಿಂಗ್, ದಾಸ್ತಾನು ಮತ್ತು ಲೆಕ್ಕ ಒಂದೇ ಸ್ಥಳದಲ್ಲಿ.", "आपकी दुकान के बिल, स्टॉक और खाते एक ही जगह।"],
  google: ["Continue with Google", "Google ಮೂಲಕ ಮುಂದುವರಿಯಿರಿ", "Google से जारी रखें"],
  phone: ["Sign in with phone", "ಫೋನ್‌ನಿಂದ ಸೈನ್ ಇನ್", "फ़ोन से साइन इन"],
  phoneNumber: ["Phone number (SMS OTP)", "ಫೋನ್ ಸಂಖ್ಯೆ (SMS OTP)", "फ़ोन नंबर (SMS OTP)"],
  otp: ["Enter 6-digit OTP", "6 ಅಂಕಿಯ OTP ನಮೂದಿಸಿ", "6 अंकों का OTP दर्ज करें"],
  verify: ["Verify OTP & continue", "OTP ಪರಿಶೀಲಿಸಿ ಮುಂದುವರಿಯಿರಿ", "OTP सत्यापित करें और जारी रखें"],
  sendOtp: ["Send OTP", "OTP ಕಳುಹಿಸಿ", "OTP भेजें"],
  change: ["Change", "ಬದಲಾಯಿಸಿ", "बदलें"],
  firstSignIn: ["New accounts start with Google verification.", "ಹೊಸ ಖಾತೆಗಳಿಗೆ ಮೊದಲು Google ಪರಿಶೀಲನೆ.", "नए खाते Google सत्यापन से शुरू होते हैं।"],
  returning: ["Returning user", "ಈಗಾಗಲೇ ಖಾತೆ ಇದೆ", "मौजूदा उपयोगकर्ता"],
  username: ["Username", "ಬಳಕೆದಾರರ ಹೆಸರು", "उपयोगकर्ता नाम"],
  password: ["Password", "ಗುಪ್ತಪದ", "पासवर्ड"],
  passwordPlaceholder: ["Enter your password", "ನಿಮ್ಮ ಗುಪ್ತಪದ ನಮೂದಿಸಿ", "अपना पासवर्ड दर्ज करें"],
  forgot: ["Forgot password?", "ಗುಪ್ತಪದ ಮರೆತಿರಾ?", "पासवर्ड भूल गए?"],
  login: ["Sign in with username & password", "ಹೆಸರು ಮತ್ತು ಗುಪ್ತಪದದಿಂದ ಸೈನ್ ಇನ್", "उपयोगकर्ता नाम और पासवर्ड से साइन इन"],
  resetTitle: ["Reset your password", "ಗುಪ್ತಪದ ಮರುಹೊಂದಿಸಿ", "पासवर्ड रीसेट करें"],
  resetDescription: ["Enter your username or registered email to receive a recovery code.", "ಮರುಹೊಂದಿಸುವ ಕೋಡ್ ಪಡೆಯಲು ನಿಮ್ಮ ಹೆಸರು ಅಥವಾ ನೋಂದಾಯಿಸಿದ ಇಮೇಲ್ ನಮೂದಿಸಿ.", "रिकवरी कोड पाने के लिए उपयोगकर्ता नाम या पंजीकृत ईमेल दर्ज करें।"],
  resetSent: ["If an active account matches, check your registered email for a six-digit code.", "ಸಕ್ರಿಯ ಖಾತೆ ಇದ್ದರೆ ನೋಂದಾಯಿಸಿದ ಇಮೇಲ್‌ನಲ್ಲಿ ಆರು ಅಂಕಿಯ ಕೋಡ್ ನೋಡಿ.", "सक्रिय खाता मिलने पर पंजीकृत ईमेल में छह अंकों का कोड देखें।"],
  back: ["Back to sign in", "ಸೈನ್ ಇನ್‌ಗೆ ಹಿಂದಿರುಗಿ", "साइन इन पर वापस जाएँ"],
  usernameGmail: ["Username or Gmail", "ಬಳಕೆದಾರರ ಹೆಸರು ಅಥವಾ Gmail", "उपयोगकर्ता नाम या Gmail"],
  cancel: ["Cancel", "ರದ್ದುಮಾಡಿ", "रद्द करें"],
  sendReset: ["Send email OTP", "ಇಮೇಲ್ OTP ಕಳುಹಿಸಿ", "ईमेल OTP भेजें"],
  invalidCredentials: ["Enter your username and password.", "ಹೆಸರು ಮತ್ತು ಗುಪ್ತಪದ ನಮೂದಿಸಿ.", "उपयोगकर्ता नाम और पासवर्ड दर्ज करें।"],
  loginError: ["Unable to sign in. Check your details and try again.", "ಸೈನ್ ಇನ್ ಆಗಲಿಲ್ಲ. ವಿವರ ಪರಿಶೀಲಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.", "साइन इन नहीं हो पाया। विवरण जाँचकर फिर प्रयास करें।"],
  loading: ["Loading…", "ಲೋಡ್ ಆಗುತ್ತಿದೆ…", "लोड हो रहा है…"],
} as const;
export type TranslationKey = keyof typeof strings;
export function translate(locale: Locale, key: TranslationKey): string {
  return strings[key][LOCALES.indexOf(locale)] || strings[key][0];
}
