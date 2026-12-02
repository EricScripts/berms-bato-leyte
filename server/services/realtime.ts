import type { Response } from 'express';
import type { UserRole } from '../middleware/auth.js';

interface SseClient {
  id: string;
  userId: number;
  role: UserRole;
  agencyId: number | null;
  res: Response;
}

const clients = new Map<string, SseClient>();

export function addSseClient(client: SseClient): void {
  clients.set(client.id, client);
}

export function removeSseClient(id: string): void {
  clients.delete(id);
}

export interface BroadcastTarget {
  userId?: number | null;
  agencyId?: number | null;
  roles?: UserRole[];
}

export function broadcastEvent(event: string, data: unknown, target?: BroadcastTarget): void {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const client of clients.values()) {
    if (target) {
      let match = false;
      if (target.userId && client.userId === target.userId) match = true;
      if (target.agencyId && client.agencyId === target.agencyId && client.role === 'responder') match = true;
      if (target.roles && target.roles.includes(client.role)) match = true;
      if (!match) continue;
    }
    try {
      client.res.write(payload);
    } catch {
      clients.delete(client.id);
    }
  }
}
