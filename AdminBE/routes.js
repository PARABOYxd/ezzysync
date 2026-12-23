const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { query, pool } = require('./db');
const { requireSuperAdmin } = require('./auth');
const { sendCredentialsEmail } = require('./mailer');

const router = express.Router();

// Kept in step with backend/config/planCatalog.js (PAID_PLAN_IDS /
// ASSIGNABLE_PLAN_IDS) and backend DEFAULT_TRIAL_DAYS. Both apps share one
// database, so they must agree on what counts as a paid plan.
const PAID_PLAN_IDS = ['STARTER', 'GROWTH', 'SOLO', 'PRO', 'PRO_ACTIVE', 'ENTERPRISE'];
const ASSIGNABLE_PLAN_IDS = ['FREE', 'TRIAL', 'STARTER', 'GROWTH', 'SOLO', 'PRO', 'ENTERPRISE'];
const PAID_IN = `(${PAID_PLAN_IDS.map((id) => `'${id}'`).join(', ')})`;
const TRIAL_DAYS = Math.max(1, Number.parseInt(process.env.DEFAULT_TRIAL_DAYS, 10) || 14);
const MAX_EXTRA_SEATS = 50;

const isIntIn = (v, min, max) =>
  String(v ?? '').trim() !== '' && Number.isInteger(Number(v)) && Number(v) >= min && Number(v) <= max;
const MAIN_CRM_JWT_SECRET = process.env.MAIN_CRM_JWT_SECRET || 'replace_with_a_long_random_string';

// -------------------------------------------------------------
// 1. STATS OVERVIEW
// -------------------------------------------------------------
router.get('/stats', requireSuperAdmin, async (req, res) => {
  try {
    const [tenantsRes, bookingsRes, requestsRes] = await Promise.all([
      query(`
        SELECT
          COUNT(*) AS total_tenants,
          COUNT(*) FILTER (
            WHERE is_suspended = FALSE 
              AND is_paused = FALSE 
              AND plan_id IN ${PAID_IN} 
              AND (plan_expires_at IS NULL OR plan_expires_at > NOW())
          ) AS active_paid,
          COUNT(*) FILTER (
            WHERE is_suspended = FALSE 
              AND is_paused = FALSE 
              AND (plan_id IS NULL OR plan_id IN ('FREE', 'TRIAL')) 
              AND (
                (plan_expires_at IS NOT NULL AND plan_expires_at > NOW())
                OR (plan_expires_at IS NULL AND (NOW() - created_at) < ((${TRIAL_DAYS} + COALESCE(trial_extended_days, 0)) * INTERVAL '1 day'))
              )
          ) AS trialing,
          COUNT(*) FILTER (
            WHERE is_suspended = FALSE 
              AND is_paused = FALSE
              AND (
                (plan_expires_at IS NOT NULL AND plan_expires_at <= NOW())
                OR (plan_expires_at IS NULL AND (
                  (plan_id IN ${PAID_IN} AND plan_expires_at <= NOW())
                  OR ((plan_id IS NULL OR plan_id IN ('FREE', 'TRIAL')) AND (NOW() - created_at) >= ((${TRIAL_DAYS} + COALESCE(trial_extended_days, 0)) * INTERVAL '1 day'))
                ))
              )
          ) AS expired,
          COUNT(*) FILTER (WHERE is_suspended = TRUE) AS suspended,
          COUNT(*) FILTER (WHERE is_paused = TRUE) AS paused
        FROM tenants
        WHERE LOWER(email) NOT IN ('admin@gmail.com', 'admin@ezzysync.com');
      `),
      query(`
        SELECT 
          COUNT(*) AS total_bookings,
          COALESCE(SUM(total_amount), 0) AS total_revenue
        FROM bookings 
        WHERE deleted = FALSE;
      `),
      query(`
        SELECT
          COUNT(*) AS total_requests,
          COUNT(*) FILTER (WHERE status = 'pending') AS pending_requests,
          COUNT(*) FILTER (WHERE status = 'verified') AS verified_requests,
          COUNT(*) FILTER (WHERE status = 'approved') AS approved_requests,
          COUNT(*) FILTER (WHERE status = 'rejected') AS rejected_requests
        FROM walkthrough_requests;
      `),
    ]);

    const t = tenantsRes.rows[0] || {};
    const b = bookingsRes.rows[0] || {};
    const r = requestsRes.rows[0] || {};

    return res.json({
      stats: {
        totalAgencies: Number(t.total_tenants || 0),
        activePaid: Number(t.active_paid || 0),
        onTrial: Number(t.trialing || 0),
        expired: Number(t.expired || 0),
        paused: Number(t.paused || 0),
        suspended: Number(t.suspended || 0),
        totalBookings: Number(b.total_bookings || 0),
        totalRevenue: Number(b.total_revenue || 0),
        totalRequests: Number(r.total_requests || 0),
        pendingRequests: Number(r.pending_requests || 0),
        verifiedRequests: Number(r.verified_requests || 0),
        approvedRequests: Number(r.approved_requests || 0),
        rejectedRequests: Number(r.rejected_requests || 0),
      },
    });
  } catch (err) {
    console.error('Error fetching stats:', err);
    return res.status(500).json({ error: 'Failed to fetch platform metrics' });
  }
});

// -------------------------------------------------------------
// 2. ACCESS REQUESTS (LEADS REQUIRING APPROVAL)
// -------------------------------------------------------------

// List access requests with search and status filters
router.get('/requests', requireSuperAdmin, async (req, res) => {
  try {
    const { status = 'all', search = '', limit = 50, page = 1 } = req.query;
    const offset = (Number(page) - 1) * Number(limit);
    const params = [];
    let idx = 1;
    let whereClauses = [];

    if (status !== 'all') {
      whereClauses.push(`status = $${idx++}`);
      params.push(status.toLowerCase());
    }

    if (search && search.trim()) {
      const s = `%${search.trim().toLowerCase()}%`;
      whereClauses.push(`(
        LOWER(name) LIKE $${idx}
        OR LOWER(agency_name) LIKE $${idx}
        OR LOWER(email) LIKE $${idx}
        OR LOWER(COALESCE(phone, '')) LIKE $${idx}
      )`);
      params.push(s);
      idx++;
    }

    const whereSQL = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

    const countRes = await query(`SELECT COUNT(*) FROM walkthrough_requests ${whereSQL}`, params);
    const total = Number(countRes.rows[0]?.count || 0);

    const listQuery = `
      SELECT
        wr.*,
        CASE 
          WHEN wr.status = 'approved' THEN FALSE
          ELSE EXISTS(
            SELECT 1 FROM tenants t 
            WHERE LOWER(t.email) = LOWER(wr.email) 
              AND (wr.created_tenant_id IS NULL OR t.id != wr.created_tenant_id)
          )
        END AS already_registered_email,
        CASE 
          WHEN wr.status = 'approved' THEN FALSE
          ELSE EXISTS(
            SELECT 1 FROM tenants t 
            WHERE wr.phone IS NOT NULL AND wr.phone != '' 
              AND t.phone = wr.phone 
              AND (wr.created_tenant_id IS NULL OR t.id != wr.created_tenant_id)
          )
        END AS already_registered_phone
      FROM walkthrough_requests wr
      ${whereSQL}
      ORDER BY wr.created_at DESC
      LIMIT $${idx} OFFSET $${idx + 1};
    `;
    params.push(Number(limit), offset);

    const { rows } = await query(listQuery, params);

    return res.json({
      requests: rows,
      total,
      page: Number(page),
      limit: Number(limit),
      totalPages: Math.ceil(total / Number(limit)),
    });
  } catch (err) {
    console.error('Error listing requests:', err);
    return res.status(500).json({ error: 'Failed to fetch access requests' });
  }
});

// Trigger OTP to lead (Email or WhatsApp)
router.post('/requests/:id/send-otp', requireSuperAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const reqRes = await query('SELECT * FROM walkthrough_requests WHERE id = $1', [id]);
    const lead = reqRes.rows[0];
    if (!lead) return res.status(404).json({ error: 'Request not found' });

    // Generate 6-digit OTP
    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000); // 15 mins

    await query(`
      UPDATE walkthrough_requests
      SET verification_otp = $1, verification_otp_expires_at = $2
      WHERE id = $3
    `, [otp, expiresAt, id]);

    // In dev mode, log to terminal
    console.log(`\n========================================\n🔑 [SUPER ADMIN OTP] Verification Code for ${lead.email} (${lead.phone || 'No phone'}): ${otp}\n========================================\n`);

    return res.json({
      message: `Verification code generated and sent to ${lead.email}`,
      otp, // returned for admin convenience in local testing
      expiresAt,
    });
  } catch (err) {
    console.error('Error sending lead OTP:', err);
    return res.status(500).json({ error: 'Failed to send OTP' });
  }
});

// Verify OTP
router.post('/requests/:id/verify-otp', requireSuperAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { otp } = req.body;
    if (!otp) return res.status(400).json({ error: 'OTP is required' });

    const reqRes = await query('SELECT * FROM walkthrough_requests WHERE id = $1', [id]);
    const lead = reqRes.rows[0];
    if (!lead) return res.status(404).json({ error: 'Request not found' });

    if (!lead.verification_otp || lead.verification_otp !== otp.trim()) {
      return res.status(400).json({ error: 'Invalid verification code' });
    }

    if (new Date(lead.verification_otp_expires_at) < new Date()) {
      return res.status(400).json({ error: 'Verification code has expired. Please request a new one.' });
    }

    await query(`
      UPDATE walkthrough_requests
      SET status = 'verified', email_verified = TRUE
      WHERE id = $1
    `, [id]);

    return res.json({ message: 'Email OTP verified successfully' });
  } catch (err) {
    console.error('Error verifying lead OTP:', err);
    return res.status(500).json({ error: 'Failed to verify OTP' });
  }
});

// Update Verification Checklist / Business Details
router.patch('/requests/:id/verification', requireSuperAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const {
      name,
      agency_name,
      email,
      phone,
      instagram_link,
      website_link,
      gst_number,
      visiting_card_url,
      city,
      state,
      travel_speciality,
      website_or_instagram,
      email_verified,
      whatsapp_verified,
      social_verified,
      visiting_card_verified,
      status,
      admin_notes,
    } = req.body;

    const fields = [];
    const params = [id];
    let idx = 2;

    if (name !== undefined) {
      fields.push(`name = $${idx++}`);
      params.push((name || '').trim());
    }
    if (agency_name !== undefined) {
      fields.push(`agency_name = $${idx++}`);
      params.push((agency_name || '').trim());
    }
    if (email !== undefined) {
      const cleanEmail = (email || '').trim().toLowerCase();
      if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return res.status(400).json({ error: 'Please enter a valid email address.' });
      }
      fields.push(`email = $${idx++}`);
      params.push(cleanEmail);
    }
    if (phone !== undefined) {
      fields.push(`phone = $${idx++}`);
      params.push((phone || '').trim());
    }
    if (instagram_link !== undefined) {
      fields.push(`instagram_link = $${idx++}`);
      params.push((instagram_link || '').trim());
    }
    if (website_link !== undefined) {
      fields.push(`website_link = $${idx++}`);
      params.push((website_link || '').trim());
    }
    if (gst_number !== undefined) {
      fields.push(`gst_number = $${idx++}`);
      params.push((gst_number || '').trim().toUpperCase());
    }
    if (visiting_card_url !== undefined) {
      fields.push(`visiting_card_url = $${idx++}`);
      params.push(visiting_card_url || '');
    }
    if (city !== undefined) {
      fields.push(`city = $${idx++}`);
      params.push((city || '').trim());
    }
    if (state !== undefined) {
      fields.push(`state = $${idx++}`);
      params.push((state || '').trim());
    }
    if (travel_speciality !== undefined) {
      fields.push(`travel_speciality = $${idx++}`);
      params.push((travel_speciality || '').trim());
    }
    if (website_or_instagram !== undefined) {
      fields.push(`website_or_instagram = $${idx++}`);
      params.push((website_or_instagram || '').trim());
    } else if (instagram_link !== undefined || website_link !== undefined) {
      const fallbackLink = (instagram_link || '').trim() || (website_link || '').trim();
      if (fallbackLink) {
        fields.push(`website_or_instagram = $${idx++}`);
        params.push(fallbackLink);
      }
    }
    if (email_verified !== undefined) {
      fields.push(`email_verified = $${idx++}`);
      params.push(Boolean(email_verified));
    }
    if (whatsapp_verified !== undefined) {
      fields.push(`whatsapp_verified = $${idx++}`);
      params.push(Boolean(whatsapp_verified));
    }
    if (social_verified !== undefined) {
      fields.push(`social_verified = $${idx++}`);
      params.push(Boolean(social_verified));
    }
    if (visiting_card_verified !== undefined) {
      fields.push(`visiting_card_verified = $${idx++}`);
      params.push(Boolean(visiting_card_verified));
    }
    if (status !== undefined) {
      fields.push(`status = $${idx++}`);
      params.push(status.trim().toLowerCase());
    }
    if (admin_notes !== undefined) {
      fields.push(`admin_notes = $${idx++}`);
      params.push((admin_notes || '').trim());
    }

    if (fields.length > 0) {
      await query(`UPDATE walkthrough_requests SET ${fields.join(', ')} WHERE id = $1`, params);
    }

    const updatedRes = await query('SELECT * FROM walkthrough_requests WHERE id = $1', [id]);
    return res.json({ message: 'Verification checklist updated', request: updatedRes.rows[0] });
  } catch (err) {
    console.error('Error updating verification checklist:', err);
    return res.status(500).json({ error: err.message || 'Failed to update verification' });
  }
});

// Approve Request & Provision Tenant Account in CRM (Strictly Guarded)
router.post('/requests/:id/approve', requireSuperAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { planId = 'FREE', trialDays = TRIAL_DAYS, customPassword, adminNotes, overrideVerification } = req.body;
    if (!ASSIGNABLE_PLAN_IDS.includes(planId)) {
      return res.status(400).json({ error: 'Unknown plan.' });
    }

    const reqRes = await query('SELECT * FROM walkthrough_requests WHERE id = $1', [id]);
    const lead = reqRes.rows[0];
    if (!lead) return res.status(404).json({ error: 'Request not found' });

    if (lead.status === 'approved') {
      return res.status(400).json({ error: 'This request is already approved' });
    }

    // STRICT VERIFICATION CHECK: Agency must have at least one verified signal unless admin explicitly overrides
    const hasVerification = Boolean(
      lead.email_verified ||
      lead.whatsapp_verified ||
      lead.social_verified ||
      lead.visiting_card_verified ||
      lead.status === 'verified'
    );

    if (!hasVerification && !overrideVerification) {
      return res.status(400).json({
        error: 'Verification Incomplete: Please complete at least one verification step (Email OTP, WhatsApp Chat, Instagram/Website, or Visiting Card) before approving this agency.',
        requiresVerification: true,
      });
    }

    // Check if tenant already exists with this email
    const existingTenant = await query('SELECT id FROM tenants WHERE LOWER(email) = LOWER($1)', [lead.email]);
    if (existingTenant.rows.length > 0) {
      return res.status(400).json({ error: 'An agency with this email is already registered in CRM' });
    }

    // Temporary password (auto or custom)
    const rawPassword = customPassword && customPassword.trim() ? customPassword.trim() : `Ezzy@${Math.floor(1000 + Math.random() * 9000)}`;
    const passwordHash = await bcrypt.hash(rawPassword, 10);

    const bonusTrialDays = Number(trialDays) > TRIAL_DAYS ? Math.min(365, Math.floor(Number(trialDays) - TRIAL_DAYS)) : 0;
    const notes = adminNotes || lead.admin_notes || 'Approved via EzzySync Master Admin';

    // 1. Create Tenant
    const tenantRes = await query(`
      INSERT INTO tenants (
        name, email, password_hash, company_name, phone, plan_id,
        is_suspended, is_paused, trial_extended_days, admin_notes
      )
      VALUES ($1, $2, $3, $4, $5, $6, FALSE, FALSE, $7, $8)
      RETURNING *
    `, [
      lead.name,
      lead.email.toLowerCase().trim(),
      passwordHash,
      lead.agency_name,
      lead.phone || '',
      planId === 'TRIAL' ? 'FREE' : planId,
      bonusTrialDays,
      notes,
    ]);
    const tenant = tenantRes.rows[0];

    // 2. Ensure default settings row
    await query(`
      INSERT INTO settings (tenant_id, company_name, whatsapp_number)
      VALUES ($1, $2, $3)
      ON CONFLICT (tenant_id) DO NOTHING
    `, [tenant.id, lead.agency_name, lead.phone || '']);

    // 3. Create primary ADMIN User
    await query(`
      INSERT INTO users (tenant_id, email, password_hash, name, role, is_super_admin)
      VALUES ($1, $2, $3, $4, 'ADMIN', FALSE)
      ON CONFLICT (email) DO UPDATE SET tenant_id = EXCLUDED.tenant_id, password_hash = EXCLUDED.password_hash
    `, [
      tenant.id,
      lead.email.toLowerCase().trim(),
      passwordHash,
      lead.name,
    ]);

    // 4. Mark request approved
    await query(`
      UPDATE walkthrough_requests
      SET status = 'approved', approved_at = NOW(), created_tenant_id = $1, admin_notes = $2
      WHERE id = $3
    `, [tenant.id, notes, id]);

    const loginUrl = `${process.env.MAIN_CRM_URL || 'http://localhost:5173'}/login`;
    let emailSent = false;
    let emailError = null;

    if (req.body.sendEmail !== false && lead.email) {
      try {
        await sendCredentialsEmail({
          to: lead.email,
          name: lead.name,
          agencyName: lead.agency_name,
          password: rawPassword,
          loginUrl,
          isReset: false,
        });
        emailSent = true;
      } catch (mErr) {
        console.error('Failed to send welcome email on approval:', mErr);
        emailError = mErr.message;
      }
    }

    return res.json({
      message: `Account created and approved for ${lead.agency_name}`,
      credentials: {
        email: lead.email,
        temporaryPassword: rawPassword,
        companyName: lead.agency_name,
        name: lead.name,
        phone: lead.phone,
        loginUrl,
      },
      tenant,
      emailSent,
      emailError,
    });
  } catch (err) {
    console.error('Error approving request:', err);
    return res.status(500).json({ error: err.message || 'Failed to approve request and create account' });
  }
});

// Reject Request
router.patch('/requests/:id/reject', requireSuperAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { reason = 'Rejected by admin' } = req.body;

    await query(`
      UPDATE walkthrough_requests
      SET status = 'rejected', admin_notes = $1
      WHERE id = $2
    `, [reason, id]);

    return res.json({ message: 'Request marked as rejected' });
  } catch (err) {
    console.error('Error rejecting request:', err);
    return res.status(500).json({ error: 'Failed to reject request' });
  }
});

// Delete Spam Request
router.delete('/requests/:id', requireSuperAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    await query('DELETE FROM walkthrough_requests WHERE id = $1', [id]);
    return res.json({ message: 'Request removed permanently' });
  } catch (err) {
    console.error('Error deleting request:', err);
    return res.status(500).json({ error: 'Failed to delete request' });
  }
});

// -------------------------------------------------------------
// 3. REGISTERED AGENCIES MANAGEMENT
// -------------------------------------------------------------

// Manually Provision / Create New Agency Account
router.post('/tenants', requireSuperAdmin, async (req, res) => {
  try {
    const {
      companyName,
      name,
      email,
      phone = '',
      password,
      planId = 'FREE',
      trialDays = TRIAL_DAYS,
      adminNotes = 'Created manually by Master Admin',
      sendEmail = false,
      instagramLink = '',
      websiteLink = '',
      gstNumber = '',
      visitingCardUrl = '',
      city = '',
      state = '',
      address = '',
      travelSpeciality = '',
    } = req.body;

    if (!ASSIGNABLE_PLAN_IDS.includes(planId)) {
      return res.status(400).json({ error: 'Unknown plan.' });
    }
    if (!companyName || !companyName.trim()) {
      return res.status(400).json({ error: 'Agency / Company name is required' });
    }
    if (!name || !name.trim()) {
      return res.status(400).json({ error: 'Owner / Admin name is required' });
    }
    if (!email || !email.trim()) {
      return res.status(400).json({ error: 'Owner email is required' });
    }

    const cleanEmail = email.toLowerCase().trim();
    const cleanCompany = companyName.trim();
    const cleanName = name.trim();
    const cleanPhone = (phone || '').trim();
    const cleanInstagram = (instagramLink || '').trim();
    const cleanWebsite = (websiteLink || '').trim();
    const cleanGst = (gstNumber || '').trim().toUpperCase();
    const cleanCardUrl = (visitingCardUrl || '').trim();
    const cleanCity = (city || '').trim();
    const cleanState = (state || '').trim();
    const cleanAddress = (address || '').trim() || [cleanCity, cleanState].filter(Boolean).join(', ');
    const cleanSpeciality = (travelSpeciality || '').trim();

    // Check if agency or user already exists with this email
    const existingTenant = await query('SELECT id FROM tenants WHERE LOWER(email) = LOWER($1)', [cleanEmail]);
    if (existingTenant.rows.length > 0) {
      return res.status(400).json({ error: 'An agency with this email is already registered' });
    }

    const existingUser = await query('SELECT id FROM users WHERE LOWER(email) = LOWER($1)', [cleanEmail]);
    if (existingUser.rows.length > 0) {
      return res.status(400).json({ error: 'A user account with this email already exists' });
    }

    // Temporary password (custom or generated)
    const rawPassword = password && password.trim() ? password.trim() : `Ezzy@${Math.floor(1000 + Math.random() * 9000)}`;
    if (rawPassword.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters long' });
    }
    const passwordHash = await bcrypt.hash(rawPassword, 10);

    const bonusTrialDays = Number(trialDays) > TRIAL_DAYS ? Math.min(365, Math.floor(Number(trialDays) - TRIAL_DAYS)) : 0;
    const finalPlanId = planId === 'TRIAL' ? 'FREE' : planId;

    // 1. Insert Tenant
    const tenantRes = await query(`
      INSERT INTO tenants (
        name, email, password_hash, company_name, phone, plan_id,
        is_suspended, is_paused, trial_extended_days, admin_notes
      )
      VALUES ($1, $2, $3, $4, $5, $6, FALSE, FALSE, $7, $8)
      RETURNING *
    `, [
      cleanName,
      cleanEmail,
      passwordHash,
      cleanCompany,
      cleanPhone,
      finalPlanId,
      bonusTrialDays,
      adminNotes,
    ]);
    const tenant = tenantRes.rows[0];

    // 2. Ensure settings row with business details (GST, address, WhatsApp)
    await query(`
      INSERT INTO settings (tenant_id, company_name, whatsapp_number, gst_number, address)
      VALUES ($1, $2, $3, $4, $5)
      ON CONFLICT (tenant_id) DO UPDATE SET
        company_name = EXCLUDED.company_name,
        whatsapp_number = COALESCE(NULLIF(EXCLUDED.whatsapp_number, ''), settings.whatsapp_number),
        gst_number = COALESCE(NULLIF(EXCLUDED.gst_number, ''), settings.gst_number),
        address = COALESCE(NULLIF(EXCLUDED.address, ''), settings.address)
    `, [tenant.id, cleanCompany, cleanPhone, cleanGst, cleanAddress]);

    // 3. Create primary ADMIN User
    await query(`
      INSERT INTO users (tenant_id, email, password_hash, name, role, is_super_admin)
      VALUES ($1, $2, $3, $4, 'ADMIN', FALSE)
      ON CONFLICT (email) DO UPDATE SET tenant_id = EXCLUDED.tenant_id, password_hash = EXCLUDED.password_hash
    `, [
      tenant.id,
      cleanEmail,
      passwordHash,
      cleanName,
    ]);

    // 4. Also create a verified record in walkthrough_requests for audit & footprint tracking
    try {
      const socialLink = cleanInstagram || cleanWebsite || '';
      await query(`
        INSERT INTO walkthrough_requests (
          name, agency_name, email, phone, city, state, travel_speciality,
          website_or_instagram, instagram_link, website_link, gst_number,
          visiting_card_url, visiting_card_verified, email_verified,
          whatsapp_verified, social_verified, status, approved_at,
          created_tenant_id, admin_notes
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, TRUE, $14, $15, 'approved', NOW(), $16, $17)
      `, [
        cleanName,
        cleanCompany,
        cleanEmail,
        cleanPhone,
        cleanCity,
        cleanState,
        cleanSpeciality,
        socialLink,
        cleanInstagram,
        cleanWebsite,
        cleanGst,
        cleanCardUrl,
        Boolean(cleanCardUrl),
        Boolean(cleanPhone),
        Boolean(socialLink),
        tenant.id,
        adminNotes,
      ]);
    } catch (auditErr) {
      console.warn('Could not insert audit walkthrough_requests entry:', auditErr.message);
    }

    const loginUrl = `${process.env.MAIN_CRM_URL || 'http://localhost:5173'}/login`;
    let emailSent = false;
    let emailError = null;

    if (sendEmail) {
      try {
        await sendCredentialsEmail({
          to: cleanEmail,
          name: cleanName,
          agencyName: cleanCompany,
          password: rawPassword,
          loginUrl,
          isReset: false,
        });
        emailSent = true;
      } catch (mErr) {
        console.error('Failed to send welcome email for new agency:', mErr);
        emailError = mErr.message;
      }
    }

    return res.status(201).json({
      message: `Agency "${cleanCompany}" created successfully!`,
      credentials: {
        email: cleanEmail,
        temporaryPassword: rawPassword,
        companyName: cleanCompany,
        name: cleanName,
        phone: cleanPhone,
        loginUrl,
      },
      tenant,
      emailSent,
      emailError,
    });
  } catch (err) {
    console.error('Error creating agency manually:', err);
    return res.status(500).json({ error: err.message || 'Failed to create agency account' });
  }
});

// List registered agencies with filters
router.get('/tenants', requireSuperAdmin, async (req, res) => {
  try {
    const { search = '', status = 'all', page = 1, limit = 50 } = req.query;
    const offset = (Number(page) - 1) * Number(limit);
    const params = [];
    let idx = 1;

    let whereClauses = [
      `LOWER(t.email) NOT IN ('admin@gmail.com', 'admin@ezzysync.com')`
    ];

    if (search && search.trim()) {
      const s = `%${search.trim().toLowerCase()}%`;
      params.push(s);
      whereClauses.push(`(
        LOWER(t.name) LIKE $${idx} 
        OR LOWER(t.email) LIKE $${idx} 
        OR LOWER(t.company_name) LIKE $${idx} 
        OR LOWER(COALESCE(t.phone, '')) LIKE $${idx}
        OR LOWER(COALESCE(s.whatsapp_number, '')) LIKE $${idx}
      )`);
      idx++;
    }

    if (status === 'paid') {
      whereClauses.push(`t.is_suspended = FALSE AND t.is_paused = FALSE AND t.plan_id IN ${PAID_IN} AND (t.plan_expires_at IS NULL OR t.plan_expires_at > NOW())`);
    } else if (status === 'trial') {
      whereClauses.push(`t.is_suspended = FALSE AND t.is_paused = FALSE AND (t.plan_id IS NULL OR t.plan_id IN ('FREE', 'TRIAL')) AND ( (t.plan_expires_at IS NOT NULL AND t.plan_expires_at > NOW()) OR (t.plan_expires_at IS NULL AND (NOW() - t.created_at) < ((${TRIAL_DAYS} + COALESCE(t.trial_extended_days, 0)) * INTERVAL '1 day')) )`);
    } else if (status === 'expired') {
      whereClauses.push(`t.is_suspended = FALSE AND t.is_paused = FALSE AND ( (t.plan_expires_at IS NOT NULL AND t.plan_expires_at <= NOW()) OR (t.plan_expires_at IS NULL AND ( (t.plan_id IN ${PAID_IN} AND t.plan_expires_at <= NOW()) OR ((t.plan_id IS NULL OR t.plan_id IN ('FREE', 'TRIAL')) AND (NOW() - t.created_at) >= ((${TRIAL_DAYS} + COALESCE(t.trial_extended_days, 0)) * INTERVAL '1 day')) )) )`);
    } else if (status === 'suspended') {
      whereClauses.push(`t.is_suspended = TRUE`);
    } else if (status === 'paused') {
      whereClauses.push(`t.is_paused = TRUE`);
    }

    const whereSQL = `WHERE ${whereClauses.join(' AND ')}`;

    const countRes = await query(`SELECT COUNT(*) FROM tenants t LEFT JOIN settings s ON s.tenant_id = t.id ${whereSQL}`, params);
    const total = Number(countRes.rows[0]?.count || 0);

    const listQuery = `
      SELECT
        t.id,
        t.name,
        t.email,
        t.company_name,
        COALESCE(NULLIF(t.phone, ''), s.whatsapp_number, '') AS phone,
        t.plan_id,
        COALESCE(p.name, 'Free Trial') AS plan_name,
        t.plan_expires_at,
        t.created_at,
        COALESCE(t.is_suspended, FALSE) AS is_suspended,
        COALESCE(t.is_paused, FALSE) AS is_paused,
        COALESCE(t.trial_extended_days, 0) AS trial_extended_days,
        COALESCE(t.extra_seats, 0) AS extra_seats,
        COALESCE(aw.balance, 0) AS ai_wallet_balance,
        COALESCE(t.admin_notes, '') AS admin_notes,
        s.gst_number,
        s.address,
        ws.status AS whatsapp_status,
        ws.phone_number AS whatsapp_phone,
        gc.connected AS gmail_connected,
        (SELECT COUNT(*) FROM users u WHERE u.tenant_id = t.id) AS team_count,
        (SELECT COUNT(*) FROM bookings b WHERE b.tenant_id = t.id AND b.deleted = FALSE) AS bookings_count,
        (SELECT COUNT(*) FROM leads l WHERE l.tenant_id = t.id AND l.deleted = FALSE) AS leads_count,
        (SELECT COALESCE(SUM(b.total_amount), 0) FROM bookings b WHERE b.tenant_id = t.id AND b.deleted = FALSE) AS total_revenue
      FROM tenants t
      LEFT JOIN plans p ON p.id = t.plan_id
      LEFT JOIN settings s ON s.tenant_id = t.id
      LEFT JOIN whatsapp_sessions ws ON ws.tenant_id = t.id
      LEFT JOIN gmail_connections gc ON gc.tenant_id = t.id
      LEFT JOIN ai_wallets aw ON aw.tenant_id = t.id
      ${whereSQL}
      ORDER BY t.created_at DESC
      LIMIT $${idx} OFFSET $${idx + 1};
    `;

    params.push(Number(limit), offset);
    const { rows } = await query(listQuery, params);

    // Compute days left & status
    const enriched = rows.map((r) => {
      const isSuspended = r.is_suspended;
      const isPaused = r.is_paused;
      const isPaid = PAID_PLAN_IDS.includes(r.plan_id);

      let status = 'TRIAL';
      let daysLeft = 0;

      if (isSuspended) {
        status = 'SUSPENDED';
      } else if (isPaused) {
        status = 'PAUSED';
      } else if (r.plan_expires_at) {
        // If an explicit expiration date is set (by admin or billing), respect it for all plans
        const diffMs = new Date(r.plan_expires_at).getTime() - Date.now();
        daysLeft = Math.ceil(diffMs / (24 * 60 * 60 * 1000));
        if (daysLeft > 0) {
          status = isPaid ? 'ACTIVE_PAID' : 'TRIAL';
        } else {
          status = 'EXPIRED';
        }
      } else if (isPaid) {
        status = 'ACTIVE_PAID';
        daysLeft = 30;
      } else {
        // Fallback for trials without explicit plan_expires_at
        const totalTrialDays = TRIAL_DAYS + (Number(r.trial_extended_days) || 0);
        const createdMs = new Date(r.created_at).getTime();
        const trialEndMs = createdMs + totalTrialDays * 24 * 60 * 60 * 1000;
        const diffMs = trialEndMs - Date.now();
        daysLeft = Math.ceil(diffMs / (24 * 60 * 60 * 1000));
        status = daysLeft > 0 ? 'TRIAL' : 'EXPIRED';
      }

      return {
        ...r,
        team_count: Number(r.team_count || 1),
        bookings_count: Number(r.bookings_count || 0),
        leads_count: Number(r.leads_count || 0),
        total_revenue: Number(r.total_revenue || 0),
        status,
        days_left: daysLeft,
      };
    });

    return res.json({
      tenants: enriched,
      total,
      page: Number(page),
      limit: Number(limit),
      totalPages: Math.ceil(total / Number(limit)),
    });
  } catch (err) {
    console.error('Error listing tenants:', err);
    return res.status(500).json({ error: 'Failed to list agencies' });
  }
});

// Agency 360 Details
router.get('/tenants/:id', requireSuperAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const tenantRes = await query(`
      SELECT
        t.*,
        p.name AS plan_name,
        s.company_logo_url,
        s.gst_number,
        s.address,
        s.whatsapp_number,
        ws.status AS whatsapp_status,
        ws.phone_number AS whatsapp_phone,
        gc.connected AS gmail_connected,
        gc.google_email AS gmail_email,
        COALESCE(aw.balance, 0) AS ai_wallet_balance
      FROM tenants t
      LEFT JOIN plans p ON p.id = t.plan_id
      LEFT JOIN settings s ON s.tenant_id = t.id
      LEFT JOIN whatsapp_sessions ws ON ws.tenant_id = t.id
      LEFT JOIN gmail_connections gc ON gc.tenant_id = t.id
      LEFT JOIN ai_wallets aw ON aw.tenant_id = t.id
      WHERE t.id = $1
    `, [id]);

    if (!tenantRes.rows[0]) return res.status(404).json({ error: 'Agency not found' });
    const tenant = tenantRes.rows[0];

    const [teamRes, paymentsRes, metricsRes] = await Promise.all([
      query(`SELECT id, name, email, role, created_at FROM users WHERE tenant_id = $1 ORDER BY created_at ASC`, [id]),
      query(`SELECT id, order_id, payment_id, plan_id, amount, currency, status, created_at,
                   COALESCE(kind, 'subscription') AS kind, billing_cycle, credits, base_amount, gst_amount
              FROM payments WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 20`, [id]),
      query(`
        SELECT
          (SELECT COUNT(*) FROM bookings WHERE tenant_id = $1 AND deleted = FALSE) AS total_bookings,
          (SELECT COALESCE(SUM(total_amount), 0) FROM bookings WHERE tenant_id = $1 AND deleted = FALSE) AS total_revenue,
          (SELECT COUNT(*) FROM leads WHERE tenant_id = $1 AND deleted = FALSE) AS total_leads,
          (SELECT COUNT(*) FROM quotations WHERE tenant_id = $1) AS total_quotations
      `, [id]),
    ]);

    return res.json({
      tenant: {
        ...tenant,
        team: teamRes.rows,
        payments: paymentsRes.rows,
        metrics: metricsRes.rows[0] || {},
      },
    });
  } catch (err) {
    console.error('Error getting tenant 360 details:', err);
    return res.status(500).json({ error: 'Failed to fetch details' });
  }
});

// Update Plan & Trial
router.patch('/tenants/:id/plan', requireSuperAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { planId, planExpiresAt, trialExtendedDays, isPaused, extraSeats } = req.body;

    if (planId !== undefined && !ASSIGNABLE_PLAN_IDS.includes(planId)) {
      return res.status(400).json({ error: 'Unknown plan.' });
    }
    if (extraSeats !== undefined && !isIntIn(extraSeats, 0, MAX_EXTRA_SEATS)) {
      return res.status(400).json({ error: `Extra seats must be a whole number from 0 to ${MAX_EXTRA_SEATS}.` });
    }
    if (trialExtendedDays !== undefined && !isIntIn(trialExtendedDays, 0, 365)) {
      return res.status(400).json({ error: 'Bonus trial days must be a whole number from 0 to 365.' });
    }
    if (planExpiresAt !== undefined && planExpiresAt !== null && Number.isNaN(new Date(planExpiresAt).getTime())) {
      return res.status(400).json({ error: 'Plan expiry is not a valid date.' });
    }

    const fields = [];
    const params = [id];
    let idx = 2;

    if (planId !== undefined) {
      fields.push(`plan_id = $${idx++}`);
      params.push(planId === 'TRIAL' ? 'FREE' : planId);
    }
    if (extraSeats !== undefined) {
      fields.push(`extra_seats = $${idx++}`);
      params.push(Number(extraSeats));
    }
    if (planExpiresAt !== undefined) {
      fields.push(`plan_expires_at = $${idx++}`);
      params.push(planExpiresAt);
    }
    if (trialExtendedDays !== undefined) {
      fields.push(`trial_extended_days = $${idx++}`);
      params.push(Number(trialExtendedDays));
    }
    if (isPaused !== undefined) {
      fields.push(`is_paused = $${idx++}`);
      params.push(Boolean(isPaused));
    }

    if (fields.length > 0) {
      const upd = await query(`UPDATE tenants SET ${fields.join(', ')} WHERE id = $1`, params);
      if (upd.rowCount === 0) return res.status(404).json({ error: 'Agency not found' });
    }

    return res.json({ message: 'Agency plan updated successfully' });
  } catch (err) {
    console.error('Error updating plan:', err);
    return res.status(500).json({ error: 'Failed to update plan' });
  }
});

// Add or remove AI Wallet credits (goodwill, refunds, corrections). Same
// ledger the CRM writes to, so the agency sees it on its Profile page. Never
// lets the balance go below zero.
router.post('/tenants/:id/ai-wallet/adjust', requireSuperAdmin, async (req, res) => {
  const { id } = req.params;
  const credits = Number(req.body?.credits);
  const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 200) : '';
  if (!Number.isInteger(credits) || credits === 0 || Math.abs(credits) > 1000000) {
    return res.status(400).json({ error: 'Enter a whole number of credits (positive to add, negative to remove).' });
  }
  if (!note) {
    return res.status(400).json({ error: 'Add a short reason for the adjustment.' });
  }

  let client;
  try {
    const exists = await query('SELECT 1 FROM tenants WHERE id = $1', [id]);
    if (!exists.rows.length) return res.status(404).json({ error: 'Agency not found' });

    client = await pool.connect();
    await client.query('BEGIN');
    await client.query(
      'INSERT INTO ai_wallets (tenant_id, balance) VALUES ($1, 0) ON CONFLICT (tenant_id) DO NOTHING',
      [id]
    );
    const upd = await client.query(
      `UPDATE ai_wallets SET balance = balance + $2, updated_at = now()
        WHERE tenant_id = $1 AND balance + $2 >= 0
        RETURNING balance`,
      [id, credits]
    );
    if (!upd.rows.length) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'That would take the wallet below zero.' });
    }
    const balance = upd.rows[0].balance;
    await client.query(
      `INSERT INTO ai_wallet_transactions (tenant_id, type, credits, balance_after, note)
       VALUES ($1, 'adjustment', $2, $3, $4)`,
      [id, credits, balance, note]
    );
    await client.query('COMMIT');
    console.info(`[admin] AI Wallet adjusted tenant=${id} credits=${credits} by=${req.user?.email || 'unknown'}`);
    return res.json({ message: 'AI Wallet updated.', balance });
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    if (err?.code === '22P02') return res.status(400).json({ error: 'Invalid agency id' });
    console.error('Error adjusting AI Wallet:', err);
    return res.status(500).json({ error: 'Failed to update AI Wallet' });
  } finally {
    if (client) client.release();
  }
});

// Update Profile & Admin Notes
router.patch('/tenants/:id/profile', requireSuperAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { name, companyName, email, phone, adminNotes } = req.body;
    const fields = [];
    const params = [id];
    let idx = 2;

    if (name !== undefined) {
      fields.push(`name = $${idx++}`);
      params.push(name.trim());
    }
    if (companyName !== undefined) {
      fields.push(`company_name = $${idx++}`);
      params.push(companyName.trim());
    }
    if (email !== undefined) {
      fields.push(`email = $${idx++}`);
      params.push(email.trim().toLowerCase());
    }
    if (phone !== undefined) {
      fields.push(`phone = $${idx++}`);
      params.push(phone.trim());
    }
    if (adminNotes !== undefined) {
      fields.push(`admin_notes = $${idx++}`);
      params.push(adminNotes);
    }

    if (fields.length > 0) {
      await query(`UPDATE tenants SET ${fields.join(', ')} WHERE id = $1`, params);
    }

    return res.json({ message: 'Agency profile updated' });
  } catch (err) {
    console.error('Error updating profile:', err);
    return res.status(500).json({ error: 'Failed to update agency profile' });
  }
});

// Suspend / Reactivate Agency
router.patch('/tenants/:id/status', requireSuperAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { isSuspended } = req.body;
    await query('UPDATE tenants SET is_suspended = $1 WHERE id = $2', [Boolean(isSuspended), id]);
    return res.json({ message: isSuspended ? 'Agency suspended' : 'Agency reactivated' });
  } catch (err) {
    console.error('Error updating suspension:', err);
    return res.status(500).json({ error: 'Failed to update status' });
  }
});

// 1-Click Impersonation: generates auth tokens for the CRM
router.post('/tenants/:id/impersonate', requireSuperAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const userRes = await query(`
      SELECT u.*, t.company_name, t.plan_id 
      FROM users u 
      JOIN tenants t ON t.id = u.tenant_id 
      WHERE u.tenant_id = $1 
      ORDER BY (u.role = 'ADMIN') DESC, u.created_at ASC 
      LIMIT 1;
    `, [id]);

    const targetUser = userRes.rows[0];
    if (!targetUser) return res.status(404).json({ error: 'No admin user found for this agency' });

    // Mint access token for Main CRM
    const token = jwt.sign(
      {
        userId: targetUser.id,
        tenantId: targetUser.tenant_id,
        email: targetUser.email,
        role: targetUser.role,
        impersonatedBy: req.user.email,
      },
      MAIN_CRM_JWT_SECRET,
      { expiresIn: '2h' }
    );

    // No refresh token: anything signed with this secret is a valid CRM access
    // token, so a "refresh" JWT would be 24h of access without impersonatedBy.
    return res.json({
      token,
      user: {
        userId: targetUser.id,
        tenantId: targetUser.tenant_id,
        email: targetUser.email,
        name: targetUser.name,
        role: targetUser.role,
        companyName: targetUser.company_name,
        planId: targetUser.plan_id || 'FREE',
      },
    });
  } catch (err) {
    console.error('Error impersonating agency:', err);
    return res.status(500).json({ error: 'Failed to log in as agency' });
  }
});

// Reset Agent Password
router.post('/tenants/:id/reset-password', requireSuperAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { customPassword, sendEmail = true } = req.body;

    // 1. Fetch tenant details
    const tenantRes = await query(`
      SELECT t.id, t.name, t.email, t.company_name, t.phone, s.whatsapp_number
      FROM tenants t
      LEFT JOIN settings s ON s.tenant_id = t.id
      WHERE t.id = $1
    `, [id]);

    if (!tenantRes.rows[0]) {
      return res.status(404).json({ error: 'Agency not found' });
    }
    const tenant = tenantRes.rows[0];

    // 2. Fetch primary admin user
    const userRes = await query(`
      SELECT id, email, name, role
      FROM users
      WHERE tenant_id = $1
      ORDER BY (role = 'ADMIN') DESC, created_at ASC
      LIMIT 1;
    `, [id]);

    const targetUser = userRes.rows[0];
    const targetEmail = targetUser?.email || tenant.email;
    const targetName = targetUser?.name || tenant.name;
    const targetPhone = tenant.phone || tenant.whatsapp_number || '';

    // 3. New password validation and hashing
    const rawPassword = customPassword && customPassword.trim()
      ? customPassword.trim()
      : `Ezzy@${Math.floor(1000 + Math.random() * 9000)}`;

    if (rawPassword.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters long' });
    }

    const passwordHash = await bcrypt.hash(rawPassword, 10);

    // 4. Update password on tenants table
    await query(`UPDATE tenants SET password_hash = $1 WHERE id = $2`, [passwordHash, id]);

    // 5. Update password on users table
    if (targetUser) {
      await query(`UPDATE users SET password_hash = $1 WHERE id = $2`, [passwordHash, targetUser.id]);
    } else {
      await query(`
        INSERT INTO users (tenant_id, email, password_hash, name, role, is_super_admin)
        VALUES ($1, $2, $3, $4, 'ADMIN', FALSE)
        ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash
      `, [id, targetEmail.toLowerCase().trim(), passwordHash, targetName]);
    }

    const loginUrl = `${process.env.MAIN_CRM_URL || 'http://localhost:5173'}/login`;
    let emailSent = false;
    let emailError = null;

    // 6. Send email if requested
    if (sendEmail && targetEmail) {
      try {
        await sendCredentialsEmail({
          to: targetEmail,
          name: targetName,
          agencyName: tenant.company_name || targetName,
          password: rawPassword,
          loginUrl,
          isReset: true,
        });
        emailSent = true;
      } catch (mErr) {
        console.error('Failed to send reset password email:', mErr);
        emailError = mErr.message;
      }
    }

    return res.json({
      message: `Password reset successfully for ${tenant.company_name || targetName}`,
      credentials: {
        agencyId: tenant.id,
        companyName: tenant.company_name || targetName,
        name: targetName,
        email: targetEmail,
        phone: targetPhone,
        temporaryPassword: rawPassword,
        loginUrl,
      },
      emailSent,
      emailError,
    });
  } catch (err) {
    console.error('Error resetting agent password:', err);
    return res.status(500).json({ error: err.message || 'Failed to reset password' });
  }
});

// Delete Agency
router.delete('/tenants/:id', requireSuperAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    await query('DELETE FROM tenants WHERE id = $1', [id]);
    return res.json({ message: 'Agency deleted permanently' });
  } catch (err) {
    console.error('Error deleting agency:', err);
    return res.status(500).json({ error: 'Failed to delete agency' });
  }
});

module.exports = router;
