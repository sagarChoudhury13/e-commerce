import express from "express";
import type {Express} from "express";
import {PORT} from "./secrets.ts";
import rootRouter from "./routes/index.ts";
import { errorMiddleware } from "./middleware/error.ts";
import { disconnectDb } from "./db/prisma.ts";
import cors from 'cors';

const app : Express = express();

app.use(express.json());
app.use(cors({
  origin: ['http://localhost:3000',
    'https://shop-xyz-ecommerce.vercel.app',
    'https://shop-xyz-ecommerce-git-main-sagar-1afd.vercel.app'],
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
}))
app.use('/api', rootRouter);

app.use(errorMiddleware);

const server = app.listen(PORT, () => console.log(`Server running on port ${PORT}`));

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal} received, shutting down...`);
  server.close(async () => {
    await disconnectDb().catch(() => {});
    process.exit(0);
  });
  // Don't hang forever on open keep-alive connections.
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
