process.env.LOG_LEVEL = "silent";

import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import app from "../src/app";
import {
  AIProviderError,
  openAIChatStream,
  type AIChatRequest,
} from "../src/services/aiServerService";
import { withServer } from "./helpers";

const servers: Server[] = [];

async function startUpstream(
  handler: Parameters<typeof createServer>[0],
): Promise<string> {
  const server = createServer(handler);
  servers.push(server);
  await new Promise<void>((resolve) =>
    server.listen(0, "127.0.0.1", resolve),
  );
  const { port } = server.address() as AddressInfo;
  return `http://127.0.0.1:${port}`;
}

after(async () => {
  await Promise.all(
    servers.map(
      (server) =>
        new Promise<void>((resolve) => {
          server.close(() => resolve());
          server.closeAllConnections?.();
        }),
    ),
  );
});

const chatRequest: AIChatRequest = {
  userId: "user-1",
  message: "hello",
  provider: "openai",
  model: "gpt-test",
  apiKey: "secret-key",
  toolCredentials: { github: { token: "tool-secret" } },
  context: [],
};

function readStream(stream: NodeJS.ReadableStream): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = "";

    stream.setEncoding("utf8");
    stream.on("data", (chunk) => {
      data += chunk;
    });
    stream.on("end", () => resolve(data));
    stream.on("error", reject);
  });
}

describe("openAIChatStream", () => {
  it("forwards the chat payload and resolves with the SSE stream", async () => {
    let receivedBody: Record<string, unknown> | null = null;
    let receivedPath: string | undefined;

    const baseUrl = await startUpstream((req, res) => {
      receivedPath = req.url;
      let body = "";

      req.setEncoding("utf8");
      req.on("data", (chunk) => {
        body += chunk;
      });
      req.on("end", () => {
        receivedBody = JSON.parse(body);
        res.writeHead(200, {
          "Content-Type": "text/event-stream; charset=utf-8",
        });
        res.write(
          'data: {"type":"token","content":"Hel"}\n\n',
        );
        res.end(
          'data: {"type":"token","content":"lo"}\n\ndata: {"type":"done","response":"Hello"}\n\n',
        );
      });
    });

    const upstream = await openAIChatStream(chatRequest, {
      baseUrl,
    });

    assert.equal(upstream.statusCode, 200);
    assert.match(
      upstream.contentType ?? "",
      /text\/event-stream/,
    );
    assert.equal(receivedPath, "/api/chat/stream");
    assert.equal(receivedBody?.message, "hello");
    assert.equal(receivedBody?.provider, "openai");
    assert.equal(receivedBody?.api_key, "secret-key");
    assert.deepEqual(receivedBody?.tool_credentials, {
      github: { token: "tool-secret" },
    });

    const text = await readStream(upstream.stream);

    assert.equal(
      text,
      'data: {"type":"token","content":"Hel"}\n\n' +
        'data: {"type":"token","content":"lo"}\n\n' +
        'data: {"type":"done","response":"Hello"}\n\n',
    );
  });

  it("turns non-2xx upstream responses into AIProviderError", async () => {
    const baseUrl = await startUpstream((req, res) => {
      req.resume();
      req.on("end", () => {
        res.writeHead(400, {
          "Content-Type": "application/json",
        });
        res.end(JSON.stringify({ detail: "Invalid API key" }));
      });
    });

    await assert.rejects(
      () => openAIChatStream(chatRequest, { baseUrl }),
      (error: unknown) =>
        error instanceof AIProviderError &&
        error.status === 400 &&
        error.message === "Invalid API key",
    );
  });

  it("uses a generic message when upstream error body is not JSON", async () => {
    const baseUrl = await startUpstream((req, res) => {
      req.resume();
      req.on("end", () => {
        res.writeHead(503);
        res.end("upstream down");
      });
    });

    await assert.rejects(
      () => openAIChatStream(chatRequest, { baseUrl }),
      (error: unknown) =>
        error instanceof AIProviderError &&
        error.status === 503 &&
        error.message === "AI server returned status 503",
    );
  });

  it("aborts the upstream request when the signal aborts mid-stream", async () => {
    let markClosed!: () => void;
    const upstreamClosed = new Promise<void>((resolve) => {
      markClosed = resolve;
    });

    const baseUrl = await startUpstream((req, res) => {
      req.resume();
      req.on("end", () => {
        res.writeHead(200, {
          "Content-Type": "text/event-stream",
        });
        res.write('data: {"type":"token","content":"Hel"}\n\n');
      });
      res.on("close", () => markClosed());
    });

    const controller = new AbortController();
    const upstream = await openAIChatStream(chatRequest, {
      baseUrl,
      signal: controller.signal,
    });

    const firstChunk = await new Promise<string>((resolve) => {
      upstream.stream.once("data", (chunk: Buffer) => {
        resolve(chunk.toString("utf8"));
      });
    });
    assert.match(firstChunk, /"Hel"/);

    controller.abort();

    const closed = await Promise.race([
      upstreamClosed.then(() => true),
      new Promise<boolean>((resolve) => {
        setTimeout(() => resolve(false), 2000).unref();
      }),
    ]);

    upstream.stream.destroy();
    assert.equal(closed, true);
  });

  it("rejects immediately when the signal is already aborted", async () => {
    const controller = new AbortController();
    controller.abort();

    await assert.rejects(
      () =>
        openAIChatStream(chatRequest, {
          baseUrl: "http://127.0.0.1:1",
          signal: controller.signal,
        }),
      (error: unknown) =>
        error instanceof Error && error.name === "AbortError",
    );
  });
});

describe("POST /api/chat/stream", () => {
  it("requires authentication before streaming", async () => {
    await withServer(app, async (baseUrl) => {
      const response = await fetch(
        `${baseUrl}/api/chat/stream`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message: "hello" }),
        },
      );
      const body = (await response.json()) as {
        error: string;
        requestId: string;
      };

      assert.equal(response.status, 401);
      assert.equal(body.error, "Missing authorization token");
      assert.ok(body.requestId.length > 0);
      assert.equal(
        response.headers.get("x-request-id"),
        body.requestId,
      );
    });
  });
});
