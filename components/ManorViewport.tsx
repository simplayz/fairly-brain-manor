'use client';

import React, {
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  CameraPreset,
  FairyExpression,
  FloorViewMode,
  LightingMood,
  ManorState,
} from '@/lib/types';
import { getManorTheme } from '@/lib/themes';
import {
  buildVoxelFairyRig,
  exportFairyToGlb,
  FairyAvatarRig,
  loadCustomFairyGlb,
} from '@/lib/three/fairy-avatar';
import {
  buildStorybookManor,
  ManorPointLightBudget,
  ManorSceneHandles,
} from '@/lib/three/manor-builder';
import { countObjectTriangles } from '@/lib/three/mobile-lod';
import { createManorTextures, ManorTextureSet } from '@/lib/three/textures';
import { shortestArcDelta } from '@/lib/three/math-helpers';
import {
  CHILD_PET_HIT_CENTER_HEIGHT,
  CHILD_PIP_HIT_CENTER_HEIGHT,
  getChildChatPipDockLayout,
  getChildPetDockLayout,
  getChildPipDockLayout,
  type ChildPipDockLayout,
} from '@/lib/application/child-pip-dock';
import type { ChildAvatar } from '@/lib/application/child-preferences';
import type { TouchNavigationDirection } from '@/lib/application/touch-navigation';
import { applyRoomItemTransform } from '@/lib/three/item-transform';
import { buildVoxelPetRig, type VoxelPetRig } from '@/lib/three/pet-avatar';

export interface ManorViewportHandle {
  exportCurrentFairyGlb: () => Promise<ArrayBuffer>;
  flyFairyToRoom: (roomId: string) => void;
  focusCameraPreset: (preset: CameraPreset) => void;
}

export type FairyInteractionMode = 'roam' | 'launcher' | 'child-chat' | 'chat' | 'hitl';

interface ManorRendererProfile {
  pointerTier: 'mobile' | 'desktop';
  sceneTier: 'mobile' | 'desktop';
  isSoftwareGl: boolean;
  pixelRatio: number;
  pixelRatioCap: number;
  shadowMapSize: number;
  shadowsEnabled: boolean;
  pointLightBudget: ManorPointLightBudget;
  pointLightCount: number;
  fairyTier: 'desktop' | 'mobile' | 'software';
  fairyTriangleCount: number;
  petTriangleCount: number;
  petAvatar: ChildAvatar | null;
  interactionMode: FairyInteractionMode;
  pipScreenX: number;
  pipScreenY: number;
  pipWorldX: number;
  pipWorldY: number;
  pipWorldZ: number;
  pipHitRadius: number;
  petScreenX: number;
  petScreenY: number;
  petHitRadius: number;
  petWorldX: number;
  petWorldY: number;
  petWorldZ: number;
  pipScale: number;
  petScale: number;
}

interface ManorViewportProps {
  state: ManorState;
  activeRoomId: string | null;
  selectedItemId: string | null;
  floorView: FloorViewMode;
  lightingMood: LightingMood;
  cameraPreset: CameraPreset;
  customGlbBuffer: ArrayBuffer | null;
  fairyExpression: FairyExpression;
  fairyInteractionMode: FairyInteractionMode;
  petAvatar: ChildAvatar | null;
  touchDirectionsRef?: React.RefObject<Partial<Record<TouchNavigationDirection, boolean>>>;
  onSelectRoom: (roomId: string) => void;
  onSelectItem: (itemId: string | null, roomId?: string) => void;
  onClickFairy: () => void;
  onReady?: () => void;
  /** Surfaced when a custom .glb fails to parse (F-10 — never silent). */
  onCustomGlbError?: (message: string) => void;
}

const _camGoal = new THREE.Vector3();
const _targetGoal = new THREE.Vector3();
const _moveDir = new THREE.Vector3();
const _fairyTarget = new THREE.Vector3(0.4, 2.25, 4.15);
const _camForward = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _worldUp = new THREE.Vector3(0, 1, 0);
const _closeTarget = new THREE.Vector3();
const _dockNdc = new THREE.Vector3();
const _dockDirection = new THREE.Vector3();
const _petTarget = new THREE.Vector3();
const _petNdc = new THREE.Vector3();
const _petDirection = new THREE.Vector3();
const _profileWorld = new THREE.Vector3();

function publishFairyTriangleCount(root: THREE.Object3D): void {
  const profileWindow = window as unknown as {
    __manorRendererProfile?: ManorRendererProfile;
  };
  if (profileWindow.__manorRendererProfile) {
    profileWindow.__manorRendererProfile.fairyTriangleCount = countObjectTriangles(root);
  }
}

function publishPetProfile(rig: VoxelPetRig | null, avatar: ChildAvatar | null): void {
  const profileWindow = window as unknown as {
    __manorRendererProfile?: ManorRendererProfile;
  };
  if (!profileWindow.__manorRendererProfile) return;
  profileWindow.__manorRendererProfile.petTriangleCount = rig
    ? countObjectTriangles(rig.root)
    : 0;
  profileWindow.__manorRendererProfile.petAvatar = avatar;
}

function disableDesktopFairyShadows(root: THREE.Object3D): void {
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (mesh.isMesh) mesh.castShadow = false;
  });
}

const LIGHTING_CONFIGS: Record<
  LightingMood,
  {
    bg: string;
    fogDensity: number;
    keyColor: string;
    keyIntensity: number;
    hemiSky: string;
    hemiGround: string;
    hemiIntensity: number;
    rimColor: string;
    rimIntensity: number;
    winEmissive: number;
    exposure: number;
  }
> = {
  daylight: {
    bg: '#f6efe4',
    fogDensity: 0.011,
    keyColor: '#fff2db',
    keyIntensity: 2.35,
    hemiSky: '#d9e6f0',
    hemiGround: '#8d7a64',
    hemiIntensity: 1.05,
    rimColor: '#e4ecf5',
    rimIntensity: 0.55,
    winEmissive: 0.85,
    exposure: 1.06,
  },
  sunset: {
    bg: '#ebd2bd',
    fogDensity: 0.013,
    keyColor: '#ffc285',
    keyIntensity: 2.55,
    hemiSky: '#e8c4c0',
    hemiGround: '#6b4f3d',
    hemiIntensity: 0.85,
    rimColor: '#d99e8f',
    rimIntensity: 0.72,
    winEmissive: 1.35,
    exposure: 1.04,
  },
  twilight: {
    bg: '#2c3140',
    fogDensity: 0.016,
    keyColor: '#9cb2d9',
    keyIntensity: 1.15,
    hemiSky: '#4e5d7a',
    hemiGround: '#322b26',
    hemiIntensity: 0.75,
    rimColor: '#b99ec4',
    rimIntensity: 0.65,
    winEmissive: 1.95,
    exposure: 1.02,
  },
};

function getPresetPose(
  preset: CameraPreset,
  state: ManorState,
  fairyPos: THREE.Vector3,
): { pos: [number, number, number]; target: [number, number, number] } {
  if (preset === 'fairy') {
    return {
      pos: [fairyPos.x + 2.4, fairyPos.y + 1.8, fairyPos.z + 4.4],
      target: [fairyPos.x, fairyPos.y + 0.55, fairyPos.z],
    };
  }
  const room = state.rooms.find((r) => r.id === preset);
  if (room) {
    const { cx, cy, cz } = room.bounds;
    if (room.id === 'turret') {
      return {
        pos: [cx + 2.2, cy + 3.0, cz + 7.4],
        target: [cx - 1.15, cy + 1.55, cz - 0.05],
      };
    }
    if (room.id === 'parlor') {
      return {
        pos: [cx + 5.8, cy + 2.8, cz + 7.6],
        target: [cx + 0.75, cy + 0.35, cz + 0.55],
      };
    }
    return {
      pos: [cx + 1.4, cy + 3.0, cz + 8.8],
      target: [cx, cy + 1.45, cz],
    };
  }
  return {
    pos: [3.8, 13.8, 25.4],
    target: [0.2, 4.95, 0.25],
  };
}

const ManorViewportInner = React.forwardRef<
  ManorViewportHandle,
  ManorViewportProps
>(function ManorViewportInner(
  {
    state,
    activeRoomId,
    selectedItemId,
    floorView,
    lightingMood,
    cameraPreset,
    customGlbBuffer,
    fairyExpression,
    fairyInteractionMode,
    petAvatar,
    touchDirectionsRef,
    onSelectRoom,
    onSelectItem,
    onClickFairy,
    onReady,
    onCustomGlbError,
  },
  ref,
) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);

  // Refs holding mutable scene state so React updates never tear down WebGL
  const stateRef = useRef(state);
  const onSelectRoomRef = useRef(onSelectRoom);
  const onSelectItemRef = useRef(onSelectItem);
  const onClickFairyRef = useRef(onClickFairy);
  const onCustomGlbErrorRef = useRef(onCustomGlbError);
  const activeRoomIdRef = useRef(activeRoomId);
  const selectedItemIdRef = useRef(selectedItemId);
  const floorViewRef = useRef(floorView);
  const lightingMoodRef = useRef(lightingMood);
  const fairyExpressionRef = useRef<FairyExpression>(fairyExpression);
  const fairyModeRef = useRef<FairyInteractionMode>(fairyInteractionMode);
  const petAvatarRef = useRef<ChildAvatar | null>(petAvatar);
  const fairyHoveredRef = useRef(false);

  stateRef.current = state;
  onSelectRoomRef.current = onSelectRoom;
  onSelectItemRef.current = onSelectItem;
  onClickFairyRef.current = onClickFairy;
  onCustomGlbErrorRef.current = onCustomGlbError;
  activeRoomIdRef.current = activeRoomId;
  selectedItemIdRef.current = selectedItemId;
  floorViewRef.current = floorView;
  lightingMoodRef.current = lightingMood;
  fairyExpressionRef.current = fairyExpression;
  fairyModeRef.current = fairyInteractionMode;
  petAvatarRef.current = petAvatar;

  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const renderTierRef = useRef<'desktop' | 'mobile'>('desktop');
  const fairyTierRef = useRef<'desktop' | 'mobile' | 'software'>('desktop');
  const pointLightBudgetRef = useRef<ManorPointLightBudget>(4);
  const texturesRef = useRef<ManorTextureSet | null>(null);
  const manorRef = useRef<ManorSceneHandles | null>(null);
  const fairyRigRef = useRef<FairyAvatarRig | null>(null);
  const petRigRef = useRef<VoxelPetRig | null>(null);
  const fairyPosRef = useRef(new THREE.Vector3(-0.35, 2.25, 4.35));
  const fairyTargetRef = useRef(_fairyTarget.clone());
  const petPosRef = useRef(new THREE.Vector3(-1.4, 2.25, 4.8));
  const activePipDockRef = useRef<ChildPipDockLayout | null>(null);
  const camTransitionRef = useRef(false);
  const keysRef = useRef<Record<string, boolean>>({});
  const touchDirectionsRefRef = useRef(touchDirectionsRef);
  touchDirectionsRefRef.current = touchDirectionsRef;
  const lightsRef = useRef<{
    key: THREE.DirectionalLight;
    hemi: THREE.HemisphereLight;
    rim: THREE.DirectionalLight;
  } | null>(null);

  // Structural key: everything that actually requires rebuilding the manor
  // mesh. Memoized with granular deps so chat/notes renders never stringify
  // (F-07), and excludes lampIntensity + item transforms — those are patched
  // in place by the effect below instead of tearing the scene down.
  const manorGeometryKey = useMemo(
    () =>
      JSON.stringify({
        themeId: state.themeId,
        roofColor: state.roofColor,
        roofAccentColor: state.roofAccentColor,
        exteriorWallColor: state.exteriorWallColor,
        shutterColor: state.shutterColor,
        enableFloor3: state.enableFloor3,
        rooms: state.rooms.map((r) => ({
          id: r.id,
          floor: r.floor,
          bounds: r.bounds,
          wallColor: r.wallColor,
          trimColor: r.trimColor,
          rugColor: r.rugColor,
          floorMaterial: r.floorMaterial,
          hidden: r.hidden,
        })),
        items: state.items.map((it) => ({
          id: it.id,
          roomId: it.roomId,
          type: it.type,
          label: it.label,
          primaryColor: it.primaryColor,
          accentColor: it.accentColor,
          linkedNoteId: it.linkedNoteId ?? null,
        })),
      }),
    [
      state.themeId,
      state.roofColor,
      state.roofAccentColor,
      state.exteriorWallColor,
      state.shutterColor,
      state.enableFloor3,
      state.rooms,
      state.items,
    ],
  );

  // Patchable key: slider-driven fields applied to the live scene handles.
  const manorPatchKey = useMemo(
    () =>
      JSON.stringify({
        lamps: state.rooms.map((r) => ({ id: r.id, v: r.lampIntensity })),
        transforms: state.items.map((it) => ({
          id: it.id,
          x: it.x,
          y: it.y,
          z: it.z,
          rotationY: it.rotationY,
          scale: it.scale,
        })),
      }),
    [state.rooms, state.items],
  );

  const fairyKey = useMemo(
    () =>
      JSON.stringify({
        skinColor: state.fairy.skinColor,
        hairColor: state.fairy.hairColor,
        hairStyle: state.fairy.hairStyle,
        dressColor: state.fairy.dressColor,
        accentColor: state.fairy.accentColor,
        wingColor: state.fairy.wingColor,
        wingStyle: state.fairy.wingStyle,
        wandStyle: state.fairy.wandStyle,
        scale: state.fairy.scale,
        voxelDetail: state.fairy.voxelDetail,
        pixelizeCustomGlb: state.fairy.pixelizeCustomGlb,
        customGlbName: state.fairy.customGlbName,
      }),
    [state.fairy],
  );

  // Keys the initial build was made with — effects #2/#3 skip when unchanged
  // so mount (and React 19 StrictMode's double invoke) never rebuilds.
  const lastManorKeyRef = useRef<string | null>(null);
  const lastFairyKeyRef = useRef<string | null>(null);
  const lastGlbBufferRef = useRef<ArrayBuffer | null>(null);
  const lastPetAvatarRef = useRef<ChildAvatar | null>(null);

  // Expose imperative actions to parent page
  useImperativeHandle(ref, () => ({
    exportCurrentFairyGlb: async () => {
      if (!fairyRigRef.current) {
        throw new Error('Fairy avatar is still initializing.');
      }
      return exportFairyToGlb(fairyRigRef.current);
    },
    flyFairyToRoom: (roomId: string) => {
      const room = stateRef.current.rooms.find((r) => r.id === roomId);
      if (!room) return;
      fairyTargetRef.current.set(
        room.bounds.cx,
        room.bounds.cy + 1.05,
        room.bounds.cz + 0.85,
      );
    },
    focusCameraPreset: (preset: CameraPreset) => {
      const pose = getPresetPose(preset, stateRef.current, fairyPosRef.current);
      _camGoal.set(...pose.pos);
      _targetGoal.set(...pose.target);
      camTransitionRef.current = true;
    },
  }));

  // 1. Initialize Three.js renderer, scene, lights, controls ONCE
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const scene = new THREE.Scene();
    const initialTheme = getManorTheme(stateRef.current.themeId);
    const initialMood = initialTheme.scene;
    scene.background = new THREE.Color(initialMood.bg);
    scene.fog = new THREE.FogExp2(initialMood.bg, initialMood.fogDensity);
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 160);
    camera.position.set(3.8, 13.8, 25.4);
    cameraRef.current = camera;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch (err) {
      // F-07: no-WebGL browsers must degrade to a readable fallback,
      // not crash the app.
      sceneRef.current = null;
      cameraRef.current = null;
      setInitError(
        err instanceof Error && err.message
          ? `3D view could not start: ${err.message}`
          : '3D view could not start — WebGL is unavailable on this device.',
      );
      return;
    }
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = initialMood.exposure;
    // F-08 mobile tier (§5.1): coarse-pointer devices cap dpr at 1.5 and
    // use 1024² shadow maps; desktop keeps dpr ≤ 2 and 2048².
    const isMobileTier = (() => {
      try {
        return window.matchMedia('(pointer: coarse)').matches;
      } catch {
        return false;
      }
    })();
    renderTierRef.current = isMobileTier || isSoftwareGl ? 'mobile' : 'desktop';
    fairyTierRef.current = isSoftwareGl ? 'software' : isMobileTier ? 'mobile' : 'desktop';
    pointLightBudgetRef.current = isSoftwareGl ? 0 : isMobileTier ? 2 : 4;
    renderer.setPixelRatio(
      isSoftwareGl
        ? 1
        : Math.min(window.devicePixelRatio, isMobileTier ? 1.5 : 2),
    );
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const cacheDesktopShadows = !isMobileTier && !isSoftwareGl;
    // The manor is static between edits. Render the desktop shadow map on
    // startup and after scene changes, not again on every animation frame.
    renderer.shadowMap.autoUpdate = !cacheDesktopShadows;
    renderer.shadowMap.needsUpdate = cacheDesktopShadows;
    renderer.setSize(width, height);
    rendererRef.current = renderer;
    // E2E observability (F-14): Playwright reads `renderer.info.render` for
    // the §5.1 budget assertion. Read-only reference, cleared on dispose.
    (
      window as unknown as {
        __manorRendererInfo?: THREE.WebGLRenderer['info'];
      }
    ).__manorRendererInfo = renderer.info;
    (
      window as unknown as {
        __manorRendererProfile?: ManorRendererProfile;
      }
    ).__manorRendererProfile = {
      pointerTier: isMobileTier ? 'mobile' : 'desktop',
      sceneTier: renderTierRef.current,
      isSoftwareGl,
      pixelRatio: renderer.getPixelRatio(),
      pixelRatioCap: isMobileTier ? 1.5 : 2,
      shadowMapSize: isMobileTier ? 1024 : 2048,
      shadowsEnabled: renderer.shadowMap.enabled,
      pointLightBudget: pointLightBudgetRef.current,
      pointLightCount: 0,
      fairyTier: fairyTierRef.current,
      fairyTriangleCount: 0,
      petTriangleCount: 0,
      petAvatar: null,
      interactionMode: fairyModeRef.current,
      pipScreenX: 0,
      pipScreenY: 0,
      pipWorldX: 0,
      pipWorldY: 0,
      pipWorldZ: 0,
      pipHitRadius: 0,
      petScreenX: 0,
      petScreenY: 0,
      petHitRadius: 0,
      petWorldX: 0,
      petWorldY: 0,
      petWorldZ: 0,
      pipScale: 1,
      petScale: 1,
    };

    container.appendChild(renderer.domElement);
    // Layout is read on initialization/resize, never in the animation loop.
    let canvasRect = renderer.domElement.getBoundingClientRect();

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => {
      setContextLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    // Studio PBR environment reflections via RoomEnvironment (zero external HDRs)
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTex = pmrem.fromScene(roomEnv, 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();
    roomEnv.dispose(); // F-07: dispose the env scene's own GPU buffers

    // Balanced warm/cool 3-point lighting rig
    const hemi = new THREE.HemisphereLight(
      initialMood.hemiSky,
      initialMood.hemiGround,
      initialMood.hemiIntensity,
    );
    scene.add(hemi);

    const key = new THREE.DirectionalLight(
      initialMood.keyColor,
      initialMood.keyIntensity,
    );
    key.position.set(12, 18, 14);
    key.castShadow = !isSoftwareGl;
    key.shadow.mapSize.width = isMobileTier ? 1024 : 2048;
    key.shadow.mapSize.height = isMobileTier ? 1024 : 2048;
    const d = 16;
    key.shadow.camera.left = -d;
    key.shadow.camera.right = d;
    key.shadow.camera.top = d;
    key.shadow.camera.bottom = -d;
    key.shadow.camera.near = 2;
    key.shadow.camera.far = 48;
    key.shadow.bias = -0.0005;
    key.shadow.normalBias = 0.025;
    scene.add(key);

    const rim = new THREE.DirectionalLight(
      initialMood.rimColor,
      initialMood.rimIntensity,
    );
    rim.position.set(-14, 11, -12);
    scene.add(rim);

    lightsRef.current = { key, hemi, rim };

    // Controls
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.065;
    controls.target.set(0.2, 4.95, 0.25);
    controls.minDistance = 5.5;
    controls.maxDistance = 46;
    controls.maxPolarAngle = Math.PI * 0.48;
    controls.addEventListener('start', () => {
      camTransitionRef.current = false;
    });
    controlsRef.current = controls;

    // Shared procedural PBR textures
    const textures = createManorTextures(renderer.capabilities.getMaxAnisotropy());
    texturesRef.current = textures;

    // Build initial manor & fairy
    const manor = buildStorybookManor(stateRef.current, textures, {
      tier: renderTierRef.current,
      pointLightBudget: pointLightBudgetRef.current,
    });
    scene.add(manor.root);
    manorRef.current = manor;
    let pointLightCount = 0;
    manor.root.traverse((object) => {
      if ((object as THREE.PointLight).isPointLight) pointLightCount += 1;
    });
    const rendererProfileWindow = window as unknown as {
      __manorRendererProfile?: { pointLightCount: number };
    };
    if (rendererProfileWindow.__manorRendererProfile) {
      rendererProfileWindow.__manorRendererProfile.pointLightCount = pointLightCount;
    }

    const fairyRig = buildVoxelFairyRig(stateRef.current.fairy, {
      tier: fairyTierRef.current,
    });
    if (renderTierRef.current === 'desktop') {
      // The animated hero moves every frame; it must not invalidate the
      // cached static-manor shadow map (mobile keeps its existing behavior).
      disableDesktopFairyShadows(fairyRig.root);
    }
    fairyRig.root.position.copy(fairyPosRef.current);
    scene.add(fairyRig.root);
    fairyRigRef.current = fairyRig;
    publishFairyTriangleCount(fairyRig.root);

    const initialPetAvatar = petAvatarRef.current;
    if (initialPetAvatar) {
      const petRig = buildVoxelPetRig(initialPetAvatar);
      petRig.root.position.copy(petPosRef.current);
      scene.add(petRig.root);
      petRigRef.current = petRig;
    }
    publishPetProfile(petRigRef.current, initialPetAvatar);

    // Record which keys this initial build satisfies so effects #2/#3 skip
    // their first invocation instead of disposing + rebuilding (F-07).
    lastManorKeyRef.current = manorGeometryKey;
    lastFairyKeyRef.current = fairyKey;
    lastGlbBufferRef.current = customGlbBuffer;
    lastPetAvatarRef.current = initialPetAvatar;

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Raycasting for click-to-select fairy bot, furniture item, or room
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downX = 0;
    let downY = 0;
    let lastHoverCheck = 0;

    // F-12: visibility must be checked through the whole ancestor chain —
    // a hidden cutaway floor leaves its children `.visible === true`.
    const isVisibleInHierarchy = (obj: THREE.Object3D): boolean => {
      let n: THREE.Object3D | null = obj;
      while (n) {
        if (!n.visible) return false;
        n = n.parent;
      }
      return true;
    };
    const floorGroupFor = (
      m: ManorSceneHandles,
      floor: 1 | 2 | 3,
    ): THREE.Group =>
      floor === 1 ? m.floor1Group : floor === 2 ? m.floor2Group : m.floor3Group;
    // Items are root-level groups (their floor is derived from the room),
    // so ancestor walking alone can't hide them with the cutaway.
    const itemIsShown = (m: ManorSceneHandles, g: THREE.Object3D): boolean => {
      if (!isVisibleInHierarchy(g)) return false;
      const rid = g.userData?.roomId as string | undefined;
      if (!rid) return true;
      const room = stateRef.current.rooms.find((r) => r.id === rid);
      if (!room) return true;
      return floorGroupFor(m, room.floor).visible;
    };

    const handlePointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };

    const handlePointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastHoverCheck < 50) return;
      lastHoverCheck = now;
      const fairy = fairyRigRef.current;
      const pet = petRigRef.current;
      if (!fairy && !pet) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const fairyHits = fairy
        ? raycaster.intersectObject(fairy.hitProxy, false)
        : [];
      const petHits = pet ? raycaster.intersectObject(pet.hitProxy, false) : [];
      const isHover = fairyHits.length > 0 || petHits.length > 0;
      fairyHoveredRef.current = isHover;
      renderer.domElement.style.cursor = isHover ? 'pointer' : '';
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);

      // 1. Check the companions first so clicking either opens Pip's chat.
      const pet = petRigRef.current;
      if (pet && raycaster.intersectObject(pet.hitProxy, false).length > 0) {
        onClickFairyRef.current();
        return;
      }
      const fairy = fairyRigRef.current;
      if (fairy) {
        const fairyHits = raycaster.intersectObject(fairy.hitProxy, false);
        if (fairyHits.length > 0) {
          onClickFairyRef.current();
          return;
        }
      }

      const m = manorRef.current;
      if (!m) return;

      // 2. Check furniture items next
      const itemTargets = Array.from(m.itemGroups.values()).filter((g) =>
        itemIsShown(m, g),
      );
      const itemHits = raycaster.intersectObjects(itemTargets, true);
      for (const hit of itemHits) {
        const itemId = hit.object.userData?.itemId as string | undefined;
        const roomId = hit.object.userData?.roomId as string | undefined;
        if (itemId) {
          onSelectItemRef.current(itemId, roomId);
          return;
        }
      }

      // 3. Check room floors (ancestor visibility, not a fixed 2-level hop)
      const roomHits = raycaster.intersectObjects(
        m.roomHitTargets.filter((t) => isVisibleInHierarchy(t)),
        false,
      );
      if (roomHits.length > 0) {
        const roomId = roomHits[0].object.userData?.roomId as string | undefined;
        if (roomId) {
          onSelectItemRef.current(null, roomId);
          onSelectRoomRef.current(roomId);
          const room = stateRef.current.rooms.find((r) => r.id === roomId);
          if (room) {
            fairyTargetRef.current.set(
              room.bounds.cx,
              room.bounds.cy + 1.05,
              room.bounds.cz + 0.85,
            );
          }
          return;
        }
      }

      onSelectItemRef.current(null);
    };

    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    renderer.domElement.addEventListener('pointermove', handlePointerMove);
    renderer.domElement.addEventListener('pointerup', handlePointerUp);

    // Keyboard navigation for the flying pixelized fairy
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      keysRef.current[e.code] = true;
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current[e.code] = false;
    };
    const clearTouchDirections = () => {
      const directions = touchDirectionsRefRef.current?.current;
      if (!directions) return;
      (Object.keys(directions) as TouchNavigationDirection[]).forEach((direction) => {
        directions[direction] = false;
      });
    };
    // F-12: alt-tabbing mid-flight must not leave keys or touch directions
    // stuck down — the keyup/pointerup event may go to another window.
    const onWindowBlur = () => {
      keysRef.current = {};
      clearTouchDirections();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onWindowBlur);

    const onResize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      canvasRect = renderer.domElement.getBoundingClientRect();
    };
    window.addEventListener('resize', onResize);

    // Lossless frame loop with software-WebGL pacing via afterDraw.
    // F-07: exactly one pending frame handle (`pending`), the loop pauses
    // while `document.hidden` (no GPU/battery drain in background tabs), and
    // fence-sync objects are deleted on every path — including teardown
    // while still unsignaled. Falls back to a plain timer when WebGL2
    // fences are unavailable instead of assuming them.
    let frameId = 0;
    let disposed = false;
    let rafPaused = false;
    let pending = false;
    let pendingSync: WebGLSync | null = null;
    const clock = new THREE.Clock();
    let elapsed = 0;
    let lastShadowFloorView: FloorViewMode | null = null;

    const clearPending = () => {
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      if (pendingSync) {
        try {
          const gl = renderer.getContext() as WebGL2RenderingContext;
          if (typeof gl.deleteSync === 'function') gl.deleteSync(pendingSync);
        } catch {
          /* context already lost */
        }
        pendingSync = null;
      }
      pending = false;
    };

    function scheduleNext(delayMs = 0) {
      if (disposed || rafPaused || pending) return;
      pending = true;
      if (delayMs > 0) {
        frameId = window.setTimeout(() => {
          pending = false;
          tick();
        }, delayMs);
      } else {
        frameId = requestAnimationFrame(() => {
          pending = false;
          tick();
        });
      }
    }

    function afterDraw() {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const canFence =
        typeof gl.fenceSync === 'function' &&
        typeof gl.SYNC_GPU_COMMANDS_COMPLETE !== 'undefined';
      if (!canFence) {
        scheduleNext(90);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      pendingSync = sync;
      pending = true;
      gl.flush();
      const poll = () => {
        if (disposed || rafPaused || !sync) {
          if (sync) {
            try {
              gl.deleteSync(sync);
            } catch {
              /* context already lost */
            }
          }
          if (pendingSync === sync) pendingSync = null;
          pending = false;
          return;
        }
        const status = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          try {
            gl.deleteSync(sync);
          } catch {
            /* context already lost */
          }
          if (pendingSync === sync) pendingSync = null;
          pending = false;
          scheduleNext(80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    // Pause/resume with tab visibility (F-07): hidden ⇒ cancel the pending
    // frame and fence; visible ⇒ restart cleanly with a fresh delta so the
    // camera/fairy don't jump across the hidden interval.
    const handleVisibility = () => {
      if (document.hidden) {
        rafPaused = true;
        keysRef.current = {};
        clearTouchDirections();
        clearPending();
      } else if (rafPaused && !disposed) {
        rafPaused = false;
        clock.getDelta();
        scheduleNext();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    function tick() {
      if (disposed || rafPaused) return;
      const dt = Math.min(0.05, clock.getDelta());
      elapsed += dt;

      // Keyboard movement overrides fairy target
      const keys = keysRef.current;
      _moveDir.set(0, 0, 0);
      if (keys['KeyW'] || keys['ArrowUp']) _moveDir.z -= 1;
      if (keys['KeyS'] || keys['ArrowDown']) _moveDir.z += 1;
      if (keys['KeyA'] || keys['ArrowLeft']) _moveDir.x -= 1;
      if (keys['KeyD'] || keys['ArrowRight']) _moveDir.x += 1;
      if (keys['Space'] || keys['KeyE']) _moveDir.y += 1;
      if (keys['ShiftLeft'] || keys['ShiftRight'] || keys['KeyQ'])
        _moveDir.y -= 1;
      const touchDirections = touchDirectionsRefRef.current?.current;
      if (touchDirections?.up) _moveDir.z -= 1;
      if (touchDirections?.down) _moveDir.z += 1;
      if (touchDirections?.left) _moveDir.x -= 1;
      if (touchDirections?.right) _moveDir.x += 1;

      const fairy = fairyRigRef.current;
      const mode = fairyModeRef.current;
      const childDocked = mode === 'launcher' || mode === 'child-chat';
      if (!childDocked) activePipDockRef.current = null;
      const fairySpeed = 4.6;

      if (mode === 'hitl' || mode === 'chat' || childDocked) {
        if (childDocked) {
          // Project a camera-relative target so Pip stays inside the free
          // bottom-right dock instead of disappearing behind the launcher or chat.
          const width = canvasRect.width || window.innerWidth;
          const height = canvasRect.height || window.innerHeight;
          const dock = mode === 'launcher'
            ? getChildPipDockLayout(
                width,
                height,
                stateRef.current.fairy.scale,
              )
            : getChildChatPipDockLayout(
                width,
                height,
                stateRef.current.fairy.scale,
              );
          activePipDockRef.current = dock;
          fairy?.root.scale.setScalar(dock.rootScale);
          camera.updateMatrixWorld();
          _dockNdc
            .set((dock.x / width) * 2 - 1, 1 - (dock.y / height) * 2, 0.5)
            .unproject(camera);
          _dockDirection.copy(_dockNdc).sub(camera.position).normalize();
          _closeTarget
            .copy(camera.position)
            .addScaledVector(_dockDirection, dock.distance);
          // The layout targets the hit sphere's center; the rig root sits
          // below it. This keeps the visible model inside the reserved dock.
          _closeTarget.y -=
            CHILD_PIP_HIT_CENTER_HEIGHT * dock.rootScale;
        } else {
          // Bring the fairy close to the camera on the left of the open chat box!
          camera.getWorldDirection(_camForward);
          _camRight.crossVectors(_camForward, _worldUp).normalize();
          const forwardDist = mode === 'hitl' ? 4.3 : 5.5;
          const leftShift = mode === 'hitl' ? -0.95 : -1.15;
          const yDrop = mode === 'hitl' ? -0.78 : -0.82;
          _closeTarget
            .copy(camera.position)
            .addScaledVector(_camForward, forwardDist)
            .addScaledVector(_camRight, leftShift)
            .addScaledVector(_worldUp, yDrop);
        }

        const damp = childDocked
          ? 1
          : 1 - Math.exp(-(mode === 'hitl' ? 5.2 : 4.2) * dt);
        // Docking is exact from the first frame: a slow device must not leave
        // Pip behind the card while a long world-space transition finishes.
        if (childDocked) fairyPosRef.current.copy(_closeTarget);
        else fairyPosRef.current.lerp(_closeTarget, damp);
        if (fairy) {
          const faceYaw = Math.atan2(
            camera.position.x - fairyPosRef.current.x,
            camera.position.z - fairyPosRef.current.z,
          );
          // Shortest-arc yaw: plain lerp spins the long way across the
          // ±π seam (up to ~360°) (F-12).
          fairy.root.rotation.y +=
            shortestArcDelta(fairy.root.rotation.y, faceYaw) * damp;
        }
      } else if (_moveDir.lengthSq() > 0) {
        _moveDir.normalize().multiplyScalar(fairySpeed * dt);
        fairyPosRef.current.add(_moveDir);
        fairyPosRef.current.x = THREE.MathUtils.clamp(fairyPosRef.current.x, -8.5, 8.5);
        fairyPosRef.current.y = THREE.MathUtils.clamp(fairyPosRef.current.y, 0.5, 11.2);
        fairyPosRef.current.z = THREE.MathUtils.clamp(fairyPosRef.current.z, -4.5, 7.8);
        fairyTargetRef.current.copy(fairyPosRef.current);
        if (fairy) {
          fairy.root.rotation.y = Math.atan2(_moveDir.x, _moveDir.z);
        }
      } else {
        // Smoothly glide fairy toward room target
        const damp = 1 - Math.exp(-3.4 * dt);
        const dx = fairyTargetRef.current.x - fairyPosRef.current.x;
        const dy = fairyTargetRef.current.y - fairyPosRef.current.y;
        const dz = fairyTargetRef.current.z - fairyPosRef.current.z;
        const dist = Math.hypot(dx, dy, dz);
        if (dist > 0.04) {
          fairyPosRef.current.x += dx * damp;
          fairyPosRef.current.y += dy * damp;
          fairyPosRef.current.z += dz * damp;
          if (fairy) {
            fairy.root.rotation.y = Math.atan2(dx, dz);
          }
        }
      }

      if (fairy) {
        if (!childDocked && fairy.root.scale.x !== 1) {
          fairy.root.scale.setScalar(1);
        }
        fairy.root.position.copy(fairyPosRef.current);
        const vel =
          mode === 'hitl' || mode === 'chat' || childDocked
            ? fairyPosRef.current.distanceTo(_closeTarget)
            : fairyPosRef.current.distanceTo(fairyTargetRef.current);
        const activeExpr: FairyExpression =
          mode === 'hitl' ? 'curious' : fairyExpressionRef.current;
        fairy.update(
          elapsed,
          _moveDir.lengthSq() > 0 ? 3.5 : vel,
          stateRef.current.fairy.hoverSpeed,
          stateRef.current.fairy.sparkleTrail,
          activeExpr,
          fairyHoveredRef.current,
          dt,
        );
      }

      const pet = petRigRef.current;
      if (pet) {
        const pipDock = activePipDockRef.current;
        if (pipDock) {
          const width = canvasRect.width || window.innerWidth;
          const height = canvasRect.height || window.innerHeight;
          const dock = getChildPetDockLayout(pipDock, height);
          const centerX = dock.x + Math.sin(elapsed * 1.8) * 6;
          const centerY = dock.y - Math.abs(Math.sin(elapsed * 2.6)) * 8;
          pet.root.scale.setScalar(dock.rootScale);
          camera.updateMatrixWorld();
          _petNdc
            .set((centerX / width) * 2 - 1, 1 - (centerY / height) * 2, 0.5)
            .unproject(camera);
          _petDirection.copy(_petNdc).sub(camera.position).normalize();
          _petTarget
            .copy(camera.position)
            .addScaledVector(_petDirection, dock.distance);
          _petTarget.y -= CHILD_PET_HIT_CENTER_HEIGHT * dock.rootScale;
          petPosRef.current.copy(_petTarget);
          pet.root.position.copy(petPosRef.current);
          const faceYaw = Math.atan2(
            camera.position.x - petPosRef.current.x,
            camera.position.z - petPosRef.current.z,
          ) + Math.sin(elapsed * 1.8) * 0.18;
          const yawDamp = 1 - Math.exp(-8 * dt);
          pet.root.rotation.y +=
            shortestArcDelta(pet.root.rotation.y, faceYaw) * yawDamp;
          pet.root.rotation.z = Math.sin(elapsed * 2.6) * 0.08;
        } else {
          if (pet.root.scale.x !== 1) pet.root.scale.setScalar(1);
          const angle = elapsed * 0.9;
          _petTarget.set(
            fairyPosRef.current.x + Math.cos(angle) * 1.15,
            fairyPosRef.current.y +
              0.08 +
              Math.max(0, Math.sin(elapsed * 2.2)) * 0.3,
            fairyPosRef.current.z + Math.sin(angle) * 0.85 + 0.35,
          );
          const damp = 1 - Math.exp(-4.5 * dt);
          petPosRef.current.lerp(_petTarget, damp);
          pet.root.position.copy(petPosRef.current);
          const faceYaw = Math.atan2(
            fairyPosRef.current.x - petPosRef.current.x,
            fairyPosRef.current.z - petPosRef.current.z,
          );
          pet.root.rotation.y +=
            shortestArcDelta(pet.root.rotation.y, faceYaw) * damp;
          pet.root.rotation.z = Math.sin(elapsed * 2.2) * 0.06;
        }
        pet.update(elapsed);
      }

      // Smooth damped camera preset transitions
      if (camTransitionRef.current) {
        const k = 1 - Math.exp(-5.0 * dt);
        camera.position.lerp(_camGoal, k);
        controls.target.lerp(_targetGoal, k);
        if (
          camera.position.distanceTo(_camGoal) < 0.06 &&
          controls.target.distanceTo(_targetGoal) < 0.05
        ) {
          camTransitionRef.current = false;
        }
      }

      // Floor cutaway visibility
      const m = manorRef.current;
      if (m) {
        const fv = floorViewRef.current;
        if (renderTierRef.current === 'desktop' && fv !== lastShadowFloorView) {
          renderer.shadowMap.needsUpdate = true;
          lastShadowFloorView = fv;
        }
        m.floor1Group.visible = fv === 'all' || fv === 'floor1';
        m.floor2Group.visible = fv === 'all' || fv === 'floor2';
        m.floor3Group.visible =
          stateRef.current.enableFloor3 && (fv === 'all' || fv === 'floor3');
        m.roofGroup.visible = fv === 'all';
        m.updateAtmosphere(elapsed);

        // Update selection ring — hidden with its floor's cutaway (F-12)
        const selId = selectedItemIdRef.current;
        if (selId && m.itemGroups.has(selId)) {
          const ig = m.itemGroups.get(selId)!;
          const rid = ig.userData?.roomId as string | undefined;
          const selRoom = rid
            ? stateRef.current.rooms.find((r) => r.id === rid)
            : null;
          const ringShown =
            isVisibleInHierarchy(ig) &&
            (!selRoom || floorGroupFor(m, selRoom.floor).visible);
          m.selectionRing.visible = ringShown;
          if (ringShown) {
            m.selectionRing.position.set(
              ig.position.x,
              ig.position.y + 0.04,
              ig.position.z,
            );
          }
        } else {
          m.selectionRing.visible = false;
        }

        // Update active room ring — hidden with its floor's cutaway (F-12)
        const aRoom = activeRoomIdRef.current
          ? stateRef.current.rooms.find((r) => r.id === activeRoomIdRef.current)
          : null;
        if (aRoom) {
          const roomRingShown = floorGroupFor(m, aRoom.floor).visible;
          m.activeRoomRing.visible = roomRingShown;
          if (roomRingShown) {
            m.activeRoomRing.position.set(
              aRoom.bounds.cx,
              aRoom.bounds.cy + 0.03,
              aRoom.bounds.cz + 0.25,
            );
          }
        } else {
          m.activeRoomRing.visible = false;
        }
      }

      controls.update();

      // Read-only E2E measurements for companion visibility and play motion.
      const profile = (
        window as unknown as { __manorRendererProfile?: ManorRendererProfile }
      ).__manorRendererProfile;
      if (profile) {
        const rect = canvasRect;
        camera.updateMatrixWorld();
        profile.interactionMode = mode;
        const pipDock = activePipDockRef.current;
        profile.pipHitRadius = pipDock?.hitRadius ?? 0;
        const fairy = fairyRigRef.current;
        if (fairy) {
          fairy.hitProxy.getWorldPosition(_profileWorld);
          profile.pipWorldX = _profileWorld.x;
          profile.pipWorldY = _profileWorld.y;
          profile.pipWorldZ = _profileWorld.z;
          _profileWorld.project(camera);
          profile.pipScreenX = rect.left + ((_profileWorld.x + 1) * rect.width) / 2;
          profile.pipScreenY = rect.top + ((1 - _profileWorld.y) * rect.height) / 2;
          profile.pipScale = fairy.root.scale.x;
        }
        const pet = petRigRef.current;
        profile.petHitRadius = pet && pipDock
          ? getChildPetDockLayout(pipDock, rect.height).hitRadius
          : 0;
        if (pet) {
          pet.hitProxy.getWorldPosition(_profileWorld);
          profile.petWorldX = _profileWorld.x;
          profile.petWorldY = _profileWorld.y;
          profile.petWorldZ = _profileWorld.z;
          _profileWorld.project(camera);
          profile.petScreenX = rect.left + ((_profileWorld.x + 1) * rect.width) / 2;
          profile.petScreenY = rect.top + ((1 - _profileWorld.y) * rect.height) / 2;
          profile.petScale = pet.root.scale.x;
        } else {
          profile.petScreenX = -1000;
          profile.petScreenY = -1000;
          profile.petScale = 0;
        }
      }

      renderer.render(scene, camera);

      if (isSoftwareGl) afterDraw();
      else scheduleNext();
    }

    onReady?.();
    scheduleNext();

    return () => {
      disposed = true;
      rafPaused = true;
      document.removeEventListener('visibilitychange', handleVisibility);
      clearPending();
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
      clearTouchDirections();
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      renderer.domElement.removeEventListener('pointermove', handlePointerMove);
      renderer.domElement.removeEventListener('pointerup', handlePointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      controls.dispose();
      manorRef.current?.dispose();
      fairyRigRef.current?.dispose();
      petRigRef.current?.dispose();
      textures.dispose();
      envTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      // Drop scene handles so post-unmount effects can never touch
      // disposed resources (and StrictMode re-init starts clean).
      sceneRef.current = null;
      cameraRef.current = null;
      controlsRef.current = null;
      rendererRef.current = null;
      (
        window as unknown as {
          __manorRendererInfo?: THREE.WebGLRenderer['info'];
        }
      ).__manorRendererInfo = undefined;
      (
        window as unknown as {
          __manorRendererProfile?: unknown;
        }
      ).__manorRendererProfile = undefined;
      texturesRef.current = null;
      manorRef.current = null;
      fairyRigRef.current = null;
      petRigRef.current = null;
      activePipDockRef.current = null;
      lightsRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 2. Rebuild manor geometry cleanly when room/item/roof customizations change
  useEffect(() => {
    const scene = sceneRef.current;
    const textures = texturesRef.current;
    if (!scene || !textures) return;
    // Skip when the live scene already matches this key — the initial mount
    // (and StrictMode's re-invocation) must not dispose + rebuild (F-07).
    if (lastManorKeyRef.current === manorGeometryKey) return;
    lastManorKeyRef.current = manorGeometryKey;

    if (manorRef.current) {
      scene.remove(manorRef.current.root);
      manorRef.current.dispose();
    }
    const nextManor = buildStorybookManor(stateRef.current, textures, {
      tier: renderTierRef.current,
      pointLightBudget: pointLightBudgetRef.current,
    });
    scene.add(nextManor.root);
    manorRef.current = nextManor;
    if (renderTierRef.current === 'desktop' && rendererRef.current) {
      rendererRef.current.shadowMap.needsUpdate = true;
    }
    // Apply lighting mood emissive to newly built windows
    const activeTheme = getManorTheme(stateRef.current.themeId);
    const moodCfg =
      lightingMoodRef.current === activeTheme.lightingMood
        ? activeTheme.scene
        : LIGHTING_CONFIGS[lightingMoodRef.current];
    nextManor.windowMaterials.forEach((m) => {
      m.emissiveIntensity = moodCfg.winEmissive;
    });
  }, [manorGeometryKey]);

  // 2b. Patch slider edits (lamp intensity, furniture x/z/rotation/scale)
  // directly onto the live scene handles — never a full rebuild (F-07).
  useEffect(() => {
    const m = manorRef.current;
    if (!m) return;
    if (renderTierRef.current === 'desktop' && rendererRef.current) {
      rendererRef.current.shadowMap.needsUpdate = true;
    }
    const rooms = new Map(stateRef.current.rooms.map((room) => [room.id, room]));
    for (const it of stateRef.current.items) {
      const g = m.itemGroups.get(it.id);
      const room = rooms.get(it.roomId);
      if (!g || !room) continue;
      // Item offsets are room-local. The initial builder adds the room's
      // world-space center; live slider/reset patches must do the same or
      // furniture jumps away from its room and the manor looks empty.
      applyRoomItemTransform(g, it, room);
    }
    for (const r of stateRef.current.rooms) {
      const light = m.roomGlowLights.get(r.id);
      if (!light) continue;
      // Mirrors the build-time intensity (lampIntensity * 2.15); the
      // per-frame atmosphere update applies the flicker on top.
      const base = r.lampIntensity * 2.15;
      light.userData.baseIntensity = base;
      light.intensity = base;
    }
  }, [manorPatchKey]);

  // 3. Rebuild pixelized fairy avatar (or load custom GLB) when customized
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    // Skip when the live rig already matches — mount/StrictMode must not
    // dispose + rebuild the fairy either (F-07).
    if (
      fairyKey === lastFairyKeyRef.current &&
      customGlbBuffer === lastGlbBufferRef.current
    ) {
      return;
    }
    lastFairyKeyRef.current = fairyKey;
    lastGlbBufferRef.current = customGlbBuffer;
    let cancelled = false;

    const replaceRig = (newRig: FairyAvatarRig) => {
      if (cancelled) {
        newRig.dispose();
        return;
      }
      if (renderTierRef.current === 'desktop') {
        disableDesktopFairyShadows(newRig.root);
      }
      if (fairyRigRef.current) {
        scene.remove(fairyRigRef.current.root);
        fairyRigRef.current.dispose();
      }
      newRig.root.position.copy(fairyPosRef.current);
      scene.add(newRig.root);
      fairyRigRef.current = newRig;
      publishFairyTriangleCount(newRig.root);
    };
    const buildFallbackFairy = () =>
      buildVoxelFairyRig(stateRef.current.fairy, { tier: fairyTierRef.current });

    if (customGlbBuffer && stateRef.current.fairy.customGlbName) {
      loadCustomFairyGlb(customGlbBuffer.slice(0), stateRef.current.fairy)
        .then(replaceRig)
        .catch((err: unknown) => {
          // Fall back to the built-in fairy and tell the user (F-10).
          replaceRig(buildFallbackFairy());
          onCustomGlbErrorRef.current?.(
            err instanceof Error && err.message
              ? `Custom GLB could not be rendered: ${err.message} Falling back to the built-in fairy.`
              : 'Custom GLB could not be rendered. Falling back to the built-in fairy.',
          );
        });
    } else {
      replaceRig(buildFallbackFairy());
    }

    return () => {
      cancelled = true;
    };
  }, [fairyKey, customGlbBuffer]);

  // 3b. Swap the selected animal without rebuilding the manor or Pip.
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene || lastPetAvatarRef.current === petAvatar) return;
    lastPetAvatarRef.current = petAvatar;
    const previous = petRigRef.current;
    const rootScale = previous?.root.scale.x ?? 1;
    if (previous) {
      scene.remove(previous.root);
      previous.dispose();
      petRigRef.current = null;
    }
    if (petAvatar) {
      const next = buildVoxelPetRig(petAvatar);
      next.root.position.copy(petPosRef.current);
      next.root.scale.setScalar(rootScale);
      scene.add(next.root);
      petRigRef.current = next;
    }
    publishPetProfile(petRigRef.current, petAvatar);
  }, [petAvatar]);

  // 4. Update lighting mood & theme backdrop smoothly
  useEffect(() => {
    const scene = sceneRef.current;
    const lights = lightsRef.current;
    const renderer = rendererRef.current;
    if (!scene || !lights || !renderer) return;
    const activeTheme = getManorTheme(state.themeId);
    const cfg =
      lightingMood === activeTheme.lightingMood
        ? activeTheme.scene
        : LIGHTING_CONFIGS[lightingMood];
    scene.background = new THREE.Color(cfg.bg);
    if (scene.fog instanceof THREE.FogExp2) {
      scene.fog.color.set(cfg.bg);
      scene.fog.density = cfg.fogDensity;
    }
    lights.key.color.set(cfg.keyColor);
    lights.key.intensity = cfg.keyIntensity;
    lights.hemi.color.set(cfg.hemiSky);
    lights.hemi.groundColor.set(cfg.hemiGround);
    lights.hemi.intensity = cfg.hemiIntensity;
    lights.rim.color.set(cfg.rimColor);
    lights.rim.intensity = cfg.rimIntensity;
    renderer.toneMappingExposure = cfg.exposure;
    manorRef.current?.windowMaterials.forEach((m) => {
      m.emissiveIntensity = cfg.winEmissive;
    });
  }, [lightingMood, state.themeId]);

  // 5. Trigger camera transition when preset prop updates
  useEffect(() => {
    const pose = getPresetPose(cameraPreset, stateRef.current, fairyPosRef.current);
    _camGoal.set(...pose.pos);
    _targetGoal.set(...pose.target);
    camTransitionRef.current = true;
  }, [cameraPreset]);

  return (
    <div className="relative w-full h-full select-none">
      <div
        ref={mountRef}
        className="w-full h-full cursor-grab active:cursor-grabbing"
        aria-label="Interactive 3D Storybook Manor"
      />
      {(contextLost || initError) && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#f5ede0] text-[#3a3026] p-8">
          <div className="max-w-sm text-center space-y-2">
            <h2 className="font-display text-xl font-semibold">
              {initError ? '3D View Unavailable' : '3D View Paused'}
            </h2>
            <p className="text-sm text-[#6b5a4b]">
              {initError ??
                'The WebGL graphics context was interrupted. Refresh the page if it does not restore automatically.'}
            </p>
          </div>
        </div>
      )}
    </div>
  );
});

/**
 * F-07: any render-phase or effect error inside the viewport (scene build,
 * GPU alloc) degrades to a readable fallback instead of unmounting the app.
 */
class ViewportErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error('ManorViewport crashed:', error);
  }

  render() {
    if (this.state.failed) {
      return (
        <div className="relative w-full h-full">
          <div className="absolute inset-0 flex items-center justify-center bg-[#f5ede0] text-[#3a3026] p-8">
            <div className="max-w-sm text-center space-y-2">
              <h2 className="font-display text-xl font-semibold">
                3D View Unavailable
              </h2>
              <p className="text-sm text-[#6b5a4b]">
                The 3D scene could not start on this device. Try a browser
                with WebGL enabled, or refresh to retry.
              </p>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export const ManorViewport = React.forwardRef<
  ManorViewportHandle,
  ManorViewportProps
>(function ManorViewport(props, ref) {
  return (
    <ViewportErrorBoundary>
      <ManorViewportInner ref={ref} {...props} />
    </ViewportErrorBoundary>
  );
});
