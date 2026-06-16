import { create } from "zustand";
import { persist } from "zustand/middleware";
import { rectRing } from "@/engine/geometry";
import type { Camera, Obstacle, Ring, Scene, Vec2 } from "@/engine/types";

export type Tool = "select" | "addCamera" | "addObstacle";

/** Camera tints cycle through this palette as cameras are added. */
export const CAMERA_COLORS = [
  "#22c55e",
  "#38bdf8",
  "#a78bfa",
  "#f472b6",
  "#facc15",
  "#fb923c",
  "#2dd4bf",
];

const uid = (): string =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `id-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;

export interface CameraDraft {
  label?: string;
  direction?: number;
  fov?: number;
  range?: number;
  mount?: string;
}

interface ViewOptions {
  showCoverage: boolean;
  showBlind: boolean;
  showRedundant: boolean;
  showRanges: boolean;
  showGrid: boolean;
  showLabels: boolean;
}

interface StoreState {
  scene: Scene;
  tool: Tool;
  selectedCameraId: string | null;
  selectedObstacleId: string | null;
  /** Params staged by the AI analyzer, consumed by the next placed camera. */
  pendingCameraDraft: CameraDraft | null;
  view: ViewOptions;

  setTool: (t: Tool) => void;
  selectCamera: (id: string | null) => void;
  selectObstacle: (id: string | null) => void;

  addCamera: (pos: Vec2) => string;
  updateCamera: (id: string, patch: Partial<Camera>) => void;
  removeCamera: (id: string) => void;

  addObstacle: (points: Ring) => string;
  updateObstacle: (id: string, patch: Partial<Obstacle>) => void;
  removeObstacle: (id: string) => void;

  setRoom: (room: Ring) => void;
  setUnit: (unit: string) => void;
  loadScene: (scene: Scene) => void;

  setPendingCameraDraft: (d: CameraDraft | null) => void;
  toggleView: (key: keyof ViewOptions) => void;

  loadDemo: () => void;
  clearScene: () => void;
}

const DEFAULT_ROOM: Ring = rectRing(0, 0, 30, 20);

function demoScene(): Scene {
  return {
    unit: "ft",
    room: rectRing(0, 0, 30, 20),
    obstacles: [
      { id: uid(), label: "Reception desk", points: rectRing(12, 8, 6, 3) },
      { id: uid(), label: "Storage", points: rectRing(23, 1, 6, 5) },
    ],
    cameras: [
      {
        id: uid(),
        label: "Cam 1 · Entry",
        position: { x: 1.5, y: 1.5 },
        direction: 35,
        fov: 96,
        range: 26,
        mount: "wall corner",
        color: CAMERA_COLORS[0],
        enabled: true,
      },
      {
        id: uid(),
        label: "Cam 2 · Hall",
        position: { x: 28.5, y: 18.5 },
        direction: 215,
        fov: 90,
        range: 24,
        mount: "ceiling",
        color: CAMERA_COLORS[1],
        enabled: true,
      },
    ],
  };
}

function emptyScene(): Scene {
  return { unit: "ft", room: [...DEFAULT_ROOM], obstacles: [], cameras: [] };
}

export const useStore = create<StoreState>()(
  persist(
    (set, get) => ({
      scene: demoScene(),
      tool: "select",
      selectedCameraId: null,
      selectedObstacleId: null,
      pendingCameraDraft: null,
      view: {
        showCoverage: true,
        showBlind: true,
        showRedundant: false,
        showRanges: true,
        showGrid: true,
        showLabels: true,
      },

      setTool: (tool) => set({ tool }),
      selectCamera: (id) =>
        set({ selectedCameraId: id, selectedObstacleId: null }),
      selectObstacle: (id) =>
        set({ selectedObstacleId: id, selectedCameraId: null }),

      addCamera: (pos) => {
        const id = uid();
        const { scene, pendingCameraDraft } = get();
        const n = scene.cameras.length;
        const cam: Camera = {
          id,
          label: pendingCameraDraft?.label ?? `Cam ${n + 1}`,
          position: pos,
          direction: pendingCameraDraft?.direction ?? 90,
          fov: pendingCameraDraft?.fov ?? 90,
          range: pendingCameraDraft?.range ?? 22,
          mount: pendingCameraDraft?.mount,
          color: CAMERA_COLORS[n % CAMERA_COLORS.length],
          enabled: true,
        };
        set({
          scene: { ...scene, cameras: [...scene.cameras, cam] },
          selectedCameraId: id,
          selectedObstacleId: null,
          pendingCameraDraft: null,
          tool: "select",
        });
        return id;
      },

      updateCamera: (id, patch) =>
        set((s) => ({
          scene: {
            ...s.scene,
            cameras: s.scene.cameras.map((c) =>
              c.id === id ? { ...c, ...patch } : c,
            ),
          },
        })),

      removeCamera: (id) =>
        set((s) => ({
          scene: {
            ...s.scene,
            cameras: s.scene.cameras.filter((c) => c.id !== id),
          },
          selectedCameraId:
            s.selectedCameraId === id ? null : s.selectedCameraId,
        })),

      addObstacle: (points) => {
        const id = uid();
        set((s) => ({
          scene: {
            ...s.scene,
            obstacles: [
              ...s.scene.obstacles,
              { id, label: `Obstacle ${s.scene.obstacles.length + 1}`, points },
            ],
          },
          selectedObstacleId: id,
          selectedCameraId: null,
          tool: "select",
        }));
        return id;
      },

      updateObstacle: (id, patch) =>
        set((s) => ({
          scene: {
            ...s.scene,
            obstacles: s.scene.obstacles.map((o) =>
              o.id === id ? { ...o, ...patch } : o,
            ),
          },
        })),

      removeObstacle: (id) =>
        set((s) => ({
          scene: {
            ...s.scene,
            obstacles: s.scene.obstacles.filter((o) => o.id !== id),
          },
          selectedObstacleId:
            s.selectedObstacleId === id ? null : s.selectedObstacleId,
        })),

      setRoom: (room) => set((s) => ({ scene: { ...s.scene, room } })),
      setUnit: (unit) => set((s) => ({ scene: { ...s.scene, unit } })),
      loadScene: (scene) =>
        set({
          scene,
          selectedCameraId: null,
          selectedObstacleId: null,
          tool: "select",
        }),

      setPendingCameraDraft: (pendingCameraDraft) =>
        set({ pendingCameraDraft }),

      toggleView: (key) =>
        set((s) => ({ view: { ...s.view, [key]: !s.view[key] } })),

      loadDemo: () =>
        set({
          scene: demoScene(),
          selectedCameraId: null,
          selectedObstacleId: null,
          tool: "select",
        }),

      clearScene: () =>
        set({
          scene: emptyScene(),
          selectedCameraId: null,
          selectedObstacleId: null,
          tool: "select",
        }),
    }),
    {
      name: "tuens-mesh:scene",
      version: 1,
      partialize: (s) => ({ scene: s.scene, view: s.view }),
    },
  ),
);
