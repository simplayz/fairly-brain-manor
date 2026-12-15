'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Eye,
  GitBranch,
  Moon,
  Paintbrush,
  Palette,
  RotateCcw,
  Sparkles,
  Sun,
  Sunrise,
} from 'lucide-react';
import {
  DEFAULT_MANOR_STATE,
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
import { CustomizeDrawer } from './CustomizeDrawer';
import { FairyChatBox } from './FairyChatBox';
import { FairyDrawer } from './FairyDrawer';
import { KnowledgeDrawer } from './KnowledgeDrawer';
import {
  FairyInteractionMode,
  ManorViewport,
  ManorViewportHandle,
} from './ManorViewport';
import { WorkflowDrawer } from './WorkflowDrawer';

type OpenDrawer = 'knowledge' | 'customize' | 'fairy' | 'workflow' | null;

export function ManorApp() {
  const viewportRef = useRef<ManorViewportHandle | null>(null);
  const [state, setState] = useState<ManorState>(DEFAULT_MANOR_STATE);
  const [dbLoaded, setDbLoaded] = useState(false);
  const [saveLabel, setSaveLabel] = useState<'Synced' | 'Saving' | 'Offline'>('Synced');
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const [activeRoomId, setActiveRoomId] = useState<string>('atelier');
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [floorView, setFloorView] = useState<FloorViewMode>('all');
  const [lightingMood, setLightingMood] = useState<LightingMood>('daylight');
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('diorama');
  const [openDrawer, setOpenDrawer] = useState<OpenDrawer>(null);
  const [fairyChatOpen, setFairyChatOpen] = useState(false);
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const [dockOpen, setDockOpen] = useState(true);
  const [customGlbBuffer, setCustomGlbBuffer] = useState<ArrayBuffer | null>(null);

  const [isRunningAgent, setIsRunningAgent] = useState(false);
  const [activeNodeId, setActiveNodeId] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const saveTimerRef = useRef<number | null>(null);
  const skipNextSaveRef = useRef(true);

  const activeTheme = getManorTheme(state.themeId);
  const pendingHitlMessage =
    [...state.chatHistory]
      .reverse()
      .find((m) => m.hitl && m.hitl.status === 'pending') ?? null;
  const hasPendingHitl = Boolean(pendingHitlMessage);

  const fairyInteractionMode: FairyInteractionMode = hasPendingHitl
    ? 'hitl'
    : fairyChatOpen
      ? 'chat'
      : 'roam';

  const fairyExpression: FairyExpression = hasPendingHitl
    ? 'curious'
    : isRunningAgent
      ? 'thinking'
      : fairyChatOpen
        ? 'happy'
        : 'normal';

  // 1. Hydrate state from SQLite (libSQL + Drizzle ORM RC) on mount
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch('/api/manor', { cache: 'no-store' });
        if (!res.ok) throw new Error('Could not load saved manor from SQLite.');
        const data = (await res.json()) as ManorState;
        if (active && Array.isArray(data.rooms) && data.rooms.length > 0) {
          skipNextSaveRef.current = true;
          setState(data);
          setActiveRoomId(data.rooms[0].id);
          setLightingMood(getManorTheme(data.themeId).lightingMood);
          setSaveLabel('Synced');
        }
      } catch (err) {
        if (active) {
          setSaveLabel('Offline');
          setErrorBanner(
            err instanceof Error ? err.message : 'Unable to reach SQLite database.',
          );
        }
      } finally {
        if (active) setDbLoaded(true);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // 2. Debounced auto-save to SQLite via /api/manor
  useEffect(() => {
    if (!dbLoaded) return;
    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false;
      return;
    }
    setSaveLabel('Saving');
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(async () => {
      try {
        const res = await fetch('/api/manor', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(state),
        });
        if (!res.ok) throw new Error('Failed to save manor changes.');
        setSaveLabel('Synced');
      } catch {
        setSaveLabel('Offline');
      }
    }, 650);
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [state, dbLoaded]);

  // Keyboard shortcut 'H' to toggle HUD dock (cinema mode)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.key.toLowerCase() === 'h') {
        setDockOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const updateRoom = useCallback(
    (roomId: string, updater: (room: ManorRoom) => ManorRoom) => {
      setState((prev) => ({
        ...prev,
        rooms: prev.rooms.map((r) => (r.id === roomId ? updater(r) : r)),
      }));
    },
    [],
  );

  const handleSelectRoom = useCallback((roomId: string) => {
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
  }, []);

  const handleSelectItem = useCallback((itemId: string | null, roomId?: string) => {
    setSelectedItemId(itemId);
    if (roomId) setActiveRoomId(roomId);
    if (itemId) {
      setFairyChatOpen(false);
      setOpenDrawer((prev) => (prev === null ? 'customize' : prev));
    }
  }, []);

  const handleApplyTheme = useCallback((themeId: ManorThemeId) => {
    const preset = getManorTheme(themeId);
    setState((prev) => applyThemeToManorState(prev, themeId));
    setLightingMood(preset.lightingMood);
    setThemeMenuOpen(false);
  }, []);

  const handleClickFairy = useCallback(() => {
    setThemeMenuOpen(false);
    setOpenDrawer(null);
    setFairyChatOpen(true);
    setState((prev) => {
      if (prev.chatHistory.some((m) => m.isIntake)) return prev;
      const intakeMsg: ChatMessage = {
        id: `msg-intake-${Date.now()}`,
        role: 'assistant',
        content:
          prev.fairy.greeting ||
          `Hi! I'm **${prev.fairy.name}**, your manor supervisor. Tell me what you'd like to tackle and I'll coordinate your room sub-agents—or pause to ask you first if anything needs your input.`,
        timestamp: new Date().toISOString(),
        isIntake: true,
      };
      return {
        ...prev,
        chatHistory: [...prev.chatHistory, intakeMsg],
      };
    });
  }, []);

  const handleAddItem = useCallback(
    (type: ItemCatalogType) => {
      const entry = ITEM_CATALOG.find((c) => c.type === type);
      if (!entry) return;
      const room = state.rooms.find((r) => r.id === activeRoomId) ?? state.rooms[0];
      if (!room) return;
      const newItem: RoomItem = {
        id: `item-${Date.now().toString(36)}`,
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
    setState((prev) => {
      const target = prev.items.find((i) => i.id === itemId);
      if (!target) return prev;
      const copy: RoomItem = {
        ...target,
        id: `item-${Date.now().toString(36)}`,
        label: `${target.label} Copy`,
        x: Math.min(2.2, target.x + 0.55),
        z: Math.min(1.6, target.z + 0.35),
      };
      setSelectedItemId(copy.id);
      return { ...prev, items: [...prev.items, copy] };
    });
  }, []);

  const handleDeleteItem = useCallback((itemId: string) => {
    setState((prev) => ({
      ...prev,
      items: prev.items.filter((i) => i.id !== itemId),
    }));
    setSelectedItemId(null);
  }, []);

  const handleToggleFloor3 = useCallback(() => {
    setState((prev) => {
      const nextEnabled = !prev.enableFloor3;
      const hasObs = prev.rooms.some((r) => r.id === 'observatory');
      let nextRooms = prev.rooms;
      if (nextEnabled && !hasObs) {
        nextRooms = [...prev.rooms, OBSERVATORY_ROOM];
      } else if (!nextEnabled && hasObs) {
        nextRooms = prev.rooms.filter((r) => r.id !== 'observatory');
      }
      return { ...prev, enableFloor3: nextEnabled, rooms: nextRooms };
    });
  }, []);

  const handleAddCustomRoom = useCallback(() => {
    const customCount = state.rooms.filter((r) => r.isCustom).length;
    const id = `annex-${Date.now().toString(36)}`;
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

  const handleDeleteCustomRoom = useCallback((roomId: string) => {
    setState((prev) => ({
      ...prev,
      rooms: prev.rooms.filter((r) => r.id !== roomId),
      items: prev.items.filter((i) => i.roomId !== roomId),
    }));
    setActiveRoomId('atelier');
  }, []);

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
    const buffer = await file.arrayBuffer();
    setCustomGlbBuffer(buffer);
    setState((prev) => ({
      ...prev,
      fairy: { ...prev.fairy, customGlbName: file.name },
    }));
  }, []);

  const handleResetFairyGlb = useCallback(() => {
    setCustomGlbBuffer(null);
    setState((prev) => ({
      ...prev,
      fairy: { ...prev.fairy, customGlbName: null },
    }));
  }, []);

  const handleRunAgent = useCallback(
    async (
      goal: string,
      opts?: {
        mode?: 'chat' | 'workflow' | 'intake' | 'hitl_reply';
        hitlContext?: {
          questionTitle: string;
          userReply?: string;
          selectedOption?: string;
        };
        skipUserBubble?: boolean;
      },
    ) => {
      setIsRunningAgent(true);
      setErrorBanner(null);

      if (!opts?.skipUserBubble) {
        const userMsg: ChatMessage = {
          id: `msg-${Date.now()}`,
          role: 'user',
          content: goal,
          timestamp: new Date().toISOString(),
        };
        setState((prev) => ({
          ...prev,
          chatHistory: [...prev.chatHistory, userMsg],
        }));
      }

      try {
        const res = await fetch('/api/agent', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            goal,
            activeRoomId,
            fairy: state.fairy,
            rooms: state.rooms,
            workflow: state.workflow,
            mode: opts?.mode ?? 'intake',
            ...(opts?.hitlContext ? { hitlContext: opts.hitlContext } : {}),
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Agent execution failed.');
        }

        const hitlRequired =
          Boolean(data.needsHumanInput) && Boolean(data.hitlRequest?.title);

        const assistantMsg: ChatMessage = {
          id: `msg-${Date.now() + 1}`,
          role: 'assistant',
          content: data.finalResponse,
          timestamp: new Date().toISOString(),
          steps: data.steps,
          visitedRooms: data.visitedRooms,
          suggestedTasks: data.suggestedTasks,
          suggestedNote: data.suggestedNote,
          ...(hitlRequired
            ? {
                hitl: {
                  ...data.hitlRequest,
                  id: `hitl-${Date.now()}`,
                  status: 'pending' as const,
                },
              }
            : {}),
        };

        setState((prev) => ({
          ...prev,
          chatHistory: [...prev.chatHistory, assistantMsg],
        }));

        if (hitlRequired) {
          // Bring the fairy close to the screen with a curious face and open the chat box!
          setOpenDrawer(null);
          setThemeMenuOpen(false);
          setFairyChatOpen(true);
          return;
        }

        // Animate the 3D pixelized fairy flying sequentially through each visited room!
        const steps = Array.isArray(data.steps) ? data.steps : [];
        for (const step of steps) {
          setActiveNodeId(step.nodeId);
          if (step.roomId) {
            setActiveRoomId(step.roomId);
            viewportRef.current?.flyFairyToRoom(step.roomId);
          }
          await new Promise((resolve) => setTimeout(resolve, 900));
        }
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Unable to run DeepAgent workflow.';
        setErrorBanner(msg);
      } finally {
        setActiveNodeId(null);
        setIsRunningAgent(false);
      }
    },
    [activeRoomId, state.fairy, state.rooms, state.workflow],
  );

  const handleResolveHitl = useCallback(
    (messageId: string, replyText: string, selectedOption?: string) => {
      const targetMsg = state.chatHistory.find((m) => m.id === messageId);
      if (!targetMsg?.hitl) return;

      const questionTitle = targetMsg.hitl.title;
      const resolutionSummary = selectedOption
        ? `${selectedOption}${replyText && replyText !== `Proceed with: ${selectedOption}` ? ` — ${replyText}` : ''}`
        : replyText;

      // Mark HITL prompt as resolved immediately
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

      // Find the original user goal preceding this HITL prompt
      const idx = state.chatHistory.findIndex((m) => m.id === messageId);
      const priorUserMsg =
        [...state.chatHistory.slice(0, idx)]
          .reverse()
          .find((m) => m.role === 'user')?.content ?? replyText;

      void handleRunAgent(priorUserMsg, {
        mode: 'hitl_reply',
        hitlContext: {
          questionTitle,
          userReply: replyText,
          selectedOption,
        },
      });
    },
    [state.chatHistory, handleRunAgent],
  );

  const handleDismissHitl = useCallback((messageId: string) => {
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
  }, []);

  const handleAcceptTask = useCallback(
    (task: {
      title: string;
      priority: 'low' | 'medium' | 'high';
      roomId: string;
    }) => {
      updateRoom(task.roomId, (r) => ({
        ...r,
        tasks: [
          {
            id: `task-${Date.now().toString(36)}`,
            title: task.title,
            priority: task.priority,
            completed: false,
          },
          ...r.tasks,
        ],
      }));
    },
    [updateRoom],
  );

  const handleAcceptNote = useCallback(
    (note: { title: string; content: string; roomId: string }) => {
      updateRoom(note.roomId, (r) => ({
        ...r,
        notes: [
          {
            id: `note-${Date.now().toString(36)}`,
            title: note.title,
            content: note.content,
            tags: ['agent'],
            pinned: false,
            updatedAt: new Date().toISOString(),
          },
          ...r.notes,
        ],
      }));
    },
    [updateRoom],
  );

  const handleResetManor = useCallback(async () => {
    try {
      const res = await fetch('/api/manor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'reset' }),
      });
      if (!res.ok) throw new Error('Reset failed');
      const fresh = (await res.json()) as ManorState;
      skipNextSaveRef.current = true;
      setState(fresh);
      setCustomGlbBuffer(null);
      setSelectedItemId(null);
      setActiveRoomId('atelier');
      setConfirmReset(false);
    } catch {
      setErrorBanner('Failed to reset manor database.');
    }
  }, []);

  const totalOpenTasks = state.rooms.reduce(
    (acc, r) => acc + r.tasks.filter((t) => !t.completed).length,
    0,
  );
  const totalNotes = state.rooms.reduce((acc, r) => acc + r.notes.length, 0);

  return (
    <div className="relative w-screen h-screen overflow-hidden select-none">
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
        onSelectRoom={(rid) => {
          setActiveRoomId(rid);
          if (!openDrawer && !fairyChatOpen) setOpenDrawer('knowledge');
        }}
        onSelectItem={handleSelectItem}
        onClickFairy={handleClickFairy}
      />

      {/* Minimal Top-Left Wordmark & Quiet Metadata */}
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

      {/* Error Notice */}
      {errorBanner && (
        <div className="fixed top-20 left-5 max-w-sm z-40 px-4 py-2.5 rounded-xl bg-[#f5e1e0] border border-[#d6a5a3] text-[#6e2d2b] text-xs shadow-md flex items-center justify-between gap-3">
          <span>{errorBanner}</span>
          <button
            onClick={() => setErrorBanner(null)}
            className="font-medium underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Side Drawers */}
      {openDrawer === 'knowledge' && (
        <KnowledgeDrawer
          rooms={state.rooms}
          activeRoomId={activeRoomId}
          onSelectRoom={handleSelectRoom}
          onUpdateRoom={updateRoom}
          onClose={() => setOpenDrawer(null)}
        />
      )}

      {openDrawer === 'customize' && (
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
          onToggleFloor3={handleToggleFloor3}
          onAddCustomRoom={handleAddCustomRoom}
          onDeleteCustomRoom={handleDeleteCustomRoom}
          onApplyTheme={handleApplyTheme}
          onClose={() => setOpenDrawer(null)}
        />
      )}

      {openDrawer === 'fairy' && (
        <FairyDrawer
          fairy={state.fairy}
          onUpdateFairy={(updater) =>
            setState((prev) => ({ ...prev, fairy: updater(prev.fairy) }))
          }
          onExportGlb={handleExportFairyGlb}
          onUploadGlb={handleUploadFairyGlb}
          onResetGlb={handleResetFairyGlb}
          onClose={() => setOpenDrawer(null)}
        />
      )}

      {openDrawer === 'workflow' && (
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
          onFocusRoom={handleSelectRoom}
          onClose={() => setOpenDrawer(null)}
        />
      )}

      {/* Fairy Supervisor Intake & HITL Chat Popup */}
      {fairyChatOpen && (
        <FairyChatBox
          fairy={state.fairy}
          rooms={state.rooms}
          chatHistory={state.chatHistory}
          isRunning={isRunningAgent}
          theme={activeTheme}
          hasPendingHitl={hasPendingHitl}
          onSendMessage={(goal) => void handleRunAgent(goal, { mode: 'intake' })}
          onResolveHitl={handleResolveHitl}
          onDismissHitl={handleDismissHitl}
          onAcceptTask={handleAcceptTask}
          onAcceptNote={handleAcceptNote}
          onFocusRoom={handleSelectRoom}
          onOpenWorkflow={() => {
            setFairyChatOpen(false);
            setOpenDrawer('workflow');
          }}
          onClose={() => setFairyChatOpen(false)}
        />
      )}

      {/* Unified Collapsible Bottom Control Dock (zero backdrop-filter over WebGL) */}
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
                    color: active ? activeTheme.ui.accentText : activeTheme.ui.text,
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
                  className="px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors hover:opacity-90"
                  style={
                    floorView === fv.id
                      ? {
                          backgroundColor: activeTheme.ui.accent,
                          color: activeTheme.ui.accentText,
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
                      color: activeTheme.ui.accentText,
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
              onClick={() => {
                setFairyChatOpen(false);
                setThemeMenuOpen(false);
                setOpenDrawer((d) => (d === 'customize' ? null : 'customize'));
              }}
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
              onClick={() => {
                setFairyChatOpen(false);
                setThemeMenuOpen(false);
                setOpenDrawer((d) => (d === 'fairy' ? null : 'fairy'));
              }}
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
              onClick={() => {
                setFairyChatOpen(false);
                setThemeMenuOpen(false);
                setOpenDrawer((d) => (d === 'workflow' ? null : 'workflow'));
              }}
              className="px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-opacity hover:opacity-90"
              style={
                openDrawer === 'workflow'
                  ? {
                      backgroundColor: activeTheme.ui.accent,
                      color: activeTheme.ui.accentText,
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
                onClick={() => setConfirmReset(true)}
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
    </div>
  );
}
