import { createClient } from "redis";

export const redis = createClient({
  url: process.env.REDIS_URL ?? "redis://127.0.0.1:6379",
});

// Register before connecting; otherwise an error can crash the process.
redis.on("error", (error) => {
  console.error("Redis eonrror:", error);
});

await redis.connect();