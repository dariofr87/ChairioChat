// Page entry: desktop bridge first, then (first Tauri start) old data copied in, then the app. Stores read localStorage
// when their module loads, so App is imported only after the copy and after cRating's file copy (data/crating.json) is read back.
import { migrateFromElectron } from './desktop';
import { restoreDurable } from './durable';
import './styles.css';

migrateFromElectron().then(() => restoreDurable(['crating'])).then(async () => {
  const [{ createRoot }, { App }] = await Promise.all([import('react-dom/client'), import('./App')]);
  createRoot(document.getElementById('root')!).render(<App />);
});
