import type {
  ProviderConnectRequest,
  ProviderConnection,
  ProviderEvent,
  ProviderInput,
  ProviderLaunch,
  ProviderRegistration,
} from "@getpaseo/plugin/server/provider";
import { draftEffortEnv, readEffort } from "../shared/effort.ts";
import { defaultModel, launchWithSelection, readCatalog } from "./models.ts";

type Open = Extract<ProviderInput, { type: "session.open" }>;

interface Route {
  request: Open;
  connection: Promise<ProviderConnection>;
  unsubscribe?: () => void;
  dedicated: boolean;
  model?: string;
}

// Freehand applies model and effort selections when starting the process.
// New chats with explicit selections get their own launch.
export async function connectFreehand(
  connect: ProviderRegistration["connect"],
  request: ProviderConnectRequest,
  launch: ProviderLaunch,
): Promise<ProviderConnection> {
  const base = await connect(request);
  const routes = new Map<string, Route>();
  const opening = new Map<string, Route>();
  const listeners = new Set<(event: ProviderEvent) => void>();
  const catalogRequests = new Map<string, AbortController>();
  const retiredConnections = new Set<Promise<void>>();
  let closePromise: Promise<void> | undefined;

  function publish(event: ProviderEvent) {
    if (!closePromise) for (const listener of listeners) listener(event);
  }

  function retire(route: Route) {
    if (routes.get(route.request.sessionId) !== route) return;
    routes.delete(route.request.sessionId);
    opening.delete(route.request.requestId);
    if (route.dedicated) {
      // The adapter can emit request.completed immediately after session.closed.
      const closing = route.connection.then(async (connection) => {
        route.unsubscribe?.();
        await connection.close();
      }).catch(() => {});
      retiredConnections.add(closing);
      void closing.then(() => retiredConnections.delete(closing));
    }
  }

  function handle(event: ProviderEvent) {
    if (event.type === "session.config") {
      const model = routes.get(event.sessionId)?.model;
      if (model) event = { ...event, config: { ...event.config, model } };
    } else if (event.type === "session.ready" && event.requestId) {
      opening.delete(event.requestId);
    } else if (event.type === "request.failed") {
      const route = opening.get(event.requestId);
      if (route) retire(route);
    } else if (event.type === "session.closed") {
      const route = routes.get(event.sessionId);
      if (route) retire(route);
    }
    publish(event);
  }

  const unsubscribeBase = base.onEvent(handle);

  async function open(input: Open) {
    const { sessionId, requestId } = input;
    if (routes.has(sessionId)) throw new Error(`Session already exists: ${sessionId}`);
    const { model: selection, env: { [draftEffortEnv]: draftEffort, ...env }, ...config } = input.config;
    const model = !input.persistence && selection !== defaultModel ? selection : undefined;
    const effort = !input.persistence ? readEffort(draftEffort) : undefined;
    const dedicated = Boolean(model || effort);
    let route: Route | undefined;
    try {
      const connection = dedicated
        ? connect({ ...request, launch: launchWithSelection(launch, model, effort) })
        : Promise.resolve(base);
      route = { request: input, connection, dedicated, model };
      routes.set(sessionId, route);
      opening.set(requestId, route);
      const resolved = await connection;
      if (closePromise) return;
      if (route.dedicated) route.unsubscribe = resolved.onEvent(handle);
      // The CLI has already applied the new-chat selections; session/load uses native settings.
      await resolved.send({ ...input, config: { ...config, env } });
    } catch (error) {
      if (route) retire(route);
      publish({
        type: "request.failed",
        requestId,
        error: { message: error instanceof Error ? error.message : "Freehand could not open the chat" },
      });
    }
  }

  return {
    version: base.version,
    capabilities: base.capabilities.filter((capability) => capability !== "session.configure"),
    async send(input) {
      if (closePromise) throw new Error("Freehand provider connection is closed");
      if (input.type === "catalog") {
        const controller = new AbortController();
        catalogRequests.set(input.requestId, controller);
        try {
          const catalog = await readCatalog(launch, controller.signal);
          if (!controller.signal.aborted) publish({ type: "catalog", requestId: input.requestId, catalog });
        } finally {
          catalogRequests.delete(input.requestId);
        }
      } else if (input.type === "session.open") {
        await open(input);
      } else if (input.type === "request.cancel" && catalogRequests.has(input.requestId)) {
        catalogRequests.get(input.requestId)?.abort();
      } else if ("sessionId" in input) {
        if (input.type === "session.configure") {
          throw new Error("Freehand models can only be selected when creating a chat");
        }
        const route = routes.get(input.sessionId);
        if (!route) throw new Error(`Unknown session: ${input.sessionId}`);
        await (await route.connection).send(input);
      } else {
        await base.send(input);
      }
    },
    onEvent(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    close() {
      return closePromise ??= Promise.resolve().then(async () => {
        for (const controller of catalogRequests.values()) controller.abort();
        unsubscribeBase();
        listeners.clear();
        const active = [...routes.values()];
        routes.clear();
        opening.clear();
        await Promise.all([
          base.close(),
          ...retiredConnections,
          ...active.filter((route) => route.dedicated).map(async (route) => {
            route.unsubscribe?.();
            await (await route.connection.catch(() => undefined))?.close();
          }),
        ]);
      });
    },
  };
}
