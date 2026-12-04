const { google } = require("googleapis");
const env = require("./env");

function createOAuth2Client(redirectUri) {
  return new google.auth.OAuth2(
    env.google.clientId,
    env.google.clientSecret,
    redirectUri || env.google.redirectUri
  );
}

// Legacy singleton kept for existing Gmail callers; new multi-tenant flows
// should call createOAuth2Client() so concurrent requests cannot overwrite
// another tenant's credentials.
const oauth2Client = createOAuth2Client();

oauth2Client.createOAuth2Client = createOAuth2Client;

module.exports = oauth2Client;
