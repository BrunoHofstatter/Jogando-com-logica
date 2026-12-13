import { Component, type ErrorInfo, type ReactNode } from "react";
import styles from "./RouteErrorBoundary.module.css";

interface Props {
  /** Changing this key (the current path and query) clears the error, so Home/Return navigation recovers. */
  resetKey: string;
  children: ReactNode;
}

interface State {
  error: unknown;
  hasError: boolean;
  resetKey: string;
}

// Messages browsers use when a lazily loaded route chunk cannot be fetched (e.g., the school Wi-Fi dropped).
const CHUNK_ERROR_PATTERN = /dynamically imported module|Importing a module script failed|Unable to preload CSS|ChunkLoadError|Load failed/i;

function isConnectionError(error: unknown): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  const text = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  return CHUNK_ERROR_PATTERN.test(text);
}

class RouteErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { error: null, hasError: false, resetKey: props.resetKey };
  }

  // Reset during render (not in componentDidUpdate): navigations run in a transition, so a new route's
  // error can be caught in the same commit that changes the key, and must not be cleared right away.
  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    return props.resetKey === state.resetKey ? null : { error: null, hasError: false, resetKey: props.resetKey };
  }

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { error, hasError: true };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error("Route failed to render", error, info.componentStack);
  }

  render() {
    if (!this.state.hasError) return this.props.children;

    // React.lazy caches a failed import, so retrying requires a full page reload.
    return (
      <div className={styles.screen} role="alert">
        <div className={styles.card}>
          <h1 className={styles.title}>Ops! A página não abriu.</h1>
          <p className={styles.message}>
            {isConnectionError(this.state.error)
              ? "Parece que a internet caiu. Verifique a conexão e tente de novo."
              : "Algo deu errado ao abrir esta página. Tente de novo."}
          </p>
          <button type="button" className={styles.button} onClick={() => window.location.reload()}>
            Tentar de novo
          </button>
        </div>
      </div>
    );
  }
}

export default RouteErrorBoundary;
