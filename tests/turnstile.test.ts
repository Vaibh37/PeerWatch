import { afterEach, describe, expect, it, vi } from 'vitest';
import { requestTurnstileToken } from '../src/lib/turnstile';

type Options = Parameters<NonNullable<typeof window.turnstile>['render']>[1];

afterEach(() => {
  delete window.turnstile;
  vi.useRealTimers();
});

describe('relay access verification', () => {
  it('keeps temporary iframe errors retryable but exposes a sanitized terminal rejection', async () => {
    let options: Options | undefined;
    const remove = vi.fn();
    window.turnstile = { render: (_container, config) => { options = config; return 'widget'; }, remove };
    const promise = requestTurnstileToken('public-test-key');
    const expectation = expect(promise).rejects.toThrow('Relay verification rejected (code 600010)');
    await Promise.resolve();
    expect(options?.appearance).toBe('always');
    expect(options?.['error-callback']('200500')).toBe(true);
    expect(remove).not.toHaveBeenCalled();
    options?.['error-callback']('600010');
    await expectation;
    expect(remove).toHaveBeenCalledWith('widget');
    expect(document.querySelector('[aria-label="Relay access verification"]')).toBeNull();
  });

  it('allows longer mobile interaction while still terminating a stalled check', async () => {
    vi.useFakeTimers();
    const remove = vi.fn();
    window.turnstile = { render: () => 'widget', remove };
    const promise = requestTurnstileToken('public-test-key');
    const expectation = expect(promise).rejects.toThrow('Relay verification timed out');
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(15000);
    expect(remove).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(15000);
    await expectation;
    expect(remove).toHaveBeenCalledWith('widget');
  });
});
