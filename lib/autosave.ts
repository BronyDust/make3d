// Debounced autosave of the project into the Origin Private File System
// (OPFS). Every store change while a project is open schedules a write
// 5 seconds in the future; further changes push that deadline back, so a
// burst of edits results in a single write of the final state.

import { create } from "zustand";
import { toast } from "sonner";
import {
  PROJECT_FILE_EXTENSION,
  applyProjectPatches,
  decodeProject,
  encodeProject,
  openProjectFile,
} from "@/lib/project-file";
import { useEditorStore } from "@/lib/store";

/**
 * Saving indicator state. Kept in a separate store on purpose: flipping a
 * flag in the editor store would trigger its autosave subscription and
 * re-arm writes endlessly.
 */
export const useAutosaveStore = create<{ isSaving: boolean }>(() => ({
  isSaving: false,
}));

const AUTOSAVE_DIR = "projects";
const AUTOSAVE_FILE = `autosave${PROJECT_FILE_EXTENSION}`;
const AUTOSAVE_DELAY_MS = 2000;
// Async OPFS writes don't reliably complete once the page starts unloading,
// so a pending final write is also stashed synchronously (localStorage) and
// promoted back into OPFS on the next mount. The stash always holds the
// newest complete state, so restore prefers it while it exists.
const STASH_KEY = "make3d.autosave.stash";

let timer: ReturnType<typeof setTimeout> | null = null;
let availabilityWarned = false;
let restoreAttempted = false;

const toBase64 = (bytes: Uint8Array): string => {
  let binary = "";
  for (let i = 0; i < bytes.length; i++)
    binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
};

const fromBase64 = (base64: string): Uint8Array => {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
};

/** OPFS is unavailable in some browsers (e.g. Firefox < 111) or contexts. */
async function getAutosaveFileHandle(): Promise<FileSystemFileHandle | null> {
  if (typeof navigator === "undefined" || !navigator.storage?.getDirectory) {
    if (!availabilityWarned) {
      availabilityWarned = true;
      const reason =
        typeof window !== "undefined" && !window.isSecureContext
          ? "the page is not in a secure context (open via localhost or https)"
          : "OPFS is not supported in this browser";
      console.warn(`Autosave unavailable: ${reason}`);
      toast.error(`AUTOSAVE OFF — ${reason.toUpperCase()}`);
    }
    return null;
  }
  const root = await navigator.storage.getDirectory();
  const dir = await root.getDirectoryHandle(AUTOSAVE_DIR, { create: true });
  return dir.getFileHandle(AUTOSAVE_FILE, { create: true });
}

// A real write finishes in a few milliseconds — without a floor, isSaving
// flips true→false between renders and the spinner never becomes visible.
const MIN_SPINNER_MS = 700;
let activeWrites = 0;

/** Serialize the current editor state and write it to OPFS. */
export async function writeAutosave(): Promise<void> {
  activeWrites++;
  useAutosaveStore.setState({ isSaving: true });
  const startedAt = Date.now();
  try {
    const handle = await getAutosaveFileHandle();
    if (!handle) return;
    const bytes = encodeProject(useEditorStore.getState());
    const writable = await handle.createWritable();
    await writable.write(bytes as unknown as BlobPart);
    await writable.close();
    // The stash is now redundant — OPFS holds the same (or newer) bytes
    try {
      localStorage.removeItem(STASH_KEY);
    } catch {}
  } catch (error) {
    console.error("Autosave failed:", error);
  } finally {
    const remaining = MIN_SPINNER_MS - (Date.now() - startedAt);
    if (remaining > 0) await new Promise((r) => setTimeout(r, remaining));
    activeWrites--;
    if (activeWrites === 0) useAutosaveStore.setState({ isSaving: false });
  }
}

/** Push the autosave deadline 5 seconds ahead; trailing call writes. */
export function scheduleAutosave(): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void writeAutosave();
  }, AUTOSAVE_DELAY_MS);
}

export function cancelScheduledAutosave(): void {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
}

/**
 * If a write is pending, perform it right now (used on page unload). The
 * async OPFS write is best-effort — the page can die before it completes —
 * so the same bytes are stashed synchronously into localStorage.
 */
export function flushAutosave(): void {
  if (!timer) return;
  clearTimeout(timer);
  timer = null;
  try {
    const bytes = encodeProject(useEditorStore.getState());
    localStorage.setItem(STASH_KEY, toBase64(bytes));
  } catch (error) {
    console.warn("Autosave stash failed:", error);
  }
  void writeAutosave();
}

/** Remove the autosaved file (e.g. after an explicit Reset). */
export async function clearAutosave(): Promise<void> {
  cancelScheduledAutosave();
  try {
    localStorage.removeItem(STASH_KEY);
  } catch {}
  try {
    const handle = await getAutosaveFileHandle();
    if (!handle) return;
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle(AUTOSAVE_DIR);
    await dir.removeEntry(AUTOSAVE_FILE);
  } catch {
    // Nothing saved yet — nothing to remove
  }
}

/**
 * Restore the autosaved session, if one exists. Returns false when there is
 * no autosave or it could not be decoded.
 */
export async function restoreAutosave(): Promise<boolean> {
  // StrictMode runs mount effects twice in dev — restore only once
  if (restoreAttempted) return false;
  restoreAttempted = true;
  // The unload stash is newest, then the OPFS file
  try {
    const stashed = localStorage.getItem(STASH_KEY);
    if (stashed) {
      applyProjectPatches(decodeProject(fromBase64(stashed)));
      // Persist the stashed state properly and drop the now-redundant stash
      void writeAutosave();
      return true;
    }
  } catch (error) {
    console.warn("Could not restore autosave stash:", error);
    try {
      localStorage.removeItem(STASH_KEY);
    } catch {}
  }
  try {
    const handle = await getAutosaveFileHandle();
    if (!handle) return false;
    const file = await handle.getFile();
    if (file.size === 0) return false;
    applyProjectPatches(await openProjectFile(file));
    return true;
  } catch (error) {
    // Incompatible version or corrupted file — start fresh
    console.warn("Could not restore autosave:", error);
    return false;
  }
}
