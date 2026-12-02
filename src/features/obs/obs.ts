// obs-websocket v5 client: auth handshake, requests, and a store of scenes and the current scene's sources.
import { create } from 'zustand';

type Item = { id: number; name: string; enabled: boolean };
type Obs = { status: 'off' | 'connecting' | 'on'; error: string; scenes: string[]; current: string; items: Item[] };
export const useObs = create<Obs>(() => ({ status: 'off', error: '', scenes: [], current: '', items: [] }));

let ws: WebSocket | null = null;
let nextId = 0;
const pending = new Map<string, { ok: (d: any) => void; fail: (e: Error) => void }>();

const sha256b64 = async (s: string) =>
  btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))));

/** obs-websocket auth: base64(sha256(base64(sha256(password + salt)) + challenge)) */
export const obsAuth = async (password: string, salt: string, challenge: string) => sha256b64((await sha256b64(password + salt)) + challenge);

export function obsConnect(url: string, password: string) {
  ws?.close();
  useObs.setState({ status: 'connecting', error: '' });
  const s = new WebSocket(url);
  ws = s;
  s.onmessage = async (e) => {
    const { op, d } = JSON.parse(e.data);
    if (op === 0) {
      const authentication = d.authentication ? await obsAuth(password, d.authentication.salt, d.authentication.challenge) : undefined;
      s.send(JSON.stringify({ op: 1, d: { rpcVersion: 1, authentication } }));
    } else if (op === 2) {
      useObs.setState({ status: 'on' });
      refresh();
    } else if (op === 5) {
      if (d.eventType === 'CurrentProgramSceneChanged') useObs.setState({ current: d.eventData.sceneName }), loadItems();
      else if (d.eventType === 'SceneItemEnableStateChanged') loadItems();
      else if (d.eventType === 'SceneListChanged') refresh();
    } else if (op === 7) {
      const p = pending.get(d.requestId);
      pending.delete(d.requestId);
      if (d.requestStatus.result) p?.ok(d.responseData ?? {});
      else p?.fail(new Error(d.requestStatus.comment ?? 'OBS request failed'));
    }
  };
  s.onclose = (e) => {
    if (ws !== s) return;
    useObs.setState({ status: 'off', error: e.code === 4009 ? 'Wrong OBS password.' : e.code === 1006 ? 'OBS not reachable. Is obs-websocket on?' : '' });
  };
}

export const obsDisconnect = () => {
  const s = ws;
  ws = null;
  s?.close();
  useObs.setState({ status: 'off' });
};

export function obsCall(requestType: string, requestData?: object): Promise<any> {
  return new Promise((ok, fail) => {
    if (ws?.readyState !== WebSocket.OPEN) return fail(new Error('OBS is not connected.'));
    const requestId = String(++nextId);
    pending.set(requestId, { ok, fail });
    ws.send(JSON.stringify({ op: 6, d: { requestType, requestId, requestData } }));
  });
}

async function refresh() {
  const d = await obsCall('GetSceneList');
  useObs.setState({ scenes: d.scenes.map((s: any) => s.sceneName).reverse(), current: d.currentProgramSceneName });
  loadItems();
}

async function loadItems() {
  const sceneName = useObs.getState().current;
  const d = await obsCall('GetSceneItemList', { sceneName });
  useObs.setState({ items: d.sceneItems.map((i: any) => ({ id: i.sceneItemId, name: i.sourceName, enabled: i.sceneItemEnabled })) });
}

export const setScene = (sceneName: string) => obsCall('SetCurrentProgramScene', { sceneName });
export const setItem = (id: number, enabled: boolean) =>
  obsCall('SetSceneItemEnabled', { sceneName: useObs.getState().current, sceneItemId: id, sceneItemEnabled: enabled });
