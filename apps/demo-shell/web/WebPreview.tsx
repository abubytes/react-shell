import { useEffect, useRef, useState, type ReactNode } from 'react';
import { DESKTOP_VIEWPORT, DesktopStudio } from '@react-shell/web';
import { useAudio, useHyprlandWorkspaces, useNotifications } from '@react-shell/services';
import {
  DemoShell,
  pushNextDemoNotification,
  shellPanels,
  useShellPanel,
  type ShellPanel,
} from '../src/DemoShell.tsx';
import { MockDesktop } from './MockDesktop.tsx';

const params = new URLSearchParams(location.search);
const PANELS: readonly ShellPanel[] = ['launcher', 'control-center', 'power-menu'];

/** Scales the 1920x1080 desktop to the space available. */
function Stage({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);

  useEffect(() => {
    const el = ref.current!;
    const fit = () =>
      setScale(Math.min(el.clientWidth / DESKTOP_VIEWPORT.width, el.clientHeight / DESKTOP_VIEWPORT.height));
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    fit();
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={ref} className="stage">
      <div
        className="stage-fit"
        style={{ width: DESKTOP_VIEWPORT.width * scale, height: DESKTOP_VIEWPORT.height * scale }}
      >
        {scale > 0 ? (
          <div
            className="stage-desktop"
            style={{ transform: `scale(${scale})` }}
            // Like a real bar, clicking the shell must not steal the launcher's keyboard focus.
            onMouseDown={(event) => {
              if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
            }}
          >
            {children}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function useFps(): number {
  const [fps, setFps] = useState(0);
  useEffect(() => {
    let frames = 0;
    let since = performance.now();
    let id = requestAnimationFrame(function tick(now) {
      frames++;
      if (now - since >= 1000) {
        setFps(Math.round((frames * 1000) / (now - since)));
        frames = 0;
        since = now;
      }
      id = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(id);
  }, []);
  return fps;
}

function Fps() {
  return <span className="fps">{useFps()} fps</span>;
}

function ToolbarButton({
  label,
  shortcut,
  active,
  onPress,
}: {
  label: string;
  shortcut: string;
  active?: boolean;
  onPress: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={(event) => {
        // Otherwise Enter in the power menu would press this button again.
        event.currentTarget.blur();
        onPress();
      }}
    >
      {label}
      <kbd>{shortcut}</kbd>
    </button>
  );
}

export function WebPreview() {
  const panel = useShellPanel();
  const { push } = useNotifications();
  const { stepVolume, toggleMute } = useAudio();
  const { switchWorkspace } = useHyprlandWorkspaces();
  const [inspector, setInspector] = useState(params.has('inspect'));

  const notify = () => pushNextDemoNotification(push);

  const shortcuts: Record<string, () => void> = {
    l: () => shellPanels.toggle('launcher'),
    c: () => shellPanels.toggle('control-center'),
    p: () => shellPanels.toggle('power-menu'),
    n: notify,
    i: () => setInspector((on) => !on),
    m: toggleMute,
    '-': () => stepVolume(-5),
    '=': () => stepVolume(5),
    '+': () => stepVolume(5),
  };
  for (const id of [1, 2, 3, 4, 5]) shortcuts[id] = () => void switchWorkspace(id);

  const latest = useRef(shortcuts);
  latest.current = shortcuts;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey) return;
      const key = event.key.toLowerCase();
      const open = shellPanels.get();
      const isLauncherChord = (event.ctrlKey || event.metaKey) && key === 'k';
      // The launcher has its own Ctrl+K; modal panels otherwise own the keyboard.
      const modal = open === 'launcher' || open === 'power-menu' || event.target instanceof HTMLInputElement;
      const action = isLauncherChord ? latest.current.l : event.ctrlKey || event.metaKey ? undefined : latest.current[key];
      if (modal || !action) return;
      event.preventDefault();
      action();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Mirrored into the URL, so a live reload comes back to the panel being worked on.
  const restored = useRef(false);
  useEffect(() => {
    if (!restored.current) {
      restored.current = true;
      return;
    }
    const url = new URL(location.href);
    if (panel) url.searchParams.set('open', panel);
    else url.searchParams.delete('open');
    history.replaceState(null, '', url);
  }, [panel]);

  return (
    <div className={`preview ${params.has('bare') ? 'bare' : ''}`}>
      <header className="toolbar">
        <div className="brand">
          <strong>React Shell</strong>
          <span>Web preview · same TSX as Wayland</span>
          <Fps />
        </div>
        <nav>
          <ToolbarButton label="Launcher" shortcut="L" active={panel === 'launcher'} onPress={shortcuts.l!} />
          <ToolbarButton label="Control center" shortcut="C" active={panel === 'control-center'} onPress={shortcuts.c!} />
          <ToolbarButton label="Power menu" shortcut="P" active={panel === 'power-menu'} onPress={shortcuts.p!} />
          <ToolbarButton label="Notify" shortcut="N" onPress={notify} />
          <ToolbarButton label="Volume" shortcut="+" onPress={() => stepVolume(5)} />
          <ToolbarButton label="Inspect surfaces" shortcut="I" active={inspector} onPress={shortcuts.i!} />
        </nav>
      </header>
      <Stage>
        <DesktopStudio hudCollapsed showMockWindows={false} inspectorEnabled={inspector}>
          <MockDesktop />
          <DemoShell
            initialPanel={PANELS.find((name) => name === params.get('open'))}
            initialNotifications={params.has('notify')}
          />
        </DesktopStudio>
      </Stage>
    </div>
  );
}
