import { useState } from "react";
import type * as THREE from "three";
import { useEditorStore } from "@/lib/store";
import { handleExport, handleExportWithTextures } from "@/lib/exporters";
import { exportTimelineWebM } from "@/lib/webm-exporter";
import { toast } from "sonner";

// Export actions shared by the File menu (moved out of the settings
// panel's export section)
export function useExportActions(
  fileName: string,
  modelGroupRef: React.RefObject<THREE.Group | null>,
) {
  const [cropModalOpen, setCropModalOpen] = useState(false);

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

  return {
    cropModalOpen,
    setCropModalOpen,
    handlePngExport,
    handleVideoExport,
    handle3DExport,
    isRendering: videoExportStatus === "rendering",
    videoExportProgress,
    hasTracks: tracks.length > 0,
  };
}
