import app from "./app";
import { env } from "./config/env";
import { connectDatabase } from "./config/db";
import { logger } from "./lib/logger";

async function start() {
  await connectDatabase();

  app.listen(env.port, () => {
    logger.info("CloudOps API started", {
      port: env.port,
      url: `http://localhost:${env.port}`,
    });
  });
}

start().catch((error) => {
  logger.error("Failed to start CloudOps API", error);
  process.exit(1);
});
