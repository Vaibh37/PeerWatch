interface TurnstileApi {
  render(container: HTMLElement, options: {
    sitekey: string;
    action: string;
    appearance: 'always';
    size: 'flexible';
    retry: 'auto';
    theme: 'dark';
    callback(token: string): void;
    'error-callback'(code: string): boolean;
    'expired-callback'(): void;
    'timeout-callback'(): void;
  }): string;
  remove(id: string): void;
}
declare global {
  interface Window { turnstile?: TurnstileApi }
}

let loading: Promise<TurnstileApi> | null = null;
export function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    const timer = window.setTimeout(() => fail(), 12000);
    const fail = () => {
      clearTimeout(timer);
      script.remove();
      reject(new Error('Relay verification script unavailable (check browser/network blocking)'));
    };
    script.onload = () => {
      clearTimeout(timer);
      if (window.turnstile) resolve(window.turnstile);
      else fail();
    };
    script.onerror = fail;
    document.head.append(script);
  });
  loading.catch(() => { loading = null; });
  return loading;
}

/** Managed mode is silent for most visitors; a challenge appears only when needed. */
export async function requestTurnstileToken(sitekey: string): Promise<string> {
  const api = await loadTurnstile();
  return new Promise((resolve, reject) => {
    const slot = document.getElementById('pw-relay-verification');
    if (!slot) {
      reject(new Error('Relay verification unavailable'));
      return;
    }
    const container = document.createElement('div');
    container.className = 'pw-relay-verification';
    container.setAttribute('aria-label', 'Relay access verification');
    const status = document.createElement('div');
    status.className = 'pw-relay-verification-copy';
    status.setAttribute('role', 'status');
    const title = document.createElement('strong');
    title.textContent = 'Verifying connection';
    const detail = document.createElement('span');
    detail.textContent = 'Complete the security check if prompted.';
    status.append(title, detail);
    const widget = document.createElement('div');
    widget.className = 'pw-relay-verification-widget';
    container.append(status, widget);
    slot.append(container);
    let widgetId: string | undefined;
    let settled = false;
    const finish = (token?: string, reason = 'Relay verification unavailable') => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      observer.disconnect();
      if (widgetId !== undefined) {
        try { api.remove(widgetId); } catch { /* Already removed. */ }
      }
      container.remove();
      if (token) resolve(token);
      else reject(new Error(reason));
    };
    const timeout = window.setTimeout(() => finish(undefined, 'Relay verification timed out; keep this tab open and retry'), 30000);
    // Leaving the room must dismiss the check and release the pending request.
    const observer = new MutationObserver(() => {
      if (!container.isConnected) finish(undefined, 'Relay verification cancelled');
    });
    observer.observe(document.body, { childList: true, subtree: true });
    try {
      widgetId = api.render(widget, {
        sitekey, action: 'peerwatch_turn', appearance: 'always', size: 'flexible', retry: 'auto', theme: 'dark',
        callback: (token) => finish(token),
        'error-callback': (code) => {
          // Retain bounded automatic retries only for transient iframe/load errors.
          const safeCode = String(code).match(/^\d{6}$/)?.[0] ?? 'unknown';
          if (['200500', '110600', '110620'].includes(safeCode)) return true;
          finish(undefined, `Relay verification rejected (code ${safeCode})`);
          return true;
        },
        'expired-callback': () => finish(undefined, 'Relay verification expired; retry'),
        'timeout-callback': () => finish(undefined, 'Relay verification interaction timed out; retry'),
      });
      if (settled && widgetId !== undefined) api.remove(widgetId);
    } catch { finish(); }
  });
}
