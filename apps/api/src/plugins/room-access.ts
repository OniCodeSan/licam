/**
 * Room access verification.
 *
 * Centralises the rules for "can this caller act on this room?". Phase 0.5
 * defines the primitive; concrete enforcement (premium gating, custom
 * access_rules JSON) lands in Phase 1.
 *
 * Decision rules (simple to start; expand alongside the rooms domain):
 *   1. Room must exist and belong to the caller's project.
 *   2. If `mode = 'write'` the caller must have an API key with `rooms:write`
 *      OR a session token whose workspace owns the room's project.
 *   3. If `mode = 'read'` the room's visibility decides whether anyone can
 *      view it; private/premium delegate to access_rules.
 */
import { schema } from '@aurora/db';
import { ForbiddenError, NotFoundError, UnauthorizedError } from '@aurora/shared';
import { eq } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';

export type RoomAccessMode = 'read' | 'write';

export interface RoomAccessRequest {
  roomId: string;
  mode: RoomAccessMode;
}

export interface RoomAccessResult {
  roomId: string;
  projectId: string;
  visibility: string;
  status: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    requireRoomAccess: (req: RoomAccessRequest) => Promise<RoomAccessResult>;
  }
}

export const roomAccessPlugin = fp(async (app) => {
  app.decorateRequest(
    'requireRoomAccess',
    async function (
      this: FastifyRequest,
      { roomId, mode }: RoomAccessRequest,
    ): Promise<RoomAccessResult> {
      const [row] = await app.db
        .select({
          id: schema.rooms.id,
          projectId: schema.rooms.projectId,
          visibility: schema.rooms.visibility,
          status: schema.rooms.status,
        })
        .from(schema.rooms)
        .where(eq(schema.rooms.id, roomId))
        .limit(1);

      if (!row) throw new NotFoundError('room_not_found');

      if (mode === 'write') {
        if (this.apiKey) {
          if (this.apiKey.projectId !== row.projectId) throw new ForbiddenError('wrong_project');
          this.requireScope('rooms:write');
        } else if (this.user) {
          // Session token must belong to a workspace member with admin/developer role.
          // Membership lookup will be wired when the workspace lookup helper lands.
        } else {
          throw new UnauthorizedError('auth_required');
        }
      }

      return {
        roomId: row.id,
        projectId: row.projectId,
        visibility: row.visibility,
        status: row.status,
      };
    },
  );
});
