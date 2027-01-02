"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber/legacy";
import { HalfFloatType, NoToneMapping, Vector2 } from "three";
import type { Camera } from "three";
import {
  Effect,
  EffectComposer as Composer,
  EffectPass,
  Pass,
  RenderPass,
} from "postprocessing";
import type { EffectAttribute } from "postprocessing";

// Minimal replacement for @react-three/postprocessing's <EffectComposer>:
// that package is written for fiber 9 (numeric useFrame priority) and needs
// a patch on fiber 10. The effects themselves come straight from
// `postprocessing`; this only owns the composer, the render pass and
// grouping effects into passes, the same way the library does.
//
// Usage: <EffectComposer effects={[{ key, effect: BloomEffect, options, props }]} />
// - `options` go to the constructor once (blendFunction, premultiply, …)
// - `props` are applied live, "a-b" pierces into nested objects and a
//   `value` field (uniforms) is written through

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type EffectConstructor = new (options?: any) => Effect;

export type EffectSpec = {
  key: string;
  effect: EffectConstructor;
  options?: Record<string, unknown>;
  props?: Record<string, unknown>;
};

const CONVOLUTION = 2 as EffectAttribute;
const isConvolution = (effect: Effect) =>
  (effect.getAttributes() & CONVOLUTION) === CONVOLUTION;
const hasMainUv = (effect: Effect) =>
  /mainUv/.test(effect.getFragmentShader() ?? "");

// Same merge rules as the library's mergeMode="auto": consecutive effects
// share a pass unless two of them would fight over the input buffer
function buildPasses(effects: Effect[], camera: Camera) {
  const passes: Pass[] = [];
  for (let i = 0; i < effects.length; i++) {
    const group = [effects[i]];
    let convolution = isConvolution(effects[i]);
    let mainUv = hasMainUv(effects[i]);
    while (i + 1 < effects.length) {
      const next = effects[i + 1];
      const nextConvolution = isConvolution(next);
      const nextMainUv = hasMainUv(next);
      if (
        (convolution && nextConvolution) ||
        (convolution && nextMainUv) ||
        (mainUv && nextConvolution)
      )
        break;
      group.push(next);
      convolution ||= nextConvolution;
      mainUv ||= nextMainUv;
      i++;
    }
    passes.push(new EffectPass(camera, ...group));
  }
  return passes;
}

const setProp = (target: unknown, key: string, value: unknown) => {
  const parts = key.split("-");
  let node: Record<string, unknown> = target as Record<string, unknown>;
  for (const part of parts.slice(0, -1)) {
    if (node == null || typeof node !== "object") return;
    node = node[part] as Record<string, unknown>;
  }
  if (node == null) return;
  const last = parts[parts.length - 1];
  const current = node[last];
  if (current && typeof current === "object" && "value" in current) {
    // uniform
    (current as { value: unknown }).value = value;
  } else if (
    current instanceof Vector2 &&
    value instanceof Vector2
  ) {
    current.copy(value);
  } else {
    node[last] = value;
  }
};

const drawingBufferSize = new Vector2();

export function EffectComposer({
  effects,
  enabled = true,
  multisampling = 4,
  frameBufferType = HalfFloatType,
  autoClear = true,
}: {
  effects: EffectSpec[];
  enabled?: boolean;
  multisampling?: number;
  frameBufferType?: typeof HalfFloatType;
  autoClear?: boolean;
}) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const [composer, setComposer] = useState<Composer | null>(null);
  const appliedSize = useRef(new Vector2(-1, -1)).current;
  // effect key → instance, kept across renders
  const instances = useRef(new Map<string, Effect>()).current;

  useEffect(() => {
    const instance = new Composer(gl, {
      multisampling,
      frameBufferType,
    });
    instance.addPass(new RenderPass(scene, camera));
    setComposer(instance);
    // The composer renders the frame itself, in linear space
    const previousAutoClear = gl.autoClear;
    const previousToneMapping = gl.toneMapping;
    gl.autoClear = false;
    gl.toneMapping = NoToneMapping;
    return () => {
      gl.autoClear = previousAutoClear;
      gl.toneMapping = previousToneMapping;
      instance.dispose();
      setComposer(null);
    };
  }, [gl, scene, camera, multisampling, frameBufferType]);

  // create / update / dispose effect instances
  useLayoutEffect(() => {
    const alive = new Set<string>();
    for (const { key, effect, options, props } of effects) {
      alive.add(key);
      const existing = instances.get(key);
      let instance: Effect;
      if (existing instanceof effect) {
        instance = existing;
      } else {
        (existing as Effect | undefined)?.dispose();
        instance = new effect(options);
        instances.set(key, instance);
      }
      for (const [prop, value] of Object.entries(props ?? {}))
        setProp(instance, prop, value);
    }
    for (const [key, instance] of instances)
      if (!alive.has(key)) {
        instance.dispose();
        instances.delete(key);
      }
  }, [effects, instances]);

  const passesKey = effects
    .map(({ key, effect }) => `${key}:${effect.name}`)
    .join("|");
  useLayoutEffect(() => {
    if (!composer) return;
    const passes = buildPasses(
      effects.map(({ key }) => instances.get(key)!).filter(Boolean),
      camera,
    );
    for (const pass of passes) composer.addPass(pass);
    return () => {
      for (const pass of passes) {
        composer.removePass(pass);
        if (pass instanceof EffectPass)
          (pass as unknown as { setEffects(e: Effect[]): void }).setEffects([]);
        pass.dispose();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [composer, camera, passesKey]);

  useFrame(
    (_, delta) => {
      if (!composer) return;
      gl.getDrawingBufferSize(drawingBufferSize);
      if (!appliedSize.equals(drawingBufferSize)) {
        appliedSize.copy(drawingBufferSize);
        composer.setSize(drawingBufferSize.x, drawingBufferSize.y);
      }
      const currentAutoClear = gl.autoClear;
      gl.autoClear = autoClear;
      composer.render(delta);
      gl.autoClear = currentAutoClear;
    },
    enabled ? { phase: "render" } : { phase: "update" },
  );

  return null;
}
