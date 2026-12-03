export async function retryRequest(
  request,
  {
    maxAttempts = 3,
    baseDelayMs = 250,
    shouldRetry = () => false,
    wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  } = {},
) {
  if (typeof request !== "function") {
    throw new TypeError("request must be a function");
  }

  if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 10) {
    throw new RangeError("maxAttempts must be between 1 and 10");
  }

  if (!Number.isFinite(baseDelayMs) || baseDelayMs < 0 || baseDelayMs > 30000) {
    throw new RangeError("baseDelayMs must be between 0 and 30000");
  }

  if (typeof shouldRetry !== "function" || typeof wait !== "function") {
    throw new TypeError("shouldRetry and wait must be functions");
  }

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await request();
    } catch (error) {
      if (attempt === maxAttempts || (await shouldRetry(error)) !== true) {
        throw error;
      }

      const delay = Math.min(baseDelayMs * 2 ** (attempt - 1), 30000);
      await wait(delay);
    }
  }
}
