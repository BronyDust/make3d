import { useCallback, useSyncExternalStore } from "react";

// Stable no-op subscription for client-only values that never change
const subscribeNoop = () => () => {};

export function useMobileDetection(breakpoint = 768) {
  // Viewport width as an external store: no setState-in-effect needed
  const isMobile = useSyncExternalStore(
    subscribeViewport,
    () => window.innerWidth < breakpoint,
    () => false,
  );

  // User's explicit "continue on mobile" preference in localStorage
  const continueOnMobile = useSyncExternalStore(
    subscribeStorage,
    () => localStorage.getItem("continueOnMobile") === "true",
    () => false,
  );

  // Function to handle continuing on mobile
  const handleContinueOnMobile = useCallback(() => {
    localStorage.setItem("continueOnMobile", "true");
    notifyStorageSubscribers();
  }, []);

  // Function to clear mobile preference
  const clearMobilePreference = useCallback(() => {
    localStorage.removeItem("continueOnMobile");
    notifyStorageSubscribers();
  }, []);

  return {
    isMobile,
    continueOnMobile,
    handleContinueOnMobile,
    clearMobilePreference,
  };
}

export function useSafariDetection() {
  return useSyncExternalStore(
    subscribeNoop,
    () =>
      /Safari/.test(window.navigator.userAgent) &&
      !/Chrome/.test(window.navigator.userAgent) &&
      !/Edge/.test(window.navigator.userAgent),
    () => false,
  );
}

export function useIOSDetection() {
  return useSyncExternalStore(
    subscribeNoop,
    () => /iPad|iPhone|iPod/.test(window.navigator.userAgent),
    () => false,
  );
}

export function useFullscreenSupport() {
  return useSyncExternalStore(
    subscribeNoop,
    () => {
      const doc = document as Document & Record<string, unknown>;
      return !!(
        document.fullscreenEnabled ||
        doc.webkitFullscreenEnabled ||
        doc.mozFullScreenEnabled ||
        doc.msFullscreenEnabled
      );
    },
    () => false,
  );
}

function subscribeViewport(onChange: () => void) {
  window.addEventListener("resize", onChange);
  return () => window.removeEventListener("resize", onChange);
}

// localStorage is not reactive, so keep a small subscriber set that is
// notified when this hook writes the preference (the "storage" event only
// fires in other tabs)
const storageSubscribers = new Set<() => void>();

function subscribeStorage(onChange: () => void) {
  storageSubscribers.add(onChange);
  window.addEventListener("storage", onChange);
  return () => {
    storageSubscribers.delete(onChange);
    window.removeEventListener("storage", onChange);
  };
}

function notifyStorageSubscribers() {
  storageSubscribers.forEach((notify) => notify());
}
