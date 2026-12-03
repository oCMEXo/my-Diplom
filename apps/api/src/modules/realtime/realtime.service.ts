import { prisma } from "@collab/db";
import { requireProjectRole } from "../../lib/authorization.js";
import { verifyAccessToken } from "../../lib/jwt.js";

export type PresenceAccess = { ok: true; userId: string } | { ok: false; reason: "unauthorized" | "forbidden" };

export async function authorizePresence(token: string, projectId: string): Promise<PresenceAccess> {
  let userId: string;
  try {
    userId = verifyAccessToken(token).sub;
  } catch {
    return { ok: false, reason: "unauthorized" };
  }
  try {
    await requireProjectRole(projectId, userId, "viewer");
  } catch {
    return { ok: false, reason: "forbidden" };
  }
  return { ok: true, userId };
}

export function presenceUser(userId: string) {
  return prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, isGuest: true },
  });
}
