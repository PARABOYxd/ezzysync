const express = require("express");
const router = express.Router();

const googleController = require("../controllers/googleController");
const { requireAuth } = require("../middleware/authMiddleware");
const { requireAdmin } = require("../middleware/permissionMiddleware");

// The OAuth pair carries its own signed token in the query string, because the
// browser is redirected here by Google rather than by our app.
router.get("/auth", googleController.googleAuth);
router.get("/callback", googleController.googleCallback);

// These two are ordinary in-app calls and use the normal bearer token.
router.get("/gmail/status", requireAuth, googleController.gmailStatus);
router.post("/gmail/disconnect", requireAuth, googleController.disconnectGmail);

// Private Google Sheets OAuth (per-tenant, spreadsheets.readonly).
router.post("/sheets/auth-url", requireAuth, requireAdmin, googleController.sheetsAuthUrl);
router.get("/sheets/status", requireAuth, requireAdmin, googleController.sheetsStatus);
router.post("/sheets/disconnect", requireAuth, requireAdmin, googleController.disconnectSheets);

module.exports = router;