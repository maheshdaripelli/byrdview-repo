import { createRequire } from "node:module";

type RedisConn = {
  ping(): Promise<string>;
  publish(channel: string, message: string): Promise<number>;
  subscribe(channel: string): Promise<number>;
  unsubscribe(channel: string): Promise<number>;
  incr(key: string): Promise<number>;
  expire(key: string, seconds: number): Promise<number>;
  on(event: "message", listener: (channel: string, body: string) => void): void;
  on(event: "error", listener: (error: Error) => void): void;
  quit(): Promise<string>;
  duplicate(): RedisConn;
};

function noteRedis(error: unknown) {
  console.error("Redis", error instanceof Error ? error.message : error);
}

function holdRedisErrors(conn: RedisConn) {
  conn.on("error", noteRedis);
}

function connect(url: string): RedisConn {
  const require = createRequire(import.meta.url);
  const fromBull = createRequire(require.resolve("bullmq/package.json"));
  const loaded = fromBull("ioredis") as
    | (new (url: string, options: object) => RedisConn)
    | { default?: new (url: string, options: object) => RedisConn };
  const Ctor = typeof loaded === "function" ? loaded : loaded.default;
  if (!Ctor) throw new Error("REDIS_CLIENT_MISSING");
  return new Ctor(url, {
    maxRetriesPerRequest: 2,
    enableReadyCheck: true,
    connectTimeout: 10000,
  });
}

export type Bus = {
  ready: () => Promise<void>;
  publish: (channel: string, message: string) => Promise<void>;
  listen: (
    channel: string,
    listener: (message: string) => void,
  ) => Promise<() => void>;
  tick: (locationId: string) => Promise<number>;
  allowSignIn: (ip: string) => Promise<boolean>;
  allowPlatform: (ip: string) => Promise<boolean>;
  allowVisit: (ip: string) => Promise<boolean>;
  close: () => Promise<void>;
};

/** One publisher and one subscriber. Postgres remains the source of truth. */
export function createBus(url: string): Bus {
  const pub = connect(url);
  const sub = pub.duplicate();
  holdRedisErrors(pub);
  holdRedisErrors(sub);
  const listeners = new Map<string, Set<(message: string) => void>>();
  sub.on("message", (channel, message) => {
    for (const listener of listeners.get(channel) ?? []) listener(message);
  });

  return {
    async ready() {
      const pong = await pub.ping();
      if (pong !== "PONG") throw new Error("REDIS_UNAVAILABLE");
      await sub.ping();
    },
    async publish(channel, message) {
      await pub.publish(channel, message);
    },
    async listen(channel, listener) {
      let set = listeners.get(channel);
      if (!set) {
        set = new Set();
        listeners.set(channel, set);
        await sub.subscribe(channel);
      }
      set.add(listener);
      return async () => {
        set?.delete(listener);
        if (set && set.size === 0) {
          listeners.delete(channel);
          await sub.unsubscribe(channel);
        }
      };
    },
    async tick(locationId) {
      return pub.incr(`byrdview:seq:${locationId}`);
    },
    async allowSignIn(ip) {
      const key = `byrdview:signin:${ip}`;
      const count = await pub.incr(key);
      if (count === 1) await pub.expire(key, 600);
      return count <= 8;
    },
    async allowPlatform(ip) {
      const key = `byrdview:platform:${ip}`;
      const count = await pub.incr(key);
      if (count === 1) await pub.expire(key, 600);
      return count <= 8;
    },
    async allowVisit(ip) {
      const key = `byrdview:visit:${ip}`;
      const count = await pub.incr(key);
      if (count === 1) await pub.expire(key, 600);
      return count <= 30;
    },
    async close() {
      await Promise.all([sub.quit(), pub.quit()].map((done) => done.catch(noteRedis)));
    },
  };
}

export function locationChannel(locationId: string) {
  return `byrdview:location:${locationId}`;
}

export function talkChannel(token: string) {
  return `byrdview:talk:${token}`;
}
