import { useEffect, useState } from "react";
import "./light-variants.css";

// PROTOTYPE (#421): the floating bar and `?variant=` wiring for the light palette variants.
const KEYS = ["A", "B", "C", "0"] as const;
const NAMES: Record<string, string> = { A: "Surface steps", B: "Hard lines", C: "Tinted + accent", "0": "Current" };

const read = () => new URLSearchParams(location.search).get("variant") ?? "A";

export function LightVariants() {
  const [variant, setVariant] = useState(read);
  useEffect(() => {
    document.documentElement.dataset.variant = variant;
    const url = new URL(location.href);
    url.searchParams.set("variant", variant);
    history.replaceState(history.state, "", url);
  }, [variant]);
  useEffect(() => {
    const step = (d: number) => setVariant((v) => KEYS[(KEYS.indexOf(v as never) + d + KEYS.length) % KEYS.length]!);
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest?.("input,textarea,[contenteditable]")) return;
      if (e.key === "ArrowLeft") step(-1);
      if (e.key === "ArrowRight") step(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const next = (d: number) => setVariant(KEYS[(KEYS.indexOf(variant as never) + d + KEYS.length) % KEYS.length]!);
  return (
    <div className="proto-switcher">
      <button onClick={() => next(-1)} aria-label="Previous variant">←</button>
      <span>{variant} ({NAMES[variant] ?? "?"})</span>
      <button onClick={() => next(1)} aria-label="Next variant">→</button>
    </div>
  );
}
