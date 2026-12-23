import { Router, type Request } from "express";
import { z } from "zod";
import type { Db } from "@paperclipai/db";
import { forbidden, unauthorized } from "../errors.js";
import { canReadMemorySpace, canWriteMemorySpace, companyMemoryService, type MemoryReader } from "../services/company-memory.js";
import { assertBoard, assertCompanyAccess } from "./authz.js";

const space = z.string().min(1).max(120);
const listQuery = z.object({ space, offset: z.coerce.number().int().min(0).max(100_000).default(0) });
const searchQuery = z.object({ q: z.string().trim().min(1).max(500), space: space.optional() });
const saveBody = z.object({ space, text: z.string().trim().min(3).max(3000) });

function readerFor(req: Request, companyId: string): MemoryReader {
  assertCompanyAccess(req, companyId);
  if (req.actor.type === "agent") {
    if (!req.actor.agentId) throw unauthorized("Agent authentication required");
    return { kind: "agent", agentId: req.actor.agentId };
  }
  assertBoard(req);
  return { kind: "board" };
}

export function companyMemoryRoutes(db: Db, service = companyMemoryService(db)) {
  const router = Router();

  router.get("/companies/:companyId/memory", async (req, res) => {
    const companyId = req.params.companyId as string;
    res.json(await service.overview(companyId, readerFor(req, companyId)));
  });

  router.get("/companies/:companyId/memory/insights", async (req, res) => {
    const companyId = req.params.companyId as string;
    res.json(await service.insights(companyId, readerFor(req, companyId)));
  });

  router.get("/companies/:companyId/memory/items", async (req, res) => {
    const companyId = req.params.companyId as string;
    const reader = readerFor(req, companyId);
    const query = listQuery.parse(req.query);
    if (!canReadMemorySpace(reader, query.space)) throw forbidden("This memory belongs to another agent");
    res.json(await service.list(companyId, query.space, query.offset));
  });

  router.get("/companies/:companyId/memory/search", async (req, res) => {
    const companyId = req.params.companyId as string;
    const reader = readerFor(req, companyId);
    const query = searchQuery.parse(req.query);
    if (query.space && !canReadMemorySpace(reader, query.space)) throw forbidden("This memory belongs to another agent");
    res.json(await service.search(companyId, reader, query.q, query.space));
  });

  router.post("/companies/:companyId/memory/items", async (req, res) => {
    const companyId = req.params.companyId as string;
    const reader = readerFor(req, companyId);
    const body = saveBody.parse(req.body);
    if (!canWriteMemorySpace(reader, body.space)) throw forbidden("You can't save memories here");
    await service.save(companyId, body.space, body.text, reader.kind === "agent" ? "Saved by an agent in Paperclip" : "Saved by a person in Paperclip");
    res.status(202).json({ saved: true });
  });

  router.delete("/companies/:companyId/memory/items/:itemId", async (req, res) => {
    const companyId = req.params.companyId as string;
    readerFor(req, companyId);
    assertBoard(req);
    await service.forget(companyId, space.parse(req.query.space), req.params.itemId as string);
    res.json({ forgotten: true });
  });

  return router;
}
