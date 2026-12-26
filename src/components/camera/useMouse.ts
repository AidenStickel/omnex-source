// Camera page: the hands-free mouse's and the people rules' settings and live state (read, change, follow changes
// made in another window or by voice).
import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { api } from "../../lib/api";
import { CAMERA_SETTINGS_EVENT } from "../../lib/camera/settings";
import { decodeMouse, DEFAULT_MOUSE, type MouseCfg } from "../../lib/camera/mouse/mouseCfg";
import { decodePeople, DEFAULT_PEOPLE, type PeopleCfg } from "../../lib/camera/people/peopleCfg";
import type { MouseView } from "../../lib/camera/mouse/control";
import type { PeopleView } from "../../lib/camera/people/peopleRun";
import { setCamera } from "./useCamera";

function useRaw<T>(decode: (raw: Record<string, string | undefined>) => T, dflt: T): [T, (f: (o: T) => T) => void] {
  const [v, setV] = useState<T>(dflt);
  useEffect(() => {
    let alive = true;
    const load = () => void api.settingsAll().then((raw) => alive && setV(decode(raw))).catch(() => {});
    load();
    const un = listen(CAMERA_SETTINGS_EVENT, load);
    return () => {
      alive = false;
      void un.then((f) => f()).catch(() => {});
    };
  }, [decode]);
  return [v, setV];
}

export type SetMouse = <K extends keyof MouseCfg>(k: K, v: MouseCfg[K]) => void;
export function useMouseCfg(): { m: MouseCfg; set: SetMouse } {
  const [m, setM] = useRaw(decodeMouse, DEFAULT_MOUSE);
  const set: SetMouse = (k, v) => {
    setM((o) => ({ ...o, [k]: v }));
    void setCamera(`mouse.${k}`, v === null ? "" : typeof v === "object" ? JSON.stringify(v) : (v as string | number | boolean));
  };
  return { m, set };
}

export type SetPeople = <K extends keyof PeopleCfg>(k: K, v: PeopleCfg[K]) => void;
export function usePeopleCfg(): { c: PeopleCfg; set: SetPeople } {
  const [c, setC] = useRaw(decodePeople, DEFAULT_PEOPLE);
  const set: SetPeople = (k, v) => {
    setC((o) => ({ ...o, [k]: v }));
    void setCamera(`people.${k}`, v);
  };
  return { c, set };
}

const OFF: MouseView = { on: false, mode: "finger", supported: null, msg: "", look: "", left: 0, hold: 0, calibrating: false };
/** Mouse mode now (on / off, the mode, why it couldn't start). */
export function useMouseView(): MouseView {
  const [v, setV] = useState<MouseView>(OFF);
  useEffect(() => {
    let un: (() => void) | null = null;
    let alive = true;
    void import("../../lib/camera/mouse/control").then((c) => {
      if (!alive) return;
      un = c.onMouse(setV);
      void c.checkSupport();
    });
    return () => {
      alive = false;
      un?.();
    };
  }, []);
  return v;
}

/** Who is in view now (people count, guest, the recognized name). */
export function usePeopleView(): PeopleView | null {
  const [v, setV] = useState<PeopleView | null>(null);
  useEffect(() => {
    let un: (() => void) | null = null;
    let alive = true;
    void import("../../lib/camera/people/peopleRun").then((p) => {
      if (alive) un = p.onPeople(setV);
    });
    return () => {
      alive = false;
      un?.();
    };
  }, []);
  return v;
}
