import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";

import { logger, redact, serializeError } from "../src/lib/logger";

const originalStdoutWrite = process.stdout.write;
const originalStderrWrite = process.stderr.write;
const originalLogLevel = process.env.LOG_LEVEL;

function captureStream(
  stream: NodeJS.WriteStream,
  run: () => void,
): string[] {
  const chunks: string[] = [];

  stream.write = ((chunk: unknown) => {
    chunks.push(String(chunk));
    return true;
  }) as typeof stream.write;

  try {
    run();
  } finally {
    stream.write =
      stream === process.stdout
        ? originalStdoutWrite
        : originalStderrWrite;
  }

  return chunks;
}

beforeEach(() => {
  delete process.env.LOG_LEVEL;
});

afterEach(() => {
  process.stdout.write = originalStdoutWrite;
  process.stderr.write = originalStderrWrite;

  if (originalLogLevel === undefined) {
    delete process.env.LOG_LEVEL;
  } else {
    process.env.LOG_LEVEL = originalLogLevel;
  }
});

describe("structured logger", () => {
  it("writes a single JSON line to stdout for info logs", () => {
    const chunks = captureStream(process.stdout, () => {
      logger.info("Request completed", {
        requestId: "req-1",
        status: 200,
      });
    });

    assert.equal(chunks.length, 1);
    assert.ok(chunks[0].endsWith("\n"));

    const entry = JSON.parse(chunks[0]);
    assert.equal(entry.level, "info");
    assert.equal(entry.message, "Request completed");
    assert.deepEqual(entry.meta, {
      requestId: "req-1",
      status: 200,
    });
    assert.ok(!Number.isNaN(Date.parse(entry.time)));
  });

  it("writes warn logs with the right level", () => {
    const chunks = captureStream(process.stdout, () => {
      logger.warn("Readiness check failed", { ok: false });
    });

    const entry = JSON.parse(chunks[0]);
    assert.equal(entry.level, "warn");
    assert.deepEqual(entry.meta, { ok: false });
  });

  it("writes error logs with serialized Error objects to stderr", () => {
    const error = new Error("something broke");

    const chunks = captureStream(process.stderr, () => {
      logger.error("Request failed", error);
    });

    assert.equal(chunks.length, 1);

    const entry = JSON.parse(chunks[0]);
    assert.equal(entry.level, "error");
    assert.equal(entry.message, "Request failed");
    assert.equal(entry.meta.error.name, "Error");
    assert.equal(entry.meta.error.message, "something broke");
    assert.ok(entry.meta.error.stack);
  });

  it("redacts sensitive keys recursively", () => {
    const chunks = captureStream(process.stdout, () => {
      logger.info("Sensitive payload", {
        token: "secret-token",
        nested: {
          authorization: "Bearer abc",
          password: "hunter2",
          apiKey: "key-123",
          api_key: "key-456",
          credentials: { a: 1 },
          cookie: "sid=1",
          keep: "visible",
          list: [{ credential: "c" }],
        },
      });
    });

    const entry = JSON.parse(chunks[0]);
    assert.equal(entry.meta.token, "[REDACTED]");
    assert.equal(entry.meta.nested.authorization, "[REDACTED]");
    assert.equal(entry.meta.nested.password, "[REDACTED]");
    assert.equal(entry.meta.nested.apiKey, "[REDACTED]");
    assert.equal(entry.meta.nested.api_key, "[REDACTED]");
    assert.equal(entry.meta.nested.credentials, "[REDACTED]");
    assert.equal(entry.meta.nested.cookie, "[REDACTED]");
    assert.equal(entry.meta.nested.keep, "visible");
    assert.equal(entry.meta.nested.list[0].credential, "[REDACTED]");
  });

  it("redact serializes nested Error instances and handles bigint", () => {
    const redacted = redact({
      error: new Error("nested"),
      count: 10n,
    }) as { error: { message: string; stack?: string }; count: string };

    assert.equal(redacted.error.message, "nested");
    assert.ok(redacted.error.stack);
    assert.equal(redacted.count, "10");
  });

  it("serializeError keeps name, message and stack", () => {
    const serialized = serializeError(new TypeError("bad type"));

    assert.equal(serialized.name, "TypeError");
    assert.equal(serialized.message, "bad type");
    assert.equal(typeof serialized.stack, "string");
  });

  it("writes nothing when LOG_LEVEL is silent", () => {
    process.env.LOG_LEVEL = "silent";

    const chunks = captureStream(process.stdout, () => {
      logger.info("ignored");
    });

    assert.equal(chunks.length, 0);
  });
});
