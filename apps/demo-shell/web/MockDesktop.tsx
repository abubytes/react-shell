import type { CSSProperties, ReactNode } from 'react';
import { useHyprlandWorkspaces } from '@react-shell/services';

// Set dressing only: the wallpaper and the app windows a tiling compositor would show.

const GAP = 20;
const TOP = 52 + 12;
/** Short of the screen's edge, so the wallpaper and the backdrop widget stay in view. */
const BOTTOM = 880;

interface WindowProps {
  title: string;
  /** Left edge and width, in desktop pixels. */
  x: number;
  width: number;
  y?: number;
  height?: number;
  focused?: boolean;
  children: ReactNode;
}

function Window({ title, x, width, y = TOP, height = BOTTOM - TOP, focused, children }: WindowProps) {
  return (
    <div className={`window ${focused ? 'focused' : ''}`} style={{ left: x, top: y, width, height }}>
      <div className="window-title">{title}</div>
      <div className="window-body">{children}</div>
    </div>
  );
}

const c = (color: string, text: string, key?: number) => (
  <span key={key} style={{ color }}>
    {text}
  </span>
);

const KEYWORDS = /('[^']*'|\/\/.*$|<\/?[A-Z]\w*|\b(?:import|export|function|return|const|from)\b|\b\d+\b)/g;

function highlight(line: string): ReactNode[] {
  return line.split(KEYWORDS).map((token, i) => {
    if (i % 2 === 0) return token;
    if (token.startsWith("'")) return c('#86efac', token, i);
    if (token.startsWith('//')) return c('#64748b', token, i);
    if (token.startsWith('<')) return c('#7dd3fc', token, i);
    if (/^\d/.test(token)) return c('#fcd34d', token, i);
    return c('#c4b5fd', token, i);
  });
}

const SOURCE = `import { Surface, View, Text } from '@react-shell/core';
import { useClock, useHyprlandWorkspaces } from '@react-shell/services';

// The same file draws this page and your Wayland session.
export function Bar() {
  const { time } = useClock();
  const { workspaces, activeId } = useHyprlandWorkspaces();

  return (
    <Surface
      layer='top'
      anchor={['top', 'left', 'right']}
      height={52}
      exclusiveZone={52}
    >
      <View className='flex flex-row items-center gap-2 px-3'>
        {workspaces.map((workspace) => (
          <Pill
            label={workspace.name}
            active={workspace.id === activeId}
          />
        ))}
        <Text className='text-sm font-bold'>{time}</Text>
      </View>
    </Surface>
  );
}`.split('\n');

function Editor() {
  return (
    <div className="code">
      {SOURCE.map((line, i) => (
        <div key={i}>
          <span className="line-number">{i + 1}</span>
          {highlight(line)}
        </div>
      ))}
    </div>
  );
}

function Terminal() {
  const prompt = (
    <>
      {c('#a5b4fc', '~/code/react-shell')} {c('#c4b5fd', '❯')}{' '}
    </>
  );
  return (
    <div className="code">
      <div>{prompt}bun run demo:web</div>
      <div>{c('#64748b', '$ bun run apps/demo-shell/src/server.web.ts')}</div>
      <div>
        {c('#6ee7b7', '✓')} bundled, watching for changes
      </div>
      <br />
      <div>{prompt}hyprctl layers</div>
      <div>Monitor HEADLESS-1:</div>
      <div>{'  '}Layer level 0 (background):</div>
      <div>{c('#94a3b8', '    xywh: 40 884 460 160,   namespace: desktop-backdrop')}</div>
      <div>{'  '}Layer level 2 (top):</div>
      <div>{c('#94a3b8', '    xywh: 0 0 1920 52,      namespace: top-bar')}</div>
      <br />
      <div>
        {prompt}
        <span className="caret" />
      </div>
    </div>
  );
}

function Browser() {
  return (
    <div className="page">
      <div className="page-hero">
        <div className="page-title">React</div>
        <div className="page-lead">The library for web and native user interfaces</div>
        <div className="page-buttons">
          <span className="primary">Learn React</span>
          <span>API Reference</span>
        </div>
      </div>
    </div>
  );
}

const FULL = 1920 - GAP * 2;
const HALF = (FULL - GAP) / 2;

function windowsFor(workspace: number): ReactNode {
  if (workspace === 1) {
    return (
      <>
        <Window title="react-shell — zsh" x={GAP} width={HALF} focused>
          <Terminal />
        </Window>
        <Window title="bar.tsx — react-shell" x={GAP * 2 + HALF} width={HALF}>
          <Editor />
        </Window>
      </>
    );
  }
  if (workspace === 2) {
    return (
      <Window title="React – The library for web and native UIs" x={GAP} width={FULL} focused>
        <Browser />
      </Window>
    );
  }
  if (workspace === 3) {
    return (
      <Window title="hyprland.ts — react-shell" x={200} y={150} width={1200} height={680} focused>
        <Editor />
      </Window>
    );
  }
  return null;
}

export function MockDesktop() {
  const { activeId } = useHyprlandWorkspaces();
  const style: CSSProperties = { position: 'absolute', inset: 0, zIndex: 20 };
  return (
    <div key={activeId} className="mock-windows" style={style}>
      {windowsFor(activeId)}
    </div>
  );
}
