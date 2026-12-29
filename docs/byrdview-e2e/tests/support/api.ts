import { APIRequestContext, APIResponse, expect, request as pwRequest } from '@playwright/test';

/** Shared helpers. Every test creates its own data so runs never depend on each other. */

export const BASE_URL = process.env.BASE_URL ?? 'https://byrdview.onrender.com';
export const PASSWORD = process.env.TEST_PASSWORD ?? 'Regression-Test-Pass-2026!';

let counter = 0;
const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function uniqueEmail(label: string): string {
  counter += 1;
  return `qa-${label}-${runId}-${counter}@example.com`;
}

/** Fictional US numbers (555-0100..0199 are reserved for fiction). */
export function fictionalPhone(): string {
  const n = Math.floor(Math.random() * 100).toString().padStart(2, '0');
  return `51255501${n}`;
}

export function uniqueStoreName(label = 'Store'): string {
  counter += 1;
  return `QA ${label} ${runId} ${counter}`;
}

const JSON_HEADERS = { accept: 'application/json', 'content-type': 'application/json' };

/** POST/GET with retry on 429 (rate limits) and 502/503 during cold start. */
export async function call(
  ctx: APIRequestContext,
  method: 'GET' | 'POST' | 'DELETE',
  url: string,
  data?: unknown,
): Promise<APIResponse> {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const res = await ctx.fetch(url, { method, headers: JSON_HEADERS, data: data === undefined ? undefined : JSON.stringify(data) });
    if (res.status() === 429) {
      await new Promise((r) => setTimeout(r, 20_000 * (attempt + 1)));
      continue;
    }
    if ((res.status() === 502 || res.status() === 504) && attempt < 3) {
      await new Promise((r) => setTimeout(r, 10_000));
      continue;
    }
    return res;
  }
  throw new Error(`Rate limited too long: ${method} ${url}`);
}

export async function json<T = any>(res: APIResponse): Promise<T> {
  try {
    return (await res.json()) as T;
  } catch {
    return {} as T;
  }
}

export interface Owner {
  ctx: APIRequestContext;
  email: string;
  name: string;
  storeName: string;
  slug: string;
  storeId: string;
}

/** Registers an operator and opens one store, via the same API the UI uses. */
export async function createOwner(label = 'owner', storeName = uniqueStoreName()): Promise<Owner> {
  const ctx = await pwRequest.newContext({ baseURL: BASE_URL });
  const email = uniqueEmail(label);
  const name = `QA ${label}`;
  const reg = await call(ctx, 'POST', '/api/register', { name, business: `QA Business ${label}`, email, password: PASSWORD });
  expect(reg.status(), 'operator registration').toBe(201);
  const store = await call(ctx, 'POST', '/api/onboarding/store', { name: storeName, city: 'Austin', address: '100 Test Lane' });
  expect(store.status(), 'store creation').toBe(201);
  const s = await json(await call(ctx, 'GET', '/api/store'));
  return { ctx, email, name, storeName, slug: s.store.slug, storeId: s.store.id };
}

export async function signIn(email: string): Promise<APIRequestContext> {
  const ctx = await pwRequest.newContext({ baseURL: BASE_URL });
  const res = await call(ctx, 'POST', '/api/session', { email, password: PASSWORD });
  expect(res.status(), 'sign in').toBe(200);
  return ctx;
}

export interface Customer {
  ctx: APIRequestContext;
  name: string;
  phone: string;
  slug: string;
}

/** A customer is a separate browser identity (own cookies) registered at a store. */
export async function createCustomer(slug: string, name = 'QA Customer', phone = fictionalPhone()): Promise<Customer> {
  const ctx = await pwRequest.newContext({ baseURL: BASE_URL });
  const res = await call(ctx, 'POST', `/api/places/${slug}/register`, { name, phone });
  expect([200, 201], 'customer registration').toContain(res.status());
  return { ctx, name, phone, slug };
}

export type ReportKind = 'WILL_NOT_START' | 'CARD_NO_START' | 'WET_FLOOR' | 'ACCESS_HELP';

export async function report(c: Customer, machineId: string | null, kind: ReportKind, text: string) {
  const res = await call(c.ctx, 'POST', `/api/places/${c.slug}/reports`, { machineId, kind, text });
  expect([200, 201], 'report accepted').toContain(res.status());
  return json<{ created: boolean; path: string }>(res);
}

export function tokenOf(path: string): string {
  return path.split('/').pop() as string;
}

export async function talk(ctx: APIRequestContext, path: string) {
  return json<{ title: string; state: string; closed: boolean; messages: { speaker: string; body: string; at: string }[] }>(
    await call(ctx, 'GET', `/api/talk/${tokenOf(path)}`),
  );
}

export async function storeOf(owner: Owner | APIRequestContext) {
  const ctx = 'ctx' in owner ? owner.ctx : owner;
  return json<any>(await call(ctx, 'GET', '/api/store'));
}

export async function situationFor(owner: Owner, machineId: string, kind?: string) {
  const s = await storeOf(owner);
  const found = s.situations.find((x: any) => x.machineId === machineId && (!kind || x.kind === kind) && x.status === 'OPEN');
  expect(found, `open situation for ${machineId} ${kind ?? ''}`).toBeTruthy();
  return found;
}

export async function followItems(owner: Owner) {
  return (await json<any>(await call(owner.ctx, 'GET', '/api/follow'))).items ?? [];
}

/** Turns a store name into the slug the demo currently derives (used to detect defect 13). */
export function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}
