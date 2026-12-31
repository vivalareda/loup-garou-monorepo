const utf8 = new TextEncoder();

async function sha256(text: string) {
  return new Uint8Array(
    await crypto.subtle.digest('SHA-256', utf8.encode(text))
  );
}

/**
 * Whether `given` is the `expected` secret. Both sides are hashed first so
 * the constant-time compare also hides the secret's length.
 */
async function isSecret(given: string, expected: string) {
  const [actual, wanted] = await Promise.all([sha256(given), sha256(expected)]);

  return crypto.subtle.timingSafeEqual(actual, wanted);
}

/**
 * Whether a request may read the log of a room's games, which holds their
 * secrets: `Authorization: Bearer <LOG_TOKEN>`. Unlike `ACCESS_TOKEN`, no
 * client is built with this one, and without it nobody may.
 */
export async function mayReadLogs(
  request: Request,
  logToken: string | undefined
) {
  const given = request.headers.get('Authorization');

  return logToken && given ? isSecret(given, `Bearer ${logToken}`) : false;
}

/**
 * Whether a request may open a room. With no `ACCESS_TOKEN` configured
 * every request may (local dev); with one, `?token=` must match it.
 *
 * A token compiled into the mobile app or the dashboard keeps random
 * scanners out; anyone holding a client build has it. It is not
 * authentication.
 */
export async function hasAccess(url: URL, accessToken: string | undefined) {
  if (!accessToken) {
    return true;
  }

  const given = url.searchParams.get('token');

  if (given === null) {
    return false;
  }

  return isSecret(given, accessToken);
}
