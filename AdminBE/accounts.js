const { randomInt } = require('crypto');
const { query } = require('./db');
const { sendCredentialsEmail, isSmtpConfigured } = require('./mailer');

// Same rules as backend/validators/superAdminValidators.js. Copied, not imported:
// Railway builds this service with /AdminBE as its root, so ../backend is absent.
const COMMON_PASSWORDS = new Set([
  'password@123', 'password@1234', 'password#123', 'passw0rd@123',
  'admin@123', 'admin@1234', 'admin#123', 'welcome@123', 'welcome@1234',
  'qwerty@123', 'qwerty@1234', 'abcd@1234', 'abc@12345', 'india@123',
  'test@1234', 'user@1234', 'ezzysync@123', 'ezzysync@1234',
]);

function passwordProblem(password, email) {
  const needs = [];
  if (password.length < 8) needs.push('at least 8 characters');
  if (Buffer.byteLength(password, 'utf8') > 72) needs.push('at most 72 characters');
  if (!/[a-z]/.test(password)) needs.push('a lowercase letter');
  if (!/[A-Z]/.test(password)) needs.push('an uppercase letter');
  if (!/[0-9]/.test(password)) needs.push('a number');
  if (!/[^A-Za-z0-9\s]/.test(password)) needs.push('a special character (e.g. @ # $ !)');
  if (/\s/.test(password)) needs.push('no spaces');
  if (needs.length) return `Password needs ${needs.join(', ')}.`;

  const lower = password.toLowerCase();
  if (COMMON_PASSWORDS.has(lower)) return 'This password is too common. Choose something less guessable.';
  const localPart = String(email || '').split('@')[0].toLowerCase();
  if (localPart.length >= 4 && lower.includes(localPart)) return 'Password must not contain the email address.';
  return null;
}

// No look-alike characters (0/O, 1/l/I): these get read out and retyped.
const SETS = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnpqrstuvwxyz', '23456789', '@#$!'];

function generatePassword() {
  const all = SETS.join('');
  const chars = SETS.map((set) => set[randomInt(set.length)]);
  while (chars.length < 12) chars.push(all[randomInt(all.length)]);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

const DUPLICATE_EMAIL = 'An account with this email already exists.';
const duplicateEmail = () => Object.assign(new Error(DUPLICATE_EMAIL), { status: 409 });

/**
 * Creates tenant + ADMIN user + settings, and marks the access request approved
 * when there is one. It is a single statement, so all of it happens or none.
 *
 * Never add ON CONFLICT to the users insert: an email is one login across every
 * agency, so "update on conflict" hands over somebody else's account.
 */
async function createAgencyAccount({
  email, passwordHash, name, companyName, phone = '', planId = 'FREE', bonusTrialDays = 0, notes = '', requestId = null,
}) {
  const existing = await query(
    `SELECT 1 FROM users WHERE LOWER(email) = $1
     UNION ALL
     SELECT 1 FROM tenants WHERE LOWER(email) = $1
     LIMIT 1`,
    [email]
  );
  if (existing.rows.length) throw duplicateEmail();

  try {
    const { rows } = await query(
      `WITH t AS (
         INSERT INTO tenants (email, password_hash, name, company_name, phone, plan_id, trial_extended_days, admin_notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id, email, name, company_name, phone, plan_id
       ), u AS (
         INSERT INTO users (tenant_id, email, password_hash, name, role, is_super_admin)
         SELECT id, $1, $2, $3, 'ADMIN', FALSE FROM t
       ), s AS (
         INSERT INTO settings (tenant_id, company_name, whatsapp_number)
         SELECT id, $4, $5 FROM t
       ), r AS (
         UPDATE walkthrough_requests
         SET status = 'approved', approved_at = NOW(), created_tenant_id = (SELECT id FROM t), admin_notes = $8
         WHERE id = $9
       )
       SELECT * FROM t`,
      [email, passwordHash, name, companyName, phone, planId, bonusTrialDays, notes, requestId]
    );
    return rows[0];
  } catch (err) {
    // Someone took the email between the check and the insert.
    if (err.code === '23505') throw duplicateEmail();
    throw err;
  }
}

/** Sets a new password on the agency and on its primary login, together. */
async function setAgencyPassword({ tenantId, userId, email, name, passwordHash }) {
  if (userId) {
    await query(
      `WITH t AS (UPDATE tenants SET password_hash = $1 WHERE id = $2)
       UPDATE users SET password_hash = $1 WHERE id = $3 AND tenant_id = $2`,
      [passwordHash, tenantId, userId]
    );
    return;
  }

  // The agency has no login. Create one, but only if nobody else owns the email.
  const taken = await query('SELECT 1 FROM users WHERE LOWER(email) = $1 LIMIT 1', [email]);
  if (taken.rows.length) throw duplicateEmail();
  try {
    await query(
      `WITH t AS (UPDATE tenants SET password_hash = $1 WHERE id = $2)
       INSERT INTO users (tenant_id, email, password_hash, name, role, is_super_admin)
       VALUES ($2, $3, $1, $4, 'ADMIN', FALSE)`,
      [passwordHash, tenantId, email, name]
    );
  } catch (err) {
    if (err.code === '23505') throw duplicateEmail();
    throw err;
  }
}

/**
 * emailSent is true only when the SMTP server accepted the message. The mailer
 * resolves successfully when it has merely logged, so its mode is what counts.
 */
async function deliverCredentials(requested, message) {
  if (!requested) return { emailRequested: false, emailSent: false, emailError: null };

  const result = { emailRequested: true, emailSent: false, emailError: 'Email is not configured on the server.' };
  if (!isSmtpConfigured()) return result;
  try {
    result.emailSent = (await sendCredentialsEmail(message)).mode === 'smtp';
  } catch (err) {
    console.error('Failed to send credentials email:', err.message);
  }
  result.emailError = result.emailSent ? null : 'The mail server did not accept the email.';
  return result;
}

module.exports = {
  passwordProblem,
  generatePassword,
  createAgencyAccount,
  setAgencyPassword,
  deliverCredentials,
};
