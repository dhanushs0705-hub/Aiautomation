"use client";
import { createContext, useContext, useState, useEffect, type ReactNode } from "react";
import { LOCALES, localeLabels, parseLocale, translate, type Locale, type TranslationKey } from "@/lib/i18n";
const KEY = "negociu-language";
const LanguageContext = createContext<{locale: Locale; setLocale: (value: Locale) => void; t: (key: TranslationKey) => string}>({
  locale: "en", setLocale: () => {}, t: key => translate("en", key),
});
export function LanguageProvider({children}: {children: ReactNode}) {
  const [locale, updateLocale] = useState<Locale>("en");
  useEffect(() => {
    try { updateLocale(parseLocale(localStorage.getItem(KEY))); } catch { /* storage unavailable */ }
  }, []);
  useEffect(() => { document.documentElement.lang = locale; }, [locale]);
  function setLocale(value: Locale) {
    updateLocale(value);
    try { localStorage.setItem(KEY, value); } catch { /* storage unavailable */ }
  }
  return <LanguageContext.Provider value={{locale, setLocale, t: key => translate(locale, key)}}>{children}</LanguageContext.Provider>;
}
export const useLanguage = () => useContext(LanguageContext);
export function LanguageSelect({className = ""}: {className?: string}) {
  const {locale, setLocale, t} = useLanguage();
  return <label className={`flex items-center gap-2 text-xs font-medium text-muted ${className}`}>
    <span className="sr-only">{t("language")}</span>
    <select aria-label={t("language")} className="min-h-9 rounded-md border border-border bg-white px-2 text-foreground focus-visible:outline-2 focus-visible:outline-accent" value={locale} onChange={event => setLocale(parseLocale(event.target.value))}>
      {LOCALES.map(l => <option key={l} value={l}>{localeLabels[l]}</option>)}
    </select>
  </label>;
}
