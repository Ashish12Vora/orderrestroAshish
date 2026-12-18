// Keep old-server compatibility while preferring the stable API error code.
const legacyKeys: Record<string, string> = {
  "A valid setup token is required to set up this server. The server operator can find it in the server console or setup-token file.": "signup.setupTokenInvalid",
  "Sign-up is closed on this server. Ask the restaurant owner to create your account.": "signup.closedBody",
  "An account with this email already exists": "signup.emailExists",
};

export function signupErrorKey(error: unknown): string {
  if (!error || typeof error !== "object") return "signup.failed";
  if ("code" in error && error.code === "SETUP_TOKEN_REQUIRED") return "signup.setupTokenInvalid";
  if ("message" in error && typeof error.message === "string" && Object.hasOwn(legacyKeys, error.message)) {
    return legacyKeys[error.message];
  }
  return "signup.failed";
}
