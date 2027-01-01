"use client";

import { useState } from "react";
import { ChevronDown, Download } from "lucide-react";
import * as THREE from "three";
import { useEditorStore } from "@/lib/store";
import { handleExport, handleExportWithTextures } from "@/lib/exporters";
import { exportTimelineWebM } from "@/lib/webm-exporter";
import { toast } from "sonner";
import { VideoResultModal } from "@/components/modals/video-result-modal";
import { CropModal } from "@/components/modals/crop-modal";

interface MinimalExportProps {
  fileName: string;
  modelGroupRef: React.RefObject<THREE.Group | null>;
  canvasRef?: React.RefObject<HTMLCanvasElement | null>;
  activeSection: string | null;
  onSectionChange: (section: string | null) => void;
}

function AnimatedSection({
  isOpen,
  children,
}: {
  isOpen: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      className={`grid transition-all duration-300 ease-out ${isOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}>
      <div className="overflow-hidden">{children}</div>
    </div>
  );
}

function GlassButton({
  onClick,
  disabled = false,
  children,
  className = "",
}: {
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`rounded-sm border border-white/[0.1] bg-white/[0.04] py-2 text-[12px] font-medium tracking-[0.06em] text-white/55 transition-all duration-200 hover:border-white/[0.25] hover:bg-white/[0.1] hover:text-white/90 disabled:cursor-not-allowed disabled:opacity-25 ${className}`}>
      {children}
    </button>
  );
}

export function MinimalExport({
  fileName,
  modelGroupRef,
  activeSection,
  onSectionChange,
}: MinimalExportProps) {
  const [cropModalOpen, setCropModalOpen] = useState(false);
  const isExportOpen = activeSection === "export";

  const {
    textureEnabled,
    texturePreset,
    textureScale,
    timelineDuration,
    tracks,
    videoExportStatus,
    videoExportProgress,
    setVideoExportStatus,
    setVideoExportProgress,
    setCompletedVideo,
    setVideoModalOpen,
  } = useEditorStore();

  const handlePngExport = () => handleExport("png", modelGroupRef, fileName, 3);

  // Offline render of the timeline: deterministic frames through the render
  // bridge (see lib/webm-exporter.ts); playback stays paused meanwhile
  const handleVideoExport = async () => {
    if (tracks.length === 0) {
      toast.error("ADD KEYFRAMES ON THE TIMELINE FIRST");
      return;
    }
    useEditorStore.getState().pauseTimeline();
    setVideoExportStatus("rendering");
    setVideoExportProgress(0);
    try {
      const blob = await exportTimelineWebM({
        duration: timelineDuration,
        fps: 30,
        fileName,
        onProgress: (p) => setVideoExportProgress(p * 100),
      });
      setCompletedVideo(blob, `${fileName}.webm`);
      setVideoExportStatus("complete");
      setVideoModalOpen(true);
    } catch (error) {
      console.error("WebM export failed:", error);
      setVideoExportStatus("error");
      toast.error("VIDEO EXPORT FAILED");
    } finally {
      setVideoExportStatus("idle");
      setVideoExportProgress(0);
    }
  };

  const handle3DExport = (format: "stl" | "glb" | "gltf") => {
    if (format === "stl") {
      handleExport("stl", modelGroupRef, fileName);
    } else {
      handleExportWithTextures(format, modelGroupRef, fileName, 1, {
        textureEnabled,
        texturePreset,
        textureScale,
      });
    }
  };

  const isRendering = videoExportStatus === "rendering";

  return (
    <>
      {/* Export Toggle */}
      <button
        onClick={() => onSectionChange(isExportOpen ? null : "export")}
        className="flex w-full items-center justify-between px-4 py-3 font-mono uppercase transition-all duration-200 hover:bg-white/[0.03]">
        <div className="flex items-center gap-2">
          <Download className="h-4 w-4 text-white/30" />
          <span
            className={`text-[13px] font-medium tracking-[0.08em] transition-colors ${isExportOpen ? "text-white" : "text-white/55"}`}>
            EXPORT
          </span>
        </div>
        <ChevronDown
          className={`h-4 w-4 transition-all duration-300 ${isExportOpen ? "rotate-180 text-white/60" : "text-white/30"}`}
        />
      </button>

      <AnimatedSection isOpen={isExportOpen}>
        <div
          className="px-4 pt-2 pb-4 font-mono uppercase"
          style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }}>
          {/* IMAGE */}
          <div className="mb-4">
            <span className="mb-2 block text-[11px] tracking-[0.12em] text-white/35">
              IMAGE
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              <GlassButton onClick={handlePngExport}>PNG</GlassButton>
              <GlassButton onClick={() => setCropModalOpen(true)}>
                CROP
              </GlassButton>
            </div>
          </div>

          {/* 3D */}
          <div className="mb-4">
            <span className="mb-2 block text-[11px] tracking-[0.12em] text-white/35">
              3D MODEL
            </span>
            <div className="grid grid-cols-3 gap-1.5">
              <GlassButton onClick={() => handle3DExport("stl")}>
                STL
              </GlassButton>
              <GlassButton onClick={() => handle3DExport("glb")}>
                GLB
              </GlassButton>
              <GlassButton onClick={() => handle3DExport("gltf")}>
                GLTF
              </GlassButton>
            </div>
          </div>

          {/* VIDEO — offline render of the keyframe timeline */}
          <div>
            <div className="mb-2 flex items-center gap-2">
              <span className="text-[11px] tracking-[0.12em] text-white/35">
                VIDEO
              </span>
              {isRendering && (
                <>
                  <div className="h-1.5 w-1.5 animate-pulse rounded-full bg-red-400/80" />
                  <span className="text-[10px] text-red-400/80">
                    RENDERING {Math.round(videoExportProgress)}%
                  </span>
                  <div className="h-[2px] flex-1 overflow-hidden rounded-full bg-white/[0.08]">
                    <div
                      className="h-full rounded-full bg-red-400/60 transition-all duration-100"
                      style={{ width: `${videoExportProgress}%` }}
                    />
                  </div>
                </>
              )}
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <GlassButton onClick={handleVideoExport} disabled={isRendering}>
                WEBM 30FPS
              </GlassButton>
            </div>
            <p className="mt-2.5 text-[11px] tracking-[0.06em] text-white/30">
              {tracks.length > 0
                ? `Renders the ${timelineDuration}s timeline offline, frame by frame`
                : "Add keyframes on the timeline to render video"}
            </p>
          </div>
        </div>
      </AnimatedSection>

      <CropModal
        open={cropModalOpen}
        onClose={() => setCropModalOpen(false)}
        fileName={fileName}
      />

      <VideoResultModal />
    </>
  );
}
