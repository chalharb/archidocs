import "@xyflow/react/dist/base.css";
import "./styles/tokens.css";
import "./styles/shell.css";
import "./styles/plate.css";
import "./styles/canvas.css";
import "./styles/panel.css";
import "./styles/lens.css";
import "./styles/dynamic.css";
import "./styles/save-as-view.css";
import "./styles/history.css";
import "./styles/adr.css";
import "./styles/tour.css";
import "./styles/present.css";
import "./styles/present-orientation.css";
import "./styles/pointing.css";
import "./styles/present-tour.css";
import "./styles/caption.css";
import "./styles/assistant.css";
import "./styles/overrides.css";
import { Component, StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";

/** A render crash shows what went wrong instead of an empty page. */
class Crash extends Component<{ children: ReactNode }, { error?: Error }> {
  state: { error?: Error } = {};

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="arc-message" role="alert">
        <h1>Something went wrong</h1>
        <pre className="arc-crash">{`${error.stack ?? error.message}\n\n${navigator.userAgent}`}</pre>
      </div>
    );
  }
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Crash>
      <App />
    </Crash>
  </StrictMode>,
);
