// The release notes are about 50 KB, so start-up never loads them: these screens need only the newest one and get
// the list a moment later (merge of the camera build, 2026-12-26: start-up was 1 KB over its budget).
import { useEffect, useState } from "react";
import type { ReleaseNote } from "./changelog";

let cache: ReleaseNote[] | null = null;

export function useChangelog(): ReleaseNote[] {
  const [list, setList] = useState<ReleaseNote[]>(cache ?? []);
  useEffect(() => {
    if (cache) return;
    let live = true;
    void import("./changelog").then((m) => {
      cache = m.CHANGELOG;
      if (live) setList(cache);
    });
    return () => {
      live = false;
    };
  }, []);
  return list;
}
