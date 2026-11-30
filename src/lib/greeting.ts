// 5.6.6: time-of-day greeting with the user's name ("Good evening, Aiden") for Overview and AI Chat.
// The name comes from the Omnex profile (Settings → Account); without one, the greeting has no name.
import { useEffect, useState } from "react";
import { account, PROFILE_CHANGED } from "./account";

export function partOfDay(d = new Date()): "morning" | "afternoon" | "evening" | "night" {
  const h = d.getHours();
  if (h >= 5 && h < 12) return "morning";
  if (h >= 12 && h < 17) return "afternoon";
  if (h >= 17 && h < 22) return "evening";
  return "night";
}

/** First name from the profile name, or from the e-mail address before the @. */
export function firstName(name: string | null | undefined, email?: string | null): string {
  const n = (name ?? "").trim().split(/\s+/)[0] ?? "";
  if (n) return n;
  const local = (email ?? "").split("@")[0].split(/[._-]/)[0] ?? "";
  return local ? local[0].toUpperCase() + local.slice(1) : "";
}

export function greetingText(name: string, d = new Date()): string {
  const p = partOfDay(d);
  const hello = p === "night" ? "Working late" : `Good ${p}`;
  return name ? `${hello}, ${name}` : hello;
}

/** The greeting, kept up to date as the hour changes or the profile name is edited. */
export function useGreeting(): string {
  const [name, setName] = useState("");
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const load = () => void account.profile().then((p) => setName(firstName(p?.name, p?.email))).catch(() => {});
    load();
    window.addEventListener(PROFILE_CHANGED, load);
    const t = window.setInterval(() => setNow(new Date()), 60_000);
    return () => {
      window.removeEventListener(PROFILE_CHANGED, load);
      window.clearInterval(t);
    };
  }, []);
  return greetingText(name, now);
}
