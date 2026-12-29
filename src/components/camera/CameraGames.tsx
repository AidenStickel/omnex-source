// Camera page → Games (Part 6): the Companion page's Games panel (camera games, their settings and the scoreboard),
// loaded only when this tab opens, with its styles.
import { lazy, Suspense } from "react";
import "../../companion.css";

const GamesPanel = lazy(() => import("../companion/GamesPanel").then((m) => ({ default: m.GamesPanel })));

export function CameraGames() {
  return (
    <Suspense fallback={<p className="cam-muted">Loading the games…</p>}>
      <GamesPanel />
    </Suspense>
  );
}
