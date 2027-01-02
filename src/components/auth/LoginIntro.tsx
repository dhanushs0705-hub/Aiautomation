"use client";
import {useLanguage} from "@/components/layout/LanguageProvider";
export function LoginIntro() {
  const {t} = useLanguage();
  return <section className="hidden lg:flex flex-col justify-center bg-[#FFF1E7] rounded-3xl min-h-[calc(100dvh-4rem)] p-14 mr-10">
    <div className="border-b border-[#E8C4AD] pb-5 text-sm font-semibold text-accent">Negociu</div>
    <h2 className="mt-12 font-display text-5xl font-semibold tracking-tight text-foreground">{t("hero")}</h2>
    <p className="mt-7 max-w-md text-lg leading-relaxed text-muted">{t("heroSub")}</p>
    <div className="mt-12 grid gap-3 text-sm text-foreground"><span>01 &nbsp; {t("heroBilling")}</span><span>02 &nbsp; {t("heroStock")}</span><span>03 &nbsp; {t("heroAccounts")}</span></div>
  </section>;
}
