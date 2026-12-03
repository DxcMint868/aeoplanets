import { QueryClient, QueryFunction } from "@tanstack/react-query";
import { apiErrorFromResponse } from "./apiError";

async function throwIfResNotOk(res: Response) {
  if (!res.ok) {
    const text = (await res.text()) || res.statusText;
    throw apiErrorFromResponse(res.status, res.statusText, text);
  }
}

export async function apiRequest(
  method: string,
  url: string,
  data?: unknown | undefined,
  idempotencyKey?: string,
): Promise<Response> {
  const res = await fetch(url, {
    method,
    headers:
    {
      "Content-Type": "application/json",
      ...(idempotencyKey ? { "idempotency-key": idempotencyKey } : {})
    },
    body: data ? JSON.stringify(data) : undefined,
    credentials: "include",
  });

  if (res.headers.has("X-AI-Usage-Status")) {
    queryClient.invalidateQueries({ queryKey: ["/api/ai-usage/status"] });
  }

  await throwIfResNotOk(res);
  return res;
}

type UnauthorizedBehavior = "returnNull" | "throw";
export const getQueryFn: <T>(options: {
  on401: UnauthorizedBehavior;
}) => QueryFunction<T> =
  ({ on401: unauthorizedBehavior }) =>
    async ({ queryKey }) => {
      const res = await fetch(queryKey.join("/") as string, {
        credentials: "include",
      });

      if (unauthorizedBehavior === "returnNull" && res.status === 401) {
        return null;
      }

      await throwIfResNotOk(res);
      return await res.json();
    };

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      queryFn: getQueryFn({ on401: "throw" }),
      refetchInterval: false,
      refetchOnWindowFocus: false,
      staleTime: Infinity,
      retry: false,
    },
    mutations: {
      retry: false,
    },
  },
});
