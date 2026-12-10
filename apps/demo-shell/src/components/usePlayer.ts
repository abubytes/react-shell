import { useMpris, useServiceMode } from '@react-shell/services';

/** The media player. Without one the service simulates it, which belongs only in the web preview. */
export function usePlayer(): ReturnType<typeof useMpris> {
  const player = useMpris();
  const simulated = useServiceMode() === 'mock';
  if (!player.isMock || simulated) return player;
  return { ...player, title: '', artist: '', album: '', artUrl: '', playerName: '', status: 'Stopped', positionSec: 0, lengthSec: 0 };
}
