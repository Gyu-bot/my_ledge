// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('browser-visible build and runtime config', () => {
  it('has no route for the API key to reach the browser', () => {
    for (const file of ['Dockerfile', 'vite.config.ts', 'src/lib/apiClient.ts', '../scripts/build-frontend-image.sh']) {
      expect(read(file), file).not.toMatch(/API_KEY|X-API-Key/);
    }
    expect(read('docker-entrypoint.d/40-runtime-config.sh')).not.toMatch(/API_KEY|apiKey/);
    const frontend = read('../docker-compose.yml').split(/^ {2}frontend:$/m)[1];
    expect(frontend).toContain('API_BASE_URL');
    expect(frontend).not.toMatch(/API_KEY|PASSWORD/);
  });

  it('publishes ports on loopback unless an address is chosen', () => {
    const ports = [...read('../docker-compose.yml').matchAll(/^ {6}- "(.*:\d+:\d+)"$/gm)].map((match) => match[1]);
    expect(ports).toEqual([
      '${DB_BIND_ADDRESS:-127.0.0.1}:5432:5432',
      '${API_BIND_ADDRESS:-127.0.0.1}:8000:8000',
      '${WEB_BIND_ADDRESS:-127.0.0.1}:3000:80',
    ]);
  });
});
