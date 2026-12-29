import { test, expect } from '@playwright/test';
import { call, createOwner, json } from './support/api';

/**
 * Owner journey 07 (WDF Access) and camera ingestion, using the demo's simulators.
 * These protect the "separate results" and "safety stays with the owner" rules.
 */

test('WDF seams are independent: changing one leaves the others and activation unchanged', async () => {
  const owner = await createOwner('seams');
  const before = await json(await call(owner.ctx, 'GET', '/api/seams'));
  expect(before.activation.activation).toBe('OFF');
  expect(before.seams.map((s: any) => s.seam).sort()).toEqual(['DOOR', 'WDF_ENTRY', 'WDF_RELEASE', 'WDF_ZONE']);

  const set = await call(owner.ctx, 'POST', '/api/seams', { seam: 'WDF_ENTRY', state: 'SIMULATED_ALLOW' });
  expect(set.status()).toBeLessThan(300);
  const after = await json(await call(owner.ctx, 'GET', '/api/seams'));
  const state = (k: string) => after.seams.find((s: any) => s.seam === k).state;
  expect(state('WDF_ENTRY')).toBe('SIMULATED_ALLOW');
  expect(state('WDF_ZONE')).toBe('UNKNOWN');      // entry does not imply zone access
  expect(state('WDF_RELEASE')).toBe('UNKNOWN');   // nor order release
  expect(state('DOOR')).toBe('UNKNOWN');
  expect(after.activation.activation).toBe('OFF'); // a simulation cannot activate the store
});

test('a vehicle on the lot camera does not open an issue', async () => {
  const owner = await createOwner('cam-vehicle');
  const res = await call(owner.ctx, 'POST', '/api/simulate/rhombus', { scenario: 'vehicle' });
  expect(res.status()).toBeLessThan(300);
  const s = await json(await call(owner.ctx, 'GET', '/api/store'));
  expect(s.situations.filter((x: any) => x.status === 'OPEN')).toHaveLength(0);
});

test('camera safety alert routes to the owner and cannot be delegated', async () => {
  const owner = await createOwner('cam-safety');
  await call(owner.ctx, 'POST', '/api/simulate/rhombus', { scenario: 'safety' });
  const s = await json(await call(owner.ctx, 'GET', '/api/store'));
  const cam = s.situations.filter((x: any) => x.source === 'CAMERA' && x.status === 'OPEN');
  expect(cam.length).toBeGreaterThanOrEqual(1);
  for (const x of cam) expect(x.route).toBe('OWNER');
  const catalog = await json<any[]>(await call(owner.ctx, 'GET', '/api/catalog'));
  for (const item of catalog.filter((c) => c.safety)) expect(item.locked).toBe(true);
});

test('replaying the same person sighting does not open a second issue', async () => {
  const owner = await createOwner('cam-dedupe');
  await call(owner.ctx, 'POST', '/api/simulate/rhombus', { scenario: 'person' });
  await call(owner.ctx, 'POST', '/api/simulate/rhombus', { scenario: 'person-later' });
  const s = await json(await call(owner.ctx, 'GET', '/api/store'));
  const open = s.situations.filter((x: any) => x.source === 'CAMERA' && x.status === 'OPEN');
  expect(open.length).toBeLessThanOrEqual(1);
});
