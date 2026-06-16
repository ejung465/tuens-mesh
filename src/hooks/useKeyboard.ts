import { useEffect } from "react";
import { useStore } from "@/store/useStore";

/** Global keyboard shortcuts for tools and selection, ignored while typing. */
export function useKeyboard() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (
        t &&
        (t.tagName === "INPUT" ||
          t.tagName === "TEXTAREA" ||
          t.isContentEditable)
      ) {
        return;
      }

      const s = useStore.getState();
      switch (e.key.toLowerCase()) {
        case "v":
          s.setTool("select");
          break;
        case "c":
          s.setTool("addCamera");
          break;
        case "o":
          s.setTool("addObstacle");
          break;
        case "escape":
          s.selectCamera(null);
          s.selectObstacle(null);
          s.setTool("select");
          break;
        case "delete":
        case "backspace":
          if (s.selectedCameraId) {
            s.removeCamera(s.selectedCameraId);
            e.preventDefault();
          } else if (s.selectedObstacleId) {
            s.removeObstacle(s.selectedObstacleId);
            e.preventDefault();
          }
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
