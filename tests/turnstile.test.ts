import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { requestTurnstileToken } from '../src/lib/turnstile';

type Options = Parameters<NonNullable<typeof window.turnstile>['render']>[1];

beforeEach(() => {
  const slot = document.createElement('div');
  slot.id = 'pw-relay-verification';
  document.body.append(slot);
});

afterEach(() => {
  document.getElementById('pw-relay-verification')?.remove();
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

  it('renders inside the connection header and clears it on success', async () => {
    let options: Options | undefined;
    const remove = vi.fn();
    window.turnstile = { render: (target, config) => {
      expect(target.closest('#pw-relay-verification')).not.toBeNull();
      options = config;
      return 'widget';
    }, remove };
    const promise = requestTurnstileToken('public-test-key');
    await Promise.resolve();
    const slot = document.getElementById('pw-relay-verification')!;
    expect(slot.querySelector('[aria-label="Relay access verification"]')).not.toBeNull();
    options?.callback('verified-token');
    await expect(promise).resolves.toBe('verified-token');
    expect(slot.childElementCount).toBe(0);
    expect(remove).toHaveBeenCalledWith('widget');
  });

  it('cleans up when the room is left during verification', async () => {
    const remove = vi.fn();
    window.turnstile = { render: () => 'widget', remove };
    const promise = requestTurnstileToken('public-test-key');
    const expectation = expect(promise).rejects.toThrow('Relay verification cancelled');
    await Promise.resolve();
    document.getElementById('pw-relay-verification')!.remove();
    await expectation;
    expect(remove).toHaveBeenCalledWith('widget');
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
