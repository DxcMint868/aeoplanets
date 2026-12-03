import { Request, Response, NextFunction } from "express";
import { redis } from "../services/cache";
import { getUserId } from "server/localAuth";

interface CachedResponse {
  statusCode: number;
  body: any;
  timestamp: number;
}

interface CachedAuthedResponse extends CachedResponse {
  userId: string;
}

const getIdempotencyCacheKey = (idempotencyKey: string): string => {
  return `idempotency:${idempotencyKey}`
}

export const withAuthedIdempotency = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const userId = getUserId(req);
  withIdempotency(req, res, next, { userId })
}

const writeCache = async (cacheKey: string, content: unknown): Promise<void> => {
  const contentStr = JSON.stringify(content, null, 2);
  try {
    redis.setEx(
      cacheKey,
      86400,
      typeof content === 'string' ? content : JSON.stringify(content, null, 2),
    );
  } catch (writeErr) {
    console.error(`Idempotency cache write error: ${writeErr}`, {
      cacheKey,
      contentStr,
    })
  }
}

export const withIdempotency = async (
  req: Request,
  res: Response,
  next: NextFunction,
  options?: {
    userId?: string
  }
) => {
  const idempotencyKey = req.headers["idempotency-key"] as string;
  if (!idempotencyKey) {
    return res.status(400).json({ error: "Idempotency-Key header required" });
  }

  const cacheKey = getIdempotencyCacheKey(idempotencyKey);
  const requestUserId = options?.userId;
  const requestHasValidUserId = typeof requestUserId === "string" && requestUserId.length

  try {
    const cachedResponse = await redis.get(cacheKey);
    if (cachedResponse) {
      const parsed: CachedResponse = JSON.parse(cachedResponse);

      const cachedUserId = (parsed as CachedAuthedResponse).userId;
      const cacheHasValidUserId = typeof cachedUserId === 'string' && cachedUserId.length;
      if (requestHasValidUserId !== cacheHasValidUserId) {
        console.error('Idempotency format mismatch');
        return res.status(422).json("Unprocessable request");
      }
      if ((requestHasValidUserId || cacheHasValidUserId) && (cachedUserId !== requestUserId)) {
        console.warn(`Idempontecy user mistmatch. request=${requestUserId},cache=${cachedUserId}. Not reusing stored outcome.`);
        return next();
      }

      // extend the cache
      await writeCache(cacheKey, cachedResponse);
      return res.status(parsed.statusCode).json(parsed.body);
    }

    // Intercept res.json to cache the response
    const originalJson = res.json.bind(res);
    res.json = function (body: any) {
      let responseData = {
        statusCode: res.statusCode,
        body: body,
        timestamp: Date.now(),
      };
      if (requestHasValidUserId) {
        Object.assign(responseData, { userId: requestUserId });
      }

      // Cache the accepted outcome for 24 hours. Rejections (4xx/5xx) are
      // conditions of the moment, never an outcome: caching a 409 in-flight
      // would keep replaying "already running" long after the scan finished.
      if (res.statusCode < 400) {
        writeCache(cacheKey, responseData);
      }
      return originalJson(body);
    };

    next();
  } catch (error) {
    console.error("Idempotency middleware error:", error);
    next();
  }
};
