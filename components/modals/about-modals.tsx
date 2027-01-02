"use client";

import { useEffect } from "react";
import { LICENSE_TEXT } from "@/lib/license";

function AboutModalShell({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/80" onClick={onClose} />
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
            {title}
          </span>
          <button
            onClick={onClose}
            className="rounded-sm px-2 py-1 text-[11px] font-medium tracking-[0.06em] text-white/50 transition-all duration-200 hover:text-white/90"
            style={{ border: "1px solid rgba(255,255,255,0.12)" }}>
            CLOSE
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-auto px-6 py-5 text-[12px] leading-[1.7] text-white/60">
          {children}
        </div>
      </div>
    </div>
  );
}

// License modal — shows the full MIT license text (About → License)
export function LicenseModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  return (
    <AboutModalShell open={open} onClose={onClose} title="License">
      <pre
        className="whitespace-pre-wrap"
        style={{
          margin: 0,
          fontFamily:
            "'JetBrains Mono', 'Fira Code', 'Cascadia Code', monospace",
        }}>
        {LICENSE_TEXT}
      </pre>
    </AboutModalShell>
  );
}

// Credits modal — original author and fork maintainer (About → Credits)
export function CreditsModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const linkClass =
    "text-white/90 underline decoration-white/25 underline-offset-2 transition-colors duration-200 hover:decoration-white/60";
  return (
    <AboutModalShell open={open} onClose={onClose} title="Credits">
      <p className="mb-4">
        <a
          href="https://github.com/lakshaybhushan"
          target="_blank"
          rel="noopener noreferrer"
          className={linkClass}>
          Lakshay Bhushan
        </a>{" "}
        created Vecto3D, the original software.{" "}
        <a
          href="https://github.com/amaancoderx"
          target="_blank"
          rel="noopener noreferrer"
          className={linkClass}>
          amaancoderx
        </a>{" "}
        built Make3D on top of it. The current version is a fork of that Make3D
        by{" "}
        <a
          href="https://github.com/BronyDust"
          target="_blank"
          rel="noopener noreferrer"
          className={linkClass}>
          Sergey Ivanov
        </a>{" "}
        from{" "}
        <a
          href="https://thesol.ru"
          target="_blank"
          rel="noopener noreferrer"
          className={linkClass}>
          thesol.ru
        </a>
        . Many new features and improvements have been added compared to
        previous versions.
      </p>
      <p className="text-white/45">Licensed under the MIT License.</p>
    </AboutModalShell>
  );
}
