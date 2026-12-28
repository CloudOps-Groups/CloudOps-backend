import express from "express";
import cors from "cors";

import { env } from "./config/env";
import { query } from "./config/db";
import { HEALTH_SQL } from "./sql/health";

import authRouter from "./api/auth";
import modelsRouter from "./api/models";
import modelTokensRouter from "./api/modelTokens";
import toolSecretsRouter from "./api/toolSecrets";
import chatsRouter from "./api/chats";
import aiRouter from "./api/ai";
import toolsRouter from "./api/tools";
import statusRouter from "./api/status";

const app = express();

app.use(
  cors({
    origin: env.frontendUrl,
  }),
);

app.use(express.json());

app.get("/health", async (_req, res) => {
  try {
    await query(HEALTH_SQL, "healthCheck");
  } catch (error) {
    console.error("Health check failed:", error);

    return res.status(500).json({
      status: "error",
      supabase: false,
    });
  }

  return res.json({
    status: "ok",
    supabase: true,
  });
});

app.use("/api/status", statusRouter);
app.use("/api/auth", authRouter);
app.use("/api/models", modelsRouter);
app.use("/api/model-tokens", modelTokensRouter);
app.use("/api/tool-secrets", toolSecretsRouter);
app.use("/api/chats", chatsRouter);
app.use("/api", aiRouter);
app.use("/api/tools", toolsRouter);

export default app;
