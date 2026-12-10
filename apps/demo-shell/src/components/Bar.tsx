import { Surface, View } from '@react-shell/core';
import {
  ActiveWindowTitle,
  BatteryPill,
  Clock,
  Divider,
  IconButton,
  Island,
  LauncherButton,
  MediaPlayer,
  NetworkBadge,
  NotificationBell,
  SystemStats,
  VolumeControl,
  Workspaces,
} from './BarWidgets.tsx';

export interface DemoBarProps {
  onToggleLauncher: () => void;
  onTriggerDemoNotification?: () => void;
  launcherOpen?: boolean;
  onToggleControlCenter?: () => void;
  controlCenterOpen?: boolean;
  onOpenPowerMenu?: () => void;
}

const BAR_HEIGHT = 52;

export function DemoBar({
  onToggleLauncher,
  onTriggerDemoNotification,
  launcherOpen = false,
  onToggleControlCenter,
  controlCenterOpen = false,
  onOpenPowerMenu,
}: DemoBarProps) {
  return (
    <Surface
      id="top-bar"
      layer="top"
      anchor={['top', 'left', 'right']}
      height={BAR_HEIGHT}
      exclusiveZone={BAR_HEIGHT}
      margin={{ top: 0, left: 0, right: 0 }}
    >
      <View className="flex flex-row items-center justify-between w-full h-[52px] px-3 py-1.5">
        {/* Equal flex-1 sides keep the center island on the screen's true center. */}
        <View className="flex flex-row items-center justify-start flex-1">
          <Island className="gap-2 px-2.5">
            <LauncherButton open={launcherOpen} onPress={onToggleLauncher} />
            <Workspaces />
            <Divider />
            <ActiveWindowTitle />
          </Island>
        </View>

        <Island className="gap-3 px-4">
          <Clock />
          <Divider />
          <MediaPlayer />
        </Island>

        <View className="flex flex-row items-center justify-end flex-1">
          <Island className="gap-3 px-3">
            <SystemStats />
            <Divider />
            <VolumeControl />
            <Divider />
            <NetworkBadge />
            <BatteryPill />
            <NotificationBell onTrigger={onTriggerDemoNotification} />
            <View className="flex flex-row items-center shrink-0 gap-1">
              {onToggleControlCenter ? (
                <IconButton icon="settings" size={16} active={controlCenterOpen} onPress={onToggleControlCenter} />
              ) : null}
              {onOpenPowerMenu ? <IconButton icon="power" size={16} onPress={onOpenPowerMenu} /> : null}
            </View>
          </Island>
        </View>
      </View>
    </Surface>
  );
}

export default DemoBar;
