import { Router, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { getFlagProvider } from '../lib/flagsmith/client';
import { ollamaEnabled } from '../lib/ai/ollama-transport';
import { ChatBody } from '../lib/symptom/contract';
import { SymptomChatError, symptomChat } from '../lib/symptom/chat';

/**
 * Public symptom check (no account). See docs/symptom-chat.md.
 *
 * - Nothing is stored and request bodies are never logged.
 * - Flags come from the Flagsmith ENVIRONMENT (no identity, no traits) because visitors are anonymous.
 * - Red flags and urgency floors are decided in code (lib/symptom/safety.ts), before and after the model.
 */
const router = Router();

const chatLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: Number(process.env.SYMPTOM_CHAT_RATE_LIMIT) || 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, code: 'RATE_LIMITED', message: 'Too many messages. Please wait a few minutes and try again.' },
});

// GET /api/v1/symptom-chat/status — what the public page may show
router.get('/status', async (_req: Request, res: Response) => {
  const flags = await getFlagProvider().getEnvironmentFlags();
  res.json({
    success: true,
    data: {
      enabled: flags.symptom_chat.enabled,
      voice: flags.symptom_chat.enabled && flags.symptom_chat_voice.enabled,
      signup: flags.patient_signup.enabled,
      ai: ollamaEnabled(),
    },
  });
});

// POST /api/v1/symptom-chat
router.post('/', chatLimiter, async (req: Request, res: Response) => {
  const flags = await getFlagProvider().getEnvironmentFlags();
  if (!flags.symptom_chat.enabled) {
    res.status(404).json({ success: false, code: 'FEATURE_DISABLED', message: 'This feature is not available.' });
    return;
  }
  try {
    // Cheap shape check first, so an oversized array is never walked by zod (see review #6).
    const msgs = (req.body as { messages?: unknown } | undefined)?.messages;
    if (!Array.isArray(msgs) || msgs.length > 14) {
      res.status(400).json({ success: false, code: 'VALIDATION', message: 'Invalid request', errors: ['messages'] });
      return;
    }
    const body = ChatBody.parse(req.body);
    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) controller.abort(); // client left: stop the model call
    });
    const result = await symptomChat(body, undefined, { key: req.ip, signal: controller.signal });
    res.json({ success: true, data: result });
  } catch (error) {
    if (error instanceof z.ZodError) {
      // Field paths only; never echo the submitted text back.
      res.status(400).json({ success: false, code: 'VALIDATION', message: 'Invalid request', errors: error.errors.map((e) => e.path.join('.')) });
      return;
    }
    if (error instanceof SymptomChatError && error.code === 'BUSY') {
      res.status(503).json({ success: false, code: 'BUSY', message: 'Many people are using the symptom check right now. Please try again in a minute.' });
      return;
    }
    res.status(503).json({ success: false, code: 'AI_UNAVAILABLE', message: 'The symptom check could not answer right now. Please try again.' });
  }
});

export default router;
