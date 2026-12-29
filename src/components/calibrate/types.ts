// Calibration window: what a tool gives the shared stepper (see src/lib/calibrate/types.ts for the whole recipe).
import type { ComponentType } from "react";
import type { CalStep, CalTool, Json, Sample } from "../../lib/calibrate/types";

export interface StepBodyProps {
  step: CalStep;
  /** What this step recorded so far in this run (Redo clears it). */
  samples: Sample[];
  /** A measurement: `ok` gives "Nice!" (true) or "Let's try that again" (false) and counts in the section score. */
  onSample: (value: Json, ok?: boolean) => void;
  /** The step is done: on to the next one. */
  onNext: () => void;
  /** CRT Bot has finished saying the instruction: listening or measuring may start now. */
  ready: boolean;
  profile: string;
}

/** Live checks for "needs a refresh": the setup now and each section's accuracy now. */
export interface ToolSignals { version?: string; sections: Record<string, { fingerprint?: string; metric?: number | null }> }

export interface CalToolUi {
  tool: CalTool;
  Body: ComponentType<StepBodyProps>;
  signals?: () => Promise<ToolSignals>;
  /** When the window opens / closes (the voice tool pauses the wake word meanwhile and closes its mic). */
  open?: () => Promise<void> | void;
  close?: () => void;
}
