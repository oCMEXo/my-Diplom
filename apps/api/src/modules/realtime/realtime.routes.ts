import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { presenceFileMessageSchema } from "@collab/shared";
import { hub } from "../../lib/hub.js";
import { notePresence, recordActive } from "../../lib/usage.js";
import { authorizePresence, presenceUser } from "./realtime.service.js";

const querySchema = z.object({
  token: z.string().min(1),
  projectId: z.string().uuid(),
});

export const CLOSE_UNAUTHORIZED = 4401;
export const CLOSE_FORBIDDEN = 4403;

export const realtimeRoutes: FastifyPluginAsync = async (app) => {
  app.get("/ws", { websocket: true }, async (socket, request) => {
    const parsed = querySchema.safeParse(request.query);
    if (!parsed.success) {
      socket.close(CLOSE_UNAUTHORIZED, "invalid query");
      return;
    }

    const access = await authorizePresence(parsed.data.token, parsed.data.projectId);
    if (!access.ok) {
      if (access.reason === "unauthorized") socket.close(CLOSE_UNAUTHORIZED, "invalid token");
      else socket.close(CLOSE_FORBIDDEN, "not a project member");
      return;
    }
    const { userId } = access;

    if (socket.readyState !== socket.OPEN) return;

    const user = await presenceUser(userId);
    if (socket.readyState !== socket.OPEN) return;

    const projectId = parsed.data.projectId;
    const subscription = hub.subscribe(projectId, socket, user);
    recordActive(userId);
    notePresence(projectId, hub.presence(projectId).length);
    const unsubscribe = () => {
      subscription();
      notePresence(projectId, hub.presence(projectId).length);
    };
    socket.on("message", (raw: Buffer) => {
      try {
        const message = presenceFileMessageSchema.safeParse(JSON.parse(raw.toString()));
        if (message.success) hub.setFile(parsed.data.projectId, socket, message.data.fileId);
      } catch {
      }
    });
    socket.on("close", unsubscribe);
    socket.on("error", unsubscribe);
  });
};
