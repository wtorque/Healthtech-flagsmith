import { Server as SocketIOServer, Socket } from 'socket.io';

export function setupSocket(io: SocketIOServer): void {
  io.on('connection', (socket: Socket) => {
    console.log(`[Socket] Client connected: ${socket.id}`);

    // Join user-specific room
    socket.on('join:user', (userId: string) => {
      socket.join(`user:${userId}`);
      console.log(`[Socket] User ${userId} joined their room`);
    });

    // Join department room
    socket.on('join:department', (departmentId: string) => {
      socket.join(`department:${departmentId}`);
    });

    // Join role room
    socket.on('join:role', (role: string) => {
      socket.join(`role:${role}`);
    });

    // Join chat conversation room
    socket.on('chat:join', (conversationId: string) => {
      socket.join(`chat:${conversationId}`);
      console.log(`[Socket] Client ${socket.id} joined chat room: ${conversationId}`);
    });

    // Leave chat room
    socket.on('chat:leave', (conversationId: string) => {
      socket.leave(`chat:${conversationId}`);
    });

    // User typing indicator
    socket.on('chat:typing', (data: { conversationId: string; userId: string; isTyping: boolean }) => {
      socket.to(`chat:${data.conversationId}`).emit('chat:typing', data);
    });

    socket.on('disconnect', () => {
      console.log(`[Socket] Client disconnected: ${socket.id}`);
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

// Helper: broadcast to all connected clients
export function broadcast(io: SocketIOServer, event: string, data: unknown): void {
  io.emit(event, data);
}
