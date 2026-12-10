// A text field and a list, for trying out keyboard and pointer input.
import { useState } from 'react';
import { Icon, Input, Pressable, renderShell, ScrollView, Surface, Text, View } from '@react-shell/core';

const APPS = ['Firefox', 'Files', 'Terminal', 'Settings', 'Music', 'Calendar', 'Camera', 'Maps', 'Photos', 'Text Editor'];

function Launcher() {
  const [query, setQuery] = useState('');
  const [message, setMessage] = useState('Nothing picked yet');
  const found = APPS.filter((name) => name.toLowerCase().includes(query.toLowerCase()));
  const pick = (name: string | undefined) => setMessage(name ? `Picked ${name}` : 'No match');
  return (
    <Surface
      id="launcher" namespace="core-launcher" layer="overlay" width={440} height={300} keyboardInteractivity="exclusive"
      onKeyDown={(e) => { if (e.key === 'Escape') process.kill(process.pid, 'SIGTERM'); }}
    >
      <View className="m-3 p-4 gap-3 flex-1 rounded-2xl bg-[#12131f]/95 border border-white/10 shadow-2xl">
        <View className="flex-row items-center gap-2 h-[38px] px-3 rounded-xl bg-white/10">
          <Icon name="search" size={16} color="#94a3b8" />
          <Input autoFocus value={query} onChangeText={setQuery} onSubmit={() => pick(found[0])} placeholder="Search apps…" className="flex-1 text-base text-slate-50" />
        </View>
        <ScrollView className="flex-1">
          {found.map((name) => (
            <Pressable key={name} className="h-[32px] px-3 rounded-lg justify-center shrink-0" hoverClassName="bg-indigo-500/40" pressedClassName="bg-indigo-500" onPress={() => pick(name)}>
              <Text className="text-sm text-slate-200">{name}</Text>
            </Pressable>
          ))}
        </ScrollView>
        <Text className="text-xs text-slate-400">{message}</Text>
      </View>
    </Surface>
  );
}

if (import.meta.main) renderShell(<Launcher />);
