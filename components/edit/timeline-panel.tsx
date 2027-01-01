"use client";

// After Effects-style keyframe timeline: transport controls, adjustable
// duration (5s–5min), a scrubable playhead and one row per animated track
// with draggable keyframe diamonds.

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  Play,
  Pause,
  Square,
  Trash2,
  ChevronDown,
  ChevronUp,
  Settings,
  X,
} from "lucide-react";
import { useEditorStore } from "@/lib/store";
import {
  TIMELINE_MAX_DURATION,
  TIMELINE_MIN_DURATION,
  TIMELINE_QUANTUM,
  quantizeTimelineTime,
  type Keyframe,
} from "@/lib/keyframes";
import { getAnimatableParam } from "@/lib/animatable-params";

// Horizontal timeline metrics: 1 second of timeline = PX_PER_SEC pixels
const PX_PER_SEC = 300;
// Width of the sticky parameter-label column
const LABEL_W = 160;

const fmtTime = (t: number) => {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, "0")}`;
};

// Pick a tick interval that yields ~8–16 labels for the duration
const tickInterval = (duration: number) => {
  const candidates = [0.5, 1, 2, 5, 10, 15, 30, 60];
  for (const c of candidates) {
    if (duration / c <= 16) return c;
  }
  return 120;
};

function KeyframeDiamond({
  kf,
  duration,
  selected,
  onSelect,
  onMove,
  onDelete,
}: {
  kf: Keyframe;
  duration: number;
  selected: boolean;
  onSelect: () => void;
  onMove: (time: number) => void;
  onDelete: () => void;
}) {
  const handlePointerDown = (e: React.PointerEvent) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    onSelect();
    const parent = e.currentTarget.parentElement as HTMLElement;
    const move = (ev: PointerEvent) => {
      const rect = parent.getBoundingClientRect();
      const t = Math.min(
        duration,
        Math.max(0, (ev.clientX - rect.left) / PX_PER_SEC),
      );
      onMove(quantizeTimelineTime(t));
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  return (
    <button
      onPointerDown={handlePointerDown}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onDelete();
      }}
      title={`${fmtTime(kf.time)} — ${kf.value.toFixed(2)} (drag to move, double-click to delete)`}
      className={`absolute top-1/2 h-[11px] w-[11px] -translate-x-1/2 -translate-y-1/2 rotate-45 cursor-grab border transition-colors ${
        selected
          ? "border-white bg-white shadow-[0_0_10px_rgba(255,255,255,0.8)]"
          : "border-white/70 bg-transparent hover:bg-white/30"
      }`}
      style={{ left: kf.time * PX_PER_SEC }}
    />
  );
}

// Left column: sticky parameter label (scrolls vertically on its own pane)
function TrackLabel({ paramId }: { paramId: string }) {
  const removeTrack = useEditorStore((s) => s.removeTrack);
  const param = getAnimatableParam(paramId);
  return (
    <div className="flex h-8 items-center gap-1 border-t border-white/[0.05] pl-3">
      <span className="truncate text-[11px] tracking-[0.04em] text-white/50">
        {param?.label ?? paramId}
      </span>
      <button
        onClick={() => removeTrack(paramId)}
        title="Remove track"
        className="text-white/30 transition-colors hover:text-white/70">
        <Trash2 size={11} />
      </button>
    </div>
  );
}

// Right column: the keyframe lane for one track
function TrackRow({
  paramId,
  duration,
}: {
  paramId: string;
  duration: number;
}) {
  const track = useEditorStore((s) =>
    s.tracks.find((t) => t.paramId === paramId),
  );
  const updateKeyframe = useEditorStore((s) => s.updateKeyframe);
  const removeKeyframe = useEditorStore((s) => s.removeKeyframe);
  const selectedKeyframe = useEditorStore((s) => s.selectedKeyframe);
  const selectKeyframe = useEditorStore((s) => s.selectKeyframe);

  if (!track) return null;
  const isSelected = (id: string) =>
    selectedKeyframe?.paramId === paramId && selectedKeyframe.keyframeId === id;

  return (
    <div
      className="relative h-8 border-t border-white/[0.05]"
      style={{ width: duration * PX_PER_SEC }}>
      {track.keyframes.map((kf) => (
        <KeyframeDiamond
          key={kf.id}
          kf={kf}
          duration={duration}
          selected={isSelected(kf.id)}
          onSelect={() => selectKeyframe({ paramId, keyframeId: kf.id })}
          onMove={(time) => updateKeyframe(paramId, kf.id, { time })}
          onDelete={() => removeKeyframe(paramId, kf.id)}
        />
      ))}
    </div>
  );
}

export function TimelinePanel() {
  const timelineTime = useEditorStore((s) => s.timelineTime);
  const timelineDuration = useEditorStore((s) => s.timelineDuration);
  const isTimelinePlaying = useEditorStore((s) => s.isTimelinePlaying);
  const tracks = useEditorStore((s) => s.tracks);
  const setTimelineTime = useEditorStore((s) => s.setTimelineTime);
  const setTimelineDuration = useEditorStore((s) => s.setTimelineDuration);
  const playTimeline = useEditorStore((s) => s.playTimeline);
  const pauseTimeline = useEditorStore((s) => s.pauseTimeline);
  const stopTimeline = useEditorStore((s) => s.stopTimeline);
  const clearTimeline = useEditorStore((s) => s.clearTimeline);

  const [collapsed, setCollapsed] = useState(false);
  const [durationOpen, setDurationOpen] = useState(false);
  const [durationDraft, setDurationDraft] = useState("");
  const rulerRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Backspace/Delete removes the selected keyframe (ignored while typing
  // in an input/textarea or inside the contentEditable)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Backspace" && e.key !== "Delete") return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      )
        return;
      const sel = useEditorStore.getState().selectedKeyframe;
      if (!sel) return;
      e.preventDefault();
      useEditorStore.getState().removeKeyframe(sel.paramId, sel.keyframeId);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // "k" collapses/expands the timeline panel in any state (without
  // modifier keys, and ignored while typing in inputs)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "k" && e.key !== "K" && e.key !== "л") return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      )
        return;
      e.preventDefault();
      setCollapsed((c) => !c);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Timeline shortcuts (only while the panel is expanded): Space toggles
  // playback; ArrowLeft/Right nudge the playhead by one quantum. Skipped
  // while typing in inputs.
  useEffect(() => {
    if (collapsed) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      )
        return;
      const store = useEditorStore.getState();
      if (e.key === " ") {
        e.preventDefault();
        store.isTimelinePlaying ? store.pauseTimeline() : store.playTimeline();
      } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        const step = TIMELINE_QUANTUM * (e.key === "ArrowRight" ? 1 : -1);
        const t = quantizeTimelineTime(store.timelineTime + step);
        store.setTimelineTime(Math.min(store.timelineDuration, Math.max(0, t)));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [collapsed]);

  // Wheel routing: over the keyframe/ruler area the wheel scrolls the
  // timeline horizontally; over the parameter list it scrolls the list
  // vertically. Non-passive so preventDefault is allowed.
  const zoneRef = useRef<HTMLDivElement>(null);
  const labelsScrollRef = useRef<HTMLDivElement>(null);
  const suppressSyncRef = useRef(false);

  useEffect(() => {
    const zone = zoneRef.current;
    const right = scrollRef.current;
    const left = labelsScrollRef.current;
    if (!zone || !right || !left) return;
    const syncV = (from: HTMLElement, to: HTMLElement | null) => {
      if (!to || suppressSyncRef.current) return;
      suppressSyncRef.current = true;
      to.scrollTop = from.scrollTop;
      requestAnimationFrame(() => {
        suppressSyncRef.current = false;
      });
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const overLabels = e.clientX <= left.getBoundingClientRect().right;
      if (overLabels) {
        // over the parameter list: vertical, both columns in sync
        left.scrollTop += e.deltaY;
        right.scrollTop = left.scrollTop;
      } else {
        // over the keyframe area: horizontal (deltaY from a wheel, deltaX
        // from a trackpad's horizontal swipe)
        right.scrollLeft += e.deltaX !== 0 ? e.deltaX : e.deltaY;
      }
    };
    const onRightScroll = () =>
      syncV(scrollRef.current!, labelsScrollRef.current);
    const onLeftScroll = () =>
      syncV(labelsScrollRef.current!, scrollRef.current);
    zone.addEventListener("wheel", onWheel, { passive: false });
    right.addEventListener("scroll", onRightScroll);
    left.addEventListener("scroll", onLeftScroll);
    return () => {
      zone.removeEventListener("wheel", onWheel);
      right.removeEventListener("scroll", onRightScroll);
      left.removeEventListener("scroll", onLeftScroll);
    };
  }, [collapsed]);

  const scrub = useCallback(
    (clientX: number) => {
      const el = rulerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const t = (clientX - rect.left) / PX_PER_SEC;
      setTimelineTime(
        quantizeTimelineTime(Math.min(timelineDuration, Math.max(0, t))),
      );
    },
    [timelineDuration, setTimelineTime],
  );

  const startScrub = (e: React.PointerEvent) => {
    pauseTimeline();
    scrub(e.clientX);
    const move = (ev: PointerEvent) => scrub(ev.clientX);
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const ticks = useMemo(() => {
    const interval = tickInterval(timelineDuration);
    const out: number[] = [];
    for (let t = 0; t <= timelineDuration + 1e-6; t += interval) {
      out.push(Math.round(t * 10) / 10);
    }
    return out;
  }, [timelineDuration]);

  const saveDuration = () => {
    const parsed = parseInt(durationDraft, 10);
    if (!Number.isNaN(parsed)) setTimelineDuration(parsed);
    setDurationOpen(false);
  };

  return (
    <div className="border-t border-white/[0.08] bg-black/60 backdrop-blur-xl">
      {/* Transport bar */}
      <div className="flex items-center gap-3 px-3 py-2">
        <button
          onClick={() => setCollapsed((c) => !c)}
          className="text-white/40 transition-colors hover:text-white/80"
          title={collapsed ? "Expand timeline" : "Collapse timeline"}>
          {collapsed ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>

        {!collapsed && (
          <>
            <button
              onClick={() =>
                isTimelinePlaying ? pauseTimeline() : playTimeline()
              }
              className="flex h-7 w-7 items-center justify-center rounded-full bg-white/[0.08] text-white/80 transition-all hover:bg-white/[0.16] hover:text-white"
              title={isTimelinePlaying ? "Pause" : "Play"}>
              {isTimelinePlaying ? (
                <Pause size={13} />
              ) : (
                <Play size={13} className="ml-0.5" />
              )}
            </button>
            <button
              onClick={stopTimeline}
              className="flex h-7 w-7 items-center justify-center rounded-full bg-white/[0.08] text-white/80 transition-all hover:bg-white/[0.16] hover:text-white"
              title="Stop (back to 0:00)">
              <Square size={11} />
            </button>

            <span className="w-28 text-[12px] text-white/70 tabular-nums">
              {fmtTime(timelineTime)} / {fmtTime(timelineDuration)}
            </span>

            <button
              onClick={() => {
                setDurationDraft(String(timelineDuration));
                setDurationOpen(true);
              }}
              className="flex h-7 items-center gap-1.5 rounded-full bg-white/[0.08] px-2.5 text-white/80 transition-all hover:bg-white/[0.16] hover:text-white"
              title="Timeline duration">
              <Settings size={13} />
              <span className="text-[11px] tabular-nums">
                {timelineDuration}s
              </span>
            </button>

            {tracks.length > 0 && (
              <button
                onClick={clearTimeline}
                className="ml-auto text-[11px] tracking-[0.06em] text-white/35 transition-colors hover:text-white/70">
                CLEAR ALL
              </button>
            )}
            <span className="text-[11px] tracking-[0.06em] text-white/25">
              TIMELINE
            </span>
          </>
        )}
      </div>

      {!collapsed && (
        // Fixed-height timeline block: parameter labels scroll vertically on
        // the left pane, the keyframe area scrolls both axes on the right;
        // wheel direction depends on the cursor zone (see the wheel effect)
        <div
          ref={zoneRef}
          className="flex h-[300px] border-t border-white/[0.07]">
          {/* Left pane: parameter labels — no background of its own: the
              panel root already paints the blurred glass across the whole
              section (a second translucent layer here would double-darken),
              and keyframes never render under it because the panes are
              separate siblings, not sticky overlays */}
          <div
            className="flex shrink-0 flex-col border-r border-white/[0.07]"
            style={{ width: LABEL_W }}>
            <div className="flex h-7 shrink-0 items-center border-b border-white/[0.07]">
              <span className="pl-3 text-[9px] tracking-[0.08em] text-white/25">
                TRACKS
              </span>
            </div>
            <div
              ref={labelsScrollRef}
              className="min-h-0 flex-1 [scrollbar-width:none] overflow-y-auto [&::-webkit-scrollbar]:hidden">
              {tracks.map((t) => (
                <TrackLabel key={t.paramId} paramId={t.paramId} />
              ))}
            </div>
          </div>

          {/* Right pane: ruler + keyframe lanes, scrolls x and y */}
          <div
            ref={scrollRef}
            className="min-w-0 flex-1 [scrollbar-width:none] overflow-auto [&::-webkit-scrollbar]:hidden">
            <div style={{ width: timelineDuration * PX_PER_SEC }}>
              {/* Ruler + playhead, sticky during vertical scroll */}
              <div className="sticky top-0 z-30 border-b border-white/[0.07]">
                <div
                  ref={rulerRef}
                  onPointerDown={startScrub}
                  // Clipped so the playhead cap cannot render left of the
                  // ruler's own edge (it would peek out beside the sticky
                  // corner when the playhead is at/near a scrolled-under time)
                  className="relative h-7 cursor-pointer overflow-hidden bg-white/[0.02] select-none"
                  style={{ width: timelineDuration * PX_PER_SEC }}>
                  {ticks.map((t, i) => {
                    // The final label sits left of its line so it does not
                    // overflow past the end of the timeline
                    const isLast = i === ticks.length - 1;
                    return (
                      <div
                        key={t}
                        className="absolute top-0 h-full border-l border-white/[0.09]"
                        style={{ left: t * PX_PER_SEC }}>
                        <span
                          className={`absolute top-0 text-[9px] text-white/35 tabular-nums ${
                            isLast ? "right-full pr-1 text-right" : "left-1"
                          }`}>
                          {fmtTime(t)}
                        </span>
                      </div>
                    );
                  })}
                  {/* Playhead */}
                  <div
                    className="pointer-events-none absolute top-0 h-full w-[2px] bg-white shadow-[0_0_8px_rgba(255,255,255,0.6)]"
                    style={{ left: timelineTime * PX_PER_SEC }}>
                    <div className="absolute -top-[1px] -left-[5px] h-[10px] w-[12px] rounded-b-sm bg-white" />
                  </div>
                </div>
              </div>

              {/* Keyframe lanes */}
              {tracks.length === 0 ? (
                <div className="flex h-8 items-center border-t border-white/[0.05] text-[11px] text-white/25">
                  <span className="pl-3">
                    No keyframes yet — use the ◆ button next to any parameter
                    slider to add keyframes at the playhead
                  </span>
                </div>
              ) : (
                tracks.map((t) => (
                  <TrackRow
                    key={t.paramId}
                    paramId={t.paramId}
                    duration={timelineDuration}
                  />
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Duration settings modal — portaled to body: the panel's
          backdrop-filter makes it the containing block for position:fixed,
          which would pin the modal to the panel instead of the viewport */}
      {durationOpen &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-center justify-center">
            <div
              className="absolute inset-0 bg-black/80 backdrop-blur-sm"
              onClick={() => setDurationOpen(false)}
            />
            <div className="relative z-10 w-full max-w-xs border border-white/[0.1] bg-black p-4 uppercase">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-medium tracking-[0.08em] text-white">
                  TIMELINE DURATION
                </span>
                <button
                  onClick={() => setDurationOpen(false)}
                  className="text-white/40 transition-colors hover:text-white">
                  <X size={14} />
                </button>
              </div>
              <div className="mt-4 flex items-center gap-2">
                <input
                  type="number"
                  min={TIMELINE_MIN_DURATION}
                  max={TIMELINE_MAX_DURATION}
                  step={1}
                  value={durationDraft}
                  onChange={(e) => setDurationDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") saveDuration();
                    if (e.key === "Escape") setDurationOpen(false);
                  }}
                  autoFocus
                  className="w-full border border-white/[0.15] bg-white/[0.06] px-2 py-2 text-[13px] text-white tabular-nums outline-none focus:border-white/40"
                />
                <span className="text-[12px] tracking-[0.06em] text-white/40">
                  SEC
                </span>
              </div>
              <p className="mt-2 text-[10px] text-white/30 normal-case">
                {TIMELINE_MIN_DURATION}–{TIMELINE_MAX_DURATION} seconds
              </p>
              <button
                onClick={saveDuration}
                className="mt-4 w-full border border-white bg-white py-2 text-[12px] font-medium tracking-[0.08em] text-black transition-colors hover:bg-neutral-200">
                SAVE
              </button>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}

export default TimelinePanel;
