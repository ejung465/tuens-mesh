import { beforeEach, describe, expect, it } from "vitest";
import { rectRing } from "@/engine/geometry";
import { useStore } from "./useStore";

beforeEach(() => useStore.getState().clearScene());

describe("scene store", () => {
  it("clears to an empty scene", () => {
    const s = useStore.getState();
    expect(s.scene.cameras).toHaveLength(0);
    expect(s.scene.obstacles).toHaveLength(0);
    expect(s.scene.room.length).toBeGreaterThanOrEqual(4);
  });

  it("adds a camera at a point and selects it", () => {
    const id = useStore.getState().addCamera({ x: 5, y: 6 });
    const s = useStore.getState();
    expect(s.scene.cameras).toHaveLength(1);
    expect(s.selectedCameraId).toBe(id);
    expect(s.scene.cameras[0].position).toEqual({ x: 5, y: 6 });
    expect(s.scene.cameras[0].enabled).toBe(true);
    expect(s.tool).toBe("select");
  });

  it("consumes a pending AI draft on the next added camera", () => {
    useStore
      .getState()
      .setPendingCameraDraft({ label: "AI cam", fov: 120, range: 40 });
    const id = useStore.getState().addCamera({ x: 1, y: 1 });
    const cam = useStore.getState().scene.cameras.find((c) => c.id === id)!;
    expect(cam.label).toBe("AI cam");
    expect(cam.fov).toBe(120);
    expect(cam.range).toBe(40);
    expect(useStore.getState().pendingCameraDraft).toBeNull();
  });

  it("updates and removes a camera", () => {
    const id = useStore.getState().addCamera({ x: 2, y: 2 });
    useStore.getState().updateCamera(id, { fov: 33 });
    expect(useStore.getState().scene.cameras[0].fov).toBe(33);
    useStore.getState().removeCamera(id);
    expect(useStore.getState().scene.cameras).toHaveLength(0);
    expect(useStore.getState().selectedCameraId).toBeNull();
  });

  it("adds and selects an obstacle", () => {
    const id = useStore.getState().addObstacle(rectRing(1, 1, 2, 2));
    expect(useStore.getState().scene.obstacles).toHaveLength(1);
    expect(useStore.getState().selectedObstacleId).toBe(id);
  });

  it("toggles a view layer", () => {
    const before = useStore.getState().view.showGrid;
    useStore.getState().toggleView("showGrid");
    expect(useStore.getState().view.showGrid).toBe(!before);
  });

  it("loads the demo scene", () => {
    useStore.getState().loadDemo();
    expect(useStore.getState().scene.cameras.length).toBeGreaterThan(0);
    expect(useStore.getState().scene.obstacles.length).toBeGreaterThan(0);
  });

  it("resizes the room", () => {
    useStore.getState().setRoom(rectRing(0, 0, 40, 25));
    const room = useStore.getState().scene.room;
    const xs = room.map((p) => p.x);
    const ys = room.map((p) => p.y);
    expect(Math.max(...xs) - Math.min(...xs)).toBe(40);
    expect(Math.max(...ys) - Math.min(...ys)).toBe(25);
  });
});
