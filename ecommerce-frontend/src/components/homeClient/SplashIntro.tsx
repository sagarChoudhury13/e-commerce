"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { motion, useAnimationControls } from "motion/react";

const SESSION_KEY = "shopxyz-intro-played";
const MIN_HOLD_MS = 1000;
const MAX_HOLD_MS = 2800;

// DatDo (datdo.info) intro timings, adapted:
// loader ink-fill glides at .45s, phase 1 (logo to top-centre) is 1.2s,
// phase 2 (panel push) starts at 70% of phase 1 and runs 1.2s.
const FILL_MS = 450;
const PHASE1_MS = 1200;
const PHASE2_DELAY_MS = Math.round(PHASE1_MS * 0.7); // 840ms
const PHASE2_MS = 1200;
const EXIT_MS = PHASE2_DELAY_MS + PHASE2_MS;
const PHASE2_AT = PHASE2_DELAY_MS / EXIT_MS;
// Phase 1: power4.inOut-like. Phase 2: the push curve.
const EASE_UP: [number, number, number, number] = [0.77, 0, 0.175, 1];
const EASE_PUSH: [number, number, number, number] = [0.76, 0, 0.24, 1];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function subscribeNoop() {
  return () => {};
}

function getSkipSnapshot() {
  try {
    return (
      window.sessionStorage.getItem(SESSION_KEY) === "1" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  } catch {
    return false;
  }
}

function getServerSnapshot() {
  return false;
}

interface SplashIntroProps {
  /** True once the landing's own loading (trending fetch) has settled. */
  ready: boolean;
  /** Fired when phase 2 launches (the landing panel starts sliding in). */
  onExitStart?: () => void;
  onFinish?: (skipped: boolean) => void;
}

export function SplashIntro({ ready, onExitStart, onFinish }: SplashIntroProps) {
  // True when already played this tab session or reduced motion is preferred.
  // Hydration-safe: server snapshot is false, client snapshot takes over after.
  const shouldSkip = useSyncExternalStore(
    subscribeNoop,
    getSkipSnapshot,
    getServerSnapshot
  );

  const [filling, setFilling] = useState(false);
  const [exitStarted, setExitStarted] = useState(false);
  const [finished, setFinished] = useState(false);
  const [fontsReady, setFontsReady] = useState(false);
  const logoControls = useAnimationControls();
  const curtainControls = useAnimationControls();

  const phase: "hold" | "exiting" | "done" =
    shouldSkip || finished ? "done" : exitStarted ? "exiting" : "hold";

  // Loader ink-fill: fonts ready = 45%, landing ready / exit = 100%.
  // The filled layer clips left -> right with a .45s glide, like DatDo's --p.
  const progress = filling || ready ? 100 : fontsReady ? 45 : 0;

  const logoRef = useRef<HTMLDivElement>(null);
  const mountTimeRef = useRef(0);
  const exitStartedRef = useRef(false);
  const holdDispatchedRef = useRef(false);
  const readyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const capTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Keep callbacks in refs so timers/animations register once, not per render.
  const onExitStartRef = useRef(onExitStart);
  const onFinishRef = useRef(onFinish);
  useEffect(() => {
    onExitStartRef.current = onExitStart;
    onFinishRef.current = onFinish;
  });

  // Notify the parent when the intro is skipped.
  useEffect(() => {
    if (shouldSkip) onFinishRef.current?.(true);
  }, [shouldSkip]);

  // Tell the navbar (in the layout) to hide in place under the curtain.
  // It stays visible on any page/session where this intro never holds.
  useEffect(() => {
    if (phase !== "hold" || holdDispatchedRef.current) return;
    holdDispatchedRef.current = true;
    window.dispatchEvent(new Event("shopxyz:intro-hold"));
  }, [phase]);

  // Fonts milestone for the loader fill.
  useEffect(() => {
    let cancelled = false;
    document.fonts?.ready.then(
      () => {
        if (!cancelled) setFontsReady(true);
      },
      () => {}
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const finish = useCallback(() => {
    try {
      window.sessionStorage.setItem(SESSION_KEY, "1");
    } catch {
      // Storage can be unavailable (private mode); the intro just replays.
    }
    // Safety net: always return the navbar to visible, even on early exit.
    window.dispatchEvent(new Event("shopxyz:intro-end"));
    setFinished(true);
    onFinishRef.current?.(false);
  }, []);

  const startExit = useCallback(async () => {
    if (exitStartedRef.current) return;
    exitStartedRef.current = true;

    const logoEl = logoRef.current;
    const targetEl = document.querySelector<HTMLElement>("#shopxyz-brand");

    if (!logoEl || !targetEl) {
      finish();
      return;
    }

    const logoRect = logoEl.getBoundingClientRect();
    const targetRect = targetEl.getBoundingClientRect();
    const logoCenterX = logoRect.left + logoRect.width / 2;
    const logoCenterY = logoRect.top + logoRect.height / 2;

    // The navbar is mid-transition at translateY(-16px), so the brand's
    // measured rect sits 16px above its final slot. Compensate for the
    // navbar's own transform so the logo flies to the final position.
    let navTx = 0;
    let navTy = 0;
    const navEl = targetEl.closest("nav");
    if (navEl) {
      const t = getComputedStyle(navEl).transform;
      const m = t && t !== "none" ? t.match(/matrix(?:3d)?\(([^)]+)\)/) : null;
      if (m) {
        const p = m[1].split(",").map(Number);
        if (p.length === 16) {
          navTx = p[12];
          navTy = p[13];
        } else if (p.length === 6) {
          navTx = p[4];
          navTy = p[5];
        }
      }
    }
    const targetCenterX = targetRect.left + targetRect.width / 2 - navTx;
    const targetCenterY = targetRect.top + targetRect.height / 2 - navTy;

    const dx = targetCenterX - logoCenterX;
    const dy = targetCenterY - logoCenterY; // reaches the navbar row (top-centre) in phase 1

    // Let the ink fill glide to 100% before anything moves (DatDo settles 350ms).
    setFilling(true);
    await sleep(FILL_MS);

    // Phase 1 starts now: the logo's full timeline (rise, then travel)
    // begins here so its segments stay aligned with phases 1 and 2.
    const logoAnim = logoControls.start({
      x: [0, 0, dx],
      y: [0, dy, dy],
      // Fade out only in the last stretch so the splash logo crossfades
      // into the identical navbar logo underneath instead of snapping off.
      opacity: [1, 1, 0],
      transition: {
        duration: EXIT_MS / 1000,
        times: [0, PHASE2_AT, 1],
        ease: [EASE_UP, EASE_PUSH],
        opacity: { duration: EXIT_MS / 1000, times: [0, 0.88, 1] },
      },
    });

    // Phase 2 at 70% of phase 1: curtain fades out in place
    // (Curtains:fade), landing (parent) fades in, navbar fades/drops
    // in in place — all synced with the logo's leftward leg, which
    // lands in the navbar slot as they finish.
    await sleep(PHASE2_DELAY_MS);
    setExitStarted(true);
    onExitStartRef.current?.();
    window.dispatchEvent(new Event("shopxyz:intro-phase2"));

    const curtainAnim = curtainControls.start({
      opacity: 0,
      transition: { duration: PHASE2_MS / 1000, ease: EASE_PUSH },
    });

    await Promise.all([logoAnim, curtainAnim]);

    finish();
  }, [finish, logoControls, curtainControls]);

  // Stamp the mount time used for the minimum-hold calculation (runs before
  // the ready/cap effects below).
  useEffect(() => {
    if (phase !== "hold") return;
    if (mountTimeRef.current === 0) mountTimeRef.current = Date.now();
  }, [phase]);

  // Exit as soon as the landing is ready, respecting the minimum hold.
  useEffect(() => {
    if (phase !== "hold" || !ready) return;
    const elapsed = Date.now() - mountTimeRef.current;
    const wait = Math.max(0, MIN_HOLD_MS - elapsed);
    readyTimerRef.current = setTimeout(() => {
      void startExit();
    }, wait);
    return () => {
      if (readyTimerRef.current) clearTimeout(readyTimerRef.current);
    };
  }, [phase, ready, startExit]);

  // Hard cap: never trap the user behind the curtain on a slow API.
  useEffect(() => {
    if (phase !== "hold") return;
    capTimerRef.current = setTimeout(() => {
      void startExit();
    }, MAX_HOLD_MS);
    return () => {
      if (capTimerRef.current) clearTimeout(capTimerRef.current);
    };
  }, [phase, startExit]);

  // Lock scroll while the curtain is up.
  const locked = phase === "hold" || phase === "exiting";
  useEffect(() => {
    if (!locked) return;
    const prevOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.documentElement.style.overflow = prevOverflow;
    };
  }, [locked]);

  if (phase === "done") return null;

  return (
    <div
      aria-hidden="true"
      className={`fixed inset-0 z-100 ${phase === "exiting" ? "pointer-events-none" : ""}`}
    >
      {/* White curtain panel: stays in place and fades out uniformly in
          phase 2 (Curtains:fade) while the landing underneath fades in
          and the navbar transitions in place */}
      <motion.div
        className="absolute inset-0 bg-white"
        animate={curtainControls}
        initial={{ opacity: 1 }}
      />

      {/* Logo: constant navbar size, mix-blend-difference like DatDo —
          black on the white curtain, light once it lands on the dark navbar.
          The ink fill is a clipped white layer over a grey base, gliding
          left -> right with load progress. */}
      <div className="absolute inset-0 flex items-center justify-center">
        <motion.div
          ref={logoRef}
          animate={logoControls}
          className="relative text-xl font-bold tracking-tight select-none mix-blend-difference"
        >
          <span className="text-[#bcbcbc]">SHOP XYZ</span>
          <span
            className="absolute inset-0 text-white"
            style={{
              clipPath: `inset(0 ${100 - progress}% 0 0)`,
              transition: `clip-path ${FILL_MS}ms ease-out`,
            }}
          >
            SHOP XYZ
          </span>
        </motion.div>
      </div>
    </div>
  );
}
