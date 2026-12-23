import { Component, type ErrorInfo, type ReactNode } from 'react';
import { reportSentryError } from '../utils/sentryLoader';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
  onError?: (error: Error, errorInfo: ErrorInfo) => void;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('ErrorBoundary caught:', error, errorInfo);
    // Report React render errors through the shared consent-aware Sentry queue
    // with the component stack as context so public routes never load
    // @sentry/react eagerly and early errors are not dropped during startup.
    reportSentryError(error, {
      contexts: { react: { componentStack: errorInfo.componentStack } },
    });
    this.props.onError?.(error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) return this.props.fallback;
      return (
        <div
          role="alert"
          className="p-4 rounded-lg border border-red-200 bg-red-50 dark:bg-red-900/20 dark:border-red-800"
        >
          <p className="text-sm font-medium text-red-800 dark:text-red-300">This panel could not load</p>
          <p className="text-xs text-red-600 dark:text-red-400 mt-1">
            Click Try again to reload it. Your saved work is safe.
          </p>
          <button
            className="mt-2 text-xs text-red-700 dark:text-red-300 underline"
            onClick={() => this.setState({ hasError: false, error: null })}
          >
            Try again
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
