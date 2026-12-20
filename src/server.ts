import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type Catalog, type CatalogStore, createCatalogStore } from "./cache";
import type { Opportunity } from "./normalize";
import {
  buildFinderUrl,
  type FinderQuery,
  parseFinderQuery,
  type RenderModel,
  renderDetailInner,
  renderPage,
  renderPartialResults,
  renderRefreshResponse,
  renderResultsRegion,
  renderSaveForm,
} from "./render";
import { isValidOpportunityId, parseSavedCookie, toggleSavedCookie } from "./saved";
import { errorMessage } from "./sources/http";
import { defaultAdapters } from "./sources/registry";

export interface AppDeps {
  store: CatalogStore;
  now?: () => Date;
}

const PUBLIC_DIR = fileURLToPath(new URL("../public/", import.meta.url));
const STATIC_FILES: Record<string, { file: string; type: string }> = {
  "/styles.css": { file: "styles.css", type: "text/css; charset=utf-8" },
  "/vendor/htmx.min.js": { file: "vendor/htmx.min.js", type: "text/javascript; charset=utf-8" },
  "/favicon.svg": { file: "favicon.svg", type: "image/svg+xml" },
};
const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";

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

function text(body: string, status: number, extra?: Record<string, string>): Response {
  return new Response(body, {
    status,
    headers: {
      ...BASE_HEADERS,
      "content-type": "text/plain; charset=utf-8",
      ...(extra ?? {}),
    },
  });
}

function html(body: string, status = 200, extra?: Record<string, string>): Response {
  return new Response(body, {
    status,
    headers: {
      ...BASE_HEADERS,
      "content-security-policy": CSP,
      "content-type": "text/html; charset=utf-8",
      ...(extra ?? {}),
    },
  });
}

function safeRedirect(value: string): string {
  const raw = value || "/";
  try {
    const url = new URL(raw, "http://findr.local");
    if (url.origin !== "http://findr.local") return "/";
    return `${url.pathname}${url.search}` || "/";
  } catch {
    return "/";
  }
}

function queryFromRedirect(value: string): FinderQuery {
  const safe = safeRedirect(value);
  return parseFinderQuery(new URL(safe, "http://findr.local").searchParams);
}

function findOpportunity(catalog: Catalog, id: string): Opportunity | undefined {
  return [...catalog.items, ...catalog.needsVerification].find((item) => item.id === id);
}

function modelFor(
  request: Request,
  catalog: Catalog,
  query: FinderQuery,
  now: Date,
  savedIds?: string[],
): RenderModel {
  return {
    catalog,
    query,
    savedIds: savedIds ?? parseSavedCookie(request.headers.get("cookie")),
    now,
  };
}

function formValue(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

export function createApp(deps: AppDeps): (request: Request) => Promise<Response> {
  const now = deps.now ?? (() => new Date());

  return async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    const method = request.method.toUpperCase();
    const path = url.pathname;
    const secure =
      url.protocol === "https:" || request.headers.get("x-forwarded-proto") === "https";
    const currentNow = now();

    if (method === "GET" && path === "/api/opportunities") {
      try {
        return json(await deps.store.get());
      } catch (error) {
        return json({ error: errorMessage(error) }, 500);
      }
    }

    if (method === "GET" && path === "/health") {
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

    const staticFile = method === "GET" ? STATIC_FILES[path] : undefined;
    if (staticFile) {
      const file = Bun.file(join(PUBLIC_DIR, staticFile.file));
      if (!(await file.exists())) return text("Not found", 404);
      return new Response(await file.arrayBuffer(), {
        status: 200,
        headers: {
          ...BASE_HEADERS,
          "cache-control": "public, max-age=300",
          "content-type": staticFile.type,
        },
      });
    }

    if (method === "GET" && path === "/") {
      try {
        const catalog = await deps.store.get();
        const query = parseFinderQuery(url.searchParams);
        const model = modelFor(request, catalog, query, currentNow);
        return html(renderPage(model));
      } catch (error) {
        return html(
          `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>findr — unavailable</title><link rel="stylesheet" href="/styles.css"></head><body><main class="main"><h1>Hackathon finder</h1><p class="notice notice--error" role="alert">Catalog unavailable: ${errorMessage(error)}</p></main></body></html>`,
          500,
        );
      }
    }

    if (method === "GET" && path === "/partials/results") {
      try {
        const catalog = await deps.store.get();
        const query = parseFinderQuery(url.searchParams);
        const model = modelFor(request, catalog, query, currentNow);
        return html(renderPartialResults(model), 200, {
          "hx-push-url": buildFinderUrl({ ...query, openId: undefined }),
        });
      } catch (error) {
        return html(
          `<div class="notice notice--error" role="alert">Could not load opportunities: ${errorMessage(error)}</div>`,
          500,
        );
      }
    }

    if (method === "GET" && path.startsWith("/partials/opportunities/")) {
      const rawId = decodeURIComponent(path.slice("/partials/opportunities/".length));
      if (!isValidOpportunityId(rawId)) return text("Not found", 404);
      try {
        const catalog = await deps.store.get();
        const item = findOpportunity(catalog, rawId);
        if (!item) return text("Not found", 404);
        const parsed = parseFinderQuery(url.searchParams);
        const query: FinderQuery = { ...parsed, openId: rawId };
        const model = modelFor(request, catalog, query, currentNow);
        return html(renderDetailInner(model), 200, { "hx-push-url": buildFinderUrl(query) });
      } catch (error) {
        return html(
          `<div class="notice notice--error" role="alert">Could not load detail: ${errorMessage(error)}</div>`,
          500,
        );
      }
    }

    if (method === "GET" && path === "/partials/detail") {
      try {
        const catalog = await deps.store.get();
        const query: FinderQuery = { ...parseFinderQuery(url.searchParams), openId: undefined };
        const model = modelFor(request, catalog, query, currentNow);
        return html(renderDetailInner(model), 200, {
          "hx-push-url": buildFinderUrl(query),
        });
      } catch (error) {
        return html(
          `<div class="notice notice--error" role="alert">Could not load detail: ${errorMessage(error)}</div>`,
          500,
        );
      }
    }

    if (method === "POST" && path === "/saved/toggle") {
      try {
        const form = await request.formData();
        const id = formValue(form, "id");
        if (!isValidOpportunityId(id)) return text("Not found", 404);
        const catalog = await deps.store.get();
        const item = findOpportunity(catalog, id);
        if (!item) return text("Not found", 404);

        const redirect = safeRedirect(formValue(form, "redirect"));
        const context = formValue(form, "context") === "detail" ? "detail" : "row";
        const savedView = formValue(form, "savedView") === "1";
        const openIdRaw = formValue(form, "openId");
        const toggle = toggleSavedCookie(request.headers.get("cookie"), id, { secure });

        if (request.headers.get("hx-request") === "true") {
          const parsed = queryFromRedirect(redirect);
          const query: FinderQuery = {
            ...parsed,
            ...(openIdRaw && isValidOpportunityId(openIdRaw) ? { openId: openIdRaw } : {}),
          };
          if (!openIdRaw || !isValidOpportunityId(openIdRaw)) delete query.openId;
          const model = modelFor(request, catalog, query, currentNow, toggle.ids);
          const refreshSavedView = savedView && !toggle.saved;
          let body = refreshSavedView
            ? renderResultsRegion(model)
            : renderSaveForm(item, model, context);
          body += `<span id="rail-saved-count" hx-swap-oob="outerHTML">${toggle.ids.length}</span>`;
          if (query.openId && (refreshSavedView || context === "row")) {
            const openItem = findOpportunity(catalog, query.openId);
            if (openItem) {
              body += `<div id="detail" hx-swap-oob="innerHTML">${renderDetailInner(model)}</div>`;
            }
          }
          return html(body, 200, { "set-cookie": toggle.setCookie });
        }

        return new Response(null, {
          status: 303,
          headers: {
            ...BASE_HEADERS,
            location: redirect,
            "set-cookie": toggle.setCookie,
          },
        });
      } catch (error) {
        return text(`Could not update saved list: ${errorMessage(error)}`, 500);
      }
    }

    if (method === "POST" && path === "/refresh") {
      try {
        const form = await request.formData();
        const redirect = safeRedirect(formValue(form, "redirect"));
        const refreshed = await deps.store.refresh();
        if (request.headers.get("hx-request") === "true") {
          const query = queryFromRedirect(redirect);
          const model: RenderModel = {
            ...modelFor(request, refreshed.catalog, query, currentNow),
            ...(refreshed.cooldown
              ? { notice: `Refresh available in ${refreshed.retryAfterSeconds ?? 60} s` }
              : {}),
          };
          return html(renderRefreshResponse(model));
        }
        return new Response(null, {
          status: 303,
          headers: { ...BASE_HEADERS, location: redirect },
        });
      } catch (error) {
        return text(`Could not refresh catalog: ${errorMessage(error)}`, 500);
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
