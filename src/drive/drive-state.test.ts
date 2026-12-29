import { describe, expect, it } from 'vitest';
import { hasRemoteRevisionChanged, parseDriveState } from './drive-state';

describe('parseDriveState', () => {
  it('accepts an open state with ids and resource keys', () => {
    const state = encodeURIComponent(
      JSON.stringify({
        action: 'open',
        ids: ['abc'],
        resourceKeys: { abc: 'rk' },
        userId: 'user',
      }),
    );

    expect(parseDriveState(state)).toEqual({
      action: 'open',
      ids: ['abc'],
      resourceKeys: { abc: 'rk' },
      userId: 'user',
    });
  });

  it('rejects an open state without file ids', () => {
    expect(() =>
      parseDriveState(JSON.stringify({ action: 'open', ids: [] })),
    ).toThrow('at least one file id');
  });
});

describe('hasRemoteRevisionChanged', () => {
  it('ignores the version Drive bumps by itself after creating a file', () => {
    // Seconds after an upload created the file, Drive answered with version 2
    // instead of 1, with the same content and modified time.
    const created = { version: '1', modifiedTime: '2026-12-29T08:31:41.241Z' };
    expect(
      hasRemoteRevisionChanged(created, {
        version: '2',
        modifiedTime: created.modifiedTime,
      }),
    ).toBe(false);
    expect(
      hasRemoteRevisionChanged(created, {
        version: '3',
        modifiedTime: '2026-12-29T08:32:10.091Z',
      }),
    ).toBe(true);
  });
});
