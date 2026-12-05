// Page entry: desktop bridge first, then (first Tauri start) old data copied in, then the app. Stores read localStorage
// when their module loads, so App is imported only after the copy.
import { migrateFromElectron } from './desktop';
import './styles.css';

migrateFromElectron().then(async () => {
  const [{ createRoot }, { App }] = await Promise.all([import('react-dom/client'), import('./App')]);
  createRoot(document.getElementById('root')!).render(<App />);
});
