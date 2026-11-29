import { Server as SocketIOServer, Socket } from 'socket.io';
import { prisma } from './prisma';
import { resolveUserFromToken, UserRole } from '../middleware/auth.middleware';

/**
 * Real-time channel. Every connection must present a valid access token (handshake `auth.token`,
 * `Authorization: Bearer`, or the httpOnly `accessToken` cookie). Rooms are assigned by the SERVER
 * from the verified user — clients cannot join arbitrary user/role rooms. Chat rooms require
 * participation in the conversation. Events carry ids only; details are fetched over authorised REST.
 */
type SocketUser = { id: string; role: UserRole };

const cookieToken = (cookieHeader?: string): string | undefined =>
  cookieHeader
    ?.split(';')
    .map((c) => c.trim())
    .find((c) => c.startsWith('accessToken='))
    ?.slice('accessToken='.length);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function setupSocket(io: SocketIOServer): void {
  io.use(async (socket, next) => {
    try {
      const header = socket.handshake.headers.authorization;
      const token =
        (typeof socket.handshake.auth?.token === 'string' ? socket.handshake.auth.token : undefined) ??
        (header?.startsWith('Bearer ') ? header.slice(7) : undefined) ??
        cookieToken(socket.handshake.headers.cookie);
      const user = await resolveUserFromToken(token);
      if (!user) return next(new Error('unauthorized'));
      (socket.data as { user: SocketUser }).user = { id: user.id, role: user.role };
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });

  io.on('connection', (socket: Socket) => {
    const user = (socket.data as { user: SocketUser }).user;
    void socket.join(`user:${user.id}`);
    void socket.join(`role:${user.role}`);

    const isParticipant = async (conversationId: unknown) =>
      typeof conversationId === 'string' &&
      UUID.test(conversationId) &&
      !!(await prisma.conversationParticipant
        .findFirst({ where: { conversationId, userId: user.id }, select: { id: true } })
        .catch(() => null));

    socket.on('chat:join', async (conversationId: unknown) => {
      if (await isParticipant(conversationId)) void socket.join(`chat:${conversationId as string}`);
    });

    socket.on('chat:leave', (conversationId: unknown) => {
      if (typeof conversationId === 'string') void socket.leave(`chat:${conversationId}`);
    });

    // Typing indicator: the sender id comes from the verified socket, never from the payload.
    socket.on('chat:typing', (data: { conversationId?: unknown; isTyping?: unknown }) => {
      const conversationId = data?.conversationId;
      if (typeof conversationId !== 'string' || !socket.rooms.has(`chat:${conversationId}`)) return;
      socket.to(`chat:${conversationId}`).emit('chat:typing', { conversationId, userId: user.id, isTyping: data.isTyping === true });
    });
  });
}

// Helper: emit notification to specific user
export function emitToUser(io: SocketIOServer, userId: string, event: string, data: unknown): void {
  io.to(`user:${userId}`).emit(event, data);
}

// Helper: emit to all users of a role
export function emitToRole(io: SocketIOServer, role: string, event: string, data: unknown): void {
  io.to(`role:${role}`).emit(event, data);
}
