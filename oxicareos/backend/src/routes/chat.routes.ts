import { Router, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, AuthRequest, requireStaff } from '../middleware/auth.middleware';

const router = Router();
router.use(authenticate);
// Staff-only module. Patient accounts use the scoped /me routes.
router.use(requireStaff);

const createConversationSchema = z.object({
  recipientId: z.string().uuid().optional(),
  participantIds: z.array(z.string().uuid()).optional(),
  title: z.string().optional(),
  type: z.enum(['DIRECT', 'GROUP', 'SUPPORT']).default('DIRECT'),
});

const sendMessageSchema = z.object({
  content: z.string().min(1, 'Message content cannot be empty'),
  messageType: z.enum(['TEXT', 'IMAGE', 'FILE', 'SYSTEM']).default('TEXT'),
  fileUrl: z.string().url().optional(),
});

// GET /api/v1/chat/users - Search/list users available to chat with
router.get('/users', async (req: AuthRequest, res: Response) => {
  try {
    const search = req.query.search as string;

    const where: Record<string, unknown> = {
      id: { not: req.user!.id },
      isActive: true,
      // Staff messaging only: patient accounts are never listed here.
      role: { not: 'PATIENT' },
    };

    if (search) {
      where.OR = [
        { email: { contains: search, mode: 'insensitive' } },
        { profile: { firstName: { contains: search, mode: 'insensitive' } } },
        { profile: { lastName: { contains: search, mode: 'insensitive' } } },
      ];
    }

    const users = await prisma.user.findMany({
      where,
      select: {
        id: true,
        email: true,
        role: true,
        profile: { select: { firstName: true, lastName: true, avatar: true } },
      },
      take: 20,
    });

    res.json({ success: true, data: users });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch chat users' });
  }
});

// GET /api/v1/chat/conversations - List conversations for current user
router.get('/conversations', async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user!.id;

    const conversations = await prisma.conversation.findMany({
      where: {
        participants: {
          some: { userId },
        },
      },
      orderBy: { updatedAt: 'desc' },
      include: {
        participants: {
          include: {
            user: {
              select: {
                id: true,
                email: true,
                role: true,
                profile: { select: { firstName: true, lastName: true, avatar: true } },
              },
            },
          },
        },
        messages: {
          take: 1,
          orderBy: { createdAt: 'desc' },
          include: {
            sender: {
              select: {
                id: true,
                email: true,
                profile: { select: { firstName: true, lastName: true } },
              },
            },
          },
        },
      },
    });

    res.json({ success: true, data: conversations });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch conversations' });
  }
});

// POST /api/v1/chat/conversations - Start or get existing conversation
router.post('/conversations', async (req: AuthRequest, res: Response) => {
  try {
    const body = createConversationSchema.parse(req.body);
    const currentUserId = req.user!.id;

    const others = [...new Set([body.recipientId, ...(body.participantIds ?? [])])].filter((id): id is string => !!id && id !== currentUserId);
    if ((await prisma.user.count({ where: { id: { in: others }, isActive: true, role: { not: 'PATIENT' } } })) !== others.length) {
      res.status(400).json({ success: false, message: 'Messages can only be sent to active staff' });
      return;
    }

    if (body.type === 'DIRECT') {
      const recipientId = body.recipientId;
      if (!recipientId) {
        res.status(400).json({ success: false, message: 'recipientId is required for DIRECT chat' });
        return;
      }

      // Check if direct conversation already exists between these 2 users
      const existing = await prisma.conversation.findFirst({
        where: {
          type: 'DIRECT',
          AND: [
            { participants: { some: { userId: currentUserId } } },
            { participants: { some: { userId: recipientId } } },
          ],
        },
        include: {
          participants: {
            include: {
              user: {
                select: {
                  id: true,
                  email: true,
                  role: true,
                  profile: { select: { firstName: true, lastName: true, avatar: true } },
                },
              },
            },
          },
        },
      });

      if (existing) {
        res.json({ success: true, data: existing, message: 'Existing conversation returned' });
        return;
      }

      // Create new direct conversation
      const newConversation = await prisma.conversation.create({
        data: {
          type: 'DIRECT',
          participants: {
            create: [
              { userId: currentUserId },
              { userId: recipientId },
            ],
          },
        },
        include: {
          participants: {
            include: {
              user: {
                select: {
                  id: true,
                  email: true,
                  role: true,
                  profile: { select: { firstName: true, lastName: true, avatar: true } },
                },
              },
            },
          },
        },
      });

      res.status(201).json({ success: true, data: newConversation, message: 'Conversation created' });
      return;
    }

    // Group or Support conversation
    const participantIds = Array.from(new Set([currentUserId, ...(body.participantIds || [])]));

    const groupConversation = await prisma.conversation.create({
      data: {
        type: body.type,
        title: body.title || 'Group Chat',
        participants: {
          create: participantIds.map((id) => ({ userId: id })),
        },
      },
      include: {
        participants: {
          include: {
            user: {
              select: {
                id: true,
                email: true,
                role: true,
                profile: { select: { firstName: true, lastName: true, avatar: true } },
              },
            },
          },
        },
      },
    });

    res.status(201).json({ success: true, data: groupConversation });
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({ success: false, message: 'Validation failed', errors: error.errors });
      return;
    }
    res.status(500).json({ success: false, message: 'Failed to create conversation' });
  }
});

// GET /api/v1/chat/conversations/:id/messages - Get message history
router.get('/conversations/:id/messages', async (req: AuthRequest, res: Response) => {
  try {
    const conversationId = req.params.id as string;
    const limit = Math.max(1, Math.min(200, parseInt(req.query.limit as string, 10) || 50));
    const currentUserId = req.user!.id;

    // Ensure user is participant
    const isParticipant = await prisma.conversationParticipant.findUnique({
      where: {
        conversationId_userId: { conversationId, userId: currentUserId },
      },
    });

    if (!isParticipant) {
      res.status(403).json({ success: false, message: 'Access denied to this conversation' });
      return;
    }

    // Newest `limit` messages, returned oldest-first for display.
    const messages = await prisma.chatMessage.findMany({
      where: { conversationId },
      orderBy: { createdAt: 'desc' },
      take: limit,
      include: {
        sender: {
          select: {
            id: true,
            email: true,
            role: true,
            profile: { select: { firstName: true, lastName: true, avatar: true } },
          },
        },
      },
    });

    res.json({ success: true, data: messages.reverse() });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch messages' });
  }
});

// POST /api/v1/chat/conversations/:id/messages - Send message
router.post('/conversations/:id/messages', async (req: AuthRequest, res: Response) => {
  try {
    const conversationId = req.params.id as string;
    const body = sendMessageSchema.parse(req.body);
    const senderId = req.user!.id;

    // Check participation
    const isParticipant = await prisma.conversationParticipant.findUnique({
      where: {
        conversationId_userId: { conversationId, userId: senderId },
      },
    });

    if (!isParticipant) {
      res.status(403).json({ success: false, message: 'Access denied to this conversation' });
      return;
    }

    // Create message and update conversation in a transaction
    const [message] = await prisma.$transaction([
      prisma.chatMessage.create({
        data: {
          conversationId,
          senderId,
          content: body.content,
          messageType: body.messageType,
          fileUrl: body.fileUrl,
        },
        include: {
          sender: {
            select: {
              id: true,
              email: true,
              role: true,
              profile: { select: { firstName: true, lastName: true, avatar: true } },
            },
          },
        },
      }),
      prisma.conversation.update({
        where: { id: conversationId },
        data: {
          lastMessage: body.content,
          lastMessageAt: new Date(),
        },
      }),
    ]);

    // Emit Socket.IO real-time event to conversation room
    const io = req.app.get('io');
    if (io) {
      io.to(`chat:${conversationId}`).emit('chat:message', message);
    }

    res.status(201).json({ success: true, data: message });
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({ success: false, message: 'Validation failed', errors: error.errors });
      return;
    }
    res.status(500).json({ success: false, message: 'Failed to send message' });
  }
});

// PATCH /api/v1/chat/conversations/:id/read - Mark messages read
router.patch('/conversations/:id/read', async (req: AuthRequest, res: Response) => {
  try {
    const conversationId = req.params.id as string;
    const userId = req.user!.id;

    await Promise.all([
      prisma.conversationParticipant.update({
        where: { conversationId_userId: { conversationId, userId } },
        data: { lastReadAt: new Date() },
      }),
      prisma.chatMessage.updateMany({
        where: {
          conversationId,
          senderId: { not: userId },
          isRead: false,
        },
        data: { isRead: true },
      }),
    ]);

    res.json({ success: true, message: 'Messages marked as read' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to mark messages as read' });
  }
});

export default router;
