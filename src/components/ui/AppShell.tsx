"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { getDictionary } from "@/lib/i18n";
import type { Locale } from "@/lib/format";

export interface AppShellUser {
  id: string;
  fullName: string;
  email: string;
  role: "OWNER" | "SAV_MANAGER" | "AGENT" | "LOGISTICS" | "VIEWER";
  organizationId: string;
  organizationName: string;
  organizationSlug: string;
  locale: Locale;
}

export function AppShell({
  user,
  openClaimsCount,
  children,
}: {
  user: AppShellUser;
  openClaimsCount: number;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [locale, setLocale] = useState<Locale>(user.locale);
  const [loggingOut, setLoggingOut] = useState(false);
  const dict = getDictionary(locale);

  const initials = user.fullName
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");

  const isQueue = pathname === "/sav" || pathname.startsWith("/sav/claims");
  const isProducts = pathname.startsWith("/sav/products");
  const isSettings = pathname.startsWith("/sav/settings");

  async function handleLogout() {
    setLoggingOut(true);
    await fetch("/api/v1/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  async function toggleLocale() {
    const nextLocale: Locale = locale === "fr" ? "en" : "fr";
    setLocale(nextLocale);
    document.cookie = `sav_locale=${nextLocale}; path=/; max-age=31536000; samesite=lax`;
    router.refresh();
  }

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-surface text-on-surface">
      <aside className="w-full lg:w-60 shrink-0 bg-surface-container-low border-b lg:border-b-0 lg:border-r border-outline-variant lg:min-h-screen flex flex-col justify-between p-4 gap-6">
        <div className="flex flex-col gap-6">
          <div className="flex items-center justify-between px-2 pt-1">
            <Link href="/sav" className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded bg-primary text-on-primary flex items-center justify-center font-headline text-title-lg">
                S
              </div>
              <div className="flex flex-col">
                <span className="font-headline text-title-lg text-on-surface leading-tight">
                  {dict.brandName}
                </span>
                <span className="font-body text-body-sm text-on-surface-variant truncate max-w-[130px]">
                  {user.organizationName}
                </span>
              </div>
            </Link>
            <button
              type="button"
              onClick={toggleLocale}
              title="Changer de langue / Switch language"
              className="px-2 py-0.5 rounded-sm border border-outline-variant bg-surface-container-lowest text-label-sm font-mono text-on-surface-variant hover:text-on-surface"
            >
              {locale.toUpperCase()}
            </button>
          </div>

          <nav aria-label="Navigation principale" className="flex flex-col gap-1">
            <Link
              href="/sav"
              className={`flex items-center justify-between px-3 py-2 rounded transition-colors duration-state-change ${
                isQueue
                  ? "bg-surface-container-lowest text-primary border border-outline-variant"
                  : "text-on-surface-variant hover:bg-surface-container hover:text-on-surface"
              }`}
            >
              <span className="flex items-center gap-2.5">
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  inbox
                </span>
                <span className="font-body text-label-lg">{dict.nav.queue}</span>
              </span>
              <span
                role="status"
                className="inline-flex items-center justify-center px-2 py-0.5 rounded-full bg-surface-container-high text-on-surface tabular-nums font-body text-label-md"
              >
                {openClaimsCount}
              </span>
            </Link>

            <Link
              href="/sav/products"
              className={`flex items-center gap-2.5 px-3 py-2 rounded transition-colors duration-state-change ${
                isProducts
                  ? "bg-surface-container-lowest text-primary border border-outline-variant"
                  : "text-on-surface-variant hover:bg-surface-container hover:text-on-surface"
              }`}
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                inventory_2
              </span>
              <span className="font-body text-label-lg">{dict.nav.products}</span>
            </Link>

            <Link
              href="/sav/settings"
              className={`flex items-center gap-2.5 px-3 py-2 rounded transition-colors duration-state-change ${
                isSettings
                  ? "bg-surface-container-lowest text-primary border border-outline-variant"
                  : "text-on-surface-variant hover:bg-surface-container hover:text-on-surface"
              }`}
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                tune
              </span>
              <span className="font-body text-label-lg">{dict.nav.settings}</span>
            </Link>
          </nav>

          <div className="pt-4 border-t border-outline-variant flex flex-col gap-1">
            <span className="px-3 font-body text-label-md text-on-surface-variant">
              {dict.nav.externalAccess}
            </span>
            <Link
              href={`/portal/${user.organizationSlug}`}
              className="flex items-center justify-between px-3 py-2 rounded text-on-surface-variant hover:bg-surface-container hover:text-on-surface transition-colors duration-state-change"
            >
              <span className="flex items-center gap-2.5">
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  smartphone
                </span>
                <span className="font-body text-label-lg">{dict.nav.clientPortal}</span>
              </span>
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                open_in_new
              </span>
            </Link>
          </div>
        </div>

        <div className="pt-4 border-t border-outline-variant flex flex-col gap-3 px-2">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-primary-container text-on-primary-container flex items-center justify-center font-body text-label-md shrink-0">
              {initials}
            </div>
            <div className="flex flex-col min-w-0">
              <span className="font-body text-label-lg text-on-surface truncate">
                {user.fullName}
              </span>
              <span className="font-body text-body-sm text-on-surface-variant truncate">
                {dict.roles[user.role]}
              </span>
            </div>
          </div>
          <button
            type="button"
            disabled={loggingOut}
            onClick={handleLogout}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded bg-surface-container-lowest border border-outline-variant text-label-md text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              logout
            </span>
            <span>{dict.nav.logout}</span>
          </button>
        </div>
      </aside>

      <main className="flex-1 min-w-0 p-6 lg:p-8 max-w-7xl flex flex-col gap-6">
        {children}
      </main>
    </div>
  );
}
