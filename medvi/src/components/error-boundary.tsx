import { Component, type ErrorInfo, type ReactNode } from 'react';

interface State { error: Error | null }

// Last-resort fallback so a rendering bug never shows a blank page.
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: unknown): State {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error('ErrorBoundary caught an error:', error, info.componentStack);
  }

  render(): ReactNode {
    if (!this.state.error) return this.props.children;
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <div className="max-w-lg text-center">
          <h1 className="text-2xl font-bold">Something went wrong</h1>
          <p className="mt-2 text-lg text-muted-foreground">Please reload the page and try again.</p>
          {import.meta.env.DEV && (
            <pre className="mt-4 overflow-x-auto rounded bg-muted p-3 text-left text-xs">{this.state.error.message}</pre>
          )}
          <button type="button" onClick={() => this.setState({ error: null })}
            className="mt-4 rounded-xl bg-primary px-5 py-3 text-lg font-semibold text-primary-foreground">
            Try again
          </button>
        </div>
      </div>
    );
  }
}
