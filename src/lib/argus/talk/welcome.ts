// The welcome-home line (pure; tests in tests/ui/clapWake.test.mjs).
/** "Welcome home, sir." in the owner's chosen form of address. */
export function welcomeLine(address: string, name: string): string {
  if (address === "name" && name.trim()) return `Welcome home, ${name.trim()}.`;
  if (address === "none") return "Welcome home.";
  return "Welcome home, sir.";
}
