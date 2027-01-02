"use client";

import React, { useEffect, useMemo } from "react";
import { X, Video, Download } from "lucide-react";
import { downloadBlob } from "@/lib/webm-exporter";
import { useEditorStore } from "@/lib/store";
import { toast } from "sonner";

export function VideoResultModal() {
  const {
    videoModalOpen,
    setVideoModalOpen,
    completedVideoBlob,
    completedVideoFileName,
  } = useEditorStore();

  // Derive the blob URL during render and revoke it when it changes or the
  // modal closes — no setState-in-effect needed
  const previewUrl = useMemo(
    () =>
      completedVideoBlob && videoModalOpen
        ? URL.createObjectURL(completedVideoBlob)
        : null,
    [completedVideoBlob, videoModalOpen],
  );

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleDownload = () => {
    if (!completedVideoBlob || !completedVideoFileName) return;
    const cleanFileName = completedVideoFileName.replace(".svg", "");
    downloadBlob(completedVideoBlob, cleanFileName);
    toast.success(`DOWNLOADED ${cleanFileName.toUpperCase()}`);
  };

  const handleClose = () => {
    setVideoModalOpen(false);
  };

  const getFileSize = () => {
    if (!completedVideoBlob) return "";
    return `${(completedVideoBlob.size / 1024 / 1024).toFixed(2)} MB`;
  };

  if (!completedVideoBlob || !completedVideoFileName) {
    return null;
  }

  if (!videoModalOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/80 backdrop-blur-sm"
        onClick={handleClose}
      />

      {/* Modal - Landscape */}
      <div className="relative z-10 mx-4 w-full max-w-2xl border border-neutral-800 bg-black font-mono text-[14px] tracking-wide uppercase sm:mx-6">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-neutral-800 px-4 py-3">
          <div className="flex items-center gap-2 text-white">
            <Video className="h-4 w-4" />
            <span>{completedVideoFileName?.replace(".svg", "")}</span>
          </div>
          <button
            onClick={handleClose}
            className="text-neutral-500 transition-colors hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Preview - Landscape 16:9 */}
        <div className="p-4">
          {previewUrl && (
            <div className="aspect-video w-full border border-neutral-800 bg-neutral-900">
              <video
                src={previewUrl}
                controls
                autoPlay
                loop
                muted
                className="h-full w-full object-contain"
              />
            </div>
          )}

          {/* File Info */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border border-neutral-800 px-3 py-2">
            <span className="min-w-0 truncate text-white">
              {completedVideoFileName?.replace(".svg", "")}
            </span>
            <div className="flex shrink-0 items-center gap-3">
              <span className="border border-neutral-700 px-2 py-0.5 text-[12px] text-neutral-400">
                WEBM
              </span>
              <span className="text-[12px] text-neutral-500">
                {getFileSize()}
              </span>
            </div>
          </div>
        </div>

        {/* Actions */}
        <div className="border-t border-neutral-800 p-4">
          <button
            onClick={handleDownload}
            className="flex w-full items-center justify-center gap-2 border border-white bg-white py-2.5 text-[12px] text-black transition-colors hover:bg-neutral-200">
            <Download className="h-3.5 w-3.5" />
            DOWNLOAD
          </button>
        </div>
      </div>
    </div>
  );
}
