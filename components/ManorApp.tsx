'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Eye,
  GitBranch,
  Home,
  Moon,
  Paintbrush,
  Palette,
  RotateCcw,
  Sparkles,
  Sun,
  X,
  Sunrise,
  Type,
  UserRound,
  Volume2,
  VolumeX,
  ShieldCheck,
  Youtube,
} from 'lucide-react';
import {
  ITEM_CATALOG,
  OBSERVATORY_ROOM,
} from '@/lib/default-data';
import {
  applyThemeToManorState,
  getManorTheme,
  MANOR_THEMES,
  ManorThemeId,
} from '@/lib/themes';
import {
  CameraPreset,
  ChatMessage,
  FairyExpression,
  FloorViewMode,
  ItemCatalogType,
  LightingMood,
  ManorRoom,
  ManorState,
  RoomItem,
  StateGraphWorkflow,
} from '@/lib/types';
import {
  clearCustomGlb,
  loadCustomGlb,
  saveCustomGlb,
} from '@/lib/adapters/glb-storage';
import { CustomizeDrawer } from './CustomizeDrawer';
import { ChildLauncher, nextChildAvatar } from './ChildLauncher';
import { TouchNavigationPad } from './TouchNavigationPad';
import {
  detectTouchNavigation,
  type TouchNavigationDirection,
} from '@/lib/application/touch-navigation';
import { ParentalGate } from './ParentalGate';
import { FairyChatBox } from './FairyChatBox';
import { FairyDrawer } from './FairyDrawer';
import { KnowledgeDrawer } from './KnowledgeDrawer';
import { ProfileDrawer } from './ProfileDrawer';
import { VideoSettingsDrawer } from './VideoSettingsDrawer';
import { ChildVideoPlayer } from './ChildVideoPlayer';
import {
  FairyInteractionMode,
  ManorViewport,
  ManorViewportHandle,
} from './ManorViewport';
import { WorkflowDrawer } from './WorkflowDrawer';
import { applySuggestedAction, applySuggestedUpdate } from '@/lib/application/actions/suggestions';
import { applyGraphEdit } from '@/lib/application/actions/graph-edit';
import { safeExternalUrl } from '@/lib/application/child-links';
import { childAccentTextColor } from '@/lib/application/child-appearance';
import {
  CHILD_PREFERENCES_KEY,
  DEFAULT_CHILD_PREFERENCES,
  parseChildPreferences,
  type ChildActivityId,
  type ChildPreferences,
} from '@/lib/application/child-preferences';
import {
  CHILD_DEFAULT_ROOM_ID,
  CHILD_WORKFLOW_NODE_IDS,
  isChildRoomId,
} from '@/lib/application/child-scope-contract';
import { CHILD_DELETION_CAVEAT } from '@/lib/application/child-privacy-copy';
import { createChildDefaultState } from '@/lib/application/child-default-state';
import { resetBuiltInItemLayout } from '@/lib/application/item-layout';
import { createUUID } from '@/lib/application/uuid';

type OpenDrawer = 'knowledge' | 'customize' | 'fairy' | 'workflow' | 'profile' | 'video' | null;
type ParentGateAction = () => void | Promise<void>;

/** A fresh, non-persisted child surface; never use saved manor chat/history. */
function makeChildState(): ManorState {
  return createChildDefaultState();
}

/** P10 — gentle, kid-only ambient nudge lines shown when the child goes idle. */
const IDLE_NUDGE_MS = 3 * 60_000;
const FAIRY_NUDGES = [
  "Hi friend! Want to tell me what you're working on? ✨",
  "Tap the fairy if you'd like a little idea to try. 🌟",
  "I'm right here whenever you want to explore something new!",
  'Psst — you can draw me a picture and I can help with it! 🎨',
  "What's one small thing you'd like to learn today? 📚",
];

export function ManorApp() {
  const viewportRef = useRef<ManorViewportHandle | null>(null);
  const [state, setState] = useState<ManorState>(() => makeChildState());
  const childStateRef = useRef<ManorState>(makeChildState());
  const surfaceRef = useRef<'child' | 'adult'>('child');
  const surfaceGenerationRef = useRef(0);
  const [sessionReady, setSessionReady] = useState(false);
  const [adultAuthenticated, setAdultAuthenticated] = useState(false);
  const [childSessionExpiresAt, setChildSessionExpiresAt] = useState<number | null>(null);
  const sessionBootstrapStartedRef = useRef(false);
  /**
   * True ONLY after a successful 2xx hydration (F-02). Auto-save stays
   * disarmed until this flips — a failed GET must never arm a PUT that
   * would overwrite SQLite with DEFAULT_MANOR_STATE.
   */
  const [dbHydrated, setDbHydrated] = useState(false);
  const [saveLabel, setSaveLabel] = useState<'Synced' | 'Saving' | 'Offline' | 'Conflict'>('Synced');
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [saveConflict, setSaveConflict] = useState(false);
  const [childPreferences, setChildPreferences] = useState<ChildPreferences>(DEFAULT_CHILD_PREFERENCES);
  const [childPreferencesLoaded, setChildPreferencesLoaded] = useState(false);
  const [touchNavigationDetected, setTouchNavigationDetected] = useState(false);
  const touchDirectionsRef = useRef<Partial<Record<TouchNavigationDirection, boolean>>>({});

  const [activeRoomId, setActiveRoomId] = useState<string>('atelier');
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [floorView, setFloorView] = useState<FloorViewMode>('all');
  const [lightingMood, setLightingMood] = useState<LightingMood>('daylight');
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('diorama');
  const [openDrawer, setOpenDrawer] = useState<OpenDrawer>(null);
  const [fairyChatOpen, setFairyChatOpen] = useState(false);
  const [roomPickerOpen, setRoomPickerOpen] = useState(false);
  const [videoPlayerOpen, setVideoPlayerOpen] = useState(false);
  const [launcherHidden, setLauncherHidden] = useState(false);
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const [dockOpen, setDockOpen] = useState(true);
  const [customGlbBuffer, setCustomGlbBuffer] = useState<ArrayBuffer | null>(null);

  const [isRunningAgent, setIsRunningAgent] = useState(false);
  const [activeNodeId, setActiveNodeId] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [parentAccessOpen, setParentAccessOpen] = useState(false);
  const [parentGateOpen, setParentGateOpen] = useState(false);
  const parentGateSuccessRef = useRef<ParentGateAction | null>(null);
  const parentGateCancelRef = useRef<ParentGateAction | null>(null);
  const [launcherPrompt, setLauncherPrompt] = useState<{ id: number; text: string } | null>(null);
  const launcherPromptIdRef = useRef(0);
  const agentRunLockRef = useRef(false);
  const agentCooldownTimerRef = useRef<number | null>(null);

  const scheduleAgentRunUnlock = useCallback(() => {
    if (agentCooldownTimerRef.current !== null) window.clearTimeout(agentCooldownTimerRef.current);
    agentCooldownTimerRef.current = window.setTimeout(() => {
      agentRunLockRef.current = false;
      agentCooldownTimerRef.current = null;
      setIsRunningAgent(false);
    }, 300);
  }, []);

  useEffect(() => () => {
    if (agentCooldownTimerRef.current !== null) window.clearTimeout(agentCooldownTimerRef.current);
  }, []);

  // This is a presentation/accessibility flag only. Authorization is derived
  // by the server from the adult or child session on each API request.
  const kidMode = true;
  const [showTour, setShowTour] = useState(false);
  const comfortableText = childPreferences.bigText;
  const soundEnabled = childPreferences.soundEnabled;
  // P7: transient celebration state drives the fairy's existing 'happy' expression.
  const [celebrating, setCelebrating] = useState(false);
  const celebrateTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Show the first-run tour once, until the child dismisses it (localStorage flag).
  useEffect(() => {
    try {
      if (!localStorage.getItem('manor.tourDone')) setShowTour(true);
    } catch {
      setShowTour(true);
    }
  }, []);

  useEffect(() => {
    try {
      setChildPreferences(parseChildPreferences(localStorage.getItem(CHILD_PREFERENCES_KEY)));
    } catch {
      setChildPreferences(DEFAULT_CHILD_PREFERENCES);
    }
    setChildPreferencesLoaded(true);
  }, []);

  useEffect(() => {
    if (!childPreferencesLoaded) return;
    try {
      localStorage.setItem(CHILD_PREFERENCES_KEY, JSON.stringify(childPreferences));
    } catch {
      // Child preferences are optional if browser storage is unavailable.
    }
  }, [childPreferences, childPreferencesLoaded]);

  useEffect(() => {
    const queries = ['(pointer: coarse)', '(any-pointer: coarse)'].map((query) =>
      window.matchMedia(query),
    );
    const updateDetection = () => {
      setTouchNavigationDetected(
        detectTouchNavigation(window.navigator, (query) => window.matchMedia(query)),
      );
    };
    updateDetection();
    queries.forEach((query) => query.addEventListener('change', updateDetection));
    return () => {
      queries.forEach((query) => query.removeEventListener('change', updateDetection));
    };
  }, []);

  // P7: briefly show the happy/celebration expression + sparkle burst on kid wins.
  const celebrate = useCallback(() => {
    if (!kidMode) return;
    setCelebrating(true);
    if (celebrateTimer.current) clearTimeout(celebrateTimer.current);
    celebrateTimer.current = setTimeout(() => setCelebrating(false), 2000);
  }, [kidMode]);

  useEffect(() => {
    return () => {
      if (celebrateTimer.current) clearTimeout(celebrateTimer.current);
    };
  }, []);

  // P10: ambient idle fairy nudges — gentle, kid-only, ≤1 every ~3 min, and
  // always dismissible. Pure CSS float animation; JS only decides *when* to
  // show one and advances the queue.
  const [nudge, setNudge] = useState<string | null>(null);
  const lastActivityRef = useRef<number>(Date.now());
  const lastNudgeAtRef = useRef<number>(0);
  const nudgeSeedRef = useRef<number>(-1);

  const markActivity = useCallback(() => {
    lastActivityRef.current = Date.now();
    // Dismissing/re-engaging clears any current nudge.
    setNudge((cur) => (cur ? null : cur));
  }, []);

  useEffect(() => {
    if (!kidMode) {
      setNudge(null);
      return;
    }
    const onActivity = () => markActivity();
    window.addEventListener('pointerdown', onActivity, { passive: true });
    window.addEventListener('keydown', onActivity);
    const tick = window.setInterval(() => {
      const now = Date.now();
      const idleFor = now - lastActivityRef.current;
      const sinceLastNudge = now - lastNudgeAtRef.current;
      // Only nudge when idle long enough AND enough cooldown since the last one,
      // and never while the fairy is busy or celebrating.
      if (
        idleFor >= IDLE_NUDGE_MS &&
        sinceLastNudge >= IDLE_NUDGE_MS &&
        !isRunningAgent &&
        !celebrating
      ) {
        let idx = Math.floor(Math.random() * FAIRY_NUDGES.length);
        if (FAIRY_NUDGES.length > 1 && idx === nudgeSeedRef.current) {
          idx = (idx + 1) % FAIRY_NUDGES.length;
        }
        nudgeSeedRef.current = idx;
        lastNudgeAtRef.current = now;
        setNudge(FAIRY_NUDGES[idx]);
      }
    }, 30_000);
    return () => {
      window.removeEventListener('pointerdown', onActivity);
      window.removeEventListener('keydown', onActivity);
      window.clearInterval(tick);
    };
  }, [kidMode, isRunningAgent, celebrating, markActivity]);

  const saveTimerRef = useRef<number | null>(null);
  const skipNextSaveRef = useRef(true);
  /** Monotonic base revision from the last GET/PUT (optimistic concurrency). */
  const revisionRef = useRef<number>(0);
  /** Single-flight save queue: latest state wins, requests never overlap. */
  const saveInFlightRef = useRef(false);
  const pendingSaveRef = useRef<ManorState | null>(null);
  const saveBlockedRef = useRef(false);

  const activeTheme = getManorTheme(state.themeId);
  const pendingHitlMessage =
    [...state.chatHistory]
      .reverse()
      .find((m) => m.hitl && m.hitl.status === 'pending') ?? null;
  const hasPendingHitl = Boolean(pendingHitlMessage);
  const childLauncherVisible =
    kidMode &&
    childPreferencesLoaded &&
    !launcherHidden &&
    !parentAccessOpen &&
    !fairyChatOpen &&
    !videoPlayerOpen &&
    openDrawer === null &&
    !showTour;
  const childLauncherReopenVisible =
    kidMode &&
    childPreferencesLoaded &&
    launcherHidden &&
    !parentAccessOpen &&
    !fairyChatOpen &&
    !videoPlayerOpen &&
    openDrawer === null &&
    !showTour;
  // Offer movement only while roaming; launchers, chat, and drawers stay clear.
  const touchNavigationAvailable = childLauncherReopenVisible;
  const navigationPadVisible =
    childPreferences.navigationPadVisible ?? touchNavigationDetected;
  const childChatDocked = kidMode && !parentAccessOpen && !videoPlayerOpen && fairyChatOpen;

  const fairyInteractionMode: FairyInteractionMode = childLauncherVisible
    ? 'launcher'
    : childChatDocked
      ? 'child-chat'
      : hasPendingHitl
        ? 'hitl'
        : fairyChatOpen
          ? 'chat'
          : 'roam';

  const fairyExpression: FairyExpression = hasPendingHitl
    ? 'curious'
    : isRunningAgent
      ? 'thinking'
      : celebrating
        ? 'happy'
        : fairyChatOpen
          ? 'happy'
          : 'normal';

  // Adult state is hydrated only after the server has authenticated an adult.
  // Auto-save is armed ONLY by a successful 2xx parse (F-02).
  const hydrateManorState = useCallback(async (): Promise<boolean> => {
    const generation = surfaceGenerationRef.current;
    const isCurrent = () =>
      generation === surfaceGenerationRef.current && surfaceRef.current === 'adult';
    if (!isCurrent()) return false;
    try {
      const res = await fetch('/api/manor', { cache: 'no-store' });
      if (!isCurrent()) return false;
      if (res.status === 401) {
        setAdultAuthenticated(false);
        throw new Error('Parent authentication is required to load the saved manor.');
      }
      if (!res.ok) throw new Error('Could not load saved manor from SQLite.');
      const data = (await res.json().catch(() => {
        throw new Error('Saved manor response was not valid JSON.');
      })) as ManorState;
      if (!isCurrent()) return false;
      if (!Array.isArray(data.rooms) || data.rooms.length === 0) {
        throw new Error('Saved manor state is empty or malformed.');
      }
      skipNextSaveRef.current = true;
      saveBlockedRef.current = false;
      setSaveConflict(false);
      setState(data);
      revisionRef.current = data.revision ?? 0;
      setActiveRoomId(data.rooms[0].id);
      setLightingMood(getManorTheme(data.themeId).lightingMood);
      setSaveLabel('Synced');
      setErrorBanner(null);
      setDbHydrated(true);
      // Restore the custom .glb binary from IndexedDB (Charter A3), but never
      // let a late read cross back into a newer child surface.
      if (data.fairy.customGlbName) {
        try {
          const buf = await loadCustomGlb();
          if (isCurrent() && buf) setCustomGlbBuffer(buf);
        } catch {
          // IndexedDB unavailable — built-in fairy keeps rendering; the
          // persisted filename stays visible in the drawer.
        }
      } else if (isCurrent()) {
        setCustomGlbBuffer(null);
      }
      return isCurrent();
    } catch (err) {
      if (!isCurrent()) return false;
      setSaveLabel('Offline');
      setDbHydrated(false);
      setErrorBanner(
        err instanceof Error
          ? `${err.message} Auto-save is paused to protect your data.`
          : 'Unable to reach SQLite database. Auto-save is paused to protect your data.',
      );
      return false;
    }
  }, []);

  const bootstrapSession = useCallback(async (): Promise<boolean> => {
    const generation = ++surfaceGenerationRef.current;
    sessionBootstrapStartedRef.current = true;
    saveBlockedRef.current = true;
    setActiveNodeId(null);
    scheduleAgentRunUnlock();
    setSessionReady(false);
    try {
      const res = await fetch('/api/session', { cache: 'no-store' });
      if (generation !== surfaceGenerationRef.current) return false;
      if (!res.ok) {
        if (res.status === 503) {
          const body = await res.json().catch(() => null) as { error?: unknown } | null;
          if (body?.error === 'Session authentication is not configured.') {
            throw new Error(
              'Pip session authentication is not configured. Set MANOR_API_TOKEN in .env.local and restart the server.',
            );
          }
        }
        throw new Error('Could not start a scoped Pip session.');
      }
      if (!window.isSecureContext) {
        throw new Error(
          'Phone chat requires HTTPS. Plain HTTP cannot store the Secure session cookie; open the laptop\'s HTTPS address and retry.',
        );
      }
      const data = await res.json() as {
        adultAuthenticated?: boolean;
        childSession?: { expiresAt?: number } | null;
      };
      if (generation !== surfaceGenerationRef.current) return false;
      const fresh = makeChildState();
      surfaceRef.current = 'child';
      childStateRef.current = fresh;
      setState(fresh);
      setParentAccessOpen(false);
      setOpenDrawer(null);
      setFairyChatOpen(false);
      setDbHydrated(false);
      setSaveConflict(false);
      setSaveLabel('Synced');
      setCustomGlbBuffer(null);
      setActiveRoomId('atelier');
      setLightingMood(getManorTheme(fresh.themeId).lightingMood);
      setFloorView('all');
      setCameraPreset('diorama');
      revisionRef.current = 0;
      skipNextSaveRef.current = true;
      saveBlockedRef.current = true;
      saveInFlightRef.current = false;
      pendingSaveRef.current = null;
      setAdultAuthenticated(data.adultAuthenticated === true);
      setChildSessionExpiresAt(
        typeof data.childSession?.expiresAt === 'number'
          ? data.childSession.expiresAt
          : null,
      );
      setErrorBanner(null);
      setSessionReady(true);
      return true;
    } catch (err) {
      if (generation !== surfaceGenerationRef.current) return false;
      setSessionReady(false);
      setDbHydrated(false);
      setSaveLabel('Offline');
      setErrorBanner(
        err instanceof Error
          ? err.message
          : 'Unable to start a scoped Pip session.',
      );
      return false;
    }
  }, [scheduleAgentRunUnlock]);

  useEffect(() => {
    // Bootstrap the child session, never the saved adult manor, on mount.
    const cancelled = { value: false };
    if (!sessionBootstrapStartedRef.current) {
      queueMicrotask(() => {
        if (!cancelled.value) void bootstrapSession();
      });
    }
    return () => {
      cancelled.value = true;
    };
  }, [bootstrapSession]);

  // Preserve the local child surface separately while the adult workspace is
  // hydrated. This effect never arms or performs a child autosave.
  useEffect(() => {
    if (surfaceRef.current === 'child') childStateRef.current = state;
  }, [state]);

  // 2. Serialized, debounced auto-save: pause on conflict rather than
  //    overwriting a newer whole-state snapshot from another client.
  // Latest-ref indirection so the queue can chain without a direct
  // self-reference inside the memoized callback (React Compiler rule).
  const flushSaveRef = useRef<(payload: ManorState) => Promise<void>>(
    async () => {},
  );

  const flushSave = useCallback(async (payload: ManorState) => {
    // A stale effect or an in-flight surface switch must never turn a child
    // local edit into a manor.db write.
    const generation = surfaceGenerationRef.current;
    const isCurrent = () =>
      generation === surfaceGenerationRef.current && surfaceRef.current === 'adult';
    if (!isCurrent()) return;
    const putOnce = async (): Promise<Response> =>
      fetch('/api/manor', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, revision: revisionRef.current }),
      });

    let failed = false;
    try {
      const res = await putOnce();
      if (!isCurrent()) return;
      if (res.status === 409) {
        failed = true;
        saveBlockedRef.current = true;
        pendingSaveRef.current = null;
        setDbHydrated(false);
        setSaveConflict(true);
        setSaveLabel('Conflict');
        setErrorBanner('The manor changed elsewhere. Auto-save is paused to protect both versions. Reloading discards your unsaved local changes.');
        return;
      }
      if (!res.ok) throw new Error('Failed to save manor changes.');
      const data = (await res.json()) as { revision?: number };
      if (typeof data.revision === 'number') revisionRef.current = data.revision;
    } catch (e) {
      if (!isCurrent()) return;
      failed = true;
      setSaveLabel('Offline');
      console.warn('[manor] flushSave failed:', e);
    } finally {
      if (!isCurrent()) return;
      saveInFlightRef.current = false;
      const next = pendingSaveRef.current;
      pendingSaveRef.current = null;
      if (next && !saveBlockedRef.current) {
        setSaveLabel('Saving');
        void flushSaveRef.current(next);
      } else if (!failed) {
        setSaveLabel('Synced');
      }
    }
  }, []);

  useEffect(() => {
    flushSaveRef.current = flushSave;
  }, [flushSave]);

  useEffect(() => {
    if (!dbHydrated || surfaceRef.current !== 'adult') return;
    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false;
      return;
    }
    setSaveLabel('Saving');
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      if (saveBlockedRef.current) return;
      if (saveInFlightRef.current) {
        pendingSaveRef.current = state;
        return;
      }
      saveInFlightRef.current = true;
      void flushSave(state);
    }, 650);
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [state, dbHydrated, flushSave]);

  // Warn before unloading while a save is still in flight.
  useEffect(() => {
    if (saveLabel !== 'Saving' && saveLabel !== 'Conflict' && !(saveLabel === 'Offline' && dbHydrated)) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [saveLabel, dbHydrated]);

  // Keyboard shortcut 'H' to toggle HUD dock (cinema mode) — never while
  // typing (inputs, textareas, selects) or editing rich text
  // (contenteditable), and never with a modifier held so Ctrl+H / Cmd+H
  // remain the browser's own shortcut (F-13).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (target?.isContentEditable) return;
      if (e.key.toLowerCase() === 'h') {
        setDockOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const updateRoom = useCallback(
    (roomId: string, updater: (room: ManorRoom) => ManorRoom) => {
      if (surfaceRef.current !== 'adult' || !parentAccessOpen) return;
      setState((prev) => {
        const oldRoom = prev.rooms.find((room) => room.id === roomId);
        if (!oldRoom) return prev;
        const updatedRoom = updater(oldRoom);
        const remainingNotes = new Set(updatedRoom.notes.map((note) => note.id));
        const deletedNotes = new Set(
          oldRoom.notes.filter((note) => !remainingNotes.has(note.id)).map((note) => note.id),
        );
        return {
          ...prev,
          rooms: prev.rooms.map((room) => (room.id === roomId ? updatedRoom : room)),
          items: deletedNotes.size
            ? prev.items.map((item) => {
                if (!item.linkedNoteId || !deletedNotes.has(item.linkedNoteId)) return item;
                const { linkedNoteId: _deleted, ...unlinked } = item;
                return unlinked;
              })
            : prev.items,
        };
      });
    },
    [parentAccessOpen],
  );

  const handleSelectRoom = useCallback((roomId: string) => {
    const adultSurface = surfaceRef.current === 'adult' && parentAccessOpen;
    if (!adultSurface && !isChildRoomId(roomId)) return;
    setActiveRoomId(roomId);
    viewportRef.current?.flyFairyToRoom(roomId);
    if (
      roomId === 'library' ||
      roomId === 'parlor' ||
      roomId === 'turret' ||
      roomId === 'atelier' ||
      roomId === 'observatory'
    ) {
      setCameraPreset(roomId);
    } else {
      viewportRef.current?.focusCameraPreset(roomId as CameraPreset);
    }
  }, [parentAccessOpen]);

  const openAdultWorkspace = useCallback(async (): Promise<boolean> => {
    if (surfaceRef.current === 'child') childStateRef.current = state;
    surfaceRef.current = 'adult';
    const generation = ++surfaceGenerationRef.current;
    saveBlockedRef.current = true;
    setActiveNodeId(null);
    scheduleAgentRunUnlock();
    saveInFlightRef.current = false;
    pendingSaveRef.current = null;
    const hydrated = await hydrateManorState();
    if (generation !== surfaceGenerationRef.current) return false;
    if (!hydrated) {
      surfaceRef.current = 'child';
      setParentAccessOpen(false);
      return false;
    }
    setParentAccessOpen(true);
    setDockOpen(true);
    return true;
  }, [hydrateManorState, scheduleAgentRunUnlock, state]);

  const requestParentGate = useCallback(
    (onApprove?: ParentGateAction, onCancel?: ParentGateAction) => {
      const approve = onApprove ?? (async () => { await openAdultWorkspace(); });
      if (adultAuthenticated) {
        void Promise.resolve(approve()).catch(() => {
          setErrorBanner('The parent action could not be completed.');
        });
        return;
      }
      parentGateSuccessRef.current = approve;
      parentGateCancelRef.current = onCancel ?? null;
      setParentGateOpen(true);
    },
    [adultAuthenticated, openAdultWorkspace],
  );

  const handleParentGateSuccess = useCallback(async () => {
    setAdultAuthenticated(true);
    setParentGateOpen(false);
    const action = parentGateSuccessRef.current;
    parentGateSuccessRef.current = null;
    parentGateCancelRef.current = null;
    try {
      if (action) await action();
      else await openAdultWorkspace();
    } catch {
      setErrorBanner('The parent action could not be completed.');
    }
  }, [openAdultWorkspace]);

  const handleParentGateCancel = useCallback(() => {
    setParentGateOpen(false);
    const cancel = parentGateCancelRef.current;
    parentGateSuccessRef.current = null;
    parentGateCancelRef.current = null;
    void Promise.resolve(cancel?.()).catch(() => {
      setErrorBanner('The parent action could not be completed.');
    });
  }, []);

  const closeParentAccess = useCallback(async (): Promise<boolean> => {
    const generation = surfaceGenerationRef.current;
    if (surfaceRef.current === 'adult') {
      try {
        const res = await fetch('/api/parent/session', {
          method: 'DELETE',
          keepalive: true,
        });
        if (!res.ok) throw new Error('Parent logout failed.');
      } catch {
        if (generation === surfaceGenerationRef.current) {
          setErrorBanner(
            'Parent tools are still unlocked because logout failed. Check your connection and try closing again.',
          );
        }
        return false;
      }
    }
    if (generation !== surfaceGenerationRef.current) return false;
    const child = childStateRef.current;
    surfaceGenerationRef.current += 1;
    surfaceRef.current = 'child';
    // The separate child cookie remains valid only for the scoped child API.
    setAdultAuthenticated(false);
    setActiveNodeId(null);
    scheduleAgentRunUnlock();
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    setParentAccessOpen(false);
    setVideoPlayerOpen(false);
    setState(child);
    setDbHydrated(false);
    setSaveConflict(false);
    setSaveLabel('Synced');
    setCustomGlbBuffer(null);
    setActiveRoomId(CHILD_DEFAULT_ROOM_ID);
    setLightingMood(getManorTheme(child.themeId).lightingMood);
    setOpenDrawer(null);
    setSelectedItemId(null);
    setThemeMenuOpen(false);
    setConfirmReset(false);
    setDockOpen(false);
    setErrorBanner(null);
    skipNextSaveRef.current = true;
    saveBlockedRef.current = true;
    saveInFlightRef.current = false;
    pendingSaveRef.current = null;
    return true;
  }, [scheduleAgentRunUnlock]);

  const handleDeleteChildSession = useCallback(async () => {
    try {
      const res = await fetch('/api/child/session', { method: 'DELETE' });
      const data = await res.json().catch(() => ({})) as {
        error?: string;
        caveat?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Could not delete Pip session data.');
      // The cookie was cleared by the server. Start a fresh default-only
      // session before allowing another message, and preserve the caveat.
      const restarted = await bootstrapSession();
      if (!restarted) throw new Error('Live data was deleted, but a new Pip session could not be started.');
      setErrorBanner(`Live Pip session data was deleted. ${data.caveat ?? CHILD_DELETION_CAVEAT}`);
    } catch (error) {
      setErrorBanner(
        error instanceof Error ? error.message : 'Could not delete Pip session data.',
      );
    }
  }, [bootstrapSession]);

  const openParentTool = useCallback((drawer: Exclude<OpenDrawer, null>) => {
    const open = async () => {
      if (!parentAccessOpen && !(await openAdultWorkspace())) return;
      setFairyChatOpen(false);
      setVideoPlayerOpen(false);
      setThemeMenuOpen(false);
      setOpenDrawer(drawer);
    };
    if (!parentAccessOpen) requestParentGate(open);
    else void open();
  }, [parentAccessOpen, requestParentGate, openAdultWorkspace]);

  const openParentPanel = useCallback(() => {
    const open = async () => {
      if (!parentAccessOpen) await openAdultWorkspace();
      setVideoPlayerOpen(false);
      setFairyChatOpen(false);
    };
    if (!parentAccessOpen) requestParentGate(open);
    else void open();
  }, [parentAccessOpen, requestParentGate, openAdultWorkspace]);

  const handleRequestReset = useCallback(() => {
    const open = async () => {
      if (!parentAccessOpen && !(await openAdultWorkspace())) return;
      setConfirmReset(true);
    };
    if (!parentAccessOpen) requestParentGate(open);
    else void open();
  }, [parentAccessOpen, requestParentGate, openAdultWorkspace]);

  const handleOpenExternalLink = useCallback((href: string) => {
    const safeUrl = safeExternalUrl(href);
    if (!safeUrl) return;
    const open = () => {
      const opened = window.open(safeUrl, '_blank', 'noopener,noreferrer');
      if (opened) opened.opener = null;
    };
    if (!parentAccessOpen) requestParentGate(open);
    else open();
  }, [parentAccessOpen, requestParentGate]);

  const handleSelectItem = useCallback((itemId: string | null, roomId?: string) => {
    const select = () => {
      setSelectedItemId(itemId);
      if (roomId) setActiveRoomId(roomId);
      if (itemId) {
        setFairyChatOpen(false);
        setOpenDrawer('customize');
      }
    };
    if (itemId && !parentAccessOpen) {
      requestParentGate(async () => {
        if (await openAdultWorkspace()) select();
      });
      return;
    }
    select();
  }, [parentAccessOpen, requestParentGate, openAdultWorkspace]);

  const handleApplyTheme = useCallback((themeId: ManorThemeId) => {
    const preset = getManorTheme(themeId);
    setState((prev) => applyThemeToManorState(prev, themeId));
    setLightingMood(preset.lightingMood);
    setThemeMenuOpen(false);
  }, []);

  const handleClickFairy = useCallback(() => {
    setThemeMenuOpen(false);
    setOpenDrawer(null);
    setVideoPlayerOpen(false);
    setFairyChatOpen(true);
    setState((prev) => {
      if (prev.chatHistory.some((m) => m.isIntake)) return prev;
      const intakeMsg: ChatMessage = {
        id: `msg-intake-${createUUID()}`,
        role: 'assistant',
        content:
          prev.fairy.greeting ||
          `Hi! I'm **${prev.fairy.name}**, your learning friend. What would you like to learn today?`,
        timestamp: new Date().toISOString(),
        isIntake: true,
      };
      return {
        ...prev,
        chatHistory: [...prev.chatHistory, intakeMsg],
      };
    });
  }, []);

  const handleStartChildActivity = useCallback((prompt: string, activityId: ChildActivityId) => {
    if (activityId === 'video' && !sessionReady) {
      setErrorBanner('Video is still getting ready. Please try again in a moment.');
      return;
    }
    setChildPreferences((previous) => ({
      ...previous,
      activityCounts: {
        ...previous.activityCounts,
        [activityId]: (previous.activityCounts[activityId] ?? 0) + 1,
      },
    }));
    setRoomPickerOpen(false);
    if (activityId === 'video') {
      setLauncherPrompt(null);
      setFairyChatOpen(false);
      setOpenDrawer(null);
      setThemeMenuOpen(false);
      setVideoPlayerOpen(true);
      return;
    }
    launcherPromptIdRef.current += 1;
    setLauncherPrompt({ id: launcherPromptIdRef.current, text: prompt });
    handleClickFairy();
  }, [handleClickFairy, sessionReady]);

  const handleAskPip = useCallback(() => {
    setLauncherPrompt(null);
    setRoomPickerOpen(false);
    handleClickFairy();
  }, [handleClickFairy]);

  const handleChildSelectRoom = useCallback((roomId: string) => {
    if (!isChildRoomId(roomId)) return;
    handleSelectRoom(roomId);
    setRoomPickerOpen(false);
    setFairyChatOpen(false);
    setOpenDrawer('knowledge');
  }, [handleSelectRoom]);

  const handleHomeBack = useCallback(() => {
    if (videoPlayerOpen) {
      setVideoPlayerOpen(false);
      return;
    }
    if (parentAccessOpen) {
      closeParentAccess();
      return;
    }
    if (fairyChatOpen) {
      setFairyChatOpen(false);
      setLauncherPrompt(null);
      return;
    }
    if (openDrawer) {
      setOpenDrawer(null);
      return;
    }
    if (roomPickerOpen) {
      setRoomPickerOpen(false);
      return;
    }
    setCameraPreset('diorama');
    viewportRef.current?.focusCameraPreset('diorama');
  }, [videoPlayerOpen, parentAccessOpen, closeParentAccess, fairyChatOpen, openDrawer, roomPickerOpen]);

  const handleToggleSound = useCallback(() => {
    setChildPreferences((previous) => ({ ...previous, soundEnabled: !previous.soundEnabled }));
  }, []);

  const handleToggleBigText = useCallback(() => {
    setChildPreferences((previous) => ({ ...previous, bigText: !previous.bigText }));
  }, []);

  const handleToggleNavigationPad = useCallback(() => {
    setChildPreferences((previous) => ({
      ...previous,
      navigationPadVisible: !(previous.navigationPadVisible ?? touchNavigationDetected),
    }));
  }, [touchNavigationDetected]);

  const handleTouchDirectionChange = useCallback((
    direction: TouchNavigationDirection,
    pressed: boolean,
  ) => {
    touchDirectionsRef.current[direction] = pressed;
  }, []);

  const handleCycleChildAvatar = useCallback(() => {
    setChildPreferences((previous) => ({ ...previous, avatar: nextChildAvatar(previous.avatar) }));
  }, []);

  const handleAcknowledgePrivacyNotice = useCallback(() => {
    setChildPreferences((previous) => ({ ...previous, privacyNoticeAcknowledged: true }));
  }, []);

  const handleAddItem = useCallback(
    (type: ItemCatalogType) => {
      const entry = ITEM_CATALOG.find((c) => c.type === type);
      if (!entry) return;
      const room = state.rooms.find((r) => r.id === activeRoomId) ?? state.rooms[0];
      if (!room) return;
      const newItem: RoomItem = {
        id: `item-${createUUID()}`,
        roomId: room.id,
        type,
        label: entry.name,
        x: (Math.random() - 0.5) * 1.4,
        y: 0,
        z: (Math.random() - 0.5) * 1.0,
        rotationY: 0,
        scale: 1,
        primaryColor: entry.defaultPrimary,
        accentColor: entry.defaultAccent,
      };
      setState((prev) => ({ ...prev, items: [...prev.items, newItem] }));
      setSelectedItemId(newItem.id);
    },
    [state.rooms, activeRoomId],
  );

  const handleUpdateItem = useCallback(
    (itemId: string, updater: (item: RoomItem) => RoomItem) => {
      setState((prev) => ({
        ...prev,
        items: prev.items.map((it) => (it.id === itemId ? updater(it) : it)),
      }));
    },
    [],
  );

  const handleDuplicateItem = useCallback((itemId: string) => {
    // Generate the ID and select outside the setState updater (React purity).
    const copyId = `item-${createUUID()}`;
    setState((prev) => {
      const target = prev.items.find((i) => i.id === itemId);
      if (!target) return prev;
      const copy: RoomItem = {
        ...target,
        id: copyId,
        label: `${target.label} Copy`,
        x: Math.min(2.2, target.x + 0.55),
        z: Math.min(1.6, target.z + 0.35),
      };
      return { ...prev, items: [...prev.items, copy] };
    });
    setSelectedItemId(copyId);
  }, []);

  const handleDeleteItem = useCallback((itemId: string) => {
    setState((prev) => ({
      ...prev,
      items: prev.items.filter((i) => i.id !== itemId),
    }));
    setSelectedItemId(null);
  }, []);

  const handleResetItemLayout = useCallback(() => {
    setState((prev) => resetBuiltInItemLayout(prev));
    setNudge('Furniture positions restored. Notes, tasks, colors, and custom items are still here.');
  }, []);

  const handleToggleFloor3 = useCallback(() => {
    // Preserve Observatory data: toggle `room.hidden` instead of removing the
    // room (F-10). Notes/tasks/resources/items all survive the round-trip.
    const nextEnabled = !state.enableFloor3;
    setState((prev) => {
      const hasObs = prev.rooms.some((r) => r.id === 'observatory');
      let nextRooms = prev.rooms;
      if (nextEnabled && !hasObs) {
        nextRooms = [...prev.rooms, { ...OBSERVATORY_ROOM, hidden: false }];
      } else if (hasObs) {
        nextRooms = prev.rooms.map((r) =>
          r.id === 'observatory' ? { ...r, hidden: !nextEnabled } : r,
        );
      }
      return { ...prev, enableFloor3: nextEnabled, rooms: nextRooms };
    });
    // Un-strand view state when floor 3 disappears (no setters inside the
    // updater above — this runs alongside, not within, setState).
    if (!nextEnabled) {
      if (floorView === 'floor3') setFloorView('all');
      if (activeRoomId === 'observatory') {
        setActiveRoomId('atelier');
        viewportRef.current?.flyFairyToRoom('atelier');
      }
    }
  }, [state.enableFloor3, floorView, activeRoomId]);

  const handleAddCustomRoom = useCallback(() => {
    const customCount = state.rooms.filter((r) => r.isCustom).length;
    const id = `annex-${createUUID()}`;
    const side = customCount % 2 === 0 ? -1 : 1;
    const row = Math.floor(customCount / 2);
    const newRoom: ManorRoom = {
      id,
      name: `Garden Annex ${customCount + 1}`,
      floor: 1,
      description: 'Custom annex room added to your storybook manor.',
      bounds: {
        cx: side * 7.6,
        cy: 0.55,
        cz: -1.4 - row * 3.8,
        width: 2.8,
        depth: 2.8,
        height: 2.6,
      },
      wallColor: '#e2d7d0',
      trimColor: '#8d6445',
      rugColor: '#8f9e85',
      floorMaterial: 'oak',
      lampIntensity: 1.4,
      subAgentName: `Annex Agent ${customCount + 1}`,
      subAgentRole: 'Handles specialized notes and resources for this custom room.',
      systemPrompt:
        'You are a helpful specialist sub-agent inside this custom manor room.',
      notes: [],
      resources: [],
      tasks: [],
      isCustom: true,
    };
    setState((prev) => ({ ...prev, rooms: [...prev.rooms, newRoom] }));
    setActiveRoomId(id);
  }, [state.rooms]);

  const handleDeleteCustomRoom = useCallback(
    (roomId: string) => {
      const selectedItem = state.items.find((i) => i.id === selectedItemId);
      setState((prev) => {
        const removedNotes = new Set(
          prev.rooms.find((room) => room.id === roomId)?.notes.map((note) => note.id) ?? [],
        );
        return {
          ...prev,
          rooms: prev.rooms.filter((r) => r.id !== roomId),
          items: prev.items.filter((item) => item.roomId !== roomId).map((item) => {
            if (!item.linkedNoteId || !removedNotes.has(item.linkedNoteId)) return item;
            const { linkedNoteId: _deleted, ...unlinked } = item;
            return unlinked;
          }),
          // Drop dangling workflow references to the deleted room (F-10).
          workflow: {
            ...prev.workflow,
            nodes: prev.workflow.nodes.map((n) =>
              n.roomId === roomId ? { ...n, roomId: undefined } : n,
            ),
          },
        };
      });
      if (selectedItem?.roomId === roomId) setSelectedItemId(null);
      if (activeRoomId === roomId) setActiveRoomId('atelier');
    },
    [state.items, selectedItemId, activeRoomId],
  );

  const handleExportFairyGlb = useCallback(async () => {
    if (!viewportRef.current) return;
    const buffer = await viewportRef.current.exportCurrentFairyGlb();
    const blob = new Blob([buffer], { type: 'model/gltf-binary' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${state.fairy.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'pixel-fairy'}.glb`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, [state.fairy.name]);

  const handleUploadFairyGlb = useCallback(async (file: File) => {
    const generation = surfaceGenerationRef.current;
    const isCurrent = () =>
      generation === surfaceGenerationRef.current && surfaceRef.current === 'adult';
    if (!isCurrent() || !parentAccessOpen) return;
    // Strict validation before anything is accepted (F-10 / Charter A3):
    // extension, size cap, and GLB magic bytes.
    if (!file.name.toLowerCase().endsWith('.glb')) {
      throw new Error('Only binary .glb files are supported.');
    }
    if (file.size > 10 * 1024 * 1024) {
      throw new Error('GLB file exceeds the 10 MB limit.');
    }
    const buffer = await file.arrayBuffer();
    if (!isCurrent()) return;
    const magic = new DataView(buffer, 0, Math.min(4, buffer.byteLength));
    const isGlb =
      magic.byteLength === 4 &&
      magic.getUint8(0) === 0x67 &&
      magic.getUint8(1) === 0x6c &&
      magic.getUint8(2) === 0x54 &&
      magic.getUint8(3) === 0x46; // 'glTF'
    if (!isGlb) {
      throw new Error('File is not a valid GLB binary (missing glTF header).');
    }
    // Persist bytes client-side so the avatar survives reloads (A3).
    await saveCustomGlb(buffer);
    if (!isCurrent()) return;
    setCustomGlbBuffer(buffer);
    setState((prev) => ({
      ...prev,
      fairy: { ...prev.fairy, customGlbName: file.name },
    }));
  }, [parentAccessOpen]);

  const handleResetFairyGlb = useCallback(() => {
    if (surfaceRef.current !== 'adult' || !parentAccessOpen) return;
    void clearCustomGlb().catch(() => {
      // Best-effort cleanup — state reset below still restores the default.
    });
    setCustomGlbBuffer(null);
    setState((prev) => ({
      ...prev,
      fairy: { ...prev.fairy, customGlbName: null },
    }));
  }, [parentAccessOpen]);

  const handleRunAgent = useCallback(
    (
      goal: string,
      opts?: {
        mode?: 'chat' | 'workflow' | 'intake' | 'hitl_reply';
        hitlContext?: {
          questionTitle: string;
          userReply?: string;
          selectedOption?: string;
        };
        /** Checkpointer thread for HITL interrupt/resume (F-01). */
        threadId?: string;
        resume?: {
          kind?: 'supervisor' | 'review';
          reply?: string;
          selectedOption?: string;
          action?: 'approve' | 'reject';
          note?: string;
        };
        skipUserBubble?: boolean;
        allowConfirmedProfile?: boolean;
        allowProfileProposals?: boolean;
        /** P9: a drawing/photo the child shared (data URL). */
        image?: { dataUrl: string; name: string } | null;
      },
    ) => {
      const adultRun = surfaceRef.current === 'adult';
      // A render in the middle of a workspace transition must not send the
      // other surface's snapshot to the selected endpoint. The boolean result
      // lets HITL mutate its card only when a run was actually accepted.
      if (adultRun !== parentAccessOpen) return false;
      if (!sessionReady || (adultRun && !dbHydrated)) return false;
      if (adultRun && (saveLabel === 'Offline' || saveLabel === 'Conflict')) return false;
      if (agentRunLockRef.current) return false;
      const runGeneration = surfaceGenerationRef.current;
      const childRunRoomId = isChildRoomId(activeRoomId)
        ? activeRoomId
        : CHILD_DEFAULT_ROOM_ID;
      const isCurrentRun = () =>
        surfaceGenerationRef.current === runGeneration &&
        surfaceRef.current === (adultRun ? 'adult' : 'child');
      agentRunLockRef.current = true;
      setIsRunningAgent(true);
      setErrorBanner(null);

      if (!opts?.skipUserBubble) {
        const userMsg: ChatMessage = {
          id: `msg-${createUUID()}`,
          role: 'user',
          content: goal,
          timestamp: new Date().toISOString(),
        };
        setState((prev) => ({
          ...prev,
          chatHistory: [...prev.chatHistory, userMsg],
        }));
      }

      void (async () => {
        try {
          const childResume = !adultRun && opts?.threadId && opts?.resume
            ? {
                threadId: opts.threadId,
                resume: {
                  kind: 'supervisor' as const,
                  ...(opts.resume.reply !== undefined ? { reply: opts.resume.reply } : {}),
                  ...(opts.resume.selectedOption !== undefined
                    ? { selectedOption: opts.resume.selectedOption }
                    : {}),
                },
              }
            : null;
          const res = await fetch(adultRun ? '/api/agent' : '/api/child/agent', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(adultRun ? {
              goal,
              activeRoomId,
              allowConfirmedProfile: opts?.allowConfirmedProfile === true,
              allowProfileProposals: opts?.allowProfileProposals === true,
              fairy: state.fairy,
              rooms: state.rooms,
              workflow: state.workflow,
              mode: opts?.mode ?? 'intake',
              kidMode,
              ...(opts?.image ? { image: opts.image } : {}),
              ...(opts?.threadId ? { threadId: opts.threadId } : opts?.allowProfileProposals ? { threadId: createUUID() } : {}),
              ...(opts?.resume ? { resume: opts.resume } : {}),
              ...(opts?.hitlContext ? { hitlContext: opts.hitlContext } : {}),
            } : childResume ?? {
              goal,
              roomId: childRunRoomId,
              ...(opts?.image ? { image: opts.image } : {}),
            }),
          });
          if (!res.ok) {
            const data = await res.json().catch(() => ({}));
            throw new Error(data.error || 'Agent execution failed.');
          }
          if (!res.body) {
            throw new Error('Agent execution failed.');
          }

          // Stream Server-Sent Events (F-01): the fairy animates per node_start
          // with real progress; HITL arrives as a persisted interrupt event.
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';
          const resultRef: {
            done: {
              finalResponse: string;
              steps?: ChatMessage['steps'];
              visitedRooms?: string[];
              suggestedTasks?: ChatMessage['suggestedTasks'];
              suggestedNote?: ChatMessage['suggestedNote'];
              suggestedTaskUpdates?: ChatMessage['suggestedTaskUpdates'];
              suggestedNoteUpdates?: ChatMessage['suggestedNoteUpdates'];
              threadId?: string;
            } | null;
          } = { done: null };
          let sawInterrupt = false;

          const handleSseEvent = async (
            eventType: string,
            data: Record<string, unknown>,
          ) => {
            // Do not render an adult response into a child surface (or vice
            // versa) if the user switched workspaces while the stream was open.
            if (!isCurrentRun()) return;
            if (eventType === 'node_start') {
              const nodeId = String(data.nodeId ?? '');
              const roomId = data.roomId ? String(data.roomId) : undefined;
              if (
                !adultRun &&
                (!(CHILD_WORKFLOW_NODE_IDS as readonly string[]).includes(nodeId) ||
                  (roomId !== undefined && roomId !== childRunRoomId))
              ) return;
              setActiveNodeId(nodeId);
              if (roomId && (adultRun || roomId === childRunRoomId)) {
                setActiveRoomId(roomId);
                viewportRef.current?.flyFairyToRoom(roomId);
              }
              // Give the fairy a beat to fly even on fast nodes.
              await new Promise((resolve) => setTimeout(resolve, 900));
              return;
            }
            if (eventType === 'interrupt') {
              sawInterrupt = true;
              const payload = (data.payload ?? {}) as {
                kind?: 'supervisor' | 'review';
                hitlRequest?: { title?: string; reason?: string } & Record<
                  string,
                  unknown
                >;
                title?: string;
                plan?: string;
              };
              if (!adultRun && payload.kind !== 'supervisor') return;
              const threadId =
                typeof data.threadId === 'string' ? data.threadId : undefined;
              const supervisorReq = payload.hitlRequest;
              let hitl: NonNullable<ChatMessage['hitl']>;
              if (payload.kind === 'review') {
                hitl = {
                  id: `hitl-${createUUID()}`,
                  title: payload.title || 'Review gate',
                  reason: payload.plan
                    ? `Plan awaiting approval: ${String(payload.plan).slice(0, 160)}`
                    : 'Approve or reject the assembled plan.',
                  requiredInputs: [],
                  options: [
                    { label: 'Approve', value: 'approve' },
                    { label: 'Reject', value: 'reject' },
                  ],
                  approvalLabel: 'Approve plan',
                  status: 'pending',
                  kind: 'review',
                  ...(threadId ? { threadId } : {}),
                };
              } else {
                if (!supervisorReq || typeof supervisorReq.title !== 'string') {
                  return; // malformed supervisor interrupt — ignore
                }
                hitl = {
                  id: `hitl-${createUUID()}`,
                  ...supervisorReq,
                  title: supervisorReq.title,
                  reason: supervisorReq.reason || 'A quick decision is needed.',
                  requiredInputs: Array.isArray(supervisorReq.requiredInputs)
                    ? supervisorReq.requiredInputs
                    : [],
                  options: Array.isArray(supervisorReq.options)
                    ? supervisorReq.options
                    : [],
                  status: 'pending',
                  kind: 'supervisor',
                  ...(threadId ? { threadId } : {}),
                };
              }
              if (!hitl.title) return;
              const assistantMsg: ChatMessage = {
                id: `msg-${createUUID()}`,
                role: 'assistant',
                content:
                  payload.kind === 'review'
                    ? 'The plan is waiting at a review gate.'
                    : (payload.hitlRequest?.reason as string | undefined) ||
                      'I need a quick decision before continuing.',
                timestamp: new Date().toISOString(),
                hitl,
                ...(threadId ? { threadId } : {}),
              };
              setState((prev) => ({
                ...prev,
                chatHistory: [...prev.chatHistory, assistantMsg],
              }));
              // Bring the fairy close with a curious face and open the chat box.
              setOpenDrawer(null);
              setThemeMenuOpen(false);
              setFairyChatOpen(true);
              return;
            }
            if (eventType === 'done') {
              resultRef.done = data as typeof resultRef.done;
              // P7: celebrate a finished run so learning feels rewarding.
              celebrate();
              return;
            }
            if (eventType === 'error') {
              throw new Error(
                typeof data.error === 'string'
                  ? data.error
                  : 'Agent execution failed.',
              );
            }
            // 'token' events stream live synthesizer output; rendering is
            // reserved for a future pass — consumed here so the stream drains.
          };

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            let sep = buffer.indexOf('\n\n');
            while (sep !== -1) {
              const frame = buffer.slice(0, sep);
              buffer = buffer.slice(sep + 2);
              let eventType = 'message';
              let dataLine = '';
              for (const line of frame.split('\n')) {
                if (line.startsWith('event: ')) eventType = line.slice(7).trim();
                else if (line.startsWith('data: ')) dataLine += line.slice(6);
              }
              if (dataLine) {
                let parsed: Record<string, unknown>;
                try {
                  parsed = JSON.parse(dataLine);
                } catch {
                  parsed = {};
                }
                await handleSseEvent(eventType, parsed);
              }
              sep = buffer.indexOf('\n\n');
            }
          }

          if (!isCurrentRun()) return;
          const data = resultRef.done;
          if (data) {
            if (typeof data.finalResponse !== 'string') {
              throw new Error('Agent execution returned an invalid response.');
            }
            const assistantMsg: ChatMessage = {
              id: `msg-${createUUID()}`,
              role: 'assistant',
              content: data.finalResponse,
              timestamp: new Date().toISOString(),
              steps: adultRun ? data.steps : [],
              visitedRooms: adultRun ? data.visitedRooms : [childRunRoomId],
              suggestedTasks: adultRun
                ? data.suggestedTasks?.map((task) => ({ ...task, accepted: false }))
                : [],
              suggestedNote: adultRun && data.suggestedNote
                ? { ...data.suggestedNote, accepted: false }
                : undefined,
              suggestedTaskUpdates: adultRun
                ? data.suggestedTaskUpdates?.map((entry) => ({ ...entry, accepted: false }))
                : [],
              suggestedNoteUpdates: adultRun
                ? data.suggestedNoteUpdates?.map((entry) => ({ ...entry, accepted: false }))
                : [],
              ...(data.threadId ? { threadId: data.threadId } : {}),
            };
            setState((prev) => ({
              ...prev,
              chatHistory: [...prev.chatHistory, assistantMsg],
            }));
          } else if (!sawInterrupt) {
            throw new Error('Agent execution failed.');
          }
        } catch (err) {
          if (!isCurrentRun()) return;
          const msg =
            err instanceof Error ? err.message : 'Unable to run DeepAgent workflow.';
          setErrorBanner(msg);
        } finally {
          if (isCurrentRun()) {
            setActiveNodeId(null);
            scheduleAgentRunUnlock();
          }
        }
      })();
      return true;
    },
    [activeRoomId, state.fairy, state.rooms, state.workflow, kidMode, parentAccessOpen, sessionReady, dbHydrated, saveLabel, celebrate, scheduleAgentRunUnlock],
  );

  const handleScopedPlanning = useCallback(async (message: string) => {
    const adultRun = surfaceRef.current === 'adult';
    if (adultRun !== parentAccessOpen) return;
    if (!sessionReady || (adultRun && !dbHydrated)) return;
    if (agentRunLockRef.current) return;
    const generation = surfaceGenerationRef.current;
    const isCurrentRun = () =>
      surfaceGenerationRef.current === generation &&
      surfaceRef.current === (adultRun ? 'adult' : 'child');
    agentRunLockRef.current = true;
    setIsRunningAgent(true);
    setErrorBanner(null);
    setState((prev) => ({ ...prev, chatHistory: [...prev.chatHistory, {
      id: `msg-${createUUID()}`, role: 'user', content: message, timestamp: new Date().toISOString(),
    }] }));
    try {
      const res = await fetch('/api/planning', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message }),
      });
      const data = await res.json();
      if (!isCurrentRun()) return;
      if (!res.ok || typeof data.response !== 'string') throw new Error(typeof data.error === 'string' ? data.error : 'Planning request failed.');
      setState((prev) => ({ ...prev, chatHistory: [...prev.chatHistory, {
        id: `msg-${createUUID()}`, role: 'assistant', content: data.response, timestamp: new Date().toISOString(),
      }] }));
    } catch (err) {
      if (isCurrentRun()) {
        setErrorBanner(err instanceof Error ? err.message : 'Planning request failed.');
      }
    } finally {
      if (isCurrentRun()) scheduleAgentRunUnlock();
    }
  }, [scheduleAgentRunUnlock, sessionReady, parentAccessOpen, dbHydrated]);

  const handleResolveHitl = useCallback(
    (messageId: string, replyText: string, selectedOption?: string) => {
      const targetMsg = state.chatHistory.find((m) => m.id === messageId);
      if (!targetMsg?.hitl) return;
      if (!parentAccessOpen && targetMsg.hitl.kind === 'review') return;

      const questionTitle = targetMsg.hitl.title;
      const resolutionSummary = selectedOption
        ? `${selectedOption}${replyText && replyText !== `Proceed with: ${selectedOption}` ? ` — ${replyText}` : ''}`
        : replyText;

      // Server-side resume (F-01): continue the persisted checkpointer thread
      // instead of re-running the workflow from scratch.
      const hitlKind = targetMsg.hitl.kind ?? 'supervisor';
      const resumePayload =
        hitlKind === 'review'
          ? {
              kind: 'review' as const,
              action: /reject/i.test(selectedOption ?? '')
                ? ('reject' as const)
                : ('approve' as const),
              ...(replyText ? { note: replyText } : {}),
            }
          : {
              kind: 'supervisor' as const,
              reply: replyText,
              ...(selectedOption ? { selectedOption } : {}),
            };

      // Find the original user goal preceding this HITL prompt
      const idx = state.chatHistory.findIndex((m) => m.id === messageId);
      const priorUserMsg =
        [...state.chatHistory.slice(0, idx)]
          .reverse()
          .find((m) => m.role === 'user')?.content ?? replyText;

      const started = handleRunAgent(priorUserMsg, {
        mode: 'hitl_reply',
        // Don't re-append the original goal as a duplicate user bubble (F-10);
        // the resolution summary already renders on the HITL card.
        skipUserBubble: true,
        ...(targetMsg.hitl.threadId
          ? { threadId: targetMsg.hitl.threadId, resume: resumePayload }
          : {}),
        hitlContext: {
          questionTitle,
          userReply: replyText,
          selectedOption,
        },
      });
      if (!started) return;
      // Mark resolved only after the run passed the same session, surface,
      // save-health and lock guards as every other agent request.
      setState((prev) => ({
        ...prev,
        chatHistory: prev.chatHistory.map((m) =>
          m.id === messageId && m.hitl
            ? {
                ...m,
                hitl: {
                  ...m.hitl,
                  status: 'resolved',
                  resolution: resolutionSummary,
                },
              }
            : m,
        ),
      }));
    },
    [state.chatHistory, handleRunAgent, parentAccessOpen],
  );

  const handleDismissHitl = useCallback((messageId: string) => {
    const adultSurface = surfaceRef.current === 'adult';
    if (adultSurface !== parentAccessOpen || !sessionReady) return;
    if (adultSurface && (!dbHydrated || saveLabel === 'Offline' || saveLabel === 'Conflict')) return;
    setState((prev) => ({
      ...prev,
      chatHistory: prev.chatHistory.map((m) =>
        m.id === messageId && m.hitl
          ? {
              ...m,
              hitl: {
                ...m.hitl,
                status: 'dismissed',
                resolution: 'Skipped by user',
              },
            }
          : m,
      ),
    }));
  }, [parentAccessOpen, sessionReady, dbHydrated, saveLabel]);

  const handleAcceptTask = useCallback((messageId: string, index: number) => {
    if (surfaceRef.current !== 'adult' || !parentAccessOpen || !dbHydrated || saveLabel === 'Offline' || saveLabel === 'Conflict') return;
    const id = `task-${createUUID()}`;
    const now = new Date().toISOString();
    setState((prev) => applySuggestedAction(prev, { type: 'task', messageId, index }, id, now));
    celebrate();
  }, [dbHydrated, saveLabel, parentAccessOpen, celebrate]);

  const handleAcceptNote = useCallback((messageId: string) => {
    if (surfaceRef.current !== 'adult' || !parentAccessOpen || !dbHydrated || saveLabel === 'Offline' || saveLabel === 'Conflict') return;
    const id = `note-${createUUID()}`;
    const now = new Date().toISOString();
    setState((prev) => applySuggestedAction(prev, { type: 'note', messageId }, id, now));
    celebrate();
  }, [dbHydrated, saveLabel, parentAccessOpen, celebrate]);

  const handleAcceptTaskUpdate = useCallback((messageId: string, index: number) => {
    if (surfaceRef.current !== 'adult' || !parentAccessOpen || !dbHydrated || saveLabel === 'Offline' || saveLabel === 'Conflict') return;
    const now = new Date().toISOString();
    setState((prev) => applySuggestedUpdate(prev, { type: 'taskUpdate', messageId, index }, now));
    celebrate();
  }, [dbHydrated, saveLabel, parentAccessOpen, celebrate]);

  const handleAcceptNoteUpdate = useCallback((messageId: string, index: number) => {
    if (surfaceRef.current !== 'adult' || !parentAccessOpen || !dbHydrated || saveLabel === 'Offline' || saveLabel === 'Conflict') return;
    const now = new Date().toISOString();
    setState((prev) => applySuggestedUpdate(prev, { type: 'noteUpdate', messageId, index }, now));
    celebrate();
  }, [dbHydrated, saveLabel, parentAccessOpen, celebrate]);

  /** Diff-reviewed xyflow fence rewrite; pure update + revision-checked autosave. */
  const handleApplyGraphEdit = useCallback((messageId: string, originalSource: string, newSource: string) => {
    if (surfaceRef.current !== 'adult' || !parentAccessOpen || !dbHydrated || saveLabel === 'Offline' || saveLabel === 'Conflict') return;
    setState((prev) => applyGraphEdit(prev, { messageId, originalSource, newSource }));
  }, [dbHydrated, saveLabel, parentAccessOpen]);

  /** Validates a local .svg (via the composer) and posts it as a fenced chat diagram. */
  const handleAttachSvg = useCallback((svgSource: string) => {
    if (surfaceRef.current !== 'adult' || !parentAccessOpen || !dbHydrated || saveLabel === 'Offline' || saveLabel === 'Conflict') return;
    const now = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      chatHistory: [...prev.chatHistory, {
        id: `msg-${createUUID()}`,
        role: 'assistant',
        content: `\`\`\`svg\n${svgSource}\n\`\`\``,
        timestamp: now,
      }],
    }));
  }, [dbHydrated, saveLabel, parentAccessOpen]);

  const handleResetManor = useCallback(async () => {
    if (kidMode && !parentAccessOpen) {
      handleRequestReset();
      return;
    }
    if (!confirmReset) return;
    const generation = surfaceGenerationRef.current;
    const isCurrent = () =>
      generation === surfaceGenerationRef.current && surfaceRef.current === 'adult';
    if (!isCurrent() || !parentAccessOpen) return;
    try {
      const res = await fetch('/api/manor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'reset' }),
      });
      if (!res.ok) throw new Error('Reset failed');
      const fresh = (await res.json().catch(() => {
        throw new Error('Reset response was not valid JSON.');
      })) as ManorState;
      if (!isCurrent()) return;
      skipNextSaveRef.current = true;
      setState(fresh);
      revisionRef.current = fresh.revision ?? 0;
      // Reset view state too (F-10) — mood/floor/camera must not strand
      // references to data that no longer exists.
      setLightingMood(getManorTheme(fresh.themeId).lightingMood);
      setFloorView('all');
      setCameraPreset('diorama');
      setCustomGlbBuffer(null);
      void clearCustomGlb().catch(() => {});
      setSelectedItemId(null);
      setActiveRoomId('atelier');
      setConfirmReset(false);
    } catch {
      if (isCurrent()) setErrorBanner('Failed to reset manor database.');
    }
  }, [kidMode, parentAccessOpen, handleRequestReset, confirmReset]);

  const totalOpenTasks = state.rooms.reduce(
    (acc, r) => acc + r.tasks.filter((t) => !t.completed).length,
    0,
  );
  const totalNotes = state.rooms.reduce((acc, r) => acc + r.notes.length, 0);

  const ui = activeTheme.ui;
  const visibleRooms = parentAccessOpen
    ? state.rooms
    : state.rooms.filter((room) => !room.hidden && isChildRoomId(room.id));
  return (
    <div
      data-testid="manor-app"
      data-session-ready={sessionReady ? 'true' : 'false'}
      data-adult-authenticated={adultAuthenticated ? 'true' : 'false'}
      data-parent-access={parentAccessOpen ? 'true' : 'false'}
      data-db-hydrated={dbHydrated ? 'true' : 'false'}
      data-save-label={saveLabel}
      className={`relative w-full h-[100dvh] min-h-[100dvh] overflow-hidden${comfortableText ? ' text-comfortable' : ''}`}
      style={
        {
          // Theme tokens as CSS variables so every fixed-position drawer can
          // follow the active theme without prop drilling (F-13).
          '--m-surface': ui.surface,
          '--m-surface-muted': ui.surfaceMuted,
          '--m-border': ui.border,
          '--m-text': ui.text,
          '--m-text-muted': ui.textMuted,
          '--m-accent': ui.accent,
          '--m-accent-text': ui.accentText,
          '--m-chip': ui.chipBg,
          '--m-hitl-bg': ui.hitlBg,
          '--m-hitl-border': ui.hitlBorder,
          '--m-hitl-accent': ui.hitlAccent,
          '--m-hitl-accent-text': ui.hitlAccentText,
        } as React.CSSProperties
      }
    >
      {/* Full-bleed 3D Manor Viewport */}
      <ManorViewport
        ref={viewportRef}
        state={state}
        activeRoomId={activeRoomId}
        selectedItemId={selectedItemId}
        floorView={floorView}
        lightingMood={lightingMood}
        cameraPreset={cameraPreset}
        customGlbBuffer={customGlbBuffer}
        fairyExpression={fairyExpression}
        fairyInteractionMode={fairyInteractionMode}
        petAvatar={kidMode && !parentAccessOpen ? childPreferences.avatar : null}
        touchDirectionsRef={touchDirectionsRef}
        onSelectRoom={(rid) => {
          const adultSurface = surfaceRef.current === 'adult' && parentAccessOpen;
          if (!adultSurface && !isChildRoomId(rid)) return;
          handleSelectRoom(rid);
          if (!openDrawer && !fairyChatOpen) setOpenDrawer('knowledge');
        }}
        onSelectItem={handleSelectItem}
        onClickFairy={handleClickFairy}
        onCustomGlbError={(msg) => setErrorBanner(msg)}
      />

      {/* Adult workspace metadata is hidden on the default child surface. */}
      {!kidMode && (
        <header className="fixed top-4 left-5 z-20 pointer-events-auto">
          <div
            className="px-4 py-2.5 rounded-2xl border shadow-sm transition-colors"
            style={{
              backgroundColor: activeTheme.ui.surface,
              borderColor: activeTheme.ui.border,
              color: activeTheme.ui.text,
            }}
          >
            <h1 className="font-display text-lg font-semibold leading-tight tracking-tight">
              {state.manorName}
            </h1>
            <div
              className="flex items-center gap-1.5 text-[11px] tabular-nums"
              style={{ color: activeTheme.ui.textMuted }}
            >
              <span>{state.rooms.length} rooms</span>
              <span aria-hidden="true">·</span>
              <span>{totalNotes} notes</span>
              <span aria-hidden="true">·</span>
              <span>{totalOpenTasks} tasks</span>
              <span aria-hidden="true">·</span>
              <span>{saveLabel}</span>
            </div>
          </div>
        </header>
      )}

      {kidMode && (
        <header
          aria-label="Child navigation and sound controls"
          className="fixed top-0 left-0 right-0 z-50 flex items-center justify-between gap-2 px-4 pt-[max(12px,env(safe-area-inset-top))] pointer-events-none"
          style={{ paddingLeft: 'max(16px, env(safe-area-inset-left))', paddingRight: 'max(16px, env(safe-area-inset-right))' }}
        >
          <button
            type="button"
            onClick={handleHomeBack}
            aria-label={videoPlayerOpen || fairyChatOpen || openDrawer || roomPickerOpen ? 'Back' : 'Home'}
            className="child-secondary pointer-events-auto inline-flex items-center justify-center gap-2 rounded-xl border px-3 font-bold shadow-md"
            style={{ backgroundColor: ui.surface, borderColor: ui.border, color: ui.text }}
          >
            <Home aria-hidden="true" size={22} />
            <span className="child-header-label">{videoPlayerOpen || fairyChatOpen || openDrawer || roomPickerOpen ? 'Back' : 'Home'}</span>
          </button>
          <div className="flex items-center gap-4 pointer-events-auto">
            <button
              type="button"
              onClick={handleToggleSound}
              aria-label={soundEnabled ? 'Mute sound' : 'Turn sound on'}
              title={soundEnabled ? 'Sound on' : 'Sound muted'}
              aria-pressed={soundEnabled}
              className="child-secondary inline-flex items-center justify-center gap-2 rounded-xl border px-3 font-bold shadow-md"
              style={{ backgroundColor: ui.surface, borderColor: ui.border, color: ui.text }}
            >
              {soundEnabled ? <Volume2 aria-hidden="true" size={22} /> : <VolumeX aria-hidden="true" size={22} />}
              <span className="child-header-label">{soundEnabled ? 'Sound' : 'Mute'}</span>
            </button>
            <button
              type="button"
              onClick={parentAccessOpen ? closeParentAccess : openParentPanel}
              aria-label={parentAccessOpen ? 'Close parent tools' : 'Open parent check'}
              className="child-secondary inline-flex items-center justify-center gap-2 rounded-xl border px-3 font-bold shadow-md"
              style={{ backgroundColor: ui.surface, borderColor: ui.border, color: ui.text }}
            >
              <ShieldCheck aria-hidden="true" size={22} />
              <span className="child-header-label">{parentAccessOpen ? 'Close' : 'Parent'}</span>
            </button>
          </div>
        </header>
      )}

      {childLauncherVisible && (
        <ChildLauncher
          rooms={visibleRooms}
          activeRoomId={activeRoomId}
          roomPickerOpen={roomPickerOpen}
          avatar={childPreferences.avatar}
          activityCount={Object.values(childPreferences.activityCounts).reduce((sum, count) => sum + (count ?? 0), 0)}
          comfortableText={comfortableText}
          theme={activeTheme}
          onStartActivity={handleStartChildActivity}
          onAskPip={handleAskPip}
          onSelectRoom={handleChildSelectRoom}
          onOpenRoomPicker={() => setRoomPickerOpen(true)}
          onBackToActivities={() => setRoomPickerOpen(false)}
          onCycleAvatar={handleCycleChildAvatar}
          onToggleBigText={handleToggleBigText}
          onResetItemLayout={handleResetItemLayout}
          onHide={() => {
            setLauncherHidden(true);
            setRoomPickerOpen(false);
          }}
        />
      )}

      {videoPlayerOpen && !parentAccessOpen && (
        <ChildVideoPlayer
          onClose={() => setVideoPlayerOpen(false)}
          onExternalLink={handleOpenExternalLink}
        />
      )}

      {childLauncherReopenVisible && (
        <button
          type="button"
          data-testid="child-launcher-reopen"
          onClick={() => setLauncherHidden(false)}
          className="child-mode-surface child-secondary fixed z-20 inline-flex items-center justify-center gap-2 rounded-2xl border px-4 font-bold shadow-lg"
          style={{
            left: 'max(16px, env(safe-area-inset-left))',
            top: 'max(80px, calc(env(safe-area-inset-top) + 68px))',
            bottom: 'auto',
            backgroundColor: ui.surface,
            borderColor: ui.border,
            color: ui.text,
          }}
        >
          <Sparkles aria-hidden="true" size={22} />
          Activities
        </button>
      )}

      {touchNavigationAvailable && (
        <TouchNavigationPad
          visible={navigationPadVisible}
          autoDetected={touchNavigationDetected}
          override={childPreferences.navigationPadVisible}
          theme={activeTheme}
          onDirectionChange={handleTouchDirectionChange}
          onToggleVisibility={handleToggleNavigationPad}
        />
      )}

      {/* Error Notice — Retry re-runs hydration while auto-save is disarmed */}
      {errorBanner && (
        <div
          role="alert"
          data-testid="error-banner"
          className={`fixed top-20 left-5 right-5 z-40 max-w-sm rounded-xl border border-[#d6a5a3] bg-[#f5e1e0] px-4 py-2.5 text-xs text-[#6e2d2b] shadow-md flex flex-col items-stretch gap-2 sm:right-auto sm:flex-row sm:items-center sm:justify-between sm:gap-3${kidMode ? ' child-mode-surface' : ''}`}
        >
          <span className="min-w-0 flex-1">{errorBanner}</span>
          <span className="flex shrink-0 items-center justify-end gap-2">
            {!dbHydrated && (
              <button
                onClick={() => void (surfaceRef.current === 'adult' ? hydrateManorState() : bootstrapSession())}
                className="font-medium underline"
              >
                {saveConflict ? 'Reload saved manor' : 'Retry'}
              </button>
            )}
            {!saveConflict && (
              <button
                onClick={() => setErrorBanner(null)}
                className="font-medium underline"
              >
                Dismiss
              </button>
            )}
          </span>
        </div>
      )}

      {/* Side Drawers */}
      {openDrawer === 'knowledge' && (
        <KnowledgeDrawer
          rooms={visibleRooms}
          activeRoomId={activeRoomId}
          onSelectRoom={handleSelectRoom}
          onUpdateRoom={parentAccessOpen ? updateRoom : undefined}
          onClose={() => {
            if (parentAccessOpen) closeParentAccess();
            else setOpenDrawer(null);
          }}
          kidMode={kidMode}
          parentAccessOpen={parentAccessOpen}
          onRequestParentalApproval={requestParentGate}
          onExternalLink={handleOpenExternalLink}
        />
      )}

      {(!kidMode || parentAccessOpen) && openDrawer === 'profile' && (
        <ProfileDrawer onClose={closeParentAccess} />
      )}

      {(!kidMode || parentAccessOpen) && openDrawer === 'video' && (
        // Match the other adult settings drawers: closing also locks parent tools.
        <VideoSettingsDrawer onClose={closeParentAccess} />
      )}

      {(!kidMode || parentAccessOpen) && openDrawer === 'customize' && (
        <CustomizeDrawer
          state={state}
          activeRoomId={activeRoomId}
          selectedItemId={selectedItemId}
          onSelectRoom={handleSelectRoom}
          onUpdateState={setState}
          onUpdateRoom={updateRoom}
          onAddItem={handleAddItem}
          onUpdateItem={handleUpdateItem}
          onDuplicateItem={handleDuplicateItem}
          onDeleteItem={handleDeleteItem}
          onResetItemLayout={handleResetItemLayout}
          onToggleFloor3={handleToggleFloor3}
          onAddCustomRoom={handleAddCustomRoom}
          onDeleteCustomRoom={handleDeleteCustomRoom}
          onApplyTheme={handleApplyTheme}
          onClose={closeParentAccess}
        />
      )}

      {(!kidMode || parentAccessOpen) && openDrawer === 'fairy' && (
        <FairyDrawer
          fairy={state.fairy}
          onUpdateFairy={(updater) =>
            setState((prev) => ({ ...prev, fairy: updater(prev.fairy) }))
          }
          onExportGlb={handleExportFairyGlb}
          onUploadGlb={handleUploadFairyGlb}
          onResetGlb={handleResetFairyGlb}
          onClose={closeParentAccess}
        />
      )}

      {(!kidMode || parentAccessOpen) && openDrawer === 'workflow' && (
        <WorkflowDrawer
          workflow={state.workflow}
          rooms={state.rooms}
          chatHistory={state.chatHistory}
          activeNodeId={activeNodeId}
          isRunning={isRunningAgent}
          onUpdateWorkflow={(updater: (w: StateGraphWorkflow) => StateGraphWorkflow) =>
            setState((prev) => ({ ...prev, workflow: updater(prev.workflow) }))
          }
          onRunAgent={handleRunAgent}
          onAcceptTask={handleAcceptTask}
          onAcceptNote={handleAcceptNote}
          onAcceptTaskUpdate={handleAcceptTaskUpdate}
          onAcceptNoteUpdate={handleAcceptNoteUpdate}
          actionsDisabled={!dbHydrated || saveLabel === 'Offline' || saveLabel === 'Conflict'}
          onFocusRoom={handleSelectRoom}
          onClose={closeParentAccess}
        />
      )}

      {/* Fairy Supervisor Intake & HITL Chat Popup */}
      {fairyChatOpen && (
        <FairyChatBox
          fairy={state.fairy}
          rooms={visibleRooms}
          chatHistory={state.chatHistory}
          isRunning={isRunningAgent}
          theme={activeTheme}
          hasPendingHitl={hasPendingHitl}
          onSendMessage={(goal, allowConfirmedProfile, allowProfileProposals, image) => void handleRunAgent(goal, { mode: 'intake', allowConfirmedProfile, allowProfileProposals, image })}
          onSendScopedPlanning={(message) => void handleScopedPlanning(message)}
          onResolveHitl={handleResolveHitl}
          onDismissHitl={handleDismissHitl}
          onAcceptTask={handleAcceptTask}
          onAcceptNote={handleAcceptNote}
          onAcceptTaskUpdate={handleAcceptTaskUpdate}
          onAcceptNoteUpdate={handleAcceptNoteUpdate}
          onApplyGraphEdit={handleApplyGraphEdit}
          onAttachSvg={handleAttachSvg}
          actionsDisabled={!sessionReady || (parentAccessOpen && (!dbHydrated || saveLabel === 'Offline' || saveLabel === 'Conflict'))}
          onFocusRoom={handleSelectRoom}
          onOpenWorkflow={() => openParentTool('workflow')}
          onClose={() => setFairyChatOpen(false)}
          kidMode={kidMode}
          parentAccessOpen={parentAccessOpen}
          soundEnabled={soundEnabled}
          privacyNoticeAcknowledged={childPreferences.privacyNoticeAcknowledged}
          onAcknowledgePrivacyNotice={handleAcknowledgePrivacyNotice}
          childSessionExpiresAt={childSessionExpiresAt}
          onDeleteChildSession={() => void handleDeleteChildSession()}
          onRequestParentAccess={openParentPanel}
          onRequestParentalApproval={requestParentGate}
          onExternalLink={handleOpenExternalLink}
          initialPrompt={launcherPrompt}
          onInitialPromptHandled={() => setLauncherPrompt(null)}
        />
      )}

      {/* First-run tour (MVP child-friendliness): one-time, dismissible, CSS-only. */}
      {showTour && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Welcome tour"
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ backgroundColor: 'rgba(40,30,40,0.55)' }}
          onClick={() => {
            setShowTour(false);
            try {
              localStorage.setItem('manor.tourDone', '1');
            } catch {
              /* ignore */
            }
          }}
        >
          <div
            className="child-mode-surface w-[min(420px,calc(100vw-2rem))] rounded-2xl border shadow-2xl p-5 space-y-3"
            style={{
              backgroundColor: activeTheme.ui.surface,
              borderColor: activeTheme.ui.border,
              color: activeTheme.ui.text,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="child-heading font-bold">Welcome to Storybook Manor! 👋</h2>
            <ul className="space-y-3 child-copy leading-relaxed">
              <li>🌟 <strong>Pick Homework, Facts, Stories, Riddles, or Video.</strong></li>
              <li>💬 <strong>Tap Ask Pip</strong> to write or talk.</li>
              <li>🏠 <strong>Choose Rooms</strong> to see notes and tasks.</li>
            </ul>
            <button
              type="button"
              onClick={() => {
                setShowTour(false);
                try {
                  localStorage.setItem('manor.tourDone', '1');
                } catch {
                  /* ignore */
                }
              }}
              className="child-primary w-full rounded-xl font-bold tap-target"
              style={{ backgroundColor: activeTheme.ui.accent, color: childAccentTextColor(activeTheme.ui.accent) }}
            >
              Let&apos;s go
            </button>
          </div>
        </div>
      )}

      {/* Adult workspace controls remain entirely behind the in-memory parent gate. */}
      {(!kidMode || parentAccessOpen) && (
      <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-30 flex flex-col items-center gap-1.5 max-w-[95vw]">
        {/* Upward Color Theme Popover (positioned outside overflow-x-auto nav) */}
        {themeMenuOpen && dockOpen && (
          <div
            role="menu"
            aria-label="Color theme presets"
            className="w-[270px] rounded-2xl border shadow-2xl p-2 space-y-1 mb-1"
            style={{
              backgroundColor: activeTheme.ui.surface,
              borderColor: activeTheme.ui.border,
              color: activeTheme.ui.text,
            }}
          >
            <div
              className="px-2 pt-1 pb-1.5 text-[11px] font-semibold"
              style={{ color: activeTheme.ui.textMuted }}
            >
              Storybook Color Theme
            </div>
            {MANOR_THEMES.map((preset) => {
              const active = activeTheme.id === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleApplyTheme(preset.id)}
                  className="w-full px-2.5 py-2 rounded-xl flex items-center justify-between gap-2 text-left transition-opacity hover:opacity-90"
                  style={{
                    backgroundColor: active
                      ? activeTheme.ui.accent
                      : activeTheme.ui.surfaceMuted,
                    color: active ? childAccentTextColor(activeTheme.ui.accent) : activeTheme.ui.text,
                  }}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold flex items-center gap-1">
                      <span className="truncate">{preset.name}</span>
                      {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </div>
                    <div className="text-[10px] truncate opacity-80">
                      {preset.subtitle}
                    </div>
                  </div>
                  <div className="flex items-center shrink-0">
                    {preset.swatches.map((hex, idx) => (
                      <span
                        key={`${preset.id}-dock-${idx}`}
                        className="w-3.5 h-3.5 rounded-full border border-white/80 -ml-1 first:ml-0"
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </div>
                </button>
              );
            })}
          </div>
        )}

        <button
          onClick={() => {
            setDockOpen((v) => !v);
            setThemeMenuOpen(false);
          }}
          className="px-3 py-1 rounded-full border text-[11px] font-medium flex items-center gap-1 shadow-sm transition-opacity hover:opacity-90"
          style={{
            backgroundColor: activeTheme.ui.dockBg,
            borderColor: activeTheme.ui.border,
            color: activeTheme.ui.textMuted,
          }}
        >
          {dockOpen ? (
            <>
              <ChevronDown className="w-3 h-3" />
              Hide Controls
            </>
          ) : (
            <>
              <ChevronUp className="w-3 h-3" />
              Show Controls
            </>
          )}
        </button>

        <button
          type="button"
          onClick={handleToggleBigText}
          aria-pressed={comfortableText}
          title="Bigger, easier-to-read text (P8)"
          className="px-3 py-1 rounded-full border text-[11px] font-medium flex items-center gap-1 shadow-sm transition-opacity hover:opacity-90 tap-target"
          style={{
            backgroundColor: comfortableText ? activeTheme.ui.accent : activeTheme.ui.dockBg,
            borderColor: activeTheme.ui.border,
            color: comfortableText ? childAccentTextColor(activeTheme.ui.accent) : activeTheme.ui.textMuted,
          }}
        >
          <Type className="w-3.5 h-3.5" />
          Big Text
        </button>

        {dockOpen && (
          <nav
            aria-label="Manor controls"
            className="flex items-center gap-2 px-3 py-2 rounded-2xl border shadow-lg overflow-x-auto max-w-[95vw] manor-scroll"
            style={{
              backgroundColor: activeTheme.ui.dockBg,
              borderColor: activeTheme.ui.border,
              color: activeTheme.ui.text,
            }}
          >
            {/* Floor Cutaway Switcher */}
            <div className="flex items-center gap-0.5 pr-2 border-r border-current/15 shrink-0">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'floor1', label: 'F1' },
                  { id: 'floor2', label: 'F2' },
                  ...(state.enableFloor3 ? [{ id: 'floor3', label: 'F3' }] : []),
                ] as const
              ).map((fv) => (
                <button
                  key={fv.id}
                  onClick={() => setFloorView(fv.id as FloorViewMode)}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors hover:opacity-90 tap-target"
                  style={
                    floorView === fv.id
                      ? {
                          backgroundColor: activeTheme.ui.accent,
                          color: childAccentTextColor(activeTheme.ui.accent),
                        }
                      : undefined
                  }
                >
                  {fv.label}
                </button>
              ))}
            </div>

            {/* Color Theme Picker */}
            <button
              type="button"
              onClick={() => setThemeMenuOpen((v) => !v)}
              title="Change manor color theme"
              className="px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-opacity hover:opacity-90"
              style={
                themeMenuOpen
                  ? {
                      backgroundColor: activeTheme.ui.accent,
                      color: childAccentTextColor(activeTheme.ui.accent),
                    }
                  : { backgroundColor: activeTheme.ui.chipBg }
              }
            >
              <Palette className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">
                {activeTheme.name.split(' ')[0]}
              </span>
            </button>

            {/* Lighting Mood */}
            <div className="flex items-center gap-0.5 pr-2 border-r border-current/15 shrink-0">
              {(
                [
                  { id: 'daylight', label: 'Daylight', icon: Sun },
                  { id: 'sunset', label: 'Sunset', icon: Sunrise },
                  { id: 'twilight', label: 'Twilight', icon: Moon },
                ] as const
              ).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  onClick={() => setLightingMood(id)}
                  title={label}
                  aria-label={label}
                  className={`p-2 rounded-lg transition-colors ${
                    lightingMood === id
                      ? 'bg-[#d9b25f] text-[#2b221b]'
                      : 'hover:bg-current/10'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                </button>
              ))}
            </div>

            {/* Camera Overview */}
            <button
              onClick={() => {
                setCameraPreset('diorama');
                viewportRef.current?.focusCameraPreset('diorama');
              }}
              title="Reset diorama view"
              className="px-2.5 py-1.5 rounded-lg text-xs font-medium hover:bg-current/10 flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <Eye className="w-3.5 h-3.5" />
              Overview
            </button>

            <div className="w-px h-5 bg-current/15 shrink-0" />

            {/* Primary Workspace Drawers */}
            <button
              onClick={() => {
                setFairyChatOpen(false);
                setThemeMenuOpen(false);
                setOpenDrawer((d) => (d === 'knowledge' ? null : 'knowledge'));
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                openDrawer === 'knowledge' ? '' : 'hover:bg-current/10'
              }`}
              style={
                openDrawer === 'knowledge'
                  ? {
                      backgroundColor: activeTheme.ui.text,
                      color: activeTheme.ui.surface,
                    }
                  : undefined
              }
            >
              <BookOpen className="w-3.5 h-3.5" />
              Knowledge
            </button>
            <button
              onClick={() => openParentTool('profile')}
              className="px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 hover:bg-current/10"
              aria-pressed={openDrawer === 'profile'}
            >
              <UserRound className="w-3.5 h-3.5" />
              Profile
            </button>
            <button
              onClick={() => openParentTool('video')}
              className="px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 hover:bg-current/10"
              aria-pressed={openDrawer === 'video'}
            >
              <Youtube className="w-3.5 h-3.5" />
              Video
            </button>
            <button
              onClick={() => openParentTool('customize')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                openDrawer === 'customize' ? '' : 'hover:bg-current/10'
              }`}
              style={
                openDrawer === 'customize'
                  ? {
                      backgroundColor: activeTheme.ui.text,
                      color: activeTheme.ui.surface,
                    }
                  : undefined
              }
            >
              <Paintbrush className="w-3.5 h-3.5" />
              Customize
            </button>
            <button
              onClick={() => openParentTool('fairy')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                openDrawer === 'fairy' ? '' : 'hover:bg-current/10'
              }`}
              style={
                openDrawer === 'fairy'
                  ? {
                      backgroundColor: activeTheme.ui.text,
                      color: activeTheme.ui.surface,
                    }
                  : undefined
              }
            >
              <Sparkles className="w-3.5 h-3.5" />
              Fairy
            </button>
            <button
              onClick={() => openParentTool('workflow')}
              className="px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-opacity hover:opacity-90"
              style={
                openDrawer === 'workflow'
                  ? {
                      backgroundColor: activeTheme.ui.accent,
                      color: childAccentTextColor(activeTheme.ui.accent),
                    }
                  : {
                      backgroundColor: activeTheme.ui.chipBg,
                      color: activeTheme.ui.text,
                    }
              }
            >
              <GitBranch className="w-3.5 h-3.5" />
              LangGraph
            </button>

            <div className="w-px h-5 bg-current/15 shrink-0" />

            {/* Subtle Reset Manor Action */}
            {confirmReset ? (
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  onClick={handleResetManor}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#a84646] text-white whitespace-nowrap"
                >
                  Confirm Reset
                </button>
                <button
                  onClick={() => setConfirmReset(false)}
                  className="px-2 py-1.5 text-xs hover:underline whitespace-nowrap"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                onClick={handleRequestReset}
                title="Reset manor to defaults"
                aria-label="Reset manor"
                className="p-2 rounded-lg opacity-70 hover:opacity-100 hover:bg-current/10 shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
          </nav>
        )}
      </div>
      )}

      {/* P10 — ambient idle fairy nudge: gentle, dismissible, kid-only. */}
      {nudge && (
        <div
          role="status"
          aria-live="polite"
          className={`fairy-nudge fixed bottom-24 left-5 z-30 max-w-xs rounded-2xl px-4 py-3 shadow-lg text-[13px] leading-snug flex items-start gap-2 animate-nudge-in${kidMode ? ' child-mode-surface' : ''}`}
          style={{ backgroundColor: ui.surface, color: ui.text, border: `1px solid ${ui.border}` }}
        >
          <span aria-hidden className="text-base leading-none">🧚</span>
          <span className="flex-1">{nudge}</span>
          <button
            type="button"
            onClick={() => {
              setNudge(null);
              markActivity();
            }}
            aria-label="Dismiss nudge"
            className="tap-target -mr-1 -mt-1 p-1 rounded hover:bg-current/10"
            style={{ color: ui.textMuted }}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* P7 verify — brief praise micro-toast on a kid win (shares the
          celebrate() 2s window, so it fades automatically with the sparkles). */}
      {celebrating && kidMode && (
        <div
          className="child-mode-surface fixed bottom-28 left-1/2 z-30 -translate-x-1/2 rounded-full px-4 py-2 shadow-lg text-[13px] font-semibold animate-praise-pop"
          style={{ backgroundColor: ui.accent, color: childAccentTextColor(ui.accent) }}
        >
          Nice job! ✨
        </div>
      )}

      {parentGateOpen && (
        <ParentalGate
          accent={ui.accent}
          onCancel={handleParentGateCancel}
          onSuccess={handleParentGateSuccess}
        />
      )}
    </div>
  );
}
