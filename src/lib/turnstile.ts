interface TurnstileApi {
  render(container: HTMLElement, options: {
    sitekey: string;
    action: string;
    appearance: 'interaction-only';
    theme: 'dark';
    callback(token: string): void;
    'error-callback'(): void;
    'expired-callback'(): void;
    'timeout-callback'(): void;
  }): string;
  remove(id: string): void;
}
declare global {
  interface Window { turnstile?: TurnstileApi }
}

let loading: Promise<TurnstileApi> | null = null;
function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    const timer = window.setTimeout(() => fail(), 6000);
    const fail = () => {
      clearTimeout(timer);
      script.remove();
      reject(new Error('Relay verification script unavailable'));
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
    const container = document.createElement('div');
    container.setAttribute('aria-label', 'Relay access verification');
    // Avoid obscuring player controls; managed widget appears only on interaction.
    Object.assign(container.style, {
      position: 'fixed', left: '50%', top: '24%', transform: 'translateX(-50%)',
      zIndex: '100', maxWidth: '100vw',
    });
    document.body.append(container);
    let widgetId: string | undefined;
    let settled = false;
    const finish = (token?: string) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      if (widgetId !== undefined) {
        try { api.remove(widgetId); } catch { /* Already removed. */ }
      }
      container.remove();
      if (token) resolve(token);
      else reject(new Error('Relay verification unavailable; direct connection will be tried'));
    };
    const timeout = window.setTimeout(() => finish(), 15000);
    try {
      widgetId = api.render(container, {
        sitekey, action: 'peerwatch_turn', appearance: 'interaction-only', theme: 'dark',
        callback: finish,
        'error-callback': () => finish(),
        'expired-callback': () => finish(),
        'timeout-callback': () => finish(),
      });
      if (settled && widgetId !== undefined) api.remove(widgetId);
    } catch { finish(); }
  });
}
