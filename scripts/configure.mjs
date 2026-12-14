import { readFile, writeFile } from 'node:fs/promises';
const config = JSON.parse(await readFile(new URL('extension/policy.json', import.meta.url), 'utf8'));
const manifest = JSON.parse(await readFile(new URL('extension/manifest.json', import.meta.url), 'utf8'));
if (!Array.isArray(config.modelOrigins)) throw Error('Expected modelOrigins array');
const origins = new Set(config.modelOrigins);
if (config.feedbackUrl != null) {
  const url = new URL(config.feedbackUrl);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash)
    throw Error('Feedback requires an HTTPS endpoint without credentials, query or fragment');
  origins.add(url.origin);
}
if (config.oa) {
  for (const key of ['authorize', 'token', 'userinfo']) {
    const u = new URL(config.oa[key]);
    if (u.protocol !== 'https:') throw Error('OA requires HTTPS');
    origins.add(u.origin);
  }
}
const matches = new Set();
for (const origin of origins) {
  const u = new URL(origin);
  if (
    origin !== u.origin ||
    u.hostname.includes('*') ||
    !(
      u.protocol === 'https:' ||
      (u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname))
    )
  )
    throw Error('Invalid trusted origin: ' + origin);
  matches.add(`${u.protocol}//${u.hostname}/*`);
}
manifest.host_permissions = [...matches];
manifest.content_security_policy = {
  sandbox: "sandbox allow-scripts; default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src data:",
  extension_pages: `script-src 'self'; object-src 'none'; connect-src 'self' ws://127.0.0.1:* ${[...origins].join(' ')}`,
};
await writeFile(new URL('extension/manifest.json', import.meta.url), JSON.stringify(manifest, null, 2));
