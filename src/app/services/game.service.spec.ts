import { TestBed } from '@angular/core/testing';
import { App, type AppState } from '@capacitor/app';
import type { PluginListenerHandle } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FirebaseAuthService } from './firebase-auth.service';
import { FirebaseProgressService } from './firebase-progress.service';
import { GameService } from './game.service';

vi.mock('@capacitor/app', () => ({
  App: { addListener: vi.fn(), getState: vi.fn() },
}));

vi.mock('@capacitor/preferences', () => ({
  Preferences: { get: vi.fn(), set: vi.fn() },
}));

describe('GameService autosaves', () => {
  const addStateListener = vi.mocked<
    (event: 'appStateChange', listener: (state: AppState) => void) => Promise<PluginListenerHandle>
  >(App.addListener);
  const writeLocal = vi.mocked(Preferences.set);
  const syncCloud = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    vi.mocked(App.getState).mockResolvedValue({ isActive: true });
    addStateListener.mockResolvedValue({ remove: async () => {} });
    vi.mocked(Preferences.get).mockResolvedValue({
      value: JSON.stringify({ points: 50, totalPoints: 150, gnomeCount: 1 }),
    });
    writeLocal.mockResolvedValue(undefined);
    syncCloud.mockResolvedValue(undefined);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.useRealTimers();
  });

  async function openGame(uid: string | null): Promise<GameService> {
    TestBed.configureTestingModule({
      providers: [
        { provide: FirebaseAuthService, useValue: { watchUser: (listen: (user: string | null) => void) => {
          listen(uid);
          return () => {};
        } } },
        { provide: FirebaseProgressService, useValue: { sync: syncCloud } },
      ],
    });

    const game = TestBed.inject(GameService);
    await game.load();
    writeLocal.mockClear();
    syncCloud.mockClear();
    return game;
  }

  it.each([null, 'test-player'])('batches automatic harvest saves for %s', async (uid) => {
    const game = await openGame(uid);
    game.tapMycelium();

    await vi.advanceTimersByTimeAsync(299_999);
    expect(game.points()).toBeGreaterThan(50);
    expect(writeLocal).not.toHaveBeenCalled();
    expect(syncCloud).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(writeLocal).toHaveBeenCalledTimes(1);
    const [{ key, value }] = writeLocal.mock.calls[0];
    expect(key).toBe(uid ? `mycelium-progress:${uid}` : 'mycelium-progress');
    expect(JSON.parse(value).points).toBeGreaterThan(300);
    if (uid) {
      expect(syncCloud).toHaveBeenCalledExactlyOnceWith(uid, JSON.parse(value));
    } else {
      expect(syncCloud).not.toHaveBeenCalled();
    }

    await vi.advanceTimersByTimeAsync(10_000);
    expect(writeLocal).toHaveBeenCalledTimes(1);
    expect(syncCloud).toHaveBeenCalledTimes(uid ? 1 : 0);
  });

  it('saves pending progress when the app goes to the background', async () => {
    const game = await openGame('test-player');
    game.tapMycelium();
    const listener = addStateListener.mock.calls[0][1];
    listener({ isActive: false });

    await vi.advanceTimersByTimeAsync(300_000);
    expect(game.points()).toBe(51);
    expect(writeLocal).toHaveBeenCalledTimes(1);
    expect(syncCloud).toHaveBeenCalledTimes(1);
    expect(JSON.parse(writeLocal.mock.calls[0][0].value).points).toBe(51);
  });
});
