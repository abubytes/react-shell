// modules/infoBar/PlateAdd.qml: "add to the plate" field, Enter adds the tasks
// (one per line, StoryRows.plateLines). A click opens it and the InfoBar takes the
// keyboard (plateTyping -> keyboardInteractivity exclusive: QML's OnDemand + focus grab
// hands it over at once); Esc or Enter on an empty field gives it back.
// The port's Input is one line, so a pasted list arrives as one line.
import { useState } from 'react';
import { Input, Pressable, View } from '@react-shell/core';
import { createStore, useStore } from '@react-shell/services';
import { C, F } from '../theme.ts';
import { T } from '../ui/common.tsx';
import { addPlateTasks } from '../rice/life.ts';

/** output name of the InfoBar currently typing into its plate field, or '' */
export const plateTyping = createStore({ output: '' });

export function PlateAdd({ width, output }: { width: number; output: string }) {
  const typing = useStore(plateTyping, (s) => s.output === output && output !== '');
  const [text, setText] = useState('');
  const close = () => { if (plateTyping.get().output === output) plateTyping.set({ output: '' }); };
  const submit = () => { if (addPlateTasks(text) > 0) setText(''); else close(); };
  return (
    <View style={{ width, height: 28, borderRadius: 4, borderWidth: 1, borderColor: typing ? C.accent : C.border, backgroundColor: C.base, overflow: 'hidden' }}>
      {text === '' ? (
        <View pointerEvents="none" style={{ position: 'absolute', left: 9, top: 6 }}>
          <T color={C.muted} family={F.mono} size={12}>{typing ? 'one task per line, Enter adds them' : '+ add tasks (type or paste a list)'}</T>
        </View>
      ) : null}
      {typing ? (
        <Input
          value={text}
          autoFocus
          onChangeText={setText}
          onSubmit={submit}
          onKeyDown={(e: any) => { if (e.key === 'Escape') { close(); e.preventDefault(); } }}
          style={{ position: 'absolute', left: 9, right: 6, top: 0, height: 26, backgroundColor: 'transparent', color: C.text, fontFamily: F.mono, fontSize: 12 }}
        />
      ) : (
        <Pressable onPress={() => plateTyping.set({ output })} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} />
      )}
    </View>
  );
}
