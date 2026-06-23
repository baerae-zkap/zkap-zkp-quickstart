/**
 * Google OAuth Server — Obtains a real JWT ID token with a ZK nonce.
 *
 * Based on: zkap-contracts-private/test/e2e/manual/OAuthSingleGoogle.e2e.test.ts
 *
 * Flow:
 *   1. Start Express server on OAUTH_REDIRECT_PORT (default 3002)
 *   2. Open Google OAuth consent URL with nonce embedded
 *   3. User logs in → Google redirects to /callback with auth code
 *   4. Exchange auth code for tokens → extract ID token (JWT)
 *   5. Parse JWT header for kid → fetch RSA public key from Google JWKS
 *   6. Return JWT + RSA modulus
 *
 * The nonce is critical: it must equal Poseidon(userOpHash, random) for ZK proofs.
 */

import express from "express";
import http from "http";
import https from "https";

export interface OAuthResult {
  idToken: string;
  sub: string;
  iss: string;
  aud: string;
  exp: number;
  nonce: string;
  kid: string;
  rsaModulusBase64: string;
}

interface GoogleTokenResponse {
  id_token?: string;
  access_token?: string;
  error?: string;
}

/**
 * Decode a JWT without verifying (splits by dot, base64-decodes header + payload).
 */
function decodeJwt(token: string): { header: any; payload: any } {
  const parts = token.split(".");
  const header = JSON.parse(
    Buffer.from(parts[0], "base64url").toString("utf-8")
  );
  const payload = JSON.parse(
    Buffer.from(parts[1], "base64url").toString("utf-8")
  );
  return { header, payload };
}

/**
 * Fetch Google's JWKS and find the RSA public key matching the kid.
 */
async function fetchGoogleRsaKey(
  kid: string
): Promise<{ n: string; e: string }> {
  const jwksUrl = "https://www.googleapis.com/oauth2/v3/certs";

  return new Promise((resolve, reject) => {
    https.get(jwksUrl, (res) => {
      let data = "";
      res.on("data", (chunk) => (data += chunk));
      res.on("end", () => {
        try {
          const jwks = JSON.parse(data);
          const key = jwks.keys.find((k: any) => k.kid === kid);
          if (!key) {
            reject(new Error(`RSA key not found for kid: ${kid}`));
            return;
          }
          resolve({ n: key.n, e: key.e });
        } catch (err) {
          reject(err);
        }
      });
      res.on("error", reject);
    });
  });
}

/**
 * Exchange authorization code for tokens using Google's token endpoint.
 */
async function exchangeCodeForToken(
  code: string,
  clientId: string,
  clientSecret: string,
  redirectUri: string
): Promise<string> {
  const params = new URLSearchParams({
    code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirectUri,
    grant_type: "authorization_code",
  });

  return new Promise((resolve, reject) => {
    const postData = params.toString();
    const req = https.request(
      {
        hostname: "oauth2.googleapis.com",
        path: "/token",
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "Content-Length": Buffer.byteLength(postData),
        },
      },
      (res) => {
        let data = "";
        res.on("data", (chunk) => (data += chunk));
        res.on("end", () => {
          try {
            const response: GoogleTokenResponse = JSON.parse(data);
            if (response.error) {
              reject(new Error(`Token exchange failed: ${response.error}`));
              return;
            }
            if (!response.id_token) {
              reject(new Error("No id_token in response"));
              return;
            }
            resolve(response.id_token);
          } catch (err) {
            reject(err);
          }
        });
      }
    );
    req.on("error", reject);
    req.write(postData);
    req.end();
  });
}

/**
 * Start the OAuth server and wait for user login.
 * Returns the JWT ID token and RSA public key details.
 *
 * @param clientId - Google OAuth client ID
 * @param clientSecret - Google OAuth client secret
 * @param nonce - ZK nonce = Poseidon(userOpHash, random)
 * @param port - Local server port (default 3002)
 * @param timeoutMs - Login timeout in ms (default 5 minutes)
 */
export function getOAuthToken(
  clientId: string,
  clientSecret: string,
  nonce: string,
  port: number = 3002,
  timeoutMs: number = 5 * 60 * 1000
): Promise<OAuthResult> {
  return new Promise((resolve, reject) => {
    const redirectUri = `http://localhost:${port}/callback`;

    // Build Google OAuth URL with nonce
    const authUrl =
      `https://accounts.google.com/o/oauth2/v2/auth?` +
      `client_id=${encodeURIComponent(clientId)}` +
      `&redirect_uri=${encodeURIComponent(redirectUri)}` +
      `&response_type=code` +
      `&scope=${encodeURIComponent("openid email profile")}` +
      `&nonce=${encodeURIComponent(nonce)}` +
      `&access_type=offline` +
      `&include_granted_scopes=true`;

    const app = express();
    const server = http.createServer(app);

    // Track the login-timeout timer so every resolve/reject path can clear it.
    // An un-cleared timer keeps the Node event loop alive, which made the
    // process hang for ~5 minutes after an otherwise-successful login.
    let loginTimeout: ReturnType<typeof setTimeout> | undefined;
    const cleanup = () => {
      if (loginTimeout) clearTimeout(loginTimeout);
      server.closeAllConnections?.();
      server.close();
    };

    app.get("/callback", async (req: any, res: any) => {
      try {
        const { code } = req.query;
        if (!code) {
          res.status(400).send("Missing authorization code");
          return;
        }

        // Exchange code for ID token
        const idToken = await exchangeCodeForToken(
          code as string,
          clientId,
          clientSecret,
          redirectUri
        );

        // Decode JWT
        const { header, payload } = decodeJwt(idToken);
        const kid = header.kid;

        // Fetch RSA public key from Google JWKS
        const rsaKey = await fetchGoogleRsaKey(kid);

        const result: OAuthResult = {
          idToken,
          sub: payload.sub,
          iss: payload.iss,
          aud: payload.aud,
          exp: payload.exp,
          nonce: payload.nonce,
          kid,
          rsaModulusBase64: rsaKey.n,
        };

        // Respond and close server
        res.set("Connection", "close");
        res.status(200).end(
          "Login successful! You can close this tab and return to the terminal."
        );
        setImmediate(cleanup);

        resolve(result);
      } catch (error) {
        res.status(500).send("Authentication failed. Check the terminal.");
        cleanup();
        reject(error);
      }
    });

    server.on("error", (err: any) => {
      cleanup();
      console.error(
        `OAuth server failed to start on port ${port}:`,
        err.message
      );
      reject(err);
    });

    server.listen(port, () => {
      console.log("");
      console.log("=".repeat(65));
      console.log(
        "  Open the URL below in your browser to log in with Google:"
      );
      console.log("");
      console.log(`  ${authUrl}`);
      console.log("");
      console.log("=".repeat(65));
      console.log("");
    });

    // Timeout — store the handle so the success/error paths can clear it.
    loginTimeout = setTimeout(() => {
      cleanup();
      reject(
        new Error(
          `OAuth login timeout (${timeoutMs / 1000}s). Please try again.`
        )
      );
    }, timeoutMs);
  });
}
