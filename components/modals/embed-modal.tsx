"use client";

import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { toast } from "sonner";
import { buildSceneHTML } from "@/lib/scene-html";

// Modal with the standalone Three.js HTML of the current scene, ready to
// paste into any page (File → Get Embed)
export function EmbedModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [code, setCode] = useState<string | null>(null);

  // Generate once per open so the code always reflects the current scene
  useEffect(() => {
    if (open) setCode(buildSceneHTML());
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleCopy = async () => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      toast.success("CODE COPIED");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("COPY FAILED");
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-black/80"
        onClick={onClose}
      />
      <div
        className="relative z-10 flex max-h-[85dvh] w-full max-w-3xl flex-col rounded-md font-mono"
        style={{
          background: "#141418",
          border: "1px solid rgba(255,255,255,0.1)",
          boxShadow: "0 24px 80px rgba(0,0,0,0.6)",
        }}>
        {/* Header */}
        <div
          className="flex h-11 shrink-0 items-center justify-between px-4"
          style={{ borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
          <span className="text-[12px] font-medium tracking-[0.1em] text-white/80 uppercase">
            Get Embed
          </span>
          <button
            onClick={handleCopy}
            className="flex items-center gap-1.5 rounded-sm px-2 py-1 text-[11px] font-medium tracking-[0.06em] transition-all duration-200"
            style={{
              background: copied
                ? "rgba(255,255,255,0.15)"
                : "rgba(255,255,255,0.07)",
              border: copied
                ? "1px solid rgba(255,255,255,0.4)"
                : "1px solid rgba(255,255,255,0.12)",
              color: copied ? "rgba(255,255,255,0.9)" : "rgba(255,255,255,0.5)",
            }}>
            {copied ? (
              <Check className="h-3 w-3" />
            ) : (
              <Copy className="h-3 w-3" />
            )}
            {copied ? "COPIED" : "COPY"}
          </button>
        </div>

        {/* Code */}
        <pre
          className="min-h-0 flex-1 overflow-auto text-[9.5px] leading-[1.6] text-white/50"
          style={{
            padding: "14px",
            margin: 0,
            scrollbarWidth: "thin",
            scrollbarColor: "rgba(255,255,255,0.1) transparent",
            whiteSpace: "pre-wrap",
            wordBreak: "break-all",
            fontFamily:
              "'JetBrains Mono', 'Fira Code', 'Cascadia Code', monospace",
          }}>
          {code ?? "// LOAD AN SVG FIRST"}
        </pre>

        <div
          className="shrink-0 px-4 py-2 text-[9.5px] tracking-[0.06em] text-white/25 uppercase"
          style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }}>
          Paste into any page · no npm needed · uses CDN Three.js
        </div>
      </div>
    </div>
  );
}
