import { MousePointer2, Video, Square } from "lucide-react";
import { useStore, type Tool } from "@/store/useStore";
import { cn } from "@/lib/utils";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

const TOOLS: { id: Tool; label: string; hint: string; icon: typeof Video }[] = [
  {
    id: "select",
    label: "Select",
    hint: "Select / move / rotate (V)",
    icon: MousePointer2,
  },
  {
    id: "addCamera",
    label: "Add camera",
    hint: "Place a camera (C)",
    icon: Video,
  },
  {
    id: "addObstacle",
    label: "Add obstacle",
    hint: "Draw a wall or object (O)",
    icon: Square,
  },
];

export function Toolbar() {
  const tool = useStore((s) => s.tool);
  const setTool = useStore((s) => s.setTool);

  return (
    <TooltipProvider delayDuration={300}>
      <div className="absolute left-3 top-3 flex flex-col gap-1 rounded-lg border border-border bg-card/85 p-1 shadow-lg backdrop-blur">
        {TOOLS.map((t) => {
          const Icon = t.icon;
          const active = tool === t.id;
          return (
            <Tooltip key={t.id}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  aria-label={t.hint}
                  aria-pressed={active}
                  onClick={() => setTool(t.id)}
                  className={cn(
                    "flex h-9 w-9 items-center justify-center rounded-md transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background",
                    active
                      ? "bg-primary text-primary-foreground shadow"
                      : "text-muted-foreground hover:bg-accent hover:text-foreground",
                  )}
                >
                  <Icon className="h-4 w-4" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="right">{t.hint}</TooltipContent>
            </Tooltip>
          );
        })}
      </div>
    </TooltipProvider>
  );
}
