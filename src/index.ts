import * as xb from 'xrblocks';
import { APP_NAME } from './constants';
import { AppShell } from './ui/AppShell';
import { SmartVideoScene } from './xr/SmartVideoScene';

document.addEventListener('DOMContentLoaded', async () => {
  const appShell = new AppShell();

  const xrScene = new SmartVideoScene({
    onNextVideo: () => appShell.stepVideo(1),
    onPrevVideo: () => appShell.stepVideo(-1),
    onToggleLike: () => {
      const vidId = appShell.getCurrentVideoId();
      if (vidId) void appShell.handleToggleLike(vidId);
    },
    onToggleBookmark: () => {
      const vidId = appShell.getCurrentVideoId();
      if (vidId) void appShell.handleToggleBookmark(vidId);
    },
    onSessionChange: (active) => appShell.setXRActive(active),
  });

  appShell.attachXRScene(xrScene);

  const options = new xb.Options();
  options.setAppTitle(APP_NAME);
  options.setAppDescription('SMART VIDEO · กูกูเก้า้กาโง่ Short Video Platform');
  options.xrButton.showEnterSimulatorButton = true;

  xb.add(xrScene);
  await xb.init(options);
});
