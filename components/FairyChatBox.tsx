'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Brain,
  Check,
  ChevronDown,
  ChevronUp,
  GitBranch,
  HelpCircle,
  Lightbulb,
  Loader2,
  MapPin,
  Paperclip,
  Plus,
  Send,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { shouldShowStarterPrompts } from '@/lib/chat-prompts';
import { childAccentTextColor } from '@/lib/application/child-appearance';
import { buildPlanningDraft, buildReflectionDraft, planningPage, selectedPlanningItems, MAX_PLANNING_ITEMS, PLANNING_GOAL_CHARS, PLANNING_TIMEFRAME_CHARS, REFLECTION_FIELD_CHARS } from '@/lib/application/planning/guided-draft';
import { ManorThemePreset } from '@/lib/themes';
import { ChatMessage, FairyCustomization, ManorRoom } from '@/lib/types';
import { MarkdownText } from './MarkdownText';
import { parseSuggestedTask, parseSuggestedNote, taskSuggestionDone, noteSuggestionDone, parseSuggestedTaskUpdate, parseSuggestedNoteUpdate } from '@/lib/application/actions/suggestions';
import { validateSvgSource } from '@/lib/svg-safe';
import {
  CHILD_DELETION_CAVEAT,
  CHILD_PRIVACY_NOTICE,
} from '@/lib/application/child-privacy-copy';

interface FairyChatBoxProps {
  fairy: FairyCustomization;
  rooms: ManorRoom[];
  chatHistory: ChatMessage[];
  isRunning: boolean;
  theme: ManorThemePreset;
  hasPendingHitl: boolean;
  onSendMessage: (
    goal: string,
    allowConfirmedProfile: boolean,
    allowProfileProposals: boolean,
    image?: { dataUrl: string; name: string } | null,
  ) => void;
  onSendScopedPlanning: (message: string) => void;
  onResolveHitl: (
    messageId: string,
    replyText: string,
    selectedOption?: string,
  ) => void;
  onDismissHitl: (messageId: string) => void;
  onAcceptTask: (messageId: string, index: number) => void;
  onAcceptNote: (messageId: string) => void;
  onAcceptTaskUpdate: (messageId: string, index: number) => void;
  onAcceptNoteUpdate: (messageId: string, index: number) => void;
  /** Rewrites one ```xyflow fence in an assistant message after diff review. */
  onApplyGraphEdit: (messageId: string, originalSource: string, newSource: string) => void;
  /** Adds a validated local .svg file to the chat as a fenced diagram message. */
  onAttachSvg: (svgSource: string) => void;
  actionsDisabled: boolean;
  onFocusRoom: (roomId: string) => void;
  onOpenWorkflow: () => void;
  onClose: () => void;
  kidMode?: boolean;
  parentAccessOpen?: boolean;
  soundEnabled: boolean;
  privacyNoticeAcknowledged: boolean;
  onAcknowledgePrivacyNotice: () => void;
  childSessionExpiresAt?: number | null;
  onDeleteChildSession?: () => void;
  onRequestParentAccess: () => void;
  onRequestParentalApproval: (onApprove: () => void, onCancel?: () => void) => void;
  onExternalLink: (href: string) => void;
  initialPrompt?: { id: number; text: string } | null;
  onInitialPromptHandled: () => void;
}

const STARTER_PROMPTS = [
  { label: 'Homework', prompt: 'Help me with my homework', icon: BookOpen },
  { label: 'Fun fact', prompt: 'Tell me a fun fact about space', icon: Lightbulb },
  { label: 'Story', prompt: 'Make up a story with me', icon: Sparkles },
  { label: 'Riddle', prompt: 'Tell me a fun riddle', icon: Brain },
] as const;

/** Strip markdown down to speakable plain text for the read-aloud button. */
function plainTextFromMarkdown(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_~|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function FairyChatBox({
  fairy,
  rooms,
  chatHistory,
  isRunning,
  theme,
  hasPendingHitl,
  onSendMessage,
  onSendScopedPlanning,
  onResolveHitl,
  onDismissHitl,
  onAcceptTask,
  onAcceptNote,
  onAcceptTaskUpdate,
  onAcceptNoteUpdate,
  onApplyGraphEdit,
  onAttachSvg,
  actionsDisabled,
  onFocusRoom,
  onOpenWorkflow,
  onClose,
  kidMode = true,
  parentAccessOpen = false,
  soundEnabled,
  privacyNoticeAcknowledged,
  onAcknowledgePrivacyNotice,
  childSessionExpiresAt = null,
  onDeleteChildSession,
  onRequestParentAccess,
  onRequestParentalApproval,
  onExternalLink,
  initialPrompt,
  onInitialPromptHandled,
}: FairyChatBoxProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [svgError, setSvgError] = useState<string | null>(null);
  const [pendingImage, setPendingImage] = useState<{ dataUrl: string; name: string } | null>(null);
  const [shareNoticeOpen, setShareNoticeOpen] = useState(false);
  const pendingDisclosureActionRef = useRef<(() => void) | null>(null);
  const pendingSendRef = useRef<{ goal: string; image: { dataUrl: string; name: string } | null } | null>(null);
  const pictureGatePendingRef = useRef(false);
  const lastSubmitAtRef = useRef(0);
  const initialPromptIdRef = useRef<number | null>(null);
  const requestSendRef = useRef<(goal: string, image?: { dataUrl: string; name: string } | null) => void>(() => {});
  const [speechAvailable, setSpeechAvailable] = useState(false);

  // P9: accept a drawing/photo (png/jpg/webp) or a diagram (svg).
  const handleFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = '';
    setSvgError(null);
    if (!file) return;
    const isSvg =
      file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg');
    if (isSvg) {
      if (file.size > 100_000) {
        setSvgError('SVG file is too large; the limit is 16,000 characters.');
        return;
      }
      void file
        .text()
        .then((text) => {
          const validation = validateSvgSource(text);
          if (!validation.ok) {
            setSvgError(validation.reason);
            return;
          }
          onAttachSvg(text.trimEnd());
        })
        .catch(() => setSvgError('Could not read this file.'));
      return;
    }
    const okImage = ['image/png', 'image/jpeg', 'image/webp'].includes(file.type);
    if (!okImage) {
      setSvgError('Please attach a PNG, JPG, WebP, or SVG file.');
      return;
    }
    if (file.size > 5_000_000) {
      setSvgError('That picture is too big — please use one under 5 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPendingImage({ dataUrl: reader.result, name: file.name });
      }
    };
    reader.onerror = () => setSvgError('Could not read this file.');
    reader.readAsDataURL(file);
  };
  const ui = theme.ui;
  const [draft, setDraft] = useState('');
  const [planningMode, setPlanningMode] = useState<'plan' | 'reflect'>('plan');
  const [planningGoal, setPlanningGoal] = useState('');
  const [reflectionProgress, setReflectionProgress] = useState('');
  const [reflectionObstacles, setReflectionObstacles] = useState('');
  const [reflectionCheckIn, setReflectionCheckIn] = useState('');
  const [planningTimeframe, setPlanningTimeframe] = useState('');
  const [planningSelection, setPlanningSelection] = useState<string[]>([]);
  const [planningPageIndex, setPlanningPageIndex] = useState(0);
  const { items: choices, hasMore } = planningPage(rooms, planningPageIndex);
  const chosen = selectedPlanningItems(rooms, planningSelection);
  const missingSelection = chosen.length !== planningSelection.length;
  const planningDraft = missingSelection ? null : planningMode === 'plan'
    ? buildPlanningDraft(planningGoal, planningTimeframe, chosen)
    : buildReflectionDraft(planningGoal, reflectionProgress, reflectionObstacles, reflectionCheckIn, chosen);
  const [allowConfirmedProfile, setAllowConfirmedProfile] = useState(false);
  const [allowProfileProposals, setAllowProfileProposals] = useState(false);
  const [expandedSteps, setExpandedSteps] = useState<Record<string, boolean>>({});
  const [selectedHitlOptions, setSelectedHitlOptions] = useState<
    Record<string, string>
  >({});
  const [hitlNotes, setHitlNotes] = useState<Record<string, string>>({});
  const scrollRef = useRef<HTMLDivElement | null>(null);

  // Adult controls are visible only after the app-level parental challenge.
  const showAdvanced = !kidMode || parentAccessOpen;
  const [speakingId, setSpeakingId] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setSpeechAvailable(Boolean(window.speechSynthesis && typeof SpeechSynthesisUtterance !== 'undefined'));
    }
    return () => {
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  useEffect(() => {
    if (!soundEnabled && typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.cancel();
      setSpeakingId(null);
    }
  }, [soundEnabled]);

  const toggleSpeak = (id: string, text: string) => {
    if (!soundEnabled || !speechAvailable || typeof window === 'undefined' || !window.speechSynthesis) return;
    if (speakingId === id) {
      window.speechSynthesis.cancel();
      setSpeakingId(null);
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(plainTextFromMarkdown(text));
    utter.rate = 0.95;
    utter.pitch = 1.05;
    const chooseVoice = () => {
      const preferred = window.speechSynthesis.getVoices().find((voice) =>
        /child|kid|female|woman|samantha|google us english|en-US/i.test(voice.name),
      );
      if (preferred) utter.voice = preferred;
    };
    chooseVoice();
    if (window.speechSynthesis.getVoices().length === 0) {
      window.speechSynthesis.addEventListener('voiceschanged', chooseVoice, { once: true });
    }
    utter.onend = () => setSpeakingId(null);
    utter.onerror = () => setSpeakingId(null);
    setSpeakingId(id);
    window.speechSynthesis.speak(utter);
  };

  const sendNow = (goal: string, image: { dataUrl: string; name: string } | null) => {
    const now = Date.now();
    if (!goal.trim() || isRunning || actionsDisabled || now - lastSubmitAtRef.current < 300) return;
    lastSubmitAtRef.current = now;
    onSendMessage(goal.trim(), allowConfirmedProfile, allowProfileProposals, image);
    if (goal.trim() === draft.trim()) setDraft('');
    setPendingImage(null);
    setAllowConfirmedProfile(false);
    setAllowProfileProposals(false);
  };

  const sendAfterDisclosure = (goal: string, image: { dataUrl: string; name: string } | null) => {
    if (kidMode && image) {
      if (pictureGatePendingRef.current) return;
      pictureGatePendingRef.current = true;
      onRequestParentalApproval(
        () => {
          pictureGatePendingRef.current = false;
          sendNow(goal, image);
        },
        () => {
          pictureGatePendingRef.current = false;
        },
      );
      return;
    }
    sendNow(goal, image);
  };

  const requestSend = (goal: string, image: { dataUrl: string; name: string } | null = null) => {
    if (isRunning || actionsDisabled || !goal.trim()) return;
    if (kidMode && !privacyNoticeAcknowledged) {
      pendingSendRef.current = { goal, image };
      pendingDisclosureActionRef.current = () => {
        const pending = pendingSendRef.current;
        pendingSendRef.current = null;
        if (pending) sendAfterDisclosure(pending.goal, pending.image);
      };
      setShareNoticeOpen(true);
      return;
    }
    sendAfterDisclosure(goal, image);
  };

  const handleContinueShareNotice = () => {
    onAcknowledgePrivacyNotice();
    setShareNoticeOpen(false);
    const action = pendingDisclosureActionRef.current;
    pendingDisclosureActionRef.current = null;
    action?.();
  };

  const handleCancelShareNotice = () => {
    pendingDisclosureActionRef.current = null;
    pendingSendRef.current = null;
    setShareNoticeOpen(false);
  };

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chatHistory.length, isRunning, hasPendingHitl]);

  useEffect(() => {
    requestSendRef.current = requestSend;
  });

  useEffect(() => {
    if (actionsDisabled || !initialPrompt || initialPromptIdRef.current === initialPrompt.id) return;
    initialPromptIdRef.current = initialPrompt.id;
    requestSendRef.current(initialPrompt.text);
    onInitialPromptHandled();
  }, [actionsDisabled, initialPrompt, onInitialPromptHandled]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    requestSend(draft.trim(), pendingImage);
  };

  const handleStarter = (prompt: string) => requestSend(prompt);

  const runScopedPlanning = (message: string) => {
    const run = () => onSendScopedPlanning(message);
    if (kidMode && !privacyNoticeAcknowledged) {
      pendingDisclosureActionRef.current = run;
      setShareNoticeOpen(true);
    } else {
      run();
    }
  };

  const statusText = hasPendingHitl
    ? 'Waiting for your choice'
    : isRunning
      ? 'Thinking with Pip…'
      : 'Ready to learn';

  const statusDotColor = hasPendingHitl
    ? ui.hitlAccent
    : isRunning
      ? ui.accent
      : '#6fa66c';

  return (
    <section
      aria-label={`${fairy.name} chat`}
      data-testid={kidMode && !parentAccessOpen ? 'child-chat-window' : 'fairy-chat-window'}
      className={`fixed bottom-24 right-5 w-[min(410px,calc(100vw-2rem))] max-h-[min(560px,calc(100dvh-8.5rem))] rounded-2xl border shadow-2xl flex flex-col overflow-hidden z-40${kidMode && !parentAccessOpen ? ' child-mode-surface child-chat-window' : ''}`}
      style={{
        backgroundColor: ui.surface,
        borderColor: hasPendingHitl ? ui.hitlBorder : ui.border,
        color: ui.text,
      }}
    >
      {/* Header */}
      <div
        className="px-4 py-3 border-b flex items-center justify-between gap-2 shrink-0"
        style={{
          backgroundColor: hasPendingHitl ? ui.hitlBg : ui.surfaceMuted,
          borderColor: hasPendingHitl ? ui.hitlBorder : ui.border,
        }}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className="w-8 h-8 rounded-full flex items-center justify-center shrink-0"
            style={{
              backgroundColor: hasPendingHitl ? ui.hitlAccent : ui.accent,
              color: hasPendingHitl ? ui.hitlAccentText : childAccentTextColor(ui.accent),
            }}
          >
            {hasPendingHitl ? (
              <HelpCircle className="w-4 h-4" />
            ) : (
              <Sparkles className="w-4 h-4" />
            )}
          </div>
          <div className="min-w-0">
            <h2 className={`font-display font-semibold leading-tight truncate${kidMode && !parentAccessOpen ? ' child-heading' : ' text-base'}`}>
              {fairy.name}
            </h2>
            <div
              className={`flex items-center gap-1.5 truncate${kidMode && !parentAccessOpen ? ' child-copy' : ' text-[11px]'}`}
              style={{ color: hasPendingHitl ? ui.hitlAccent : ui.textMuted }}
            >
              <span
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{ backgroundColor: statusDotColor }}
              />
              <span className="truncate">{statusText}</span>
            </div>
          </div>
        </div>

        <div className={`flex items-center shrink-0${kidMode && !parentAccessOpen ? ' gap-4' : ' gap-1'}`}>
          {showAdvanced && (
            <button
              type="button"
              onClick={onOpenWorkflow}
              title="Open workflow editor"
              className="px-2 py-1.5 rounded-lg text-[11px] font-medium flex items-center gap-1 hover:opacity-80 transition-opacity"
              style={{ backgroundColor: ui.chipBg, color: ui.text }}
            >
              <GitBranch className="w-3.5 h-3.5" />
              Graph
            </button>
          )}
          {kidMode && !parentAccessOpen && (
            <button
              type="button"
              onClick={onRequestParentAccess}
              aria-label="Open parent check"
              className="child-chat-parent-button child-secondary inline-flex items-center justify-center gap-1 rounded-xl border px-2 font-bold"
              style={{ backgroundColor: ui.surface, borderColor: ui.border, color: ui.text }}
            >
              <ShieldCheck aria-hidden="true" className="h-5 w-5" />
              Parent
            </button>
          )}
          {kidMode && !parentAccessOpen && (
            <details className="relative">
              <summary className="child-secondary inline-flex cursor-pointer list-none items-center rounded-xl border px-2 py-1.5 text-xs font-bold" style={{ backgroundColor: ui.surface, borderColor: ui.border, color: ui.text }}>
                Privacy
              </summary>
              <div className="absolute right-0 top-full z-50 mt-2 w-72 space-y-3 rounded-xl border p-3 shadow-xl" style={{ backgroundColor: ui.surface, borderColor: ui.border, color: ui.text }}>
                <p className="text-xs leading-relaxed">{CHILD_PRIVACY_NOTICE}</p>
                <p className="text-xs leading-relaxed">
                  This browser session expires {childSessionExpiresAt ? `on ${new Date(childSessionExpiresAt).toLocaleString()}` : 'after seven days, subject to server verification'}.
                  {CHILD_DELETION_CAVEAT}
                </p>
                {onDeleteChildSession && (
                  <button type="button" disabled={isRunning} onClick={onDeleteChildSession} className="child-secondary w-full rounded-xl border px-3 py-2 text-xs font-bold">
                    Delete live Pip session data
                  </button>
                )}
              </div>
            </details>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close fairy chat"
            className={`rounded-lg hover:opacity-70 transition-opacity${kidMode && !parentAccessOpen ? ' child-secondary inline-flex items-center justify-center' : ' p-1.5'}`}
            style={{ color: ui.textMuted }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Messages */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto manor-scroll p-3.5 space-y-3"
      >
        {chatHistory.length === 0 && (
          <div
            className="rounded-xl p-3 border space-y-2"
            style={{
              backgroundColor: ui.surfaceMuted,
              borderColor: ui.border,
            }}
          >
            <p className={kidMode && !parentAccessOpen ? 'child-copy' : 'text-[13px] leading-relaxed'}>
              {fairy.greeting || `Hi! I'm ${fairy.name}. Let's learn together!`}
            </p>
            <p className={kidMode && !parentAccessOpen ? 'child-copy' : 'text-[11px]'} style={{ color: ui.textMuted }}>
              Pick an idea or ask me a question!
            </p>
          </div>
        )}

        {/* Quick intake chips when empty or idle */}
        {shouldShowStarterPrompts(chatHistory, hasPendingHitl) && (
          <div className={kidMode && !parentAccessOpen ? 'grid grid-cols-2 child-choice-grid' : 'flex flex-wrap gap-1.5'}>
            {STARTER_PROMPTS.map(({ label, prompt, icon: Icon }) => (
              <button
                key={prompt}
                type="button"
                data-testid="child-starter"
                disabled={isRunning || actionsDisabled}
                onClick={() => handleStarter(prompt)}
                className={kidMode && !parentAccessOpen
                  ? 'child-primary flex items-center justify-center gap-2 rounded-xl border px-2 text-center font-bold disabled:opacity-50'
                  : 'px-2.5 py-1.5 rounded-lg text-[11px] font-medium border text-left hover:opacity-85 transition-opacity disabled:opacity-50 tap-target'}
                style={{ backgroundColor: ui.chipBg, borderColor: ui.border, color: ui.text }}
              >
                <Icon aria-hidden="true" size={22} />
                <span>{label}</span>
              </button>
            ))}
          </div>
        )}

        {chatHistory.map((msg) => {
          const isUser = msg.role === 'user';
          const hitl = msg.hitl;
          const isPending = hitl?.status === 'pending';
          const stepsOpen = Boolean(expandedSteps[msg.id]);

          return (
            <div
              key={msg.id}
              className={`flex flex-col gap-1.5 ${isUser ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 border ${
                  isUser ? 'rounded-br-sm' : 'rounded-bl-sm'
                }`}
                style={{
                  backgroundColor: isUser ? ui.accent : ui.surfaceMuted,
                  borderColor: isUser ? ui.accent : ui.border,
                  color: isUser ? childAccentTextColor(ui.accent) : ui.text,
                }}
              >
                {isUser ? (
                  <p className={`${kidMode && !parentAccessOpen ? 'child-copy' : 'text-[13px] leading-relaxed'} whitespace-pre-wrap`}>
                    {msg.content}
                  </p>
                ) : (
                  <>
                    <MarkdownText
                      content={msg.content}
                      isDark={ui.isDark}
                      childMode={kidMode && !parentAccessOpen}
                      onExternalLink={onExternalLink}
                      graphEdit={{ messageId: msg.id, disabled: actionsDisabled, onApply: onApplyGraphEdit }}
                    />
                    <button
                      type="button"
                      onClick={() => toggleSpeak(msg.id, msg.content)}
                      aria-label={speakingId === msg.id ? 'Stop reading aloud' : 'Read aloud'}
                      title={!soundEnabled ? 'Sound is off' : !speechAvailable ? 'Read aloud is unavailable' : speakingId === msg.id ? 'Stop' : 'Read aloud'}
                      disabled={!soundEnabled || !speechAvailable}
                      className={`mt-2 inline-flex items-center justify-center gap-2 rounded-xl border px-3 font-bold disabled:opacity-60${kidMode && !parentAccessOpen ? ' child-secondary' : ' min-h-11'}`}
                      style={{ backgroundColor: ui.surface, borderColor: ui.border, color: ui.text }}
                    >
                      {speakingId === msg.id ? '🔇 Stop' : !soundEnabled ? 'Sound off' : '🔊 Read'}
                    </button>
                  </>
                )}
              </div>

              {/* Visited rooms */}
              {!isUser && msg.visitedRooms && msg.visitedRooms.length > 0 && (
                <div className="flex flex-wrap items-center gap-1 px-1">
                  {msg.visitedRooms.map((rid) => {
                    const roomName = rooms.find((r) => r.id === rid)?.name ?? rid;
                    return (
                      <button
                        key={rid}
                        type="button"
                        onClick={() => onFocusRoom(rid)}
                        className="px-2 py-0.5 rounded-md text-[10px] font-medium flex items-center gap-1 hover:opacity-80"
                        style={{ backgroundColor: ui.chipBg, color: ui.textMuted }}
                      >
                        <MapPin className="w-2.5 h-2.5" />
                        {roomName}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Collapsible trace steps */}
              {(!kidMode || parentAccessOpen) && !isUser && msg.steps && msg.steps.length > 0 && (
                <div className="w-full">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedSteps((prev) => ({
                        ...prev,
                        [msg.id]: !prev[msg.id],
                      }))
                    }
                    className="px-1.5 py-0.5 text-[11px] font-medium flex items-center gap-1 hover:opacity-80"
                    style={{ color: ui.textMuted }}
                  >
                    {stepsOpen ? (
                      <ChevronUp className="w-3 h-3" />
                    ) : (
                      <ChevronDown className="w-3 h-3" />
                    )}
                    {msg.steps.length} workflow step{msg.steps.length > 1 ? 's' : ''}
                  </button>
                  {stepsOpen && (
                    <div
                      className="mt-1 rounded-xl border p-2.5 space-y-2"
                      style={{
                        backgroundColor: ui.surfaceMuted,
                        borderColor: ui.border,
                      }}
                    >
                      {msg.steps.map((st, idx) => (
                        <div key={`${msg.id}-st-${idx}`} className="text-[11px] space-y-0.5">
                          <div className="font-semibold flex items-center justify-between gap-2">
                            <span>{st.nodeLabel}</span>
                            {st.roomName && (
                              <span
                                className="font-normal text-[10px]"
                                style={{ color: ui.textMuted }}
                              >
                                {st.roomName}
                              </span>
                            )}
                          </div>
                          <p style={{ color: ui.textMuted }}>{st.summary}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Human-in-the-Loop Bot Requirements Card */}
              {hitl && (
                <div
                  className="w-full rounded-xl border p-3 space-y-2.5"
                  style={{
                    backgroundColor: ui.hitlBg,
                    borderColor: ui.hitlBorder,
                  }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-0.5">
                      <div
                        className="text-[11px] font-semibold uppercase tracking-wide flex items-center gap-1"
                        style={{ color: ui.hitlAccent }}
                      >
                        <HelpCircle className="w-3.5 h-3.5" />
                        Input Required
                      </div>
                      <h3 className="text-[13px] font-semibold">{hitl.title}</h3>
                    </div>
                    {!isPending && (
                      <span
                        className="text-[10px] font-semibold px-2 py-0.5 rounded-full"
                        style={{
                          backgroundColor: ui.chipBg,
                          color: ui.textMuted,
                        }}
                      >
                        {hitl.status === 'resolved' ? 'Answered' : 'Skipped'}
                      </span>
                    )}
                  </div>

                  <p className="text-[12px] leading-relaxed" style={{ color: ui.textMuted }}>
                    {hitl.reason}
                  </p>

                  {hitl.requiredInputs.length > 0 && (
                    <div className="space-y-1">
                      <div
                        className="text-[10px] font-semibold uppercase tracking-wide"
                        style={{ color: ui.textMuted }}
                      >
                        Requirements
                      </div>
                      <ul className="space-y-1">
                        {hitl.requiredInputs.map((req, idx) => (
                          <li
                            key={`${hitl.id}-req-${idx}`}
                            className="text-[12px] flex items-start gap-1.5"
                          >
                            <span
                              className="w-1.5 h-1.5 rounded-full mt-1.5 shrink-0"
                              style={{ backgroundColor: ui.hitlAccent }}
                            />
                            <span>{req}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {isPending ? (
                    <>
                      {hitl.options.length > 0 && (
                        <div className="space-y-1.5">
                          {hitl.options.map((opt) => {
                            const selected =
                              selectedHitlOptions[msg.id] === opt.value;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                onClick={() =>
                                  setSelectedHitlOptions((prev) => ({
                                    ...prev,
                                    [msg.id]: opt.value,
                                  }))
                                }
                                className="w-full text-left px-2.5 py-2 rounded-lg border text-[12px] transition-colors"
                                style={{
                                  backgroundColor: selected
                                    ? ui.accent
                                    : ui.surface,
                                  borderColor: selected
                                    ? ui.accent
                                    : ui.hitlBorder,
                                  color: selected ? childAccentTextColor(ui.accent) : ui.text,
                                }}
                              >
                                <div className="font-semibold flex items-center justify-between gap-2">
                                  <span>{opt.label}</span>
                                  {selected && <Check className="w-3.5 h-3.5" />}
                                </div>
                                {opt.description && (
                                  <div
                                    className="text-[11px] mt-0.5 opacity-85"
                                  >
                                    {opt.description}
                                  </div>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      <input
                        type="text"
                        value={hitlNotes[msg.id] ?? ''}
                        onChange={(e) =>
                          setHitlNotes((prev) => ({
                            ...prev,
                            [msg.id]: e.target.value,
                          }))
                        }
                        placeholder="Add guidance or constraints (optional)…"
                        className="w-full px-2.5 py-1.5 rounded-lg border text-[12px] focus:outline-none"
                        style={{
                          backgroundColor: ui.surface,
                          borderColor: ui.hitlBorder,
                          color: ui.text,
                        }}
                      />

                      <div className="flex items-center gap-2 pt-0.5">
                        <button
                          type="button"
                          disabled={isRunning || actionsDisabled}
                          onClick={() => {
                            const chosenValue = selectedHitlOptions[msg.id];
                            const note = (hitlNotes[msg.id] ?? '').trim();
                            const chosenLabel =
                              hitl.options.find((o) => o.value === chosenValue)
                                ?.label ?? chosenValue;
                            onResolveHitl(
                              msg.id,
                              note ||
                                (chosenLabel
                                  ? `Proceed with: ${chosenLabel}`
                                  : 'Approved — please proceed with your best recommendation.'),
                              chosenLabel,
                            );
                          }}
                          className="flex-1 py-2 px-3 rounded-lg text-[12px] font-semibold flex items-center justify-center gap-1.5 hover:opacity-90 disabled:opacity-50 tap-target"
                          style={{
                            backgroundColor: ui.hitlAccent,
                            color: ui.hitlAccentText,
                          }}
                        >
                          <Check className="w-3.5 h-3.5" />
                          {hitl.approvalLabel || 'Approve & Continue'}
                        </button>
                        <button
                          type="button"
                          disabled={isRunning || actionsDisabled}
                          onClick={() => onDismissHitl(msg.id)}
                          className="py-2 px-3 rounded-lg text-[12px] font-medium border hover:opacity-80 disabled:opacity-50 tap-target"
                          style={{
                            backgroundColor: ui.surface,
                            borderColor: ui.border,
                            color: ui.textMuted,
                          }}
                        >
                          Skip
                        </button>
                      </div>
                    </>
                  ) : (
                    hitl.resolution && (
                      <p
                        className="text-[11px] italic"
                        style={{ color: ui.textMuted }}
                      >
                        Response: {hitl.resolution}
                      </p>
                    )
                  )}
                </div>
              )}

              {!isUser && actionsDisabled && (msg.suggestedTasks?.length || msg.suggestedNote || msg.suggestedTaskUpdates?.length || msg.suggestedNoteUpdates?.length) ? (
                <p role="status" className="text-xs">Actions unavailable while the manor is offline or saving is paused.</p>
              ) : null}
              {/* Suggested Tasks */}
              {!isUser && msg.suggestedTasks && msg.suggestedTasks.length > 0 && (
                <div className="w-full space-y-1">
                  {msg.suggestedTasks.map((t, idx) => {
                    const key = `${msg.id}-task-${idx}`;
                    const parsed = parseSuggestedTask(t);
                    if (!parsed.success) return null;
                    const done = taskSuggestionDone({ rooms }, parsed.data);
                    const unavailable = !rooms.some((room) => room.id === parsed.data.roomId);
                    const roomName =
                      rooms.find((r) => r.id === t.roomId)?.name ?? t.roomId;
                    return (
                      <button
                        key={key}
                        type="button"
                        disabled={done || unavailable || actionsDisabled}
                        onClick={() => onAcceptTask(msg.id, idx)}
                        className="w-full px-2.5 py-1.5 rounded-lg border text-left text-[11px] flex items-center justify-between gap-2 hover:opacity-90 disabled:opacity-65 tap-target"
                        style={{
                          backgroundColor: ui.surfaceMuted,
                          borderColor: ui.border,
                        }}
                      >
                        <span className="break-words">
                          <strong>{roomName}:</strong> {parsed.data.title} · {parsed.data.priority}
                        </span>
                        <span
                          className="shrink-0 flex items-center gap-0.5 font-semibold"
                          style={{ color: ui.accent }}
                        >
                          {unavailable ? 'Room unavailable' : done ? (
                            <>
                              <Check className="w-3 h-3" /> Added
                            </>
                          ) : (
                            <>
                              <Plus className="w-3 h-3" /> Task
                            </>
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Suggested Note */}
              {!isUser && msg.suggestedNote && (() => {
                const parsed = parseSuggestedNote(msg.suggestedNote);
                if (!parsed.success) return null;
                const note = parsed.data;
                const done = noteSuggestionDone({ rooms }, note);
                const room = rooms.find((entry) => entry.id === note.roomId);
                return (
                  <div className="w-full p-2.5 rounded-lg border text-left text-[11px] space-y-2" style={{ backgroundColor: ui.surfaceMuted, borderColor: ui.border }}>
                    <p>Proposed note for <strong>{room?.name ?? note.roomId}</strong>: <strong>{note.title}</strong></p>
                    <p className="whitespace-pre-wrap break-words">{note.content}</p>
                    <button type="button" disabled={done || !room || actionsDisabled} onClick={() => onAcceptNote(msg.id)} className="font-semibold underline disabled:opacity-65 tap-target" style={{ color: ui.accent }}>
                      {!room ? 'Room unavailable' : done ? 'Saved' : 'Save note'}
                    </button>
                  </div>
                );
              })()}

              {/* Suggested Task Updates */}
              {!isUser && (msg.suggestedTaskUpdates?.length ?? 0) > 0 && (
                <div className="w-full space-y-1">
                  {msg.suggestedTaskUpdates!.map((u, idx) => {
                    const key = `${msg.id}-taskupd-${idx}`;
                    const parsed = parseSuggestedTaskUpdate(u);
                    if (!parsed.success) return null;
                    const update = parsed.data;
                    const room = rooms.find((r) => r.id === update.roomId);
                    const targets = room ? room.tasks.filter((t) => t.title === update.title) : [];
                    const done = update.accepted === true;
                    const missing = !room || targets.length === 0;
                    const ambiguous = targets.length > 1;
                    const current = targets[0];
                    return (
                      <div key={key} className="w-full p-2.5 rounded-lg border text-left text-[11px] space-y-1.5" style={{ backgroundColor: ui.surfaceMuted, borderColor: ui.border }}>
                        <p>Update task in <strong>{room?.name ?? update.roomId}</strong>: <strong>{update.title}</strong></p>
                        <ul className="space-y-0.5">
                          {update.newTitle !== undefined && <li>Title: {update.title} → {update.newTitle}</li>}
                          {update.priority !== undefined && <li>Priority: {current ? current.priority : '?'} → {update.priority}</li>}
                        </ul>
                        <button type="button" disabled={done || missing || ambiguous || actionsDisabled} onClick={() => onAcceptTaskUpdate(msg.id, idx)} className="font-semibold underline disabled:opacity-65" style={{ color: ui.accent }}>
                          {done ? <span className="inline-flex items-center gap-0.5"><Check className="w-3 h-3" /> Applied</span> : missing ? 'Target not found' : ambiguous ? 'Ambiguous target' : 'Apply update'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Suggested Note Updates */}
              {!isUser && (msg.suggestedNoteUpdates?.length ?? 0) > 0 && (
                <div className="w-full space-y-1">
                  {msg.suggestedNoteUpdates!.map((u, idx) => {
                    const key = `${msg.id}-noteupd-${idx}`;
                    const parsed = parseSuggestedNoteUpdate(u);
                    if (!parsed.success) return null;
                    const update = parsed.data;
                    const room = rooms.find((r) => r.id === update.roomId);
                    const targets = room ? room.notes.filter((n) => n.title === update.title) : [];
                    const done = update.accepted === true;
                    const missing = !room || targets.length === 0;
                    const ambiguous = targets.length > 1;
                    const current = targets[0];
                    return (
                      <div key={key} className="w-full p-2.5 rounded-lg border text-left text-[11px] space-y-1.5" style={{ backgroundColor: ui.surfaceMuted, borderColor: ui.border }}>
                        <p>Update note in <strong>{room?.name ?? update.roomId}</strong>: <strong>{update.title}</strong></p>
                        {update.newTitle !== undefined && <p>Title: {update.title} → {update.newTitle}</p>}
                        {update.content !== undefined && current && (
                          <div className="space-y-1">
                            <p className="opacity-80">Current content:</p>
                            <p className="whitespace-pre-wrap break-words max-h-24 overflow-y-auto opacity-80">{current.content.slice(0, 300)}</p>
                            <p>New content:</p>
                            <p className="whitespace-pre-wrap break-words max-h-32 overflow-y-auto">{update.content.slice(0, 400)}</p>
                          </div>
                        )}
                        <button type="button" disabled={done || missing || ambiguous || actionsDisabled} onClick={() => onAcceptNoteUpdate(msg.id, idx)} className="font-semibold underline disabled:opacity-65" style={{ color: ui.accent }}>
                          {done ? <span className="inline-flex items-center gap-0.5"><Check className="w-3 h-3" /> Applied</span> : missing ? 'Target not found' : ambiguous ? 'Ambiguous target' : 'Apply update'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}

        {isRunning && (
          <div
            className="flex items-center gap-2 px-3 py-2 rounded-xl border text-[12px]"
            style={{
              backgroundColor: ui.surfaceMuted,
              borderColor: ui.border,
              color: ui.textMuted,
            }}
          >
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            <span>Thinking through your manor rooms…</span>
          </div>
        )}
      </div>

      {showAdvanced && (
      <details className="shrink-0 border-t" style={{ borderColor: ui.border, backgroundColor: ui.surfaceMuted }}>
        <summary className="px-4 py-2 cursor-pointer text-xs font-semibold">Guided goal planning</summary>
        <div className="px-4 pb-3 space-y-2 max-h-64 overflow-y-auto text-xs">
          <p>Choose saved items to include as excerpts, then review the draft. “Send selected-only” sends the entire current message, including anything you typed or pasted, but no other room data, profile, tools or conversation history. Changing selections does not update a prepared draft. The regular Send message button uses the broader workflow.</p>
          <label className="block">Activity
            <select aria-label="Planning activity" value={planningMode} onChange={(event) => setPlanningMode(event.target.value === 'reflect' ? 'reflect' : 'plan')} className="block w-full border rounded p-1" style={{ backgroundColor: ui.surface, borderColor: ui.border, color: ui.text }}>
              <option value="plan">Make a plan</option>
              <option value="reflect">Reflect and follow up</option>
            </select>
          </label>
          <label className="block">Goal
            <input aria-label="Planning goal" value={planningGoal} maxLength={PLANNING_GOAL_CHARS} onChange={(event) => setPlanningGoal(event.target.value)} className="block w-full border rounded p-1" style={{ backgroundColor: ui.surface, borderColor: ui.border, color: ui.text }} />
          </label>
          {planningMode === 'plan' ? (
            <label className="block">Timeframe (optional)
              <input aria-label="Planning timeframe" value={planningTimeframe} maxLength={PLANNING_TIMEFRAME_CHARS} onChange={(event) => setPlanningTimeframe(event.target.value)} className="block w-full border rounded p-1" style={{ backgroundColor: ui.surface, borderColor: ui.border, color: ui.text }} />
            </label>
          ) : (
            <div className="space-y-2">
              <p>Describe progress or obstacles. This prepares a question; it does not schedule a reminder.</p>
              <label className="block">Progress
                <textarea aria-label="Reflection progress" value={reflectionProgress} maxLength={REFLECTION_FIELD_CHARS} onChange={(event) => setReflectionProgress(event.target.value)} className="block w-full border rounded p-1" style={{ backgroundColor: ui.surface, borderColor: ui.border, color: ui.text }} />
              </label>
              <label className="block">Obstacles
                <textarea aria-label="Reflection obstacles" value={reflectionObstacles} maxLength={REFLECTION_FIELD_CHARS} onChange={(event) => setReflectionObstacles(event.target.value)} className="block w-full border rounded p-1" style={{ backgroundColor: ui.surface, borderColor: ui.border, color: ui.text }} />
              </label>
              <label className="block">Preferred check-in timeframe (optional)
                <input aria-label="Reflection check-in timeframe" value={reflectionCheckIn} maxLength={PLANNING_TIMEFRAME_CHARS} onChange={(event) => setReflectionCheckIn(event.target.value)} className="block w-full border rounded p-1" style={{ backgroundColor: ui.surface, borderColor: ui.border, color: ui.text }} />
              </label>
            </div>
          )}
          <fieldset>
            <legend>Saved tasks and notes ({chosen.length}/{MAX_PLANNING_ITEMS})</legend>
            <p>Selected text is copied into the message and may be saved in chat and checkpoints. Long items are truncated.</p>
            {chosen.length > 0 && <ul aria-label="Selected saved items">{chosen.map((item) => <li key={item.key}>{item.room} · {item.kind} · {item.title} <button type="button" className="underline" aria-label={`Remove ${item.title} from planning selection`} onClick={() => setPlanningSelection((previous) => previous.filter((key) => key !== item.key))}>Remove</button></li>)}</ul>}
            {missingSelection && <p>A selected item is no longer available. <button type="button" className="underline" onClick={() => setPlanningSelection(chosen.map((item) => item.key))}>Clear unavailable selections</button> before preparing a draft.</p>}
            {choices.length === 0 && <p>{planningPageIndex === 0 ? 'No saved tasks or notes.' : 'No items on this page; return to a previous page.'}</p>}
            <div className="max-h-28 overflow-y-auto space-y-1">
              {choices.map((item) => (
                <label key={item.key} className="flex items-start gap-1.5 break-all">
                  <input type="checkbox" checked={planningSelection.includes(item.key)} disabled={!planningSelection.includes(item.key) && planningSelection.length >= MAX_PLANNING_ITEMS} onChange={(event) => setPlanningSelection((previous) => event.target.checked ? [...previous, item.key] : previous.filter((key) => key !== item.key))} />
                  <span>{item.room} · {item.kind} · {item.title}</span>
                </label>
              ))}
            </div>
            <div className="flex items-center gap-3 mt-2">
              <button type="button" disabled={planningPageIndex === 0} onClick={() => setPlanningPageIndex((page) => Math.max(0, page - 1))} className="underline disabled:opacity-50">Previous items</button>
              <span>Page {planningPageIndex + 1}</span>
              <button type="button" disabled={!hasMore} onClick={() => setPlanningPageIndex((page) => page + 1)} className="underline disabled:opacity-50">Next items</button>
            </div>
          </fieldset>
          {planningMode === 'reflect' && planningGoal.trim() && !reflectionProgress.trim() && !reflectionObstacles.trim() && (
            <p>Add at least one of progress or obstacles to prepare a reflection.</p>
          )}
          <button type="button" disabled={!planningDraft || Boolean(draft.trim()) || isRunning} onClick={() => { if (planningDraft) setDraft(planningDraft); }} className="underline font-semibold disabled:opacity-50">{planningMode === 'plan' ? 'Prepare planning draft' : 'Prepare reflection draft'}</button>
          {draft.trim() && <p>Clear the current message before preparing a draft; it will not be overwritten.</p>}
        </div>
      </details>
      )}
      {/* Permission is per message and is not persisted or carried into resumed runs. */}
      {showAdvanced && (
        <>
          <label className="px-4 py-2 text-xs flex items-start gap-2" style={{ backgroundColor: ui.surfaceMuted, color: ui.text }}>
            <input type="checkbox" checked={allowConfirmedProfile} disabled={isRunning} onChange={(event) => setAllowConfirmedProfile(event.target.checked)} />
            Allow configured tools to send confirmed profile facts to the model for this message. Results may persist in chat and checkpoints. New reads are disabled on resumed runs.
          </label>
          <label className="px-4 py-2 text-xs flex items-start gap-2" style={{ backgroundColor: ui.surfaceMuted, color: ui.text }}>
            <input type="checkbox" checked={allowProfileProposals} disabled={isRunning} onChange={(event) => setAllowProfileProposals(event.target.checked)} />
            Allow configured tools to propose profile changes for this message. You must approve each change in Profile; new proposals are disabled on UI resumes.
          </label>
        </>
      )}
      {shareNoticeOpen && (
        <div className="fixed inset-0 z-[65] flex items-center justify-center bg-black/55 p-4">
          <section
            role="dialog"
            aria-modal="true"
            aria-label="Before you send"
            className="child-mode-surface w-full max-w-sm space-y-4 rounded-3xl border p-6 shadow-2xl"
            style={{ backgroundColor: ui.surface, borderColor: ui.border, color: ui.text }}
          >
            <h2 className="child-heading font-bold">Before you send</h2>
            <p className="child-copy">
              {CHILD_PRIVACY_NOTICE}
            </p>
            <div className="flex flex-col gap-4">
              <button type="button" onClick={handleContinueShareNotice} className="child-primary w-full rounded-xl font-bold" style={{ backgroundColor: ui.accent, color: childAccentTextColor(ui.accent) }}>
                I understand
              </button>
              <button type="button" onClick={handleCancelShareNotice} className="child-secondary w-full rounded-xl border font-bold" style={{ backgroundColor: ui.surface, borderColor: ui.border, color: ui.text }}>
                Not now
              </button>
            </div>
          </section>
        </div>
      )}

      {/* Composer */}
      {svgError && (
        <p role="alert" className="px-4 py-1 text-xs" style={{ backgroundColor: ui.surfaceMuted, color: ui.text }}>
          {svgError}
        </p>
      )}
      <form
        onSubmit={handleSubmit}
        data-testid="child-composer"
        className={`p-3 border-t flex items-center shrink-0${kidMode && !parentAccessOpen ? ' gap-4' : ' gap-2'}`}
        style={{
          backgroundColor: ui.surfaceMuted,
          borderColor: ui.border,
        }}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/svg+xml"
          className="hidden"
          aria-label="Attach a picture, drawing, or diagram"
          onChange={handleFile}
        />
        <button
          type="button"
          disabled={isRunning || actionsDisabled}
          onClick={() => fileInputRef.current?.click()}
          aria-label="Attach a picture or drawing"
          title="Attach a picture, drawing, or diagram (PNG, JPG, WebP, SVG)"
          className={`rounded-xl border hover:opacity-90 disabled:opacity-40 transition-opacity shrink-0${kidMode && !parentAccessOpen ? ' child-secondary' : ' p-2.5'}`}
          style={{ borderColor: ui.border, color: ui.text }}
        >
          <Paperclip className="w-4 h-4" />
        </button>
        {pendingImage && (
          <div className="flex items-center gap-2 px-2 py-1 shrink-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={pendingImage.dataUrl}
              alt={pendingImage.name}
              className="w-9 h-9 rounded-md object-cover border"
              style={{ borderColor: ui.border }}
            />
            <button
              type="button"
              onClick={() => setPendingImage(null)}
              aria-label="Remove attached picture"
              className="p-1 rounded hover:opacity-80"
              style={{ color: ui.textMuted }}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        <textarea
          rows={2}
          maxLength={4000}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          disabled={isRunning}
          placeholder={kidMode && !parentAccessOpen ? 'Ask Pip a question…' : `Ask ${fairy.name} a question…`}
          className={`min-w-0 flex-1 rounded-xl border px-3 py-2 focus:outline-none disabled:opacity-60${kidMode && !parentAccessOpen ? ' child-copy min-h-[60px]' : ' text-[13px]'}`}
          style={{
            backgroundColor: ui.surface,
            borderColor: ui.border,
            color: ui.text,
          }}
        />
          {showAdvanced && (
            <button
              type="button"
              disabled={isRunning || !draft.trim()}
              onClick={() => {
                const message = draft.trim();
                if (!message || isRunning) return;
                setDraft('');
                setAllowConfirmedProfile(false);
                setAllowProfileProposals(false);
                runScopedPlanning(message);
              }}
              className="px-2 py-1 rounded-lg border text-xs font-semibold disabled:opacity-40"
              style={{ borderColor: ui.border, color: ui.text }}
              title="Send only this message, without room data, profile, tools or chat history"
            >Send selected-only</button>
          )}
        <button
          type="submit"
          disabled={isRunning || actionsDisabled || !draft.trim()}
          aria-label="Send message"
          data-testid="child-send"
          title={kidMode && !parentAccessOpen ? 'Send to Pip' : 'Send with the broader workflow'}
          className={`rounded-xl hover:opacity-90 disabled:opacity-40 transition-opacity shrink-0 tap-target${kidMode && !parentAccessOpen ? ' child-primary' : ' p-2.5'}`}
          style={{
            backgroundColor: ui.accent,
            color: childAccentTextColor(ui.accent),
          }}
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </section>
  );
}
