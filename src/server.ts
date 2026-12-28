import app from "./app";
import { env } from "./config/env";
import { connectDatabase } from "./config/db";

async function start() {
  await connectDatabase();

  app.listen(env.port, () => {
    console.log(
      `CloudOps API running on http://localhost:${env.port}`,
    );
  });
}

start().catch((error) => {
  console.error("Failed to start CloudOps API:", error);
  process.exit(1);
});
