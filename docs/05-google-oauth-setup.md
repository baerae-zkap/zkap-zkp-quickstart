# Google OAuth Setup

## What

This step registers a Google OAuth 2.0 application and adds your credentials to `.env`. ZKAP uses Google's JWT (ID token) as the identity proof inside the ZK circuit — the circuit verifies the RSA signature on the JWT without revealing your credentials on-chain.

## Concepts

**Client ID (`aud` claim)**
Every Google OAuth app has a Client ID. When Google issues a JWT, it sets the `aud` (audience) field to this value. ZKAP hashes this Client ID with Poseidon to produce `hAudList`, which is committed on-chain during wallet creation. The ZK circuit checks that the JWT's `aud` matches the registered `hAudList` — without revealing the actual Client ID.

**RSA key rotation**
Google rotates its RSA signing keys periodically (roughly every few days) and typically publishes two keys at once so a JWT can be signed by either. `npm run step:merkle` inserts **every** current JWKS key as a separate leaf; `step:update-key` picks the leaf whose `kid` matches the JWT header. If Google rotates in both keys after you set up the Merkle tree, proofs will fail with either `InvalidMerkleRoot()` (the wallet's cached root is stale) or a kid-mismatch error. Fix: re-run `npm run step:merkle` to pick up the new key set, then bump `WALLET_SALT` and re-run `step:wallet` (or call `refreshMerkleRoots()` on the existing wallet) so the wallet's cached root reflects the updated tree.

**Test mode**
Google OAuth apps start in "test mode," which limits logins to explicitly added test users. This is sufficient for the quickstart. You do not need to publish the app.

## Prerequisites

- A Google account
- Access to [Google Cloud Console](https://console.cloud.google.com)
- `.env` file in the project root (copy from `.env.example`)

## Instructions

### 1. Create or select a project

1. Go to [console.cloud.google.com](https://console.cloud.google.com).
2. Click the project selector at the top, then **New Project**.
3. Name it `ZKAP Quickstart` (or any name), click **Create**.

### 2. Configure the OAuth consent screen

1. In the left sidebar, go to **APIs & Services** → **OAuth consent screen**.
2. Select **External**, click **Create**.
3. Fill in the required fields:
   - **App name**: `ZKAP Quickstart`
   - **User support email**: your Google account email
   - **Developer contact information**: your email
4. Click **Save and Continue**.

### 3. Add scopes

1. On the **Scopes** page, click **Add or Remove Scopes**.
2. Add the following scopes:

   | Scope | Description |
   |-------|-------------|
   | `openid` | Required for ID token |
   | `.../auth/userinfo.email` | Read email address |
   | `.../auth/userinfo.profile` | Read basic profile |

3. Click **Update**, then **Save and Continue**.

### 4. Add a test user

1. On the **Test users** page, click **Add Users**.
2. Enter your Google account email address.
3. Click **Add**, then **Save and Continue**.

> Test-mode apps restrict logins to listed test users — with one exception: **owners and editors of the GCP project can always log in**, even if not in the test-user list. If you are the project creator, this step is technically optional. Add your account anyway so the setup works for collaborators.

### 5. Create OAuth credentials

1. In the left sidebar, go to **APIs & Services** → **Credentials**.
2. Click **Create Credentials** → **OAuth 2.0 Client IDs**.
3. Set **Application type** to **Web application**.
4. Set **Name** to `ZKAP Quickstart`.
5. Under **Authorized redirect URIs**, click **Add URI** and enter:

   ```
   http://localhost:3002/callback
   ```

6. Click **Create**.

### 6. Copy credentials

A dialog appears with your credentials:

- **Your Client ID** — copy this value
- **Your Client Secret** — copy this value

### 7. Add to `.env`

Open `.env` in the project root and set:

```env
GOOGLE_CLIENT_ID=123456789-abcdefghijklmnop.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=GOCSPX-your-secret-here
```

Replace the values with the ones you copied.

## What Happened

- You registered a Google OAuth app with the correct redirect URI (`http://localhost:3002/callback`).
- Your Client ID will be Poseidon-hashed to `hAudList` in the next step — this hash is what gets committed on-chain.
- Your Client Secret allows the local OAuth server to exchange the authorization code for a JWT.

> **Note on key rotation**: Google rotates RSA signing keys periodically and publishes two keys at a time. If proof generation fails after the Merkle tree was set up, re-run `npm run step:merkle` to pick up the current JWKS, then either bump `WALLET_SALT` and redeploy the wallet (`npm run step:wallet`) or call `refreshMerkleRoots()` on the existing wallet so its cached root matches the refreshed tree.

## Test

Verify your setup works end-to-end:

```bash
npm run step:oauth
```

This starts a local OAuth server on port 3002 and prints a Google OAuth URL. Open that URL in your browser to complete the login flow. On success you will see:

```
  ✓ OAuth login successful!
    sub: 1234567890
    iss: https://accounts.google.com
    aud: 123456789-....apps.googleusercontent.com
```

If this fails, check the troubleshooting guide at `docs/09-troubleshooting.md`.

## Next

Proceed to [06-configuration.md](./06-configuration.md) — generate hashes and set up the Merkle tree.
