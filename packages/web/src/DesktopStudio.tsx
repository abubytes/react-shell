import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { Shell } from "./primitives.tsx";
import { DESKTOP_VIEWPORT, type DesktopStudioProps } from "./types.ts";

const auroraBackground: CSSProperties = {
  position: "absolute",
  inset: 0,
  background: `
    radial-gradient(120% 80% at 20% 20%, rgba(56, 189, 248, 0.35), transparent 55%),
    radial-gradient(90% 70% at 80% 10%, rgba(167, 139, 250, 0.28), transparent 50%),
    radial-gradient(80% 60% at 50% 90%, rgba(16, 185, 129, 0.22), transparent 55%),
    linear-gradient(145deg, #0b1020 0%, #121a2e 40%, #0a0f1a 100%)
  `,
};

const mockWindows: Array<CSSProperties> = [
  {
    top: "12%",
    left: "8%",
    width: "34%",
    height: "42%",
    transform: "rotate(-1.5deg)",
    background: "rgba(15, 23, 42, 0.55)",
  },
  {
    top: "18%",
    left: "46%",
    width: "38%",
    height: "48%",
    transform: "rotate(1deg)",
    background: "rgba(30, 41, 59, 0.5)",
  },
  {
    top: "52%",
    left: "22%",
    width: "52%",
    height: "34%",
    transform: "rotate(-0.5deg)",
    background: "rgba(51, 65, 85, 0.4)",
  },
];

function MockTiledWindows() {
  return (
    <div data-desktop-mock-windows style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
      {mockWindows.map((windowStyle, index) => (
        <div
          key={index}
          style={{
            position: "absolute",
            borderRadius: 12,
            border: "1px solid rgba(148, 163, 184, 0.18)",
            backdropFilter: "blur(18px)",
            boxShadow: "0 20px 50px rgba(0, 0, 0, 0.35)",
            ...windowStyle,
          }}
        />
      ))}
    </div>
  );
}

export function DesktopStudio({
  children,
  showMockWindows = true,
  hudCollapsed: hudCollapsedProp,
  inspectorEnabled: inspectorEnabledProp,
  onToggleLauncher,
  onSendNotification,
  onCycleWorkspace,
}: DesktopStudioProps) {
  const [hudCollapsedInternal, setHudCollapsedInternal] = useState(false);
  const [inspectorInternal, setInspectorInternal] = useState(false);
  const [fps, setFps] = useState(60);

  const hudCollapsed = hudCollapsedProp ?? hudCollapsedInternal;
  const inspectorEnabled = inspectorEnabledProp ?? inspectorInternal;

  useEffect(() => {
    if (typeof globalThis.requestAnimationFrame !== "function") {
      return;
    }

    let frame = 0;
    let last = performance.now();
    let raf = 0;

    const tick = (now: number) => {
      frame += 1;
      if (now - last >= 500) {
        const nextFps = Math.round((frame * 1000) / (now - last));
        setFps(nextFps);
        frame = 0;
        last = now;
      }
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const hudButtonStyle = useMemo<CSSProperties>(
    () => ({
      border: "1px solid rgba(148, 163, 184, 0.35)",
      background: "rgba(15, 23, 42, 0.65)",
      color: "#e2e8f0",
      borderRadius: 8,
      padding: "6px 10px",
      fontSize: 12,
      cursor: "pointer",
    }),
    [],
  );

  return (
    <div
      data-desktop-studio
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 12,
        width: "100%",
        maxWidth: 1280,
        margin: "0 auto",
        fontFamily: 'system-ui, "IBM Plex Sans", sans-serif',
        color: "#e2e8f0",
      }}
    >
      <div
        data-desktop-viewport
        style={{
          position: "relative",
          width: "100%",
          aspectRatio: "16 / 9",
          borderRadius: 16,
          overflow: "hidden",
          border: "1px solid rgba(148, 163, 184, 0.25)",
          boxShadow: "0 30px 80px rgba(0, 0, 0, 0.45)",
        }}
      >
        <div style={auroraBackground} data-desktop-wallpaper />
        {showMockWindows ? <MockTiledWindows /> : null}
        <Shell
          inspectorEnabled={inspectorEnabled}
          viewportWidth={DESKTOP_VIEWPORT.width}
          viewportHeight={DESKTOP_VIEWPORT.height}
        >
          {children}
        </Shell>
      </div>

      <div
        data-desktop-hud
        style={{
          borderRadius: 12,
          border: "1px solid rgba(148, 163, 184, 0.25)",
          background: "rgba(2, 6, 23, 0.8)",
          backdropFilter: "blur(12px)",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "10px 14px",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <span
              data-platform-badge
              style={{
                fontSize: 12,
                fontWeight: 600,
                letterSpacing: "0.02em",
                padding: "4px 8px",
                borderRadius: 999,
                background: "rgba(59, 130, 246, 0.2)",
                border: "1px solid rgba(96, 165, 250, 0.35)",
              }}
            >
              Web Preview • Same React TSX as Wayland
            </span>
            <span data-fps-readout style={{ fontSize: 12, opacity: 0.85 }}>
              {fps} FPS
            </span>
          </div>

          <button
            type="button"
            data-hud-collapse
            style={hudButtonStyle}
            onClick={() => setHudCollapsedInternal((value) => !value)}
          >
            {hudCollapsed ? "Expand HUD" : "Collapse HUD"}
          </button>
        </div>

        {!hudCollapsed ? (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              flexWrap: "wrap",
              padding: "0 14px 12px",
            }}
          >
            <button
              type="button"
              data-inspector-toggle
              style={hudButtonStyle}
              onClick={() => setInspectorInternal((value) => !value)}
            >
              Surface inspector: {inspectorEnabled ? "On" : "Off"}
            </button>
            <button type="button" style={hudButtonStyle} onClick={onToggleLauncher}>
              Launcher
            </button>
            <button type="button" style={hudButtonStyle} onClick={onSendNotification}>
              Notify
            </button>
            <button type="button" style={hudButtonStyle} onClick={onCycleWorkspace}>
              Workspace
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}