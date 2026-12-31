import './style.css';
import { showWarning, showMessage } from './ui/warning';

const app = document.querySelector<HTMLDivElement>('#app')!;

showWarning(app, async () => {
  try {
    // The game is a separate download, fetched only after the player chooses Enter.
    const { startGame } = await import('./game');
    await startGame(app);
  } catch (err) {
    console.error(err);
    showMessage(
      app,
      'The game could not start',
      'It needs WebGL 2 and WebAssembly. Try a current version of Chrome, Safari or Firefox with hardware acceleration on.',
    );
  }
});
