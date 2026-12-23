// modules/infoBar/InfoChatCover.qml (+ InfoBarLayout chat_cover / chatCoverSecs).
// user intent -> 9002 Telegram stays at its current size. The cover is a layer over the
// leftover strip under the InfoBar, with no exclusive zone. Hover 5 s to fade it away;
// leave the strip 3 s to fade it back. The remaining seconds show on the Telegram nav
// cell (chatCoverSecs below), not on the overlay.
import { useEffect, useRef, useState } from 'react';
import { Surface, Text, View } from '@react-shell/core';
import { createStore, useStore } from '@react-shell/services';
import { useAnimatedStyle, useAnimatedValue, withTiming } from '@react-shell/animation';
import { join } from 'node:path';
import { C, F, S } from '../theme.ts';
import { statePath } from '../rice/env.ts';
import { jsonFile } from '../rice/stores.ts';
import { hypr, hyprRequest } from '../rice/hypr.ts';

export const infobarPath = join(statePath, 'infobar.json');
export const infobarCover = jsonFile(infobarPath, { chat_cover: false } as { chat_cover: boolean });
/** InfoBarLayout.chatCoverSecs: live peek/leave countdown; 0 hides the digit. */
export const chatCoverSecs = createStore({ n: 0 });
const publish = (n: number) => chatCoverSecs.set({ n: Number.isFinite(n) && n > 0 ? Math.ceil(n) : 0 });

const CHAT_WS = 9002;
const SLOW = 320; // Appearance.anim.slow

export function InfoChatCover({ output, width, height }: { output: string; width: number; height: number }) {
  const mon = useStore(hypr, (s) => s.monitors.find((m) => m.name === output));
  const focusOnInfo = useStore(hypr, (s) => { const f = s.monitors.find((m) => m.focused); return !f || f.name === output; });
  const coverWanted = useStore(infobarCover, (s) => !!s.data.chat_cover);
  const onChat = (mon?.activeWorkspace ?? 0) === CHAT_WS;
  const gapH = Math.max(0, height - (height * 0.5 + S.infoWorkspaceNavHeight));
  const mapped = onChat && coverWanted && gapH > 0;

  const [peeked, setPeeked] = useState(false);
  const st = useRef({ hold: 0, leave: 0, peeked: false, inGap: false });
  const fill = useAnimatedValue(1);
  const fillStyle = useAnimatedStyle(() => ({ opacity: fill.value }), [fill]);
  const pub = () => publish(st.current.hold > 0 ? st.current.hold : st.current.leave);
  const setPk = (b: boolean) => { st.current.peeked = b; setPeeked(b); };

  const reset = () => {
    fill.stop();
    fill.value = 1;
    st.current.hold = 0;
    st.current.leave = 0;
    setPk(false);
    pub();
  };
  useEffect(() => { if (!mapped) reset(); }, [mapped]);

  const fadeOut = () => fill.animate(withTiming(0, { duration: SLOW }, (done) => {
    if (!done || fill.value > 0.05) return;
    setPk(true);
    st.current.leave = 3;
    publish(0);
  }));

  // Timer tick (1 s) while a countdown runs; cursor poll (200 ms) while peeked.
  useEffect(() => {
    if (!mapped) return;
    const tick = setInterval(() => {
      const c = st.current;
      if (c.hold > 0) {
        c.hold -= 1;
        if (c.hold <= 0) fadeOut();
        pub();
        return;
      }
      if (c.leave > 0) {
        // user intent -> if we never learn the cursor left, still close after 3 s
        // unless a poll proves it is still in the gap.
        if (c.inGap && focusRef.current) {
          c.leave = 3;
          publish(0);
        } else {
          c.leave -= 1;
          if (c.leave <= 0) {
            setPk(false);
            fill.value = 0;
            fill.animate(withTiming(1, { duration: SLOW }));
          }
          pub();
        }
      }
    }, 1000);
    const poll = setInterval(async () => {
      if (!st.current.peeked || !mon) return;
      const m = /(-?\d+)\s*,\s*(-?\d+)/.exec(await hyprRequest('cursorpos'));
      if (!m) return;
      const lx = Number(m[1]) - mon.x;
      const ly = Number(m[2]) - mon.y;
      st.current.inGap = lx >= 0 && lx < width && ly >= height - gapH && ly < height;
    }, 200);
    return () => { clearInterval(tick); clearInterval(poll); };
  }, [mapped, mon?.x, mon?.y, width, height, gapH]);
  const focusRef = useRef(focusOnInfo);
  focusRef.current = focusOnInfo;

  const onHover = (h: boolean) => {
    if (st.current.peeked) return;
    fill.stop();
    fill.value = 1;
    if (h) {
      st.current.leave = 0;
      st.current.hold = 5;
    } else {
      st.current.hold = 0;
    }
    pub();
  };

  if (!mapped || peeked) return null;
  return (
    <Surface output={output} namespace="quickshell:info-chat-cover" layer="overlay" anchor={{ left: true, right: true, bottom: true }} exclusiveZone={-1} keyboardInteractivity="none" height={Math.round(gapH)}>
      <View style={{ flex: 1 }} onHoverChange={onHover}>
        <View style={{ flex: 1, backgroundColor: C.base, alignItems: 'center', justifyContent: 'center' }} animatedStyle={fillStyle}>
          <Text style={{ color: C.muted, fontFamily: F.mono, fontSize: F.large, fontWeight: 'bold', letterSpacing: 3 }}>FOCUS</Text>
        </View>
      </View>
    </Surface>
  );
}
