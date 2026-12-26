// Camera page host: a tiny file the menu loads, which then loads the Camera page and its parts. Keeps the start-up
// script's list of page files short (scripts/speed-budgets.mjs, N202).
import { lazy, Suspense } from "react";

const Page = lazy(() => import("./CameraPage").then((m) => ({ default: m.CameraPage })));

export function CameraHost() {
  return (
    <Suspense fallback={<div className="page" aria-busy="true" />}>
      <Page />
    </Suspense>
  );
}
