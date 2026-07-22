const express = require('express');
const router = express.Router();
const { body } = require('express-validator');
const { protect } = require('../middleware/auth');
const validate = require('../middleware/validate');
const User = require('../models/User');

// GET /api/users/profile
router.get('/profile', protect, async (req, res) => {
  try {
    res.json({ user: req.user.toSafeObject() });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// PUT /api/users/profile
router.put('/profile', protect, [
  body('name').optional().trim().isLength({ min: 2, max: 100 }).withMessage('Name must be 2-100 chars'),
  body('age').optional().isInt({ min: 13, max: 120 }).withMessage('Age must be 13-120'),
  body('gender').optional().isIn(['male', 'female', 'non-binary', 'prefer-not-to-say', ''])
], validate, async (req, res) => {
  try {
    // Whitelist allowed fields to prevent mass assignment
    const allowed = ['name', 'avatar', 'age', 'gender', 'location', 'emergencyContact', 'preferences'];
    const updates = {};
    allowed.forEach(field => {
      if (req.body[field] !== undefined) updates[field] = req.body[field];
    });

    const user = await User.findByIdAndUpdate(
      req.user._id,
      { $set: updates },
      { new: true, runValidators: true }
    );
    if (!user) return res.status(404).json({ error: 'User not found.' });
    res.json({ user: user.toSafeObject() });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// PUT /api/users/password
router.put('/password', protect, [
  body('currentPassword').notEmpty().withMessage('Current password required'),
  body('newPassword')
    .isLength({ min: 8 })
    .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/)
    .withMessage('New password must be at least 8 chars with uppercase, lowercase, and number')
], validate, async (req, res) => {
  try {
    // Re-fetch with password field
    const user = await User.findById(req.user._id);
    if (!user) return res.status(404).json({ error: 'User not found.' });

    const isMatch = await user.comparePassword(req.body.currentPassword);
    if (!isMatch) {
      return res.status(400).json({ error: 'Current password is incorrect.' });
    }

    // Prevent reusing the same password
    const isSame = await user.comparePassword(req.body.newPassword);
    if (isSame) {
      return res.status(400).json({ error: 'New password must be different from current password.' });
    }

    user.password = req.body.newPassword;
    await user.save();
    res.json({ message: 'Password updated successfully.' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE /api/users/account — GDPR anonymisation
router.delete('/account', protect, [
  body('password').notEmpty().withMessage('Password confirmation required')
], validate, async (req, res) => {
  try {
    const user = await User.findById(req.user._id);
    if (!user) return res.status(404).json({ error: 'User not found.' });

    const isMatch = await user.comparePassword(req.body.password);
    if (!isMatch) {
      return res.status(400).json({ error: 'Password confirmation failed.' });
    }

    // Anonymise rather than hard-delete (preserves risk/safety audit trail)
    await User.findByIdAndUpdate(req.user._id, {
      name: 'Deleted User',
      email: `deleted_${req.user._id}@deleted.invalid`,
      isActive: false,
      avatar: '',
      age: null,
      gender: '',
      location: '',
      emergencyContact: { name: '', phone: '', relation: '' }
    });

    res.json({ message: 'Account deleted. Your data has been anonymised.' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
