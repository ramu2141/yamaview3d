import React, { Component, ReactNode } from "react";
import ReactDOM from "react-dom/client";
import 'maplibre-gl/dist/maplibre-gl.css';
import "./index.css";
import App from "./App";

class ErrorBoundary extends Component<{children: ReactNode}, {hasError: boolean, error: Error | null}> {
  constructor(props: {children: ReactNode}) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div style={{ padding: '20px', color: '#ff8080', backgroundColor: '#1a1a1a', height: '100vh', overflow: 'auto', fontFamily: 'monospace' }}>
          <h2>Application Crashed</h2>
          <p>Please report this error to the agent:</p>
          <pre style={{ whiteSpace: 'pre-wrap', backgroundColor: '#2a2a2a', padding: '10px', borderRadius: '4px' }}>
            {this.state.error?.toString()}
          </pre>
          <pre style={{ whiteSpace: 'pre-wrap', backgroundColor: '#2a2a2a', padding: '10px', borderRadius: '4px', fontSize: '12px' }}>
            {this.state.error?.stack}
          </pre>
        </div>
      );
    }
    return this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
);
