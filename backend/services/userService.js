const bcrypt = require('bcryptjs');
const userRepository = require('../repositories/userRepository');
const refreshTokenRepository = require('../repositories/refreshTokenRepository');
const otpService = require('./otpService');
const settingsRepository = require('../repositories/settingsRepository');
const { rowToUser } = require('../models/userSchema');
const { sanitizePermissions } = require('../config/permissions');

// rowToUser includes passwordHash/resetOTP/resetOTPExpiry because internal
// auth flows (verifyPassword, resetPasswordWithOTP) need them - but
// createTeamMember/updateTeamMember hand their return value straight back
// to the client as the API response, so those fields have to be stripped
// before this leaves the service layer.
function stripSecrets(user) {
  if (!user) return user;
  const { passwordHash, resetOTP, resetOTPExpiry, ...safe } = user;
  return safe;
}

async function findUserByEmail(email) {
  const row = await userRepository.findUserByEmail(email);
  return rowToUser(row);
}

async function findUserById(userId) {
  const row = await userRepository.findUserById(userId);
  return rowToUser(row);
}

async function createUser({ email, password, name, companyName }) {
  const existing = await findUserByEmail(email);
  if (existing) {
    const err = new Error('An account with this email already exists.');
    err.status = 409;
    throw err;
  }

  const passwordHash = await bcrypt.hash(password, 10);

  // 1. Create tenant row
  const tenantRow = await userRepository.insertTenant(email, passwordHash, name, companyName);

  // 2. Create primary ADMIN user row
  const userRow = await userRepository.insertUser(tenantRow.id, email, passwordHash, name, 'ADMIN');

  // Join the user row with tenant details
  const joinedUser = {
    ...userRow,
    company_name: tenantRow.company_name
  };
  const user = rowToUser(joinedUser);

  // 3. Seed settings
  await settingsRepository.ensureRow(user.tenantId);
  await settingsRepository.updateSettings(user.tenantId, 'company_name = $1', [companyName], 2);

  return user;
}

async function findOrCreateGoogleUser({ email, name, googleId }) {
  // 1. Try finding by Google ID
  let userRow = await userRepository.findUserByGoogleId(googleId);
  if (userRow) {
    return rowToUser(userRow);
  }

  // 2. Try finding by Email to link Google account to existing user
  userRow = await userRepository.findUserByEmail(email);
  if (userRow) {
    // Link Google ID to existing user
    const updated = await userRepository.linkGoogleAccount(userRow.id, googleId);
    return rowToUser({ ...updated, company_name: userRow.company_name, plan_id: userRow.plan_id });
  }

  // 3. If neither, register new tenant + admin user via Google
  const companyName = `${name}'s Agency`;
  const tenantRow = await userRepository.insertTenant(email, null, name, companyName);
  
  const insertedUser = await userRepository.insertGoogleUser(tenantRow.id, email, name, 'ADMIN', googleId);
  
  const joinedUser = {
    ...insertedUser,
    company_name: tenantRow.company_name,
    plan_id: 'FREE'
  };
  const user = rowToUser(joinedUser);

  // Seed settings
  await settingsRepository.ensureRow(user.tenantId);
  await settingsRepository.updateSettings(user.tenantId, 'company_name = $1', [companyName], 2);

  return user;
}

/**
 * Checks a password against the stored hash.
 *
 * Accounts created through Google Sign-In have no password_hash at all, and
 * bcrypt.compare throws "Illegal arguments: string, object" when handed null.
 * That surfaced as a 500 on every login attempt for those users, telling them
 * nothing - not even that the password was wrong.
 *
 * Returns null to mean "this account has no password", which the caller turns
 * into a message pointing at the right sign-in method.
 */
async function verifyPassword(user, plainPassword) {
  if (!user?.passwordHash) return null;
  if (!plainPassword) return false;
  return bcrypt.compare(plainPassword, user.passwordHash);
}

async function setResetOTP(email, otp, expiryISOString) {
  return userRepository.updateUserOTP(email, otpService.resetOtpDigest(email, otp), expiryISOString);
}

async function resetPasswordWithOTP(email, otp, newPassword) {
  // One answer for every failure, including an unknown email: a different
  // reply would tell a caller which addresses have accounts.
  const invalid = () => {
    const err = new Error('Invalid or expired OTP.');
    err.status = 400;
    return err;
  };

  const user = await findUserByEmail(email);
  if (!user) throw invalid();

  const isExpired = !user.resetOTPExpiry || new Date(user.resetOTPExpiry) < new Date();
  if (!user.resetOTP || isExpired) throw invalid();

  if (!otpService.resetOtpMatches(email, String(otp || ''), user.resetOTP)) {
    await userRepository.recordResetOtpFailure(email);
    throw invalid();
  }

  const passwordHash = await bcrypt.hash(newPassword, 10);
  await userRepository.updateUserPassword(email, passwordHash);
  // A reset is often how someone takes an account back: sign out every
  // device that was logged in with the old password.
  await refreshTokenRepository.revokeUserRefreshTokens(user.userId, user.tenantId);
  return true;
}

async function updateProfile(userId, tenantId, updates) {
  let resolvedUserId = userId;

  // Fallback: If userId equals tenantId (old token format), resolve actual admin user ID
  if (userId === tenantId) {
    const adminUser = await userRepository.findUserById(userId);
    if (adminUser) resolvedUserId = adminUser.id || adminUser.userId;
  }

  // Update users table fields
  const userFields = [];
  const userValues = [];
  let userIdx = 1;

  if (updates.name) {
    userFields.push(`name = $${userIdx++}`);
    userValues.push(updates.name);
  }
  if (updates.newPasswordHash) {
    userFields.push(`password_hash = $${userIdx++}`);
    userValues.push(updates.newPasswordHash);
  }

  if (userFields.length > 0) {
    await userRepository.updateUserProfileFields(resolvedUserId, userFields.join(', '), userValues, userIdx);
  }

  // Update tenants table fields if companyName changed
  if (updates.companyName) {
    await userRepository.updateTenantCompany(tenantId, updates.companyName);
  }

  return findUserById(resolvedUserId);
}

async function getTenantEmail(tenantId) {
  const user = await userRepository.findUserById(tenantId);
  if (!user) {
    const err = new Error("Tenant not found.");
    err.status = 404;
    throw err;
  }
  return user.email;
}

async function listUsersByTenant(tenantId) {
  const rows = await userRepository.listUsersByTenant(tenantId);
  return rows.map((r) => ({
    userId: r.id,
    tenantId: r.tenant_id,
    email: r.email,
    name: r.name,
    role: r.role,
    permissions: r.permissions || {},
    createdAt: r.created_at,
    isRestricted: Boolean(r.is_restricted),
    restrictedAt: r.restricted_at ? new Date(r.restricted_at).toISOString() : null,
    restrictedReason: r.restricted_reason || null,
    totalLeads: parseInt(r.total_leads || 0, 10),
    wonLeads: parseInt(r.won_leads || 0, 10),
  }));
}

async function createTeamMember(tenantId, { email, password, name, role, permissions }) {
  const existing = await findUserByEmail(email);
  if (existing) {
    const err = new Error('A user with this email already exists.');
    err.status = 409;
    throw err;
  }
  const passwordHash = await bcrypt.hash(password, 10);
  const row = await userRepository.insertTeamMember(tenantId, email, passwordHash, name, role, sanitizePermissions(permissions));
  return stripSecrets(rowToUser(row));
}

async function updateTeamMember(tenantId, userId, updates) {
  const fields = [];
  const values = [];
  let idx = 1;

  // assigned_to (leads) and team_member (bookings) store this name as plain
  // text, not a foreign key - fetched up front so a rename can be cascaded
  // to both tables after the users row itself updates cleanly.
  let previousName = null;
  if (updates.name) {
    const existing = await userRepository.findUserByIdAndTenant(tenantId, userId);
    previousName = existing?.name || null;
    fields.push(`name = $${idx++}`);
    values.push(updates.name);
  }
  if (updates.role) {
    fields.push(`role = $${idx++}`);
    values.push(updates.role);
  }
  if (updates.permissions) {
    fields.push(`permissions = $${idx++}`);
    values.push(JSON.stringify(sanitizePermissions(updates.permissions)));
  }
  if (updates.password) {
    const passwordHash = await bcrypt.hash(updates.password, 10);
    fields.push(`password_hash = $${idx++}`);
    values.push(passwordHash);
  }
  if (typeof updates.isRestricted === 'boolean') {
    fields.push(`is_restricted = $${idx++}`);
    values.push(updates.isRestricted);
    fields.push(`restricted_at = $${idx++}`);
    values.push(updates.isRestricted ? new Date() : null);
    if (!updates.isRestricted) {
      fields.push(`restricted_reason = $${idx++}`);
      values.push(null);
    } else if (updates.restrictedReason !== undefined) {
      fields.push(`restricted_reason = $${idx++}`);
      values.push(updates.restrictedReason ? String(updates.restrictedReason).trim() : null);
    }
  }

  // Scoped to this tenant even when there is nothing to change: an empty (or
  // all-falsy) body used to fall through to the global findUserById, which
  // has no tenant filter at all and returns whichever user that id belongs
  // to - any tenant's admin could read another tenant's user by id this way.
  if (fields.length === 0) {
    const row = await userRepository.findUserByIdAndTenant(tenantId, userId);
    if (!row) {
      const err = new Error('User not found.');
      err.status = 404;
      throw err;
    }
    return stripSecrets(rowToUser(row));
  }

  const row = await userRepository.updateTeamMember(userId, tenantId, fields.join(', '), values, idx, idx + 1);
  if (!row) {
    const err = new Error('User not found.');
    err.status = 404;
    throw err;
  }
  if (previousName && previousName !== row.name) {
    await userRepository.reassignTeamMemberName(tenantId, previousName, row.name);
  }
  if (updates.isRestricted === true) {
    await refreshTokenRepository.revokeUserRefreshTokens(userId, tenantId);
  }
  return stripSecrets(rowToUser(row));
}

async function deleteTeamMember(tenantId, userId, reassignToUserId) {
  const member = await userRepository.findUserByIdAndTenant(tenantId, userId);
  if (!member) {
    const err = new Error('User not found.');
    err.status = 404;
    throw err;
  }

  const { leadCount, bookingCount } = await userRepository.countAssignedRecords(tenantId, member.name);
  const totalAssigned = leadCount + bookingCount;

  if (totalAssigned > 0) {
    if (!reassignToUserId) {
      const err = new Error(
        `${member.name} still has ${leadCount} lead(s) and ${bookingCount} booking(s) assigned. Reassign them to another team member before deleting.`
      );
      err.status = 409;
      err.details = { needsReassignment: true, leadCount, bookingCount, memberName: member.name };
      throw err;
    }
    if (reassignToUserId === userId) {
      const err = new Error('Cannot reassign to the member being deleted.');
      err.status = 400;
      throw err;
    }
    const target = await userRepository.findUserByIdAndTenant(tenantId, reassignToUserId);
    if (!target) {
      const err = new Error('Reassignment target not found.');
      err.status = 404;
      throw err;
    }
    await userRepository.reassignTeamMemberName(tenantId, member.name, target.name);
  }

  const ok = await userRepository.deleteTeamMember(tenantId, userId);
  if (!ok) {
    const err = new Error('User not found.');
    err.status = 404;
    throw err;
  }
  return true;
}

module.exports = {
  findUserByEmail,
  findUserById,
  createUser,
  verifyPassword,
  setResetOTP,
  resetPasswordWithOTP,
  updateProfile,
  getTenantEmail,
  listUsersByTenant,
  createTeamMember,
  updateTeamMember,
  deleteTeamMember,
  findOrCreateGoogleUser,
};
