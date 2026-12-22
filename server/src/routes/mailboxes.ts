import { Router } from "express";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@paperclipai/db";
import { agents } from "@paperclipai/db";
import { MAILBOX_BOXES, UNADDRESSED_MAILBOX } from "@paperclipai/shared";
import { forbidden, notFound, unauthorized } from "../errors.js";
import { mailboxService, type MailboxOwner } from "../services/mailboxes.js";
import { assertBoard, assertCompanyAccess } from "./authz.js";

const listQuery = z.object({
  box: z.enum(MAILBOX_BOXES).default("inbox"),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).max(10_000).default(0),
});
const ownerParam = z.union([z.literal("me"), z.literal(UNADDRESSED_MAILBOX), z.string().uuid()]);

export function mailboxRoutes(db: Db) {
  const router = Router();
  const mailboxes = mailboxService(db);

  router.get("/companies/:companyId/mailboxes", async (req, res) => {
    const companyId = req.params.companyId as string;
    assertCompanyAccess(req, companyId);
    assertBoard(req);
    if (!req.actor.userId) throw forbidden("User context required");
    res.json(await mailboxes.summary(companyId, req.actor.userId, req.actor));
  });

  // "me" is the caller's own mailbox. People may also open any agent's mailbox;
  // another person's mailbox is never readable here.
  router.get("/companies/:companyId/mailboxes/:owner", async (req, res) => {
    const companyId = req.params.companyId as string;
    assertCompanyAccess(req, companyId);
    assertBoard(req);
    if (!req.actor.userId) throw forbidden("User context required");
    const ownerId = ownerParam.parse(req.params.owner);
    let owner: MailboxOwner;
    if (ownerId === "me") owner = { kind: "user", userId: req.actor.userId };
    else if (ownerId === UNADDRESSED_MAILBOX) owner = { kind: UNADDRESSED_MAILBOX };
    else {
      const [agent] = await db.select({ id: agents.id }).from(agents)
        .where(and(eq(agents.id, ownerId), eq(agents.companyId, companyId))).limit(1);
      if (!agent) throw notFound("Mailbox not found");
      owner = { kind: "agent", agentId: agent.id };
    }
    res.json(await mailboxes.list(companyId, owner, req.actor, listQuery.parse(req.query)));
  });

  router.get("/agents/me/mailbox", async (req, res) => {
    if (req.actor.type !== "agent" || !req.actor.agentId || !req.actor.companyId) {
      throw unauthorized("Agent authentication required");
    }
    res.json(await mailboxes.list(
      req.actor.companyId, { kind: "agent", agentId: req.actor.agentId }, req.actor, listQuery.parse(req.query),
    ));
  });

  return router;
}
