// modules/notiCenter/ToastLayer.qml + ToastCard.qml.
// user intent (ToastLayer) -> arrivals show at the top right of the desktop, over the
// InfoBar's left column, leaving the strip with the bell clickable; mapped only while a
// card is up, never taking keyboard focus; one card at a time with "+N waiting" and
// "hide all" under it. Hovering holds the cards, but only a moving pointer does, for
// 30 s at a time.
// Strategy here: the surface is as tall as the card stack, so clicks outside pass through
// like the QML mask. The card slides in from the right edge once (320 ms OutCubic) and
// flashes its tone (900 ms OutQuad); the draining bar follows Toasts' `left`.
import { useEffect, useRef, useState } from 'react';
import { Pressable, Surface, Text, View } from '@react-shell/core';
import { useStore } from '@react-shell/services';
import { Easing, useAnimatedStyle, useAnimatedValue, withTiming } from '@react-shell/animation';
import { C, F, S } from '../theme.ts';
import { T } from '../ui/common.tsx';
import { bodyPango, famOf, NotifButton, NotifText, NotifTile } from '../ui/notif.tsx';
import * as Toasts from '../rice/toasts.ts';
import { notif, openCentre } from '../rice/notifications.ts';
import { popups } from '../rice/popups.ts';

const ANIM = { fast: 120, normal: 200, slow: 320 };

function ToastCard({ t, width }: { t: Toasts.Toast; width: number }) {
  useStore(Toasts.toasts, (s) => s.rev);
  const critical = t.urgency === 2;
  const blocker = Toasts.isBlocker(t);
  const voice = Toasts.isVoice(t);
  const tone = blocker ? C.orange : voice ? C.mauve : critical ? C.red : t.urgency === 0 ? C.muted : C.accent;
  const pad = S.toastPadding;
  const bw = critical || blocker ? 2 : 1;

  // Slide in once (the card remembers it in `entered`), flash on every new content.
  const slide = useAnimatedValue(t.entered ? 0 : width + S.toastGap);
  const flash = useAnimatedValue(0);
  const pulse = useRef(-1);
  useEffect(() => {
    if (!t.entered) {
      t.entered = true;
      slide.animate(withTiming(0, { duration: ANIM.slow, easing: Easing.out(Easing.cubic) }));
    }
  }, [t, slide]);
  useEffect(() => {
    if (pulse.current === t.pulse) return;
    const first = pulse.current === -1;
    pulse.current = t.pulse;
    if (first && t.entered && slide.value === 0) return; // carried over, already seen
    flash.value = 0.45;
    flash.animate(withTiming(critical || blocker ? 0.1 : 0, { duration: 900, easing: Easing.out(Easing.quad) }));
  }, [t.pulse, critical, blocker, flash, slide, t.entered]);
  const slideStyle = useAnimatedStyle(() => ({ transform: { translateX: slide.value } }), [slide]);
  const flashStyle = useAnimatedStyle(() => ({ opacity: flash.value }), [flash]);

  const [closeHov, setCloseHov] = useState(false);
  const title = t.title;
  const body = t.body;
  const v = Toasts.voiceOf(t);
  const speaking = Toasts.speaking(t);
  const label = blocker ? 'BLOCKER · ' + t.app.toUpperCase() + (critical ? ' · CRITICAL' : '') : (voice ? 'VOICEMAIL · ' : critical ? 'CRITICAL · ' : '') + t.app;
  const glyph = blocker ? '!' : !voice ? '' : speaking ? '\uf04d' : '\uf130';
  const frac = Math.max(0, Math.min(1, t.left / Math.max(1, t.total)));

  return (
    <View animatedStyle={slideStyle} style={{ width, backgroundColor: C.surface, borderWidth: bw, borderColor: tone }}>
      <View animatedStyle={flashStyle} pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, backgroundColor: tone, opacity: 0 }} />
      <View style={{ position: 'absolute', left: -bw, top: -bw, bottom: -bw, width: 5, backgroundColor: tone }} />
      {/* Click anywhere = the default action; right click = dismiss. */}
      <Pressable
        onPress={() => Toasts.activate(t)}
        onPointerDown={(e) => { if (e.button === 273) Toasts.dismiss(t); }}
        style={{ paddingTop: pad - bw, paddingBottom: pad - bw, paddingLeft: pad + 5 - bw, paddingRight: pad - bw, flexDirection: 'row' }}
      >
        <NotifTile size={S.toastIcon} image={t.image} icon={t.icon} name={t.app} glyph={glyph} tone={tone} />
        <View style={{ flex: 1, marginLeft: pad, gap: 4 }}>
          <View style={{ height: 16, flexDirection: 'row', alignItems: 'center' }}>
            <View style={{ flex: 1, marginRight: 8 }}>
              <T color={voice || critical || blocker ? tone : C.subtext} family={famOf(label)} size={F.base} weight="bold" lines={1}>{label}</T>
            </View>
            <View style={{ marginRight: 30 }}>
              <T color={C.muted} family={F.mono} size={F.base}>{NotifText.clock(t.at)}</T>
            </View>
          </View>
          {title ? (
            <T color={C.text} family={famOf(title)} size={S.toastTitle} weight="bold" lines={2} style={{ textAlign: NotifText.isRtl(title) ? 'right' : 'left' }}>{title}</T>
          ) : null}
          {body ? (
            <Text markup numberOfLines={blocker ? 2 : 4} style={{ color: C.subtext, fontSize: S.toastBody, fontFamily: famOf(body), textAlign: NotifText.isRtl(body) ? 'right' : 'left' }}>
              {bodyPango(body, C.accent)}
            </Text>
          ) : null}
          {voice || t.buttons.length > 0 ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingTop: 4 }}>
              {voice ? (
                <>
                  <NotifButton width={92} usable={speaking || (!!v && (v.has_long || v.has_brief))} tone={C.mauve} label={speaking ? '\uf04d stop' : '\uf04b play'} onPress={() => Toasts.playVoice(t)} />
                  <NotifButton label="open" onPress={() => Toasts.openVoice(t)} />
                </>
              ) : t.buttons.map((b) => <NotifButton key={b.id} label={b.text} onPress={() => Toasts.press(t, b.id)} />)}
            </View>
          ) : null}
        </View>
      </Pressable>
      {/* x: big enough to hit without aiming. */}
      <Pressable onPress={() => Toasts.dismiss(t)} onHoverChange={setCloseHov}
        style={{ position: 'absolute', top: 0, right: 0, width: 36, height: 34, backgroundColor: closeHov ? C.overlay : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
        <T color={closeHov ? C.text : C.subtext} family={F.mono} size={F.large}>{'\uf00d'}</T>
      </Pressable>
      {/* Time left; it stands still while the pointer is on the stack. */}
      {!Toasts.sticky(t) ? (
        <View style={{ position: 'absolute', left: -bw, bottom: -bw, height: 3, width: Math.round(width * frac), backgroundColor: Toasts.held() ? C.muted : tone }} />
      ) : null}
    </View>
  );
}

export function ToastLayer({ output, screenWidth }: { output: string; screenWidth: number }) {
  useStore(Toasts.toasts, (s) => s.rev);
  useStore(popups, (s) => s.current);
  const centreOpen = useStore(notif, (s) => s.centreOpen);
  const shown = Toasts.shown();
  const up = shown !== null && !centreOpen;
  // Stay mapped for the last card's exit.
  const [linger, setLinger] = useState(false);
  const wasUp = useRef(false);
  useEffect(() => {
    if (up) { wasUp.current = true; setLinger(false); return; }
    if (!wasUp.current) return;
    wasUp.current = false;
    setLinger(true);
    const id = setTimeout(() => setLinger(false), ANIM.slow);
    return () => clearTimeout(id);
  }, [up]);
  // only a moving pointer holds: two moves, then 30 s
  const moves = useRef(0);
  const parked = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (parked.current) clearTimeout(parked.current); }, []);
  const lastCard = useRef<Toasts.Toast | null>(null);
  if (shown) lastCard.current = shown;

  if (!up && !(linger && !centreOpen)) return null;
  const width = screenWidth - S.infoBarStripWidth - 1;
  const gap = S.toastGap;
  const hidden = Toasts.hiddenCount();
  const card = up ? shown : null;
  return (
    <Surface namespace="quickshell:notificationPopup" output={output} layer="overlay" anchor={['top', 'left']} width={width} exclusiveZone={-1} keyboardInteractivity="none">
      <View
        style={{ width, overflow: 'hidden' }}
        onHoverChange={(h) => { moves.current = 0; if (!h) Toasts.setHovered(false); }}
        onPointerMove={() => {
          if (++moves.current < 2) return;
          Toasts.setHovered(true);
          if (parked.current) clearTimeout(parked.current);
          parked.current = setTimeout(() => Toasts.setHovered(false), 30_000);
        }}
      >
        {card ? (
          <View key={card.key} style={{ padding: gap, backgroundColor: C.base }}>
            <ToastCard t={card} width={width - gap * 2} />
          </View>
        ) : lastCard.current ? (
          <FadeOut><View style={{ padding: gap, backgroundColor: C.base }}><ToastCard t={lastCard.current} width={width - gap * 2} /></View></FadeOut>
        ) : null}
        {up && hidden > 0 ? (
          <View style={{ height: 32, backgroundColor: C.base, flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', paddingHorizontal: gap }}>
            <NotifButton height={26} label={`+${hidden} waiting`} tone={C.accent} onPress={openCentre} />
            <NotifButton height={26} label="hide all" tone={C.subtext} onPress={Toasts.hideAll} />
          </View>
        ) : null}
      </View>
    </Surface>
  );
}

/** ListView remove transition: opacity to 0 over anim.normal. */
function FadeOut({ children }: { children: React.ReactNode }) {
  const o = useAnimatedValue(1);
  useEffect(() => { o.animate(withTiming(0, { duration: ANIM.normal })); }, [o]);
  const st = useAnimatedStyle(() => ({ opacity: o.value }), [o]);
  return <View animatedStyle={st} pointerEvents="none">{children}</View>;
}
