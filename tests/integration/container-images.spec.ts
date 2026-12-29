import { describe, expect, it } from "vitest";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { RedisContainer } from "@testcontainers/redis";
const POSTGRES =
  "postgres:17.11-bookworm@sha256:639ab7ceb90e13123085b741fb31ef493fba25463002f6da665352e7b534b652";
const REDIS =
  "redis:7.4.7-bookworm@sha256:976ab0f0939b78c06d802bcd3bea44c5142ea9a756a57b861e08819817f768c8";
describe("synthetic local container harness", () => {
  it("starts and tears down exact PostgreSQL and Redis images", async () => {
    const pg = await new PostgreSqlContainer(POSTGRES).start();
    const redis = await new RedisContainer(REDIS).start();
    try {
      expect(pg.getConnectionUri()).toMatch(/^postgres/);
      expect(redis.getConnectionUrl()).toMatch(/^redis/);
    } finally {
      await redis.stop();
      await pg.stop();
    }
  }, 120000);
});
