interface DesktopBridge {
  postMessage(message: string): void;
  addEventListener(type: 'message', listener: (event: MessageEvent<unknown>) => void): void;
  removeEventListener(type: 'message', listener: (event: MessageEvent<unknown>) => void): void;
}

interface SaveResponse {
  type?: unknown;
  name?: unknown;
  modified?: unknown;
  content?: unknown;
  error?: unknown;
}

export function requestDesktopSave(): Promise<File> | undefined {
  if (location.origin !== 'https://mistria-desktop.invalid') return;
  const bridge = (window as Window & { chrome?: { webview?: DesktopBridge } }).chrome?.webview;
  if (!bridge) return;

  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      bridge.removeEventListener('message', receive);
      reject(new Error('The desktop launcher did not respond. Choose a save file to open it.'));
    }, 10000);

    function receive(event: MessageEvent<unknown>): void {
      const response = event.data as SaveResponse | null;
      if (response?.type !== 'mistria:latest-save') return;
      window.clearTimeout(timer);
      bridge!.removeEventListener('message', receive);
      if (typeof response.error === 'string') {
        reject(new Error(response.error));
        return;
      }
      const { name, modified, content } = response;
      if (typeof name !== 'string' || typeof content !== 'string' || typeof modified !== 'number') {
        reject(new Error('The desktop launcher returned an invalid save.'));
        return;
      }
      try {
        const bytes = Uint8Array.from(atob(content), (character) => character.charCodeAt(0));
        resolve(new File([bytes], name, { lastModified: modified }));
      } catch (error) {
        reject(error);
      }
    }

    bridge.addEventListener('message', receive);
    bridge.postMessage('mistria:read-latest-save');
  });
}
