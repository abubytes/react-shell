import { createStore, FALLBACK_APPS, type AppEntry, type BatteryState, type ShellServices } from '@react-shell/services';

const app = (id: string, name: string, comment: string, categories: string[]): AppEntry => ({
  id: `${id}.desktop`,
  name,
  genericName: '',
  comment,
  exec: id,
  icon: id,
  categories,
  keywords: [],
  terminal: false,
});

const EXTRA_APPS = [
  app('blender', 'Blender', '3D modeling and animation', ['Graphics']),
  app('discord', 'Discord', 'Chat for communities and friends', ['Network']),
  app('figma', 'Figma', 'Collaborative interface design', ['Graphics']),
  app('gimp', 'GIMP', 'Create images and edit photographs', ['Graphics']),
  app('htop', 'htop', 'Interactive process viewer', ['System', 'Monitor']),
  app('obsidian', 'Obsidian', 'Connected notes in Markdown', ['Office']),
  app('obs', 'OBS Studio', 'Record and stream your screen', ['AudioVideo']),
  app('pavucontrol', 'Volume Mixer', 'Adjust the volume of each app', ['Audio', 'Mixer']),
  app('spotify', 'Spotify', 'Music for everyone', ['Audio', 'Music']),
  app('steam', 'Steam', 'Play and manage games', ['Game']),
  app('zed', 'Zed', 'High-performance code editor', ['Development', 'IDE']),
];

const apps = [...FALLBACK_APPS, ...EXTRA_APPS].sort((a, b) => a.name.localeCompare(b.name));
const appStore = createStore({ apps, isMock: true });
const batteryStore = createStore<BatteryState>({ percentage: 87, status: 'Charging', isPresent: true, isMock: true });

/** Services whose built-in mock is too sparse to show off the shell. */
export const mockServices: Partial<ShellServices> = {
  apps: { store: appStore, launch() {}, dispose: appStore.dispose },
  battery: { store: batteryStore, dispose: batteryStore.dispose },
};
