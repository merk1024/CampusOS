const express = require('express');
const rateLimit = require('express-rate-limit');

const router = express.Router();
const { auth } = require('../middleware/auth');
const { logSystemAudit } = require('../utils/platformOps');
const { captureMonitoringEvent } = require('../utils/monitoring');

// Client reports land in the tamper-evident audit log, so every field is
// coerced to text and capped, and each client gets a small budget of reports.
const clip = (value, max) => {
  if (value === undefined || value === null) return null;
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return text.length > max ? `${text.slice(0, max)}…` : text;
};

const reportLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: process.env.NODE_ENV === 'test' ? 1000 : 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many error reports. Please try again later.' }
});

router.post('/frontend-error', reportLimiter, auth, async (req, res) => {
  try {
    const payload = {
      route: clip(req.body?.route, 200),
      userAgent: clip(req.body?.userAgent, 300),
      errorName: clip(req.body?.errorName, 100),
      message: clip(req.body?.message, 500) || 'Unknown frontend error',
      stack: clip(req.body?.stack, 4000)
    };

    await logSystemAudit({
      entityType: 'frontend',
      entityId: req.user.id,
      action: 'client-error',
      summary: payload.message,
      details: payload,
      changedBy: req.user.id,
      requestId: req.requestId
    });

    await captureMonitoringEvent({
      source: 'frontend',
      message: payload.message,
      requestId: req.requestId,
      details: {
        userId: req.user.id,
        ...payload
      }
    });

    res.status(202).json({ accepted: true });
  } catch (error) {
    console.error('Frontend monitoring error:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
