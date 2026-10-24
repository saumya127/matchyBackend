import { Router } from "express";
import { requireAccessToken } from "../middleware/auth.middleware.js";
import {
  callLlm,
  deleteLlmCredential,
  getProviderModels,
  listLlmProviders,
  saveLlmCredential,
} from "../controllers/llm.controller.js";

const router = Router();

router.use(requireAccessToken);
router.get("/providers", listLlmProviders);
router.post("/providers/:provider/models", getProviderModels);
router.put("/credentials/:provider", saveLlmCredential);
router.delete("/credentials/:provider", deleteLlmCredential);
router.delete("/credentials/:provider/:credentialId", deleteLlmCredential);
router.post("/chat", callLlm);

export default router;
