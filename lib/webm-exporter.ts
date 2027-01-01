// Offline (deterministic) WebM rendering of the keyframe timeline.
//
// Primary path: WebCodecs VideoEncoder + webm-muxer — each frame is rendered
// at its exact timeline time, encoded and muxed, so the result is frame-exact
// and can run faster than realtime even for 5-minute timelines.
// Fallback path: MediaRecorder over a captureStream(0) track paced at 1/fps,
// still rendering each frame deterministically.

export interface RenderAtTime {
  /** Render the scene at timeline time `t` (seconds); returns the canvas. */
  (time: number): HTMLCanvasElement;
}

/**
 * Set by the ExportRenderer component inside the Canvas; torn down with it.
 * The indirection keeps WebGL/render-loop concerns out of this module.
 */
export const exportRenderBridge: { current: RenderAtTime | null } = {
  current: null,
};

export interface WebMExportOptions {
  duration: number; // seconds
  fps: number;
  fileName: string;
  onProgress?: (progress: number) => void; // 0..1
  signal?: AbortSignal;
}

const nextFrame = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/** Wait until r3f has committed the new time and drawn at least one frame. */
const waitUntilDrawn = async () => {
  await nextFrame();
  await nextFrame();
};

const evenize = (n: number) => Math.max(2, 2 * Math.round(n / 2));

/** True when WebCodecs can encode VP9 or VP8 in this browser. */
export async function supportsWebCodecs(): Promise<boolean> {
  if (typeof window === "undefined" || typeof VideoEncoder === "undefined")
    return false;
  const configs = [
    { codec: "vp09.00.10.08", width: 1280, height: 720, bitrate: 8_000_000 },
    { codec: "vp8", width: 1280, height: 720, bitrate: 8_000_000 },
  ];
  for (const config of configs) {
    try {
      const support = await VideoEncoder.isConfigSupported(config);
      if (support.supported) return true;
    } catch {
      // try next
    }
  }
  return false;
}

/** Frame-exact offline render via WebCodecs + webm-muxer. */
async function exportWithWebCodecs({
  duration,
  fps,
  fileName,
  onProgress,
  signal,
}: WebMExportOptions): Promise<Blob> {
  const render = exportRenderBridge.current;
  if (!render) throw new Error("Render bridge is not ready");

  const { Muxer, ArrayBufferTarget } = await import("webm-muxer");

  // Codec support is probed before choosing this path; VP9 first, VP8 fallback
  let codecString = "vp09.00.10.08";
  let webmCodec = "V_VP9";
  try {
    const support = await VideoEncoder.isConfigSupported({
      codec: codecString,
      width: 1280,
      height: 720,
      bitrate: 8_000_000,
    });
    if (!support.supported) throw new Error("vp9 unsupported");
  } catch {
    codecString = "vp8";
    webmCodec = "V_VP8";
  }

  // Canvas size drives output resolution; keep dimensions even for WebM
  const probeCanvas = render(0);
  const width = evenize(probeCanvas.width);
  const height = evenize(probeCanvas.height);

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: { codec: webmCodec, width, height, frameRate: fps },
    firstTimestampBehavior: "offset",
  });

  const encoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (e) => console.error("VideoEncoder error:", e),
  });
  encoder.configure({
    codec: codecString,
    width,
    height,
    bitrate: 8_000_000,
    framerate: fps,
  });

  const totalFrames = Math.max(1, Math.round(duration * fps));
  for (let i = 0; i < totalFrames; i++) {
    if (signal?.aborted) break;
    const time = i / fps;
    const canvas = render(time);
    await waitUntilDrawn();
    const frame = new VideoFrame(canvas, {
      timestamp: Math.round((i * 1_000_000) / fps),
      duration: Math.round(1_000_000 / fps),
    });
    encoder.encode(frame, { keyFrame: i % (fps * 2) === 0 });
    frame.close();
    onProgress?.((i + 1) / totalFrames);
    // Let the encoder drain periodically to avoid unbounded queue growth
    if (encoder.encodeQueueSize > 10) {
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  await encoder.flush();
  muxer.finalize();
  return new Blob([target.buffer], { type: "video/webm" });
}

/**
 * Fallback: MediaRecorder over a manually-pumped captureStream(0) track.
 * Each frame is still rendered at its exact time; frames are handed to the
 * recorder paced at 1/fps because MediaRecorder timestamps captures in real
 * time.
 */
async function exportWithMediaRecorder(
  options: WebMExportOptions,
): Promise<Blob> {
  const { duration, fps, onProgress, signal } = options;
  void options.fileName;
  const render = exportRenderBridge.current;
  if (!render) throw new Error("Render bridge is not ready");

  const probeCanvas = render(0);
  const stream = probeCanvas.captureStream(0);
  const track = stream.getVideoTracks()[0] as MediaStreamTrack & {
    requestFrame?: () => void;
  };
  const mimeType = MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
    ? "video/webm;codecs=vp9"
    : MediaRecorder.isTypeSupported("video/webm;codecs=vp8")
      ? "video/webm;codecs=vp8"
      : "video/webm";

  const recorder = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond: 8_000_000,
  });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };

  const done = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve();
  });

  recorder.start(250);
  const totalFrames = Math.max(1, Math.round(duration * fps));
  const frameInterval = 1000 / fps;
  for (let i = 0; i < totalFrames; i++) {
    if (signal?.aborted) break;
    const start = performance.now();
    render(i / fps);
    await waitUntilDrawn();
    track.requestFrame?.();
    onProgress?.((i + 1) / totalFrames);
    // Pace captures at 1/fps so MediaRecorder timestamps match the timeline
    const elapsed = performance.now() - start;
    if (elapsed < frameInterval) {
      await new Promise((r) => setTimeout(r, frameInterval - elapsed));
    }
  }

  recorder.stop();
  await done;
  track.stop();
  return new Blob(chunks, { type: "video/webm" });
}

/**
 * Render the timeline to a WebM blob. Renders frame-by-frame at exact times.
 */
export async function exportTimelineWebM(
  options: WebMExportOptions,
): Promise<Blob> {
  if (await supportsWebCodecs()) {
    try {
      return await exportWithWebCodecs(options);
    } catch (e) {
      console.warn("WebCodecs export failed, falling back:", e);
    }
  }
  return exportWithMediaRecorder(options);
}

export function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
