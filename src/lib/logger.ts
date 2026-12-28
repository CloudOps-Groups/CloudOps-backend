type LogLevel = "info" | "warn" | "error";

const REDACTED = "[REDACTED]";
const MAX_DEPTH = 5;
const SENSITIVE_KEY =
  /(authorization|password|secret|token|apikey|api_key|credential|cookie)/i;

export function serializeError(error: Error): Record<string, unknown> {
  return {
    name: error.name,
    message: error.message,
    stack: error.stack,
  };
}

export function redact(value: unknown, depth = 0): unknown {
  if (value instanceof Error) {
    return serializeError(value);
  }

  if (value === null || typeof value !== "object") {
    return typeof value === "bigint" ? value.toString() : value;
  }

  if (depth >= MAX_DEPTH) {
    return "[Truncated]";
  }

  if (Array.isArray(value)) {
    return value.map((item) => redact(item, depth + 1));
  }

  const output: Record<string, unknown> = {};

  for (const [key, nested] of Object.entries(
    value as Record<string, unknown>,
  )) {
    output[key] = SENSITIVE_KEY.test(key)
      ? REDACTED
      : redact(nested, depth + 1);
  }

  return output;
}

function write(
  level: LogLevel,
  message: string,
  meta?: unknown,
): void {
  if (process.env.LOG_LEVEL === "silent") {
    return;
  }

  const entry: Record<string, unknown> = {
    time: new Date().toISOString(),
    level,
    message,
  };

  if (meta !== undefined) {
    entry.meta =
      meta instanceof Error
        ? { error: serializeError(meta) }
        : redact(meta);
  }

  const line = `${JSON.stringify(entry)}\n`;

  if (level === "error") {
    process.stderr.write(line);
  } else {
    process.stdout.write(line);
  }
}

/**
 * Minimal structured JSON logger.
 * Sensitive keys (tokens, secrets, credentials, passwords) are redacted.
 */
export const logger = {
  info(message: string, meta?: unknown): void {
    write("info", message, meta);
  },
  warn(message: string, meta?: unknown): void {
    write("warn", message, meta);
  },
  error(message: string, meta?: unknown): void {
    write("error", message, meta);
  },
};
