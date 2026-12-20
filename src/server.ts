import { type CatalogStore, createCatalogStore } from "./cache";
import { errorMessage } from "./sources/http";
import { defaultAdapters } from "./sources/registry";

export interface AppDeps {
  store: CatalogStore;
  now?: () => Date;
}

const BASE_HEADERS = {
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
} as const;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...BASE_HEADERS,
      "content-type": "application/json; charset=utf-8",
    },
  });
}

function text(body: string, status: number): Response {
  return new Response(body, {
    status,
    headers: {
      ...BASE_HEADERS,
      "content-type": "text/plain; charset=utf-8",
    },
  });
}

export function createApp(deps: AppDeps): (request: Request) => Promise<Response> {
  void deps.now;

  return async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    const method = request.method.toUpperCase();

    if (method === "GET" && url.pathname === "/api/opportunities") {
      try {
        const catalog = await deps.store.get();
        return json(catalog);
      } catch (error) {
        return json({ error: errorMessage(error) }, 500);
      }
    }

    if (method === "GET" && url.pathname === "/health") {
      try {
        const catalog = await deps.store.get();
        return json({
          ok: true,
          generatedAt: catalog.generatedAt,
          stale: catalog.stale,
          sources: catalog.sources.map((source) => ({
            name: source.name,
            state: source.state,
            itemCount: source.itemCount,
          })),
        });
      } catch (error) {
        return json({ ok: false, error: errorMessage(error) }, 503);
      }
    }

    return text("Not found", 404);
  };
}

if (import.meta.main) {
  const snapshotPath = process.env.FINDR_SNAPSHOT_PATH ?? "data/cache/opportunities.json";
  const port = Number(process.env.PORT ?? 3000);
  const store = createCatalogStore({
    adapters: defaultAdapters({ env: process.env }),
    snapshotPath,
  });
  const app = createApp({ store });
  const server = Bun.serve({ port, fetch: app });
  console.log(`findr listening on http://localhost:${server.port}`);
}
