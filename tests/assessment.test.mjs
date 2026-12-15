import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { build } from 'esbuild';

const bundle = await build({
  entryPoints: ['src/page-content.ts'],
  bundle: true,
  write: false,
  format: 'iife',
  globalName: 'content',
});

test('normal browsing has no assessment observers or performance reads; snapshots are one-shot', () => {
  let listeners = 0,
    reads = 0,
    disconnected = 0,
    handler;
  const url = 'https://example.org/';
  const sender = { id: 'test', url: 'panel.html' };
  const sandbox = {
    chrome: {
      runtime: {
        id: sender.id,
        getURL: (x) => x,
        onMessage: {
          addListener: (fn) => {
            handler = fn;
          },
        },
      },
    },
    location: { href: url, host: 'example.org' },
    performance: {
      timeOrigin: 100,
      getEntriesByName: () => [{ startTime: 30 }],
      getEntriesByType: (type) => {
        reads++;
        return type === 'navigation'
          ? [{ type: 'reload', loadEventEnd: 120, responseStart: 10 }]
          : [];
      },
    },
    PerformanceObserver: class {
      static supportedEntryTypes = [
        'largest-contentful-paint',
        'layout-shift',
        'event',
        'first-input',
      ];
      observe({ type, buffered }) {
        assert.equal(buffered, true);
        listeners++;
        this.type = type;
      }
      takeRecords() {
        return this.type === 'largest-contentful-paint' ? [{ startTime: 70 }] : [];
      }
      disconnect() {
        disconnected++;
      }
    },
  };
  runInNewContext(bundle.outputFiles[0].text + '\ncontent.installPageTools()', sandbox);
  assert.equal(listeners, 0);
  assert.equal(reads, 0);
  handler({ kind: 'measure', url, since: 101 }, sender, (result) => assert.equal(result, null));
  assert.equal(listeners, 0);
  handler({ kind: 'measure', url, since: 99 }, sender, (result) =>
    assert.equal(result.vitals.LCP, 70),
  );
  assert.equal(listeners, 4);
  assert.equal(disconnected, listeners);
});
