import React from "react";
import ReactDOM from "react-dom/client";
import { ConvexProvider, ConvexReactClient } from "convex/react";
import App from "./App";
import "./styles.css";

class Recovery extends React.Component<
  React.PropsWithChildren,
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main>
        <h1>We couldn’t load your game.</h1>
        <p>
          Try reloading. If this browser’s session is no longer recognised,
          start a fresh profile. You’ll lose access to your old results here.
        </p>
        <button onClick={() => location.reload()}>Reload</button>{" "}
        <button
          onClick={() => {
            localStorage.removeItem("daily.session");
            location.assign("/");
          }}
        >
          Start fresh
        </button>
      </main>
    );
  }
}
const url = import.meta.env.VITE_CONVEX_URL;
const convex = url ? new ConvexReactClient(url) : null;
ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {convex ? (
      <ConvexProvider client={convex}>
        <Recovery>
          <App />
        </Recovery>
      </ConvexProvider>
    ) : (
      <main>Set VITE_CONVEX_URL to connect the game.</main>
    )}
  </React.StrictMode>,
);
