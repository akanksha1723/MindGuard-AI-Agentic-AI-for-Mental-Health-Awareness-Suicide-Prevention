const nodemailer = require('nodemailer');

const transporter = nodemailer.createTransport({
  host: process.env.EMAIL_HOST || 'smtp.gmail.com',
  port: parseInt(process.env.EMAIL_PORT) || 587,
  secure: false,
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS
  }
});

const sendEmail = async ({ to, subject, html }) => {
  try {
    await transporter.sendMail({
      from: process.env.EMAIL_FROM || 'MindGuard AI <noreply@mindguard.ai>',
      to,
      subject,
      html
    });
    return true;
  } catch (error) {
    console.error('Email error:', error.message);
    return false;
  }
};

const sendVerificationEmail = async (user, token) => {
  const verifyUrl = `${process.env.CLIENT_URL}/verify-email?token=${token}`;
  return sendEmail({
    to: user.email,
    subject: '✅ Verify your MindGuard AI account',
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <div style="background: linear-gradient(135deg, #2d7dd2, #3bb273); padding: 30px; border-radius: 12px; text-align: center;">
          <h1 style="color: white; margin: 0;">🧠 MindGuard AI</h1>
          <p style="color: rgba(255,255,255,0.9); margin: 8px 0 0;">Mental Health Awareness Platform</p>
        </div>
        <div style="padding: 30px; background: #f9fafb; border-radius: 0 0 12px 12px;">
          <h2 style="color: #1f2328;">Hello ${user.name}, 👋</h2>
          <p style="color: #57606a; line-height: 1.6;">Welcome to MindGuard AI. Please verify your email to activate your account.</p>
          <div style="text-align: center; margin: 30px 0;">
            <a href="${verifyUrl}" style="background: #2d7dd2; color: white; padding: 14px 32px; border-radius: 8px; text-decoration: none; font-weight: bold; font-size: 16px;">
              Verify Email Address
            </a>
          </div>
          <p style="color: #57606a; font-size: 13px;">This link expires in 24 hours. If you didn't create this account, please ignore this email.</p>
          <hr style="border: 1px solid #e5e7eb; margin: 20px 0;" />
          <p style="color: #57606a; font-size: 12px; text-align: center;">
            ⚠️ <strong>Disclaimer:</strong> MindGuard AI is not a replacement for professional medical advice.
          </p>
        </div>
      </div>
    `
  });
};

const sendPasswordResetEmail = async (user, token) => {
  const resetUrl = `${process.env.CLIENT_URL}/reset-password?token=${token}`;
  return sendEmail({
    to: user.email,
    subject: '🔐 Reset your MindGuard AI password',
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <div style="background: linear-gradient(135deg, #2d7dd2, #3bb273); padding: 30px; border-radius: 12px; text-align: center;">
          <h1 style="color: white; margin: 0;">🧠 MindGuard AI</h1>
        </div>
        <div style="padding: 30px; background: #f9fafb; border-radius: 0 0 12px 12px;">
          <h2 style="color: #1f2328;">Password Reset Request</h2>
          <p style="color: #57606a;">We received a password reset request for your account.</p>
          <div style="text-align: center; margin: 30px 0;">
            <a href="${resetUrl}" style="background: #2d7dd2; color: white; padding: 14px 32px; border-radius: 8px; text-decoration: none; font-weight: bold; font-size: 16px;">
              Reset Password
            </a>
          </div>
          <p style="color: #57606a; font-size: 13px;">This link expires in 1 hour. If you didn't request this, please ignore this email.</p>
        </div>
      </div>
    `
  });
};

module.exports = { sendEmail, sendVerificationEmail, sendPasswordResetEmail };
