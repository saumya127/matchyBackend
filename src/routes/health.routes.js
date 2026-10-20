import { Router } from "express";
import { isDatabaseConnected } from "../config/database.js";

const router = Router();

router.get("/", (_request, response) => {
  const databaseConnected = isDatabaseConnected();
  response.status(databaseConnected ? 200 : 503).json({
    status: databaseConnected ? "ok" : "degraded",
    database: databaseConnected ? "connected" : "disconnected",
  });
});

export default router;
