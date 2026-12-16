const bcrypt = require('bcryptjs');
const { passwordProblem, createAgencyAccount, deliverCredentials } = require('./accounts');

const text = (value) => (typeof value === 'string' ? value.trim() : '');

function parseAgency(body = {}) {
  const agency = {
    companyName: text(body.companyName),
    name: text(body.name),
    email: text(body.email).toLowerCase(),
    phone: text(body.phone),
    // Not trimmed: a space is reported instead of silently changing the password.
    password: typeof body.password === 'string' ? body.password : '',
  };
  const { companyName, name, email, phone, password } = agency;

  if (!companyName || companyName.length > 150) return { error: 'Agency name is required (at most 150 characters).' };
  if (!name || name.length > 100) return { error: 'Owner name is required (at most 100 characters).' };
  // Strict on purpose: this address is placed into a mail header and an HTML body.
  if (email.length > 254 || !/^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(email)) {
    return { error: 'A valid email is required.' };
  }
  if (phone && (!/^[+\d\s()-]+$/.test(phone) || !/^\d{10,15}$/.test(phone.replace(/\D/g, '')))) {
    return { error: 'Phone must be 10 to 15 digits.' };
  }
  const problem = passwordProblem(password, email);
  return problem ? { error: problem } : { agency };
}

/** POST /api/tenants - an agency plus its ADMIN login, without an access request. */
async function createAgency(req, res) {
  const { agency, error } = parseAgency(req.body);
  if (error) return res.status(400).json({ error });
  const { companyName, name, email, phone, password } = agency;

  try {
    const passwordHash = await bcrypt.hash(password, 10);
    const { id } = await createAgencyAccount({ email, passwordHash, name, companyName, phone });
    console.log(`[Audit] ${req.user.email} created agency ${id}`);

    const loginUrl = `${process.env.MAIN_CRM_URL || 'http://localhost:5173'}/login`;
    const delivery = await deliverCredentials(req.body.sendEmail === true, {
      to: email, name, agencyName: companyName, password, loginUrl,
    });

    return res.status(201).json({ tenant: { id, email, name, companyName, phone }, loginUrl, ...delivery });
  } catch (err) {
    if (err.status === 409) return res.status(409).json({ error: err.message });
    console.error('Error creating agency:', err);
    return res.status(500).json({ error: 'Failed to create agency' });
  }
}

module.exports = { createAgency };
