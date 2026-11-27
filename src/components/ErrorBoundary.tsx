import { Component, type ErrorInfo, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Logo } from "./Logo";

interface Props {
  children: ReactNode;
}
interface State {
  error: Error | null;
}

/** Catches render-time crashes and offers a recovery path (incl. clearing
 *  potentially-corrupt persisted state) rather than white-screening. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Tuens Mesh crashed:", error, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <div className="flex h-screen flex-col items-center justify-center gap-5 bg-background p-6 text-center text-foreground">
        <Logo className="h-10 w-10 opacity-80" />
        <div className="max-w-md space-y-3">
          <h1 className="font-mono text-lg font-semibold text-destructive">
            Something went wrong
          </h1>
          <p className="text-sm text-muted-foreground">
            The app hit an unexpected error. A saved layout can sometimes get
            corrupted — resetting will clear it and reload from a fresh demo.
          </p>
          <pre className="max-h-32 overflow-auto rounded-md border border-border bg-card p-3 text-left text-xs text-muted-foreground">
            {error.message}
          </pre>
          <div className="flex justify-center gap-2 pt-1">
            <Button
              variant="secondary"
              onClick={() => window.location.reload()}
            >
              Reload
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                try {
                  localStorage.removeItem("tuens-mesh:scene");
                } catch {
                  /* ignore */
                }
                window.location.reload();
              }}
            >
              Reset app data
            </Button>
          </div>
        </div>
      </div>
    );
  }
}
