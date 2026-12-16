const jwt = require('jsonwebtoken');
const db = require('../config/database');
const { getTokenFromRequest } = require('../utils/authCookies');
const {
  hasAdminAccess,
  canManageAcademicRecords,
  isStudentAccount
} = require('../utils/access');

const getActiveUserFilter = () => (
  db.client === 'postgres'
    ? 'is_active = TRUE'
    : 'is_active = 1'
);

const isJwtValidationError = (error) => (
  error?.name === 'JsonWebTokenError'
  || error?.name === 'TokenExpiredError'
  || error?.name === 'NotBeforeError'
);

// Verify JWT token
const auth = async (req, res, next) => {
  try {
    const token = getTokenFromRequest(req);
    
    if (!token) {
      return res.status(401).json({ error: 'No authentication token, access denied' });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    
    // Get user from database
    const user = await db.get(
      `SELECT id, email, name, role, student_id, group_name, subgroup_name, is_superadmin, session_version
       FROM users
       WHERE id = ? AND ${getActiveUserFilter()}`,
      [decoded.id]
    );

    if (!user) {
      return res.status(401).json({ error: 'User not found or inactive' });
    }

    if (!Number.isSafeInteger(decoded.sessionVersion)
        || decoded.sessionVersion !== Number(user.session_version)) {
      return res.status(401).json({ error: 'Session expired. Please sign in again.' });
    }

    req.user = user;
    if (hasAdminAccess(user)) {
      const factor = await db.get('SELECT enabled FROM mfa_factors WHERE user_id = ?', [user.id]);
      if ((Number(factor?.enabled) || require('../security/mfaConfig').requireAdminEnrollment()) && decoded.mfaVerified !== true) {
        return res.status(401).json({ error: 'Session expired. Please sign in again.' });
      }
      if (require('../security/mfaConfig').requireAdminEnrollment() && !Number(factor?.enabled)) {
        return res.status(401).json({ error: 'Session expired. Please sign in again.' });
      }
    }
    next();
  } catch (error) {
    console.error('Auth middleware error:', error);
    if (isJwtValidationError(error)) {
      return res.status(401).json({ error: 'Token is not valid' });
    }

    res.status(500).json({ error: 'Server error' });
  }
};

// Check if user is admin
const isAdmin = (req, res, next) => {
  if (!hasAdminAccess(req.user)) {
    return res.status(403).json({ error: 'Access denied. Admin only.' });
  }
  next();
};

// Check if user is teacher or admin
const isTeacherOrAdmin = (req, res, next) => {
  if (!canManageAcademicRecords(req.user)) {
    return res.status(403).json({ error: 'Access denied. Teachers and admins only.' });
  }
  next();
};

// Check if user is student
const isStudent = (req, res, next) => {
  if (!isStudentAccount(req.user)) {
    return res.status(403).json({ error: 'Access denied. Students only.' });
  }
  next();
};

module.exports = { auth, isAdmin, isTeacherOrAdmin, isStudent };
