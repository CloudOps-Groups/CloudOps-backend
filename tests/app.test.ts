import { describe, it } from "node:test";
import assert from "node:assert/strict";
import app from "../src/app";

describe("CloudOps API", () => {
  it("returns 404 for an unknown route", async () => {
    const server = app.listen(0);
    await new Promise<void>((resolve) => server.once("listening", resolve));
    const { port } = server.address() as { port: number };

    try {
      const response = await fetch(
        `http://127.0.0.1:${port}/does-not-exist`,
      );
      assert.equal(response.status, 404);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
